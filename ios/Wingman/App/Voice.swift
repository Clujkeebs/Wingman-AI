// Always-listening voice: background audio session, on-device streaming speech recognition with a
// "Hey Wingman" wake phrase, endpointing, partial transcripts streamed to the brain for speculative
// prefetch, and spoken replies. Replies never go through the microphone's echo-cancelling path: it plays
// other sound on a separate, ducked channel, which made answers silent. Instead Wingman stops listening
// while it talks out loud, so it never hears itself. With headphones it keeps listening, and talking over
// it stops it.
// Wake detection runs fully on device (requiresOnDeviceRecognition); nothing leaves the iPad until
// the wake phrase is heard. A Porcupine keyword engine can replace the phrase matcher (WakeEngine).
import Foundation
import AVFoundation
import Speech
import MediaPlayer

protocol WakeEngine { func matches(_ partial: String) -> String? }

/// Matches the wake phrase in the recognizer's partial text and returns what follows it.
struct PhraseWake: WakeEngine {
    let variants = ["hey wingman", "hey wing man", "hey wingmen", "a wingman", "hey, wingman", "okay wingman", "ok wingman"]
    func matches(_ partial: String) -> String? {
        let p = partial.lowercased()
        for v in variants { if let r = p.range(of: v, options: .backwards) { return String(partial[r.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters)) } }
        return nil
    }
}

@MainActor
final class Voice: NSObject, ObservableObject, AVSpeechSynthesizerDelegate {
    static let shared = Voice()
    enum Mode { case off, wake, command }
    @Published var mode: Mode = .off
    @Published var problem = ""
    private var recognitionID = 0
    private var alwaysOn: Bool { UserDefaults.standard.object(forKey: "alwaysListen") as? Bool ?? true }
    private var useAirPods: Bool { UserDefaults.standard.bool(forKey: "airpodsControl") }
    @Published var transcript = ""
    @Published var speaking = false
    /// Why an answer could not be heard, in words the owner can act on.
    @Published var speechProblem = ""
    /// True while the hands-free screen is open: it decides when to listen again.
    var talkMode = false
    private var lastUtterance: AVSpeechUtterance?
    private var started = false
    private var retried = false
    private var watch: Task<Void, Never>?
    /// An answer that arrived while you were talking.
    private var held = ""
    @Published var authorized = false
    @Published var lastWakeMs: Double?
    /// Microphone loudness 0...1 while you are giving a command (drives the orb).
    @Published var level: Float = 0

    var onCommand: ((String) -> Void)?
    var onPartial: ((String) -> Void)?
    var onListening: ((Bool) -> Void)?
    var wake: WakeEngine = PhraseWake()

    private let engine = AVAudioEngine()
    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var synth = AVSpeechSynthesizer()
    private var endpoint: Task<Void, Never>?
    private var restart: Task<Void, Never>?
    private var commandText = ""
    private var heardAt = Date()
    private var tapInstalled = false

    override init() {
        super.init()
        synth.delegate = self
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
    }

    func requestAuth() async {
        let speech = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) } }
        let mic = await AVAudioApplication.requestRecordPermission()
        authorized = speech && mic
    }

    func configureSession(mix: Bool) throws {
        let s = AVAudioSession.sharedInstance()
        var opts: AVAudioSession.CategoryOptions = [.defaultToSpeaker, .allowBluetooth, .allowBluetoothA2DP]
        if mix { opts.insert(.mixWithOthers) }
        try s.setCategory(.playAndRecord, mode: .default, options: opts)
        try s.setActive(true)
    }

    /// Start the always-on dot. Survives backgrounding because the audio session stays active.
    func startListening(mixWithOthers: Bool = true, manual: Bool = false) {
        guard authorized else { problem = "Enable Speech Recognition and Microphone for Wingman in Settings."; return }
        guard recognizer?.isAvailable == true else { problem = "Speech recognition is unavailable. You can still type."; return }
        problem = ""
        do {
            try configureSession(mix: mixWithOthers)
            if !tapInstalled {
                let fmt = engine.inputNode.outputFormat(forBus: 0)
                guard fmt.channelCount > 0, fmt.sampleRate > 0 else { throw URLError(.cannotDecodeRawData) }
                engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: fmt) { [weak self] buf, _ in
                    self?.request?.append(buf)
                    let loud = Voice.loudness(buf)
                    Task { @MainActor in
                        guard let self, self.mode == .command else { return }
                        self.level = self.level * 0.5 + loud * 0.5
                    }
                }
                tapInstalled = true
            }
            if !engine.isRunning { engine.prepare(); try engine.start() }
            if useAirPods { setupRemoteCommands() }
            if manual { return }
            if alwaysOn && recognizer?.supportsOnDeviceRecognition == true {
                mode = .wake
                beginTask()
            } else if alwaysOn {
                problem = "Hey Wingman needs on-device speech recognition. Tap to talk instead."
                stopListening()
            }
        } catch { stopListening(); problem = "Microphone unavailable. Check the audio input and try again." }
    }

    func stopListening() {
        recognitionID += 1
        endpoint?.cancel(); restart?.cancel()
        task?.cancel(); request?.endAudio(); request = nil
        engine.stop()
        if tapInstalled { engine.inputNode.removeTap(onBus: 0); tapInstalled = false }
        mode = .off
        onListening?(false)
        // An answer may be playing: closing the session now would cut it off.
        if !speaking { closeSession() }
    }

    private func closeSession() { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }

    func applySettings() {
        stopListening()
        if !useAirPods {
            let center = MPRemoteCommandCenter.shared()
            center.togglePlayPauseCommand.removeTarget(nil)
            center.nextTrackCommand.removeTarget(nil)
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        }
        if alwaysOn && SharedConfig.configured { startListening(mixWithOthers: !useAirPods) }
    }

    func cancelCommand() {
        guard mode == .command else { return }
        transcript = ""
        finishCommand()
    }

    func talk() {
        if mode == .command { finishCommand(); return }
        stopSpeaking()
        if mode == .off { startListening(mixWithOthers: !useAirPods, manual: true) }
        guard engine.isRunning else { return }
        mode = .command; commandText = ""; transcript = ""; problem = ""
        onListening?(true)
        beginTask()
        scheduleEndpoint(delay: 7000)
    }

    @objc private func interrupted(_ n: Notification) {
        guard let t = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt else { return }
        if t == AVAudioSession.InterruptionType.began.rawValue { stopSpeaking(); stopListening() }
        else if alwaysOn && SharedConfig.configured { startListening(mixWithOthers: !useAirPods) }
    }

    private func beginTask() {
        recognitionID += 1
        let current = recognitionID
        task?.cancel(); request?.endAudio()
        guard let recognizer, recognizer.isAvailable else {
            problem = "Speech recognition unavailable. Tap to retry."
            stopListening()
            return
        }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        req.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        req.taskHint = .dictation
        request = req
        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            Task { @MainActor in
                guard let self, self.recognitionID == current else { return }
                self.onResult(result, error)
            }
        }
        // Recognition tasks are capped at about a minute; roll them over.
        restart?.cancel()
        restart = Task { [weak self] in
            try? await Task.sleep(for: .seconds(50))
            guard let self, !Task.isCancelled, self.mode == .wake else { return }
            self.beginTask()
        }
    }

    private func onResult(_ result: SFSpeechRecognitionResult?, _ error: Error?) {
        if error != nil, result == nil {
            if mode == .command {
                problem = "Speech stopped. Nothing was sent. Tap to try again."
                cancelCommand()
            } else if mode == .wake {
                restart?.cancel()
                restart = Task {
                    do { try await Task.sleep(for: .seconds(2)) } catch { return }
                    if mode == .wake { beginTask() }
                }
            }
            return
        }
        guard let result else { return }
        let text = result.bestTranscription.formattedString
        // Only reachable with headphones on: over the speaker Wingman does not listen while it talks.
        if speaking, text.split(separator: " ").count >= 2 { stopSpeaking() }
        switch mode {
        case .wake:
            if let after = wake.matches(text) {
                lastWakeMs = Date().timeIntervalSince(heardAt) * 1000
                mode = .command; commandText = after; transcript = after
                onListening?(true)
                Haptics.tick()
                scheduleEndpoint(delay: after.isEmpty ? 7000 : 1200)
                // Fresh task so the wake phrase isn't part of the command transcript.
                beginTask()
            } else { heardAt = Date(); if result.isFinal { beginTask() } }
        case .command:
            let t = commandText.isEmpty ? text : (text.hasPrefix(commandText) ? text : commandText + " " + text)
            transcript = t
            onPartial?(t)
            scheduleEndpoint()
            if result.isFinal { finishCommand() }
        case .off: break
        }
    }

    private func scheduleEndpoint(delay: Int = 1200) {
        endpoint?.cancel()
        endpoint = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(delay)) // end of utterance
            guard let self, !Task.isCancelled else { return }
            self.finishCommand()
        }
    }

    nonisolated static func loudness(_ buffer: AVAudioPCMBuffer) -> Float {
        guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        let count = Int(buffer.frameLength)
        var sum: Float = 0
        for i in 0..<count { sum += samples[i] * samples[i] }
        return min(1, (sum / Float(count)).squareRoot() * 14)
    }

    private func finishCommand() {
        guard mode == .command else { return }
        level = 0
        endpoint?.cancel()
        let t = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
        mode = .wake; commandText = ""
        onListening?(false)
        if alwaysOn && recognizer?.supportsOnDeviceRecognition == true { beginTask() }
        else { stopListening() }
        let answer = held
        held = ""
        if !t.isEmpty { onCommand?(t) } else if !answer.isEmpty { say(answer) }
    }

    // MARK: Speaking

    func say(_ text: String) {
        guard !text.isEmpty else { return }
        if mode == .command { held = text; return }
        retried = false
        speak(text)
    }

    private func speak(_ text: String, voice: AVSpeechSynthesisVoice? = Speech.voice()) {
        do { try openForSpeech() } catch {
            speechProblem = "Another app is using the sound, so the answer is only on screen."
            endSpeaking()
            return
        }
        speechProblem = AVAudioSession.sharedInstance().outputVolume < 0.02 ? "Your volume is all the way down. Turn it up to hear Wingman." : ""
        if engine.isRunning && !headphones { hush() }
        let u = AVSpeechUtterance(string: text)
        u.rate = 0.52
        u.voice = voice
        lastUtterance = u
        started = false
        speaking = true
        synth.speak(u)
        // iOS sometimes accepts a sentence and never says it. Try once more with a fresh voice, then say so.
        watch?.cancel()
        watch = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(4)) } catch { return }
            guard let self, self.lastUtterance === u, self.speaking, !self.started else { return }
            self.synth.stopSpeaking(at: .immediate)
            self.synth = AVSpeechSynthesizer()
            self.synth.delegate = self
            if self.retried {
                self.speechProblem = "The voice didn’t start. Pick another one in Settings, Voice."
                self.endSpeaking()
            } else { self.retried = true; self.speak(text, voice: AVSpeechSynthesisVoice(language: "en-US")) }
        }
    }

    /// Playback that ignores Silent Mode, whether the question was typed or spoken.
    private func openForSpeech() throws {
        let s = AVAudioSession.sharedInstance()
        if engine.isRunning { return } // already open for the microphone, and it plays out loud too
        try s.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try s.setActive(true)
    }

    private var headphones: Bool {
        AVAudioSession.sharedInstance().currentRoute.outputs.contains { [.headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE].contains($0.portType) }
    }

    /// Stop recognizing without stopping the microphone: iOS won't let an app restart it from the background.
    private func hush() {
        recognitionID += 1
        restart?.cancel()
        task?.cancel(); request?.endAudio(); request = nil
    }

    func stopSpeaking() {
        held = ""
        guard speaking else { return }
        lastUtterance = nil
        synth.stopSpeaking(at: .immediate)
        endSpeaking()
    }

    private func endSpeaking() {
        watch?.cancel()
        speaking = false
        lastUtterance = nil
        if engine.isRunning { if mode == .wake { beginTask() } } else { closeSession() }
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didStart u: AVSpeechUtterance) {
        Task { @MainActor in if self.lastUtterance === u { self.started = true } }
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        Task { @MainActor in if self.lastUtterance === u { self.endSpeaking() } }
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) {
        Task { @MainActor in if self.lastUtterance === u { self.endSpeaking() } }
    }

    /// AirPods / headphone press → talk; double press → stop.
    private func setupRemoteCommands() {
        let c = MPRemoteCommandCenter.shared()
        c.togglePlayPauseCommand.isEnabled = true
        c.togglePlayPauseCommand.removeTarget(nil)
        c.togglePlayPauseCommand.addTarget { [weak self] _ in Task { @MainActor in self?.talk() }; return .success }
        c.nextTrackCommand.isEnabled = true
        c.nextTrackCommand.removeTarget(nil)
        c.nextTrackCommand.addTarget { _ in Task { @MainActor in Brain.shared.kill() }; return .success }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [MPMediaItemPropertyTitle: "Wingman", MPMediaItemPropertyArtist: "Listening"]
    }
}

enum Haptics { @MainActor static func tick() { UIImpactFeedbackGenerator(style: .light).impactOccurred() } }
import UIKit

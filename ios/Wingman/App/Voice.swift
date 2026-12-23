// Always-listening voice: background audio session, on-device streaming speech recognition with a
// "Hey Wingman" wake phrase, endpointing, partial transcripts streamed to the brain for speculative
// prefetch, short spoken replies, and barge-in (talking over Wingman stops it).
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
    /// True while the hands-free screen is open: it decides when to listen again.
    var talkMode = false
    private var lastUtterance: ObjectIdentifier?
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
    private let synth = AVSpeechSynthesizer()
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
        try s.setCategory(.playAndRecord, mode: .voiceChat, options: opts)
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
                try? engine.inputNode.setVoiceProcessingEnabled(true) // echo cancellation for barge-in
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
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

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
        if t == AVAudioSession.InterruptionType.began.rawValue { stopListening() }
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
        if speaking, text.split(separator: " ").count >= 2 { stopSpeaking() } // barge-in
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
        if !t.isEmpty { onCommand?(t) }
    }

    func say(_ text: String) {
        guard !text.isEmpty else { return }
        let u = AVSpeechUtterance(string: text)
        u.rate = 0.52
        u.voice = Speech.voice()
        lastUtterance = ObjectIdentifier(u)
        speaking = true
        synth.speak(u)
    }
    func stopSpeaking() { if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }; speaking = false }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        let finished = ObjectIdentifier(u)
        Task { @MainActor in if self.lastUtterance == finished { self.speaking = false } }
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

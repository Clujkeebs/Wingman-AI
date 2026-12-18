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
    @Published var transcript = ""
    @Published var speaking = false
    @Published var authorized = false
    @Published var lastWakeMs: Double?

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

    override init() { super.init(); synth.delegate = self }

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
    func startListening(mixWithOthers: Bool = true) {
        guard authorized else { return }
        do {
            try configureSession(mix: mixWithOthers)
            if !tapInstalled {
                try? engine.inputNode.setVoiceProcessingEnabled(true) // echo cancellation for barge-in
                let fmt = engine.inputNode.outputFormat(forBus: 0)
                engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: fmt) { [weak self] buf, _ in
                    self?.request?.append(buf)
                }
                tapInstalled = true
            }
            if !engine.isRunning { engine.prepare(); try engine.start() }
            mode = .wake
            beginTask()
            setupRemoteCommands()
            NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        } catch { mode = .off }
    }

    func stopListening() {
        task?.cancel(); request?.endAudio(); engine.stop(); mode = .off
    }

    /// Tap to talk (bubble, PiP play button, AirPods, keyboard shortcut, Siri/Control).
    func talk() {
        if mode == .off { startListening() }
        stopSpeaking()
        mode = .command; commandText = ""; transcript = ""
        onListening?(true)
        beginTask()
    }

    @objc private func interrupted(_ n: Notification) {
        guard let t = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, t == AVAudioSession.InterruptionType.ended.rawValue else { return }
        Task { @MainActor in self.startListening() }
    }

    private func beginTask() {
        task?.cancel(); request?.endAudio()
        guard let recognizer, recognizer.isAvailable else { return }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        req.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        req.taskHint = .dictation
        request = req
        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            Task { @MainActor in self?.onResult(result, error) }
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
        if error != nil, result == nil { if mode != .off { beginTask() }; return }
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
                scheduleEndpoint()
                // Fresh task so the wake phrase isn't part of the command transcript.
                beginTask()
            } else { heardAt = Date() }
        case .command:
            let t = commandText.isEmpty ? text : (text.hasPrefix(commandText) ? text : commandText + " " + text)
            transcript = t
            onPartial?(t)
            scheduleEndpoint()
            if result.isFinal { finishCommand() }
        case .off: break
        }
    }

    private func scheduleEndpoint() {
        endpoint?.cancel()
        endpoint = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(900)) // end of utterance
            guard let self, !Task.isCancelled else { return }
            self.finishCommand()
        }
    }

    private func finishCommand() {
        endpoint?.cancel()
        let t = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
        mode = .wake; commandText = ""
        onListening?(false)
        if !t.isEmpty { onCommand?(t) }
        beginTask()
    }

    func say(_ text: String) {
        guard !text.isEmpty else { return }
        let u = AVSpeechUtterance(string: text)
        u.rate = 0.53
        u.voice = AVSpeechSynthesisVoice(identifier: UserDefaults.standard.string(forKey: "voiceId") ?? "") ?? AVSpeechSynthesisVoice(language: "en-US")
        speaking = true
        synth.speak(u)
    }
    func stopSpeaking() { if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }; speaking = false }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { Task { @MainActor in self.speaking = false } }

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

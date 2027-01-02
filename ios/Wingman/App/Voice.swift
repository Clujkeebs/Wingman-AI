// Tap to talk, optional wake phrase, and an explicit hands-free LiveCall session.
// While speaking over the speaker, only an interruption or wake phrase can cut in.
// Server voice failures leave text on screen. Private answers stay on device.
// Recognition after a wake phrase can prepare a request as you speak. A shared screen
// or private mode suppresses those partial transcripts.
import Foundation
import AVFoundation
import Speech
import MediaPlayer
import Combine
import UIKit

@MainActor
final class Voice: NSObject, ObservableObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    static let shared = Voice()
    enum Mode { case off, wake, command }
    // Bind the utterance before recognition. Never reinterpret old words for a new route.
    private struct Recording {
        let owner: DraftBook
        let local: LocalAnswer.Selection
        let advice: Bool
        let dictate: Bool
        let binding: String?
        let call: Date?
        let agent: String?
    }
    private var recording: Recording?
    @Published var mode: Mode = .off {
        didSet {
            if mode == .command && oldValue != .command {
                recording = Recording(owner: DraftBook.shared, local: LocalAnswer.selection,
                                      advice: SharedConfig.useChatGPT, dictate: SharedConfig.flowMode,
                                      binding: OwnAis.shared.sendingRoute, call: LiveCall.shared.started,
                                      agent: LiveCall.shared.agent)
            }
        }
    }
    var recordingIsCurrent: Bool {
        guard let recording, recording.owner === DraftBook.shared,
              recording.advice == SharedConfig.useChatGPT, recording.dictate == SharedConfig.flowMode,
              recording.local == LocalAnswer.selection, recording.call == LiveCall.shared.started,
              recording.agent == LiveCall.shared.agent else { return false }
        return recording.local.privateMode || recording.advice || recording.dictate ||
            recording.binding == OwnAis.shared.sendingRoute
    }
    @Published var problem = ""
    private var recognitionID = 0
    static var wakeEnabled: Bool { UserDefaults.standard.bool(forKey: "alwaysListen") }
    private var live = false
    private var mutedCall = false
    private var alwaysOn: Bool { !mutedCall && (noting || live || Self.wakeEnabled) }

    func enterLive() {
        guard !noting, !talkMode else { return }
        live = true
        mutedCall = false
        startListening(mixWithOthers: !useAirPods)
    }
    func leaveLive(muted: Bool) {
        live = false
        mutedCall = muted
        carryOnUntil = .distantPast
        talkAsked = .distantPast
        stopListening()
        if !muted && Self.wakeEnabled { resumeListening() }
    }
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
    /// Goes up each time speech is stopped, so an answer that is still arriving knows to stay quiet.
    private(set) var hushes = 0
    /// True when talking can start from another app: the microphone is already running.
    @Published private(set) var canTalkFromBackground = false
    @Published var authorized = false
    @Published var lastWakeMs: Double?
    /// Microphone loudness 0...1 while you are giving a command (drives the orb).
    @Published var level: Float = 0

    /// The words as they were recognized, and the recognizer's other guesses. Names are put right by whoever listens.
    var onCommand: ((String, [String]) -> Void)?
    var onPartial: ((String) -> Void)?
    var onListening: ((Bool) -> Void)?

    /// Writing along with the room (Notes.swift). "Hey Wingman" works all the same, and answers stay in writing.
    @Published private(set) var noting = false
    /// Everything the running recognition has heard, and whether that stretch of speech is over.
    var onRoom: ((String, Bool) -> Void)?
    /// The recognition starts over: what was heard last counts as it stands.
    var onRoomRoll: (() -> Void)?

    /// One sentence waiting to be said, with its sound if the brain is already making it.
    private final class Line {
        let text: String
        /// Asked in private mode: only the voice of this device may read it.
        let kept: Bool
        var sample = false
        var fetch: Task<Data?, Never>?
        init(_ text: String, kept: Bool = false) { self.text = text; self.kept = kept }
    }
    // Hold the most recent answer until a cancelled or empty turn ends. Never
    // fetch it while recording, and never lose the privacy of the original turn.
    private var heldAnswer: (text: String, kept: Bool)?
    private var lines: [Line] = []
    private var line: Line?
    private var player: AVAudioPlayer?
    private var turn: Task<Void, Never>?

    private var engine = AVAudioEngine()
    static let languageKey = "speechLanguage"
    static let languageOptions = SFSpeechRecognizer.supportedLocales().map(\.identifier).sorted {
        languageTitle($0).localizedCaseInsensitiveCompare(languageTitle($1)) == .orderedAscending
    }
    static func languageTitle(_ id: String) -> String {
        Locale.current.localizedString(forIdentifier: id) ?? id
    }
    private static func makeRecognizer() -> SFSpeechRecognizer? {
        let saved = UserDefaults.standard.string(forKey: languageKey) ?? ""
        if !saved.isEmpty { return SFSpeechRecognizer(locale: Locale(identifier: saved)) }
        return SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    }
    private var recognizer = Voice.makeRecognizer()
    var languageName: String { recognizer.map { Self.languageTitle($0.locale.identifier) } ?? "Unavailable" }
    var localRecognition: Bool { recognizer?.supportsOnDeviceRecognition == true }
    func updateLanguage() {
        guard !live, !noting, !talkMode, mode != .command else { return }
        stopListening()
        recognizer = Self.makeRecognizer()
        problem = recognizer == nil ? "Speech is unavailable in that language." : ""
        if Self.wakeEnabled { applySettings() }
        objectWillChange.send()
    }
    struct Unsent {
        let id = UUID()
        let owner: DraftBook
        let place: Place
        let text: String
    }
    @Published var unsent: Unsent?
    private var pause: TimeInterval { UserDefaults.standard.bool(forKey: "speechExtraPause") ? 1.1 : 0 }
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var synth = AVSpeechSynthesizer()
    private var endpoint: Task<Void, Never>?
    private var restart: Task<Void, Never>?
    private var spoken = SpokenCommand()
    /// What was recognized. `transcript` shows the same words with the names put right.
    private var raw = ""
    private var guesses: [String] = []
    /// You stopped talking: waiting a moment for the recognizer's last word on it.
    private var finishing: Task<Void, Never>?
    private static let lastWord = Duration.milliseconds(300)
    private static let roomPatience: TimeInterval = 9
    /// Recognition errors in a row while waiting for the wake phrase.
    private var misses = 0
    private var heardAt = Date()
    private var tapInstalled = false
    private var ending = Endpointer()

    // Keeping the sound running
    private let silence = SilentLoop()
    private var reasons: Set<String> = []
    private var lingerUntil = Date.distantPast
    /// The microphone is meant to be on. False after it was stopped on purpose.
    private var wantsMic = false
    private var lastBuffer = Date()
    /// When the microphone last gave anything but silence. A closed cover switches it off without a word.
    private(set) var soundAt = Date()
    private var paused = false
    private var comeback: Task<Void, Never>?
    /// Why the silent sound would not start. Without it iOS closes the link to this device, so it is noted once.
    private var silenceError = "" { didSet { if silenceError != oldValue, !silenceError.isEmpty { Diary.note("silence", String(silenceError.prefix(80))) } } }
    private var repair: Task<Void, Never>?
    private var freshMic = false
    private var repairs: [Date] = []
    private var sentry: Task<Void, Never>?
    private var bubbleWatch: AnyCancellable?
    private var bubbleShown = false
    private var talkAsked = Date.distantPast
    /// Seconds to listen without the wake phrase once the answer has been read out. 0: not invited.
    private var invited: Double = 0
    private var staysOpen: Bool { !live && !mutedCall && Self.wakeEnabled && UserDefaults.standard.bool(forKey: "followUp") }
    /// Words right after a command was sent belong to it: you only stopped to think.
    private var carryOnUntil = Date.distantPast
    static func canTakeTurn(live: Bool, followUp: Bool, text: String) -> Bool {
        let words = text.split(whereSeparator: \.isWhitespace)
        return live ? !words.isEmpty : followUp && words.count >= 2
    }

    static func followUpDeadline(setup: Bool, heard: String, at: Date) -> Date {
        setup || heard.isEmpty ? .distantPast : at.addingTimeInterval(1.8)
    }
    /// How the last command was heard, in numbers, so a bad one can be explained afterwards. Never the words.
    private(set) var lastHeard: [String: Any] = [:]
    private var commandAt = Date()
    private(set) var commandVia = "tap"
    private static let openToTalk = "Open Wingman to talk."
    private static let micLost = "Listening stopped. Open Wingman to start it again."

    override init() {
        super.init()
        synth.delegate = self
        readPermission()
        observe()
    }

    private func readPermission() {
        let now = SFSpeechRecognizer.authorizationStatus() == .authorized && AVAudioApplication.shared.recordPermission == .granted
        if authorized != now { authorized = now }
    }

    private var undecided: Bool {
        SFSpeechRecognizer.authorizationStatus() == .notDetermined || AVAudioApplication.shared.recordPermission == .undetermined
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
            try openMic(mix: mixWithOthers)
            if useAirPods { setupRemoteCommands() }
            stayAwake()
            if manual { return }
            if alwaysOn && recognizer?.supportsOnDeviceRecognition == true {
                mode = .wake
                beginTask()
            } else if alwaysOn {
                rest()
                problem = "Hands-free calls need on-device recognition. Choose another speech language in Settings → Voice or tap to talk."
            }
        } catch {
            stopListening()
            problem = UIApplication.shared.applicationState == .background ? Voice.micLost : "Microphone unavailable. Check the audio input and try again."
        }
    }

    /// Starts or ends writing along. Gives back why it can't, in words. The words are made on this device or not at all.
    func note(_ on: Bool) async -> String? {
        if on && (live || mutedCall) { return "End your call before taking voice notes." }
        guard on != noting else { return nil }
        guard on else {
            onRoomRoll?()
            noting = false
            if mode == .wake { if alwaysOn { beginTask() } else { rest() } }
            return nil
        }
        readPermission()
        if undecided, UIApplication.shared.applicationState == .active { await requestAuth() }
        guard authorized else { return "Allow Speech Recognition and Microphone for Wingman in Settings, then try again." }
        guard recognizer?.supportsOnDeviceRecognition == true, recognizer?.isAvailable == true else { return "This device can’t turn speech into words by itself right now, so I can’t take notes on it." }
        guard engine.isRunning || UIApplication.shared.applicationState == .active else { return "Open Wingman first: iOS lets an app start the microphone only from there." }
        noting = true
        soundAt = Date()
        stopSpeaking()
        if engine.isRunning, mode != .off { if mode == .wake { beginTask() } } else { startListening(mixWithOthers: !useAirPods) }
        guard engine.isRunning else {
            noting = false
            return problem.isEmpty ? "The microphone didn’t start. Try again." : problem
        }
        return nil
    }

    /// Starts the microphone, or leaves it alone if it is already running.
    private func openMic(mix: Bool) throws {
        try configureSession(mix: mix)
        if !(tapInstalled && engine.isRunning) {
            closeMic()
            // A fresh engine reads the format of the microphone in use now. An old one can crash on a changed one.
            engine = AVAudioEngine()
            // Suppress speaker echo for a call. Headsets already separate playback and input.
            if live && !headphones {
                try? engine.inputNode.setVoiceProcessingEnabled(true)
            }
            let fmt = engine.inputNode.outputFormat(forBus: 0)
            guard fmt.channelCount > 0, fmt.sampleRate > 0 else { throw URLError(.cannotDecodeRawData) }
            engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: fmt) { [weak self] buf, _ in
                self?.request?.append(buf)
                let loud = Voice.loudness(buf)
                Task { @MainActor in self?.heard(loud) }
            }
            tapInstalled = true
            engine.prepare()
            try engine.start()
        }
        wantsMic = true
        lastBuffer = Date()
        showTalkState()
    }

    private func closeMic() {
        if tapInstalled { engine.inputNode.removeTap(onBus: 0); tapInstalled = false }
        engine.stop()
    }

    private func heard(_ loud: Float) {
        lastBuffer = Date()
        if loud > 0.0004 { soundAt = lastBuffer }
        ending.hear(loud)
        guard mode == .command, finishing == nil else { return }
        level = level * 0.5 + loud * 0.5
        if ending.finished(extraPause: pause) { finishCommand() }
    }

    /// After a command with no wake phrase to wait for: the microphone goes off, unless the bubble needs it to
    /// hear you from another app and you chose always listening.
    private func rest() {
        if alwaysOn && bubbleShown && authorized && engine.isRunning { hush(); mode = .off } else { stopListening() }
    }

    func stopListening() {
        heldAnswer = nil
        choice = nil
        recognitionID += 1
        wantsMic = false
        endpoint?.cancel(); restart?.cancel()
        finishing?.cancel(); finishing = nil
        task?.cancel(); request?.endAudio(); request = nil
        closeMic()
        mode = .off
        level = 0
        onListening?(false)
        showTalkState()
        // An answer may be playing: closing the session now would cut it off.
        if !speaking { closeSession() }
    }

    /// Gives the sound back to other apps, or falls back to the silent sound while Wingman has to stay awake.
    private func closeSession() {
        guard !engine.isRunning else { return }
        guard wantsAwake, !paused else { letGo(); return }
        // Other apps get their full volume back only when the session closes. Do that in front, where it can be reopened.
        let s = AVAudioSession.sharedInstance()
        if UIApplication.shared.applicationState == .active { letGo() }
        // Behind another app it stays open, but must not keep your music turned down after an answer.
        else if s.categoryOptions.contains(.duckOthers) { try? s.setCategory(.playback, mode: .default, options: [.mixWithOthers]) }
        stayAwake()
    }

    private func letGo() {
        silence.stop()
        // Told that Wingman is done, the other app would start again what you just asked to pause.
        try? AVAudioSession.sharedInstance().setActive(false, options: hushed ? [] : .notifyOthersOnDeactivation)
    }

    // MARK: What other apps play

    /// You asked for quiet: the other app stays paused until you say that it may go on.
    private var hushed = false
    /// iOS pauses what another app plays when Wingman takes the sound for itself instead of mixing, and lets it go on when Wingman
    /// gives the sound back and says so. "done", "still" playing, or "nothing" to do.
    func others(play: Bool) async -> String {
        let s = AVAudioSession.sharedInstance()
        let mic = engine.isRunning
        if play {
            guard hushed else { return "nothing" }
            hushed = false
            silence.stop()
            if mic { engine.pause() }
            try? s.setActive(false, options: .notifyOthersOnDeactivation)
            if mic {
                try? s.setActive(true)
                try? engine.start()
            }
            stayAwake()
            return "done"
        }
        guard s.isOtherAudioPlaying else { return "nothing" }
        let was = (category: s.category, mode: s.mode, options: s.categoryOptions)
        let alone: AVAudioSession.CategoryOptions = mic ? was.options.subtracting([.mixWithOthers, .duckOthers]) : []
        do {
            try s.setCategory(mic ? .playAndRecord : .playback, mode: .default, options: alone)
            try s.setActive(true)
        } catch {
            try? s.setCategory(was.category, mode: was.mode, options: was.options)
            stayAwake()
            return "still"
        }
        hushed = true
        try? await Task.sleep(for: .milliseconds(500))
        if s.isOtherAudioPlaying { hushed = false }
        if mic || speaking { try? s.setCategory(was.category, mode: was.mode, options: was.options) } else { closeSession() }
        return hushed ? "done" : "still"
    }

    // MARK: Staying awake

    /// Hold Wingman awake while something needs it: a running job, the bubble. Each file that calls this has its own
    /// say, so one letting go never cancels another. It must start while Wingman is in front.
    func keepAlive(_ on: Bool, for who: String = #fileID) {
        guard on != reasons.contains(who) else { return }
        if on { reasons.insert(who) } else { reasons.remove(who); lingerUntil = Date().addingTimeInterval(10) } // time to read the answer out
        stayAwake()
    }

    private var wantsAwake: Bool {
        !Fixture.on && (!reasons.isEmpty || bubbleShown || mode == .command || Date() < lingerUntil
            || (SharedConfig.configured && alwaysOn && authorized))
    }

    private func stayAwake() {
        if wantsAwake { startSilence() }
        guard sentry == nil, wantsAwake || wantsMic else { return }
        sentry = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                guard let self else { return }
                if !self.checkSound() { self.sentry = nil; return }
            }
        }
    }

    private func startSilence() {
        guard !paused, !silence.running else { return }
        if !engine.isRunning && !speaking {
            let s = AVAudioSession.sharedInstance()
            try? s.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try? s.setActive(true)
        }
        do { try silence.start(); silenceError = "" } catch { silenceError = error.localizedDescription } // the check below tries again
    }

    /// Every few seconds: is the microphone still giving sound, and is the silent sound still playing?
    /// False when nothing is left to look after.
    private func checkSound() -> Bool {
        if !wantsAwake && silence.running && !speaking {
            if engine.isRunning { silence.stop() } else { letGo() }
        }
        guard wantsMic || wantsAwake else { return false }
        if !paused {
            if wantsMic && (!engine.isRunning || Date().timeIntervalSince(lastBuffer) > 4) { mend(mic: true) }
            else if wantsAwake { startSilence() }
        }
        showTalkState()
        return true
    }

    private func showTalkState() {
        let can = authorized && engine.isRunning && !paused
        if canTalkFromBackground != can { canTalkFromBackground = can }
    }

    /// One change of headphones often sends several notices, so wait a moment and repair once.
    private func mend(mic: Bool, after delay: Double = 0.3, again: Bool = true) {
        if mic { freshMic = true }
        guard repair == nil else { return }
        repair = Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard let self, !Task.isCancelled else { return }
            self.repair = nil
            self.repairSound(again: again)
        }
    }

    private func repairSound(again: Bool) {
        guard !paused else { return }
        let fresh = freshMic
        freshMic = false
        if wantsMic && (fresh || !engine.isRunning) {
            repairs = repairs.filter { Date().timeIntervalSince($0) < 60 } + [Date()]
            do {
                guard repairs.count <= 6 else { throw URLError(.cannotDecodeRawData) }
                closeMic()
                try openMic(mix: !useAirPods)
                listenAgain()
            } catch {
                if again && repairs.count <= 6 { mend(mic: true, after: 1, again: false) }
                else {
                    stopListening()
                    problem = Voice.micLost
                }
            }
        } else if speaking && !headphones && engine.isRunning { listenOver(line?.text ?? "") } // headphones came off mid-answer
        if wantsAwake { startSilence() }
        showTalkState()
    }

    /// The microphone was replaced: carry on with what it was doing.
    private func listenAgain() {
        switch mode {
        case .wake: beginTask()
        case .command: if finishing == nil { beginTask(after: raw) }
        case .off: break
        }
    }

    private func observe() {
        let center = NotificationCenter.default
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] note in
            guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt else { return }
            let began = raw == AVAudioSession.InterruptionType.began.rawValue
            Task { @MainActor in if began { self?.interrupted() } else { self?.interruptionEnded() } }
        }
        center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { [weak self] note in
            guard let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
                  let reason = AVAudioSession.RouteChangeReason(rawValue: raw) else { return }
            switch reason {
            case .newDeviceAvailable, .oldDeviceUnavailable, .noSuitableRouteForCategory: Task { @MainActor in self?.mend(mic: false) }
            default: break
            }
        }
        // The engine that changed has stopped itself. One that is still running is left alone.
        center.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: nil) { [weak self] _ in
            Task { @MainActor in self?.mend(mic: false) }
        }
        center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: nil) { [weak self] _ in
            Task { @MainActor in self?.soundWasReset() }
        }
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
            Task { @MainActor in self?.cameToFront() }
        }
    }

    private func interrupted() {
        guard !paused else { return }
        if finishing != nil { deliver() } // you had already finished talking
        paused = true
        stopSpeaking()
        silence.stop()
        stopListening()
        guard wantsAwake else { return }
        // iOS does not always say when it is over, and without sound Wingman is suspended within seconds.
        let hold = BackgroundHold("Keep Wingman connected")
        comeback?.cancel()
        comeback = Task { [weak self] in
            defer { hold.end() }
            for _ in 0..<25 {
                do { try await Task.sleep(for: .seconds(1)) } catch { return }
                guard let self, self.paused else { return }
                if self.silenceBack() { return }
            }
        }
    }

    /// Only the silent sound. The microphone stays off: Siri or a call may still be using it.
    private func silenceBack() -> Bool {
        guard wantsAwake, !engine.isRunning, !speaking else { return false }
        let s = AVAudioSession.sharedInstance()
        do {
            try s.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try s.setActive(true)
            silence.stop()
            try silence.start()
            silenceError = ""
        } catch {
            silenceError = error.localizedDescription
            return false
        }
        paused = false
        stayAwake()
        showTalkState()
        return true
    }

    private func interruptionEnded() {
        comeback?.cancel()
        paused = false
        resumeListening() // iOS may refuse this behind another app
        if !engine.isRunning, UIApplication.shared.applicationState != .active {
            _ = silenceBack() // if not, the check every few seconds tries again
            if alwaysOn, authorized { problem = Voice.micLost }
        }
        stayAwake()
        showTalkState()
    }

    /// iOS restarted its sound system: everything made before is dead.
    private func soundWasReset() {
        stopSpeaking()
        silence.stop()
        synth = AVSpeechSynthesizer()
        synth.delegate = self
        mend(mic: true)
    }

    private func cameToFront() {
        guard !Fixture.on else { return }
        readPermission()
        if problem == Voice.openToTalk { problem = "" }
        if bubbleWatch == nil {
            bubbleWatch = Bubble.shared.$active.sink { [weak self] shown in Task { @MainActor in self?.bubbleChanged(shown) } }
        }
        comeback?.cancel()
        paused = false // iOS does not always say when an interruption is over
        if wantsMic { if !engine.isRunning || Date().timeIntervalSince(lastBuffer) > 4 { mend(mic: true) } }
        else { resumeListening() }
        stayAwake()
        showTalkState()
        if Date().timeIntervalSince(talkAsked) < 5, mode != .command { talk() }
        talkAsked = .distantPast
    }

    private func resumeListening() {
        guard alwaysOn, authorized, SharedConfig.begun, mode == .off, !engine.isRunning else { return }
        guard !Alone.on || UIApplication.shared.applicationState == .active else { return } // it listens only where it can answer
        startListening(mixWithOthers: !useAirPods)
    }

    private func bubbleChanged(_ shown: Bool) {
        bubbleShown = shown
        if !shown && mode == .off && engine.isRunning { stopListening() }
        stayAwake()
    }

    func applySettings() {
        stopListening()
        if !useAirPods {
            let center = MPRemoteCommandCenter.shared()
            center.togglePlayPauseCommand.removeTarget(nil)
            center.nextTrackCommand.removeTarget(nil)
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        }
        if alwaysOn && SharedConfig.begun {
            if undecided { // nobody asked for the microphone yet: on this device alone that happens the first time you want it
                Task {
                    await requestAuth()
                    if authorized, alwaysOn, mode == .off { startListening(mixWithOthers: !useAirPods) }
                }
            } else { startListening(mixWithOthers: !useAirPods) }
        }
        stayAwake()
    }

    func cancelCommand() {
        guard mode == .command else { return }
        if speaking { stopSpeaking() }
        raw = ""
        transcript = ""
        deliver()
    }

    // A setup reply must never become a command, including speculative partials.
    private var choice: ((String) -> Void)?
    var choosing: Bool { choice != nil }

    func answerChoice(_ reply: @escaping (String) -> Void) async {
        guard !live, !mutedCall else { return }
        readPermission()
        if undecided { await requestAuth() }
        guard !Task.isCancelled, mode != .command, !noting,
              UIApplication.shared.applicationState == .active else { return }
        guard authorized else { problem = "Allow speech and microphone access in Settings, or tap a choice."; return }
        guard recognizer?.supportsOnDeviceRecognition == true else {
            problem = "Local speech recognition isn’t available here. Tap a choice or type instead."
            return
        }
        carryOnUntil = .distantPast
        choice = reply
        beginTalk()
        if mode != .command { choice = nil }
    }

    func cancelChoice() {
        guard choosing else { return }
        cancelCommand()
        choice = nil
    }

    func talk() {
        guard !talkMode, !mutedCall else { return }
        if mode == .command { finishCommand(); return }
        readPermission()
        // Your contacts are asked for once, the first time you talk, so names are right from the start. On this device alone you find that in Settings.
        let names = !Alone.on && Vocabulary.shared.unasked && UIApplication.shared.applicationState == .active
        if undecided || (authorized && names) {
            Task {
                if undecided { await requestAuth() }
                if authorized, names { await Vocabulary.shared.askForContacts() }
                // iOS has just asked you. Never start the microphone if you left in the meantime.
                if mode != .command, UIApplication.shared.applicationState != .background { beginTalk() }
            }
            return
        }
        beginTalk()
    }

    /// You woke it by voice: ask about contacts once, but only when Wingman is in front with nothing to do.
    private func askForNames() {
        guard !Alone.on, Vocabulary.shared.unasked else { return }
        Task {
            for _ in 0..<60 {
                do { try await Task.sleep(for: .seconds(1)) } catch { return }
                guard mode != .command, !speaking, Brain.shared.state != "working", Brain.shared.pressing.isEmpty,
                      UIApplication.shared.applicationState == .active else { continue }
                await Vocabulary.shared.askForContacts()
                return
            }
        }
    }

    private func beginTalk() {
        guard !talkMode || choosing else { return }
        stopSpeaking()
        if authorized, !engine.isRunning, UIApplication.shared.applicationState != .active {
            // The microphone can only start in front. Wait a few seconds for Wingman to get there, then forget it.
            talkAsked = Date()
            problem = Voice.openToTalk
            return
        }
        talkAsked = .distantPast
        guard hearsHere else { problem = "This \(UIDevice.word) can’t turn speech into words by itself yet, and nothing you say leaves it. You can type."; return }
        if !engine.isRunning { startListening(mixWithOthers: !useAirPods, manual: true) }
        guard engine.isRunning else { return }
        mode = .command; raw = ""; transcript = ""; guesses = []; problem = ""
        commandAt = Date(); commandVia = "tap"
        ending.begin()
        onListening?(true)
        beginTask()
        scheduleEndpoint(delay: 7000)
        stayAwake()
    }

    /// What must not leave this device is not sent to Apple either to be turned into words.
    private var hearsHere: Bool { !LocalAnswer.on || recognizer?.supportsOnDeviceRecognition == true }

    /// `after` is what you had already said when the microphone had to be replaced.
    private func beginTask(after: String = "") {
        if noting { onRoomRoll?() }
        recognitionID += 1
        ownWords = speaking && !headphones ? line?.text ?? "" : ""
        spoken = SpokenCommand(after: after)
        let current = recognitionID
        task?.cancel(); request?.endAudio()
        guard let recognizer, recognizer.isAvailable else {
            problem = "Speech recognition unavailable. Tap to retry."
            stopListening()
            return
        }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        req.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition || LocalAnswer.on
        req.taskHint = .dictation
        // Contact names and agent names are local hints only.
        if req.requiresOnDeviceRecognition {
            let names = HomeFeed.shared.agents.map(\.name)
            req.contextualStrings = Hints.withTeam(names, vocabulary: Vocabulary.shared.hints())
        }
        req.addsPunctuation = SharedConfig.flowMode || noting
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
            // While it writes along, every new start could cost a word, so there are few.
            let long = self?.noting == true
            try? await Task.sleep(for: .seconds(long ? 170 : 50))
            // Never in the middle of a word: it could be "Hey Wingman".
            for _ in 0..<(long ? 240 : 40) {
                guard let self, !Task.isCancelled, self.mode == .wake else { return }
                if self.ending.quiet() { break }
                try? await Task.sleep(for: .milliseconds(250))
            }
            guard let self, !Task.isCancelled, self.mode == .wake else { return }
            self.beginTask()
        }
    }

    func submitRoot(_ text: String, original: String, changed: Bool, others: [String], brain: Brain) {
        let book = DraftBook.shared
        if !brain.submitEditor(text, original: original, codex: SharedConfig.useChatGPT, jpeg: nil,
                               spoken: true, heard: changed ? original : nil, others: others),
           book === DraftBook.shared {
            unsent = Unsent(owner: book, place: .wingman, text: original)
        }
    }

    func takeUnsent(_ item: Unsent) -> Bool {
        guard item.id == unsent?.id, item.owner === DraftBook.shared else { return false }
        unsent = nil
        problem = ""
        return true
    }

    private func keepUnsent(_ text: String) {
        guard let recording, recording.owner === DraftBook.shared,
              recording.call == LiveCall.shared.started, recording.agent == LiveCall.shared.agent else { return }
        let place: Place
        if live { place = LiveCall.shared.agent.map { .agent($0) } ?? .wingman }
        else if let target = Stage.shared.hearing {
            let prefix = Stage.ear("")
            place = target.hasPrefix(prefix) ? .group(String(target.dropFirst(prefix.count))) : .agent(target)
        } else { place = Stage.shared.before == NewAgent.mark ? .new : .wingman }
        unsent = Unsent(owner: recording.owner, place: place, text: text)
    }

    func onResult(_ result: SFSpeechRecognitionResult?, _ error: Error?) {
        if error != nil {
            if mode == .command {
                // A recognition error can cut a sentence off before “don't send it”.
                // Never treat a partial command as an instruction after an error.
                if !raw.isEmpty && !noting && !choosing && !talkMode && !SharedConfig.flowMode && Stage.shared.before.isEmpty {
                    keepUnsent(raw)
                }
                problem = "Speech stopped. Nothing was sent."
                cancelCommand()
            } else if mode == .wake {
                let delay = min(2, 0.15 * pow(2, Double(min(misses, 5))))
                misses += 1
                restart?.cancel()
                restart = Task {
                    do { try await Task.sleep(for: .seconds(delay)) } catch { return }
                    if mode == .wake { beginTask() }
                }
            }
            return
        }
        guard let result else { return }
        misses = 0
        hear(result.bestTranscription.formattedString, ended: result.speechRecognitionMetadata != nil, final: result.isFinal,
             others: result.transcriptions.dropFirst().map(\.formattedString))
    }

    /// The words so far of the running task. `ended` when the recognizer closed a stretch of speech.
    func hear(_ text: String, ended: Bool = false, final: Bool = false, others: [String] = []) {
        guard mode != .off else { return }
        // A call may only collect a conversational turn. Ignore wake phrases between turns.
        guard !talkMode || choosing else { if final { beginTask() }; return }
        spoken.take(text, ended: ended || final)
        if live, speaking, player == nil, lastUtterance == nil, !text.isEmpty, !ownWords.lowercased().contains(text.lowercased()) {
            // The remote voice is still loading. There is no audio to confuse with the caller.
            stopSpeaking()
        }
        if speaking, !headphones {
            if live, VisualPrivacy.command(text) == true { VisualPrivacy.shared.set(true); return }
            if live, LiveCall.endsCall(text), !LiveCall.endsCall(ownWords) { LiveCall.shared.end(); return }
            // Over the speaker it hears itself too, so only "stop" and "Hey Wingman" cut in.
            switch Interruption.heard(text, over: ownWords) {
            case .none: if final { beginTask() }; return
            case .hush: Haptics.tick(); stopSpeaking(); return
            case .wake: ownWords = ""; stopSpeaking() // the words after the phrase are in this same stretch of listening
            }
        } else if speaking, noting ? WakeWords.after(text) != nil : text.split(separator: " ").count >= 2 { stopSpeaking() } // in a room others talk too
        switch mode {
        case .wake:
            guard let after = spoken.woken() else {
                heardAt = Date()
                if noting { onRoom?(spoken.text, ended || final) } // others talk here: only the wake phrase makes words a command
                else if Self.canTakeTurn(live: live, followUp: staysOpen && Date() < carryOnUntil, text: spoken.text) {
                    carryOnUntil = .distantPast
                    restart?.cancel()
                    mode = .command
                    commandAt = Date(); commandVia = live ? "live" : "carry-on"
                    show(spoken.text, others)
                    ending.begin(spoken.text)
                    onListening?(true)
                    scheduleEndpoint(delay: 1600)
                    onPartial?(spoken.text)
                    if final { finishSegment() }
                    return
                }
                if final { beginTask() }
                return
            }
            // The same task carries on, so words spoken right after the phrase are not lost.
            lastWakeMs = Date().timeIntervalSince(heardAt) * 1000
            restart?.cancel()
            mode = .command
            commandAt = Date(); commandVia = "wake"
            show(after, others)
            ending.begin(after)
            onListening?(true)
            if UIApplication.shared.applicationState == .active { Haptics.tick() } else if !noting { Chime.play() }
            scheduleEndpoint(delay: after.isEmpty ? 7000 : 1900)
            if !after.isEmpty { onPartial?(after) }
        case .command:
            let t = spoken.text
            if noting, raw.isEmpty, !t.isEmpty { commandAt = Date() } // you may think first
            // In a room others go on talking. What you ask ends at the first pause or after a few seconds; the rest is theirs.
            if noting, finishing == nil, !t.isEmpty, ended || Date().timeIntervalSince(commandAt) > Voice.roomPatience {
                show(t, others)
                finishCommand()
                break
            }
            if finishing == nil, ending.heard(t) {
                show(t, others)
                if !t.isEmpty { onPartial?(t) }
                scheduleEndpoint(delay: t.isEmpty ? 7000 : 1900)
            } else if !t.isEmpty { show(t, others) }
        case .off: break
        }
        guard final else { return }
        // Only the greeting so far: keep listening for the rest.
        if raw.isEmpty { beginTask() } else { finishSegment() }
    }

    // A recognizer final can be just the first clause. Carry it across the restart
    // until the owner has actually paused or explicitly tapped Send.
    private func finishSegment() {
        guard finishing == nil, !noting, !choosing, !talkMode,
              Endpointer.keepListening(raw, extraPause: pause), !ending.finished(extraPause: pause) else {
            deliver()
            return
        }
        beginTask(after: raw)
        scheduleEndpoint(delay: 1900)
    }

    private func show(_ text: String, _ others: [String]) {
        raw = text
        guesses = others.map(spoken.plain)
        let right = Vocabulary.shared.fix(text, others: []).text
        if transcript != right { transcript = right }
    }

    private func scheduleEndpoint(delay: Int = 1200) {
        endpoint?.cancel()
        let timeout = delay + (raw.isEmpty || Endpointer.patience(raw) <= 0.5 ? 0 : Int(pause * 1000))
        endpoint = Task { [weak self] in
            do { try await Task.sleep(for: .milliseconds(timeout)) } catch { return }
            guard let self, !Task.isCancelled, self.mode == .command else { return }
            // A long word or delayed partial must not make the fixed timer win over the microphone.
            if !self.ending.quiet(), !self.ending.finished(extraPause: self.pause), Date().timeIntervalSince(self.commandAt) < 90 {
                self.scheduleEndpoint(delay: 450)
                return
            }
            if !self.ending.quiet(), Date().timeIntervalSince(self.commandAt) >= 90 {
                self.onResult(nil, URLError(.timedOut))
            } else { self.finishCommand() }
        }
    }

    nonisolated static func loudness(_ buffer: AVAudioPCMBuffer) -> Float {
        guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        let count = Int(buffer.frameLength)
        var sum: Float = 0
        for i in 0..<count { sum += samples[i] * samples[i] }
        return min(1, (sum / Float(count)).squareRoot() * 14)
    }

    /// You stopped talking. The recognizer's last word is often better for names, so give it a moment,
    /// but not when it has already settled.
    private func finishCommand() {
        guard mode == .command, finishing == nil else { return }
        guard !raw.isEmpty, request != nil, !spoken.settled else { deliver(); return }
        endpoint?.cancel()
        level = 0
        request?.endAudio(); request = nil
        let generation = recognitionID
        finishing = Task { [weak self] in
            do { try await Task.sleep(for: Voice.lastWord) } catch { return }
            guard !Task.isCancelled, self?.recognitionID == generation else { return }
            self?.deliver()
        }
    }

    /// Hands the command over, once: whatever comes first ends the wait for the others.
    private func deliver() {
        guard mode == .command else { return }
        finishing?.cancel(); finishing = nil
        endpoint?.cancel()
        level = 0
        let t = raw.trimmingCharacters(in: .whitespacesAndNewlines), others = guesses
        let reply = choice
        choice = nil
        raw = ""; guesses = []; spoken = SpokenCommand()
        carryOnUntil = Self.followUpDeadline(setup: reply != nil, heard: t, at: Date())
        if reply == nil && !t.isEmpty {
            lastHeard = ["via": commandVia, "ms": Int(Date().timeIntervalSince(commandAt) * 1000), "waited": Int(ending.sinceVoice * 1000),
                         "patience": Int(Endpointer.patience(t) * 1000), "words": t.split(separator: " ").count, "guesses": others.count,
                         "floor": Int(ending.floor * 1000), "headphones": headphones]
        }
        let pending = heldAnswer
        heldAnswer = nil
        lingerUntil = Date().addingTimeInterval(10) // until the job it starts takes over
        mode = .wake
        onListening?(false)
        if alwaysOn && recognizer?.supportsOnDeviceRecognition == true { beginTask() }
        else { rest() }
        defer { if mode != .command { self.recording = nil } }
        guard let recording, recording.owner === DraftBook.shared else {
            problem = "Account changed. Nothing was sent."
            return
        }
        if !recordingIsCurrent {
            // Only immediate safety controls may outlive the choice of model.
            let phrase = t.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
            if reply == nil && !talkMode && !noting {
                if VisualPrivacy.command(WakeWords.strip(t)) == true { VisualPrivacy.shared.set(true); return }
                if phrase == "stop everything" { Brain.shared.kill(); return }
                if let started = recording.call, started == LiveCall.shared.started {
                    if LiveCall.endsCall(phrase) { LiveCall.shared.end(); return }
                    if ["mute", "mute my mic", "mute microphone"].contains(phrase) { LiveCall.shared.mute(); return }
                }
                if !t.isEmpty && !recording.dictate { keepUnsent(t) }
            }
            problem = "Voice destination changed. Nothing was sent."
            return
        }
        if t.isEmpty, let pending, !talkMode, reply == nil {
            say(pending.text, kept: pending.kept)
            return
        }
        if !noting, !SharedConfig.flowMode, let held = MiniRules.shared.withdrawn(t) {
            problem = held
            keepUnsent(t)
            return
        }
        if let reply {
            if !t.isEmpty { reply(t) }
            return
        }
        if !talkMode, !t.isEmpty, !noting, !SharedConfig.flowMode, Stage.shared.before.isEmpty,
           let reason = MiniRules.shared.holdCommand(t) {
            problem = reason
            if reason.hasSuffix("?") { keepUnsent(t) }
            say(reason, kept: LocalAnswer.on || Alone.on)
            return
        }
        if !talkMode && !t.isEmpty { onCommand?(t, others); if !live { askForNames() } }
    }

    /// An answer or a question is on its way: once it has been read out, listen a little while without "Hey Wingman".
    func invite(_ seconds: Double = 6) {
        guard staysOpen, !talkMode, !noting else { return }
        invited = seconds
        if !speaking, lines.isEmpty { openFloor() }
    }

    private func openFloor() {
        let seconds = invited
        invited = 0
        guard staysOpen, seconds > 0, authorized, engine.isRunning, !paused, mode != .command else { return }
        mode = .command
        raw = ""; transcript = ""; guesses = []
        commandAt = Date(); commandVia = "follow-up"
        ending.begin()
        onListening?(true)
        beginTask()
        scheduleEndpoint(delay: Int(seconds * 1000))
    }

    // MARK: Speaking

    /// Reads this out after anything already being said.
    func say(_ text: String, kept: Bool = false) {
        guard !text.isEmpty else { return }
        if noting, !inYourEar { return } // a class hears it too, and so would the notes
        if mode == .command {
            heldAnswer = (text, kept || LocalAnswer.on || Alone.on)
            return
        }
        let new = SpeechText.chunks(text, limit: ServerVoice.longest).map { Line($0, kept: kept) }
        guard !new.isEmpty else { return }
        lines += new
        if line == nil { nextLine() } else { fetchAhead() }
    }

    /// A fixed sample is safe to preview even with private answers turned on.
    func preview() {
        stopSpeaking()
        let sample = Line("Hi, I’m Wingman. What do you need?")
        sample.sample = true
        lines = [sample]
        nextLine()
    }

    /// No private answer is sent to a voice server.
    private var serverVoice: Bool { !Alone.on && ServerVoice.chosen && !LocalAnswer.on && SharedConfig.configured }

    private func nextLine() {
        if noting, !inYourEar { lines = [] } // the headphones came off
        guard !lines.isEmpty else { endSpeaking(); return }
        let now = lines.removeFirst()
        let device = ServerVoice.usesDevice(alone: Alone.on, selection: UserDefaults.standard.string(forKey: "speechVoice"))
        let route = ServerVoice.route(selected: !device, privateReply: now.kept || (LocalAnswer.on && !now.sample), connected: !Alone.on && SharedConfig.configured)
        if route == .text {
            speechProblem = now.kept || LocalAnswer.on ? "This reply stays private. Choose a device voice in Settings → Voice to hear it." : "Connect your server to hear the selected voice."
            endSpeaking()
            return
        }
        do { try openForSpeech() } catch {
            speechProblem = "Another app is using the sound, so the answer is only on screen."
            endSpeaking()
            return
        }
        speechProblem = AVAudioSession.sharedInstance().outputVolume < 0.02 ? "Your volume is all the way down. Turn it up to hear Wingman." : ""
        line = now
        if engine.isRunning && !headphones { listenOver(now.text) }
        retried = false
        speaking = true
        switch route {
        case .device:
            guard let voice = Speech.voice() else {
                speechProblem = "Your selected voice is missing. Choose an installed voice in Settings → Voice."
                endSpeaking()
                return
            }
            speak(now.text, voice: voice)
            return
        case .text: return
        case .server: break
        }
        ask(now)
        turn = Task { [weak self] in await self?.playFromServer(now) }
    }

    private func ask(_ next: Line) {
        guard next.fetch == nil else { return }
        let text = next.text
        next.fetch = Task { await ServerVoice.fetch(text) }
    }

    /// The next sentence is made while this one plays.
    private func fetchAhead() { if serverVoice, player != nil, let next = lines.first, !next.kept { ask(next) } }

    private func playFromServer(_ now: Line) async {
        guard let fetch = now.fetch else { return }
        // Counted from when it is needed: one that was started early has not kept you waiting yet.
        let limit = Task {
            do { try await Task.sleep(for: .seconds(ServerVoice.patience)) } catch { return }
            fetch.cancel()
        }
        let sound = await fetch.value
        limit.cancel()
        guard line === now, !Task.isCancelled else { return }
        if let sound, let p = try? AVAudioPlayer(data: sound) {
            p.delegate = self
            let stretch = ServerVoice.stretch
            if stretch != 1 { p.enableRate = true; p.rate = stretch }
            player = p
            if p.play() {
                fetchAhead()
                // Sound can stop without a word from iOS. Never wait on it for ever.
                watch?.cancel()
                watch = Task { [weak self] in
                    do { try await Task.sleep(for: .seconds(p.duration / Double(stretch) + 2)) } catch { return }
                    guard let self, self.player === p else { return }
                    self.lineEnded()
                }
                return
            }
            player = nil
        }
        speechProblem = "Couldn’t play " + VoiceNames.title(ServerVoice.voice) + ". Your reply is on screen. Check Settings → Voice."
        endSpeaking()
    }

    private func lineEnded() {
        watch?.cancel()
        player = nil
        lastUtterance = nil
        line = nil
        nextLine()
    }

    private func speak(_ text: String, voice: AVSpeechSynthesisVoice) {
        let u = AVSpeechUtterance(string: text)
        u.rate = 0.52 * Float(Speech.pace) / 100
        u.voice = voice
        lastUtterance = u
        started = false
        synth.speak(u)
        // iOS sometimes accepts a sentence and never says it. Try once more with a fresh voice, then say so.
        watch?.cancel()
        watch = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(4)) } catch { return }
            guard let self, self.lastUtterance === u, self.speaking else { return }
            if self.started {
                // It can also stop half way without a word. Never wait on it for ever.
                do { try await Task.sleep(for: .seconds(Double(text.count) / 5 + 8)) } catch { return }
                guard self.lastUtterance === u, self.speaking else { return }
                self.lastUtterance = nil
                self.synth.stopSpeaking(at: .immediate)
                self.lineEnded()
                return
            }
            self.synth.stopSpeaking(at: .immediate)
            self.synth = AVSpeechSynthesizer()
            self.synth.delegate = self
            if self.retried {
                self.speechProblem = "The voice didn’t start. Pick another one in Settings, Voice."
                self.endSpeaking()
            } else { self.retried = true; self.speak(text, voice: voice) }
        }
    }

    /// Playback that ignores Silent Mode, whether the question was typed or spoken.
    private func openForSpeech() throws {
        let s = AVAudioSession.sharedInstance()
        if engine.isRunning { return } // already open for the microphone, and it plays out loud too
        try s.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try s.setActive(true)
    }

    /// Only you hear it. A speaker on the table is Bluetooth too, so while it writes along the name has to say what it is.
    private var inYourEar: Bool {
        AVAudioSession.sharedInstance().currentRoute.outputs.contains { o in
            o.portType == .headphones || ([.bluetoothA2DP, .bluetoothHFP, .bluetoothLE].contains(o.portType) && o.portName.range(of: "pods|buds|beats|phones|headset|earbud|hearing", options: [.regularExpression, .caseInsensitive]) != nil)
        }
    }
    private var headphones: Bool {
        AVAudioSession.sharedInstance().currentRoute.outputs.contains { [.headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE].contains($0.portType) }
    }

    /// What Wingman has said since this stretch of listening began. Over the speaker it hears that as well.
    private var ownWords = ""
    /// Goes on listening while it talks over the speaker, for "stop" and "Hey Wingman".
    private func listenOver(_ text: String) {
        guard mode == .wake, recognizer?.supportsOnDeviceRecognition == true else { hush(); return }
        if request == nil || ownWords.isEmpty { beginTask() }
        ownWords += " " + text
    }

    /// Stop recognizing without stopping the microphone: iOS won't let an app restart it from the background.
    private func hush() {
        recognitionID += 1
        restart?.cancel()
        task?.cancel(); request?.endAudio(); request = nil
    }

    /// Stops what is being said and drops everything waiting to be said.
    func stopSpeaking() {
        heldAnswer = nil
        invited = 0
        hushes += 1
        guard speaking else { return }
        lastUtterance = nil
        synth.stopSpeaking(at: .immediate)
        endSpeaking()
    }

    private func endSpeaking() {
        watch?.cancel()
        turn?.cancel()
        line?.fetch?.cancel()
        for waiting in lines { waiting.fetch?.cancel() }
        lines = []
        line = nil
        player?.stop()
        player = nil
        speaking = false
        lastUtterance = nil
        // With headphones the task never stopped, and may already hold the start of what you are saying.
        // Over the speaker it holds Wingman's own words, so that one starts anew.
        if engine.isRunning { if mode == .wake, request == nil || !ownWords.isEmpty { beginTask() } } else { closeSession() }
        openFloor()
    }

    nonisolated func audioPlayerDidFinishPlaying(_ p: AVAudioPlayer, successfully ok: Bool) {
        let ended = ObjectIdentifier(p)
        Task { @MainActor in if let now = self.player, ObjectIdentifier(now) == ended { self.lineEnded() } }
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didStart u: AVSpeechUtterance) {
        Task { @MainActor in if self.lastUtterance === u { self.started = true } }
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        Task { @MainActor in if self.lastUtterance === u { self.lineEnded() } }
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) {
        Task { @MainActor in if self.lastUtterance === u { self.endSpeaking() } }
    }

    /// AirPods / headphone press → talk; double press → stop the job in hand.
    private func setupRemoteCommands() {
        let c = MPRemoteCommandCenter.shared()
        c.togglePlayPauseCommand.isEnabled = true
        c.togglePlayPauseCommand.removeTarget(nil)
        c.togglePlayPauseCommand.addTarget { [weak self] _ in Task { @MainActor in self?.talk() }; return .success }
        c.nextTrackCommand.isEnabled = true
        c.nextTrackCommand.removeTarget(nil)
        c.nextTrackCommand.addTarget { _ in Task { @MainActor in Brain.shared.stop() }; return .success }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [MPMediaItemPropertyTitle: "Wingman", MPMediaItemPropertyArtist: "Listening"]
    }
}

enum Haptics { @MainActor static func tick() { UIImpactFeedbackGenerator(style: .light).impactOccurred() } }

// Wingman for iPad: the dot. No app to open in daily use — it listens in the background, floats as a
// PiP bubble, shows on the Lock Screen, and answers Siri, Control Center, AirPods and the keyboard.
// The full app is only for setup, memory, rules and history.
import SwiftUI
import Combine
import WidgetKit

@main
struct WingmanApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @Environment(\.scenePhase) private var phase
    @StateObject private var brain = Brain.shared
    @StateObject private var voice = Voice.shared
    @StateObject private var relay = Relay.shared
    @StateObject private var bubble = Bubble.shared

    init() {
        Notify.shared.setup()
        MainActor.assumeIsolated { Wiring.hooks(); if Fixture.on { Fixture.seed() } }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(brain).environmentObject(voice).environmentObject(relay).environmentObject(bubble)
                .task { await Wiring.boot() }
                .onOpenURL { url in
                    if LinkRouter.shared.open(url) { return }
                    if let back = SignInReturn(url) { // the sign-in finished in Safari instead of our sheet
                        if case .failed(let why) = back { Services.shared.problem = why }
                        Task { await Services.shared.load() }
                        return
                    }
                    // Any page or app can open these, so they are only hints: nothing here starts a job or is taken as proof.
                    switch url.host {
                    case "talk": if voice.authorized { Wiring.askToTalk() }
                    case "stop": Wiring.quiet(); brain.cancelCurrent()
                    case "runner": Relay.shared.hurry()
                    default: break
                    }
                }
                .onChange(of: phase) { _, p in
                    if p == .active { Wiring.onActive() }
                    if p == .background { Wiring.onLeave() }
                }
        }
        .commands {
            CommandMenu("Wingman") {
                Button("Talk") { Voice.shared.talk() }.keyboardShortcut(.space, modifiers: [.command, .shift])
                Button("Flow mode on/off") { SharedConfig.flowMode.toggle() }.keyboardShortcut("f", modifiers: [.command, .shift])
                Button("Stop everything") { Brain.shared.kill() }.keyboardShortcut(".", modifiers: [.command, .shift])
                Button("Show bubble") { Bubble.shared.start() }.keyboardShortcut("b", modifiers: [.command, .shift])
            }
        }
        // A second window for another screen: drag it to an external monitor (Stage Manager) or keep it beside your work.
        WindowGroup("Wingman HUD", id: "hud") {
            HUDView().environmentObject(brain).environmentObject(voice).environmentObject(relay)
        }
    }
}

@MainActor
enum Wiring {
    static var booted = false
    private static var watches: Set<AnyCancellable> = []
    private static var talkWait: Task<Void, Never>?
    private static var shownState = ""

    /// What the shared intents may ask of the running app. Set before anything else, so a cold launch has them.
    static func hooks() {
        InApp.talk = { waitToTalk() }
        InApp.quiet = { quiet() }
        InApp.revive = { Relay.shared.revive(); Brain.shared.revive() }
        InApp.stopFailed = { Brain.shared.notice = $0 }
    }

    static func boot() async {
        guard !booted else { return }
        booted = true
        if Fixture.on { await Fixture.ready(); return }
        let brain = Brain.shared, voice = Voice.shared, bubble = Bubble.shared
        brain.onSpeak = { line, spoken in if Speech.When.current.allows(spoken: spoken) { voice.say(line) } }
        brain.onState = { _, _ in refresh() }
        voice.onListening = { _ in refresh() }
        voice.onPartial = { t in
            if !SharedConfig.flowMode && !SharedConfig.useChatGPT { brain.partial(t) }
            bubble.update(state: "listening", text: t, ackMs: nil)
        }
        voice.onCommand = { t in
            let phrase = t.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
            if phrase == "stop everything" { brain.kill() }
            else if SharedConfig.flowMode { brain.dictate(t) }
            else { brain.say(t, codex: SharedConfig.useChatGPT, spoken: true) }
        }
        // The bubble's button and words follow what Wingman is really doing. These fire just before the value
        // changes, so look one turn later.
        voice.$mode.map { _ in () }
            .merge(with: voice.$speaking.map { _ in () }, voice.$canTalkFromBackground.map { _ in () })
            .receive(on: DispatchQueue.main)
            .sink { Task { @MainActor in refresh() } }
            .store(in: &watches)
        bubble.onTalk = { if voice.authorized, voice.mode != .command { voice.talk() } }
        bubble.onStop = {
            if voice.mode == .command { voice.cancelCommand() }
            else if voice.speaking { voice.stopSpeaking() }
            else { brain.cancelCurrent() }
        }
        guard SharedConfig.configured else { waitToTalk(); return }
        start()
        onActive()
    }

    static func start() {
        Brain.shared.connect()
        Relay.shared.start()
        Bubble.shared.setup()
        // Asked only once Wingman is connected, so the first thing you see is the welcome screen.
        Task {
            await Voice.shared.requestAuth()
            Notify.shared.ask()
            if UserDefaults.standard.object(forKey: "alwaysListen") as? Bool ?? true, Voice.shared.mode == .off {
                Voice.shared.startListening(mixWithOthers: !(UserDefaults.standard.bool(forKey: "airpodsControl")))
            }
        }
        refresh()
    }

    /// Ends listening and speech here. Jobs on the server are a separate request.
    static func quiet() {
        Voice.shared.cancelCommand()
        Voice.shared.stopSpeaking()
    }

    /// Puts the real state on the bubble, the Lock Screen and the widget.
    static func refresh() {
        guard booted, !Fixture.on, SharedConfig.configured else { return }
        let brain = Brain.shared, voice = Voice.shared, bubble = Bubble.shared
        let listening = voice.mode == .command
        let state = listening ? "listening" : brain.state
        let front = UIApplication.shared.applicationState == .active
        let hint = BubbleFace.hint(wake: voice.mode == .wake, canTalk: voice.canTalkFromBackground || (front && voice.authorized))
        bubble.speaking = voice.speaking
        bubble.hint = hint
        bubble.update(state: state, text: listening ? voice.transcript : brain.statusText, ackMs: nil)
        LiveStatus.update(state: state, text: listening ? "" : state == "idle" ? hint : brain.statusText, ackMs: nil)
        if state != shownState {
            shownState = state
            SharedConfig.lastState = state
            WidgetCenter.shared.reloadTimelines(ofKind: "WingmanHome")
        }
    }

    static func onActive() {
        if Fixture.on { return }
        waitToTalk()
        guard booted else { return } // boot() calls this again
        Relay.shared.revive(); Brain.shared.revive()
        if SharedConfig.configured { Bubble.shared.setup() }
        refresh()
        LiveStatus.cameToFront()
        Task { await Brain.shared.recover() }
        Task { await DeviceControl.shared.resume() }
    }

    static func onLeave() {
        refresh()
        Bubble.shared.leftFront()
    }

    // MARK: Asked to talk from outside

    static func askToTalk() {
        SharedConfig.defaults.set(Date().timeIntervalSince1970, forKey: "talkRequestedAt")
        waitToTalk()
    }

    /// A request to talk can arrive before the app is ready. Wait for it, then start listening once.
    private static func waitToTalk() {
        guard !Fixture.on, talkWait == nil, askedToTalk else { return }
        talkWait = Task {
            defer { talkWait = nil }
            for _ in 0..<40 {
                guard askedToTalk else { return }
                if booted && UIApplication.shared.applicationState == .active {
                    SharedConfig.defaults.set(0, forKey: "talkRequestedAt")
                    if SharedConfig.configured, Voice.shared.mode != .command { Voice.shared.talk() }
                    return
                }
                try? await Task.sleep(for: .milliseconds(200))
            }
        }
    }

    private static var askedToTalk: Bool {
        let at = SharedConfig.defaults.double(forKey: "talkRequestedAt")
        return at > 0 && abs(Date().timeIntervalSince1970 - at) < 30
    }
}

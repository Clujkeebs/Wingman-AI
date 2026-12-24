// Wingman for iPad: the dot. No app to open in daily use — it listens in the background, floats as a
// PiP bubble, shows on the Lock Screen, and answers Siri, Control Center, AirPods and the keyboard.
// The full app is only for setup, memory, rules and history.
import SwiftUI

@main
struct WingmanApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @Environment(\.scenePhase) private var phase
    @StateObject private var brain = Brain.shared
    @StateObject private var voice = Voice.shared
    @StateObject private var relay = Relay.shared
    @StateObject private var bubble = Bubble.shared

    init() { Notify.shared.setup() }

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
                    if url.host == "talk" { voice.talk() } else if url.host == "stop" { brain.kill() }
                }
                .onChange(of: phase) { _, p in if p == .active { Wiring.onActive() } }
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
    static func boot() async {
        guard !booted else { return }
        booted = true
        if Fixture.on { Fixture.seed(); return }
        let brain = Brain.shared, voice = Voice.shared, bubble = Bubble.shared
        brain.onSpeak = { line, spoken in if Speech.When.current.allows(spoken: spoken) { voice.say(line) } }
        brain.onState = { s, t in
            bubble.update(state: s, text: t, ackMs: brain.lastAckMs)
            LiveStatus.update(state: s, text: t, ackMs: brain.lastAckMs)
        }
        voice.onListening = { on in
            if !on { bubble.update(state: brain.state, text: brain.statusText, ackMs: brain.lastAckMs); LiveStatus.update(state: brain.state, text: brain.statusText, ackMs: nil) }
            if on { bubble.update(state: "listening", text: voice.transcript, ackMs: brain.lastAckMs); LiveStatus.update(state: "listening", text: "", ackMs: nil) }
        }
        voice.onPartial = { t in if !SharedConfig.flowMode && !SharedConfig.useChatGPT { brain.partial(t) }; bubble.update(state: "listening", text: t, ackMs: brain.lastAckMs) }
        voice.onCommand = { t in
            let phrase = t.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
            if phrase == "stop everything" { brain.kill() }
            else if SharedConfig.flowMode { brain.dictate(t) }
            else { brain.say(t, codex: SharedConfig.useChatGPT, spoken: true) }
        }
        bubble.onTalk = { voice.talk() }
        bubble.onStop = { brain.kill() }
        guard SharedConfig.configured else { return }
        start()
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
        LiveStatus.update(state: "idle", text: "Say \"Hey Wingman\"", ackMs: nil)
    }
    static func onActive() {
        if Fixture.on { return }
        let at = SharedConfig.defaults.double(forKey: "talkRequestedAt")
        if at > 0, Date().timeIntervalSince1970 - at < 10 { SharedConfig.defaults.set(0, forKey: "talkRequestedAt"); Voice.shared.talk() }
        Brain.shared.connect(); Relay.shared.start()
        Task { await Brain.shared.recover() }
        Task { await DeviceControl.shared.resume() }
    }
}

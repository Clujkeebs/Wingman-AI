// Wingman for iPad: the dot. No app to open in daily use — it listens in the background, floats as a
// PiP bubble, shows on the Lock Screen, and answers Siri, Control Center, AirPods and the keyboard.
// The full app is only for setup, memory, rules and history.
import SwiftUI
import Combine
import WidgetKit
import BackgroundTasks

@main
struct WingmanApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @Environment(\.scenePhase) private var phase
    @StateObject private var brain = Brain.shared
    @StateObject private var voice = Voice.shared
    @StateObject private var relay = Relay.shared
    @StateObject private var bubble = Bubble.shared
    @AppStorage("lightMode") private var light = "system"

    init() {
        Notify.shared.setup()
        MainActor.assumeIsolated { Display.titles(); Wiring.hooks(); if Fixture.on { Fixture.seed() } }
    }

    var body: some Scene {
        WindowGroup {
            RootView().modifier(Compact()).preferredColorScheme(light == "dim" ? .dark : light == "day" ? .light : nil)
                .environmentObject(brain).environmentObject(voice).environmentObject(relay).environmentObject(bubble)
                .task { await Wiring.boot() }
                .onOpenURL { url in
                    if LinkRouter.shared.open(url) { return }
                    if ShortcutRuns.shared.take(url) { return } // one of your shortcuts comes back
                    if MiniApps.shared.offer(url) { return } // a small app from somebody
                    if url.isFileURL { // "Open in Wingman" from the share sheet of any app: it waits for your words
                        let stage = Stage.shared
                        if Alone.on { stage.go(.wingman); brain.notice = "Working with files needs a Wingman server. You can connect one in Settings."; return }
                        if case .agent = stage.at {} else { stage.go(.wingman) }
                        Hand.shared.take(url, for: stage.at)
                        return
                    }
                    if let back = SignInReturn(url) { // the sign-in finished in Safari instead of our sheet
                        if case .failed(let why) = back { Services.shared.problem = why }
                        Task { await Services.shared.load() }
                        return
                    }
                    // Any page or app can open these, so they are only hints: nothing here starts a job or is taken as proof.
                    switch url.host {
                    case "open": Wiring.show(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? [])
                    case "talk": if voice.authorized { Wiring.askToTalk() }
                    case "stop": Wiring.quiet(); brain.stop()
                    default: break
                    }
                }
                .onChange(of: phase) { _, p in
                    Diary.note(p == .active ? "active" : p == .background ? "background" : "inactive")
                    if p == .active { Wiring.onActive() }
                    if p == .background { brain.pauseLocalWork(); Wiring.onLeave() }
                    if p != .inactive { relay.front(p == .active) }
                }
        }
        // iOS opens Wingman for a moment now and then while it is closed, so nothing waits until you open it.
        .backgroundTask(.appRefresh(Wiring.refreshName)) {
            await Wiring.lookAgain()
            await Notify.shared.catchUp()
        }
        .commands {
            CommandMenu("Wingman") {
                Group {
                    Button("Return to conversation") { Stage.shared.resumeChoice(HomeFeed.shared)?.id.open() }.keyboardShortcut("[")
                    Button("Quick actions") { Stage.shared.quickActions.toggle() }.keyboardShortcut("k")
                    Button("Write a message") { QuickChoice.compose.open() }.keyboardShortcut("l")
                    Button("Wingman") { QuickChoice.home.open() }.keyboardShortcut("1")
                    Button("Today") { QuickChoice.today.open() }.keyboardShortcut("2")
                    Button("Team board") { QuickChoice.board.open() }.keyboardShortcut("3")
                    Button("New agent") { QuickChoice.newAgent.open() }.keyboardShortcut("n")
                    Button("Settings") { QuickChoice.settings.open() }.keyboardShortcut(",")
                    Button("Share my screen") { QuickChoice.share.open() }.keyboardShortcut("s", modifiers: [.command, .shift])
                }
                Divider()
                Button("Talk") { Voice.shared.talk() }.keyboardShortcut(.space, modifiers: [.command, .shift])
                Button("Flow mode on/off") { SharedConfig.flowMode.toggle() }.keyboardShortcut("f", modifiers: [.command, .shift])
                Button("Stop everything") { Brain.shared.kill() }.keyboardShortcut(".", modifiers: [.command, .shift])
                Button("Start or end call") { QuickChoice.bubble.open() }.keyboardShortcut("b", modifiers: [.command, .shift])
            }
        }
        // A second window for another screen: drag it to an external monitor (Stage Manager) or keep it beside your work.
        WindowGroup("Wingman HUD", id: "hud") {
            HUDView().modifier(Compact()).environmentObject(brain).environmentObject(voice).environmentObject(relay)
        }
    }
}

@MainActor
enum Wiring {
    static var booted = false
    private static var watches: Set<AnyCancellable> = []
    private static var talkWait: Task<Void, Never>?
    private static var lastShown = ""

    /// What the shared intents may ask of the running app. Set before anything else, so a cold launch has them.
    static func hooks() {
        InApp.talk = { waitToTalk() }
        InApp.quiet = { quiet() }
        InApp.halt = { Brain.shared.stop() }
        InApp.revive = { Relay.shared.revive(); Brain.shared.revive() }
        InApp.stopFailed = { Brain.shared.notice = $0 }
        InApp.answered = { id in Brain.shared.confirms.removeAll { $0.id == id }; Notify.shared.closed(id); HomeFeed.shared.soon() }
    }

    /// A widget was tapped: it opens the page it is about. It can only show something.
    static func show(_ what: [URLQueryItem]) {
        let stage = Stage.shared
        for i in what {
            guard let v = i.value, v.count < 60 else { continue }
            switch (i.name, v) {
            case ("mini", _): stage.show(.mini(v))
            case ("agent", _): HomeFeed.shared.wanted = v
            case ("corner", "mail"): stage.show(.mail)
            case ("corner", "tact"): stage.show(.tact)
            case ("corner", "files"): stage.show(.files)
            case ("corner", "notes"): stage.show(.notes)
            case ("corner", "today"): stage.show(.today)
            default: break
            }
        }
    }

    /// "Open my card sales app", "show my replies", "open Scout": a place in here, asked for by voice. False: there is no such place.
    static func go(_ to: String) -> Bool {
        let stage = Stage.shared, parts = to.split(separator: ":", maxSplits: 1).map(String.init)
        guard to.count < 80, let first = parts.first else { return false }
        let rest = parts.count > 1 ? parts[1] : ""
        let corners: [String: Corner] = ["home": .day, "things": .things, "today": .today, "files": .files, "notes": .notes, "mail": .mail, "tact": .tact, "online": .online]
        if let corner = corners[first] { stage.show(corner); return true }
        switch first {
        case "settings":
            guard rest.isEmpty || Self.pages.contains(rest) else { return false }
            stage.settings(rest.isEmpty ? nil : rest)
        case "agent":
            guard HomeFeed.shared.has(rest) else { return false }
            stage.go(.agent(rest))
        case "group":
            guard HomeFeed.shared.groups.contains(where: { $0.slug == rest }) else { return false }
            stage.go(.group(rest))
        case "mini":
            guard !rest.isEmpty else { return false }
            stage.show(.mini(rest))
        default: return false
        }
        return true
    }
    private static let pages: Set<String> = ["connections", "vault", "ais", "voice", "alone", "use", "screen", "memory", "activity"]

    static func boot() async {
        guard !booted else { return }
        booted = true
        #if DEBUG
        if Fixture.scene == "photocheck" { await PhotoCheck.run(); return }
        #endif
        if Fixture.on { await Fixture.ready(); return }
        Diary.open()
        let brain = Brain.shared, voice = Voice.shared, bubble = Bubble.shared
        brain.onSpeak = { line, spoken in if Speech.When.current.allows(spoken: spoken) { voice.say(line) } }
        brain.onState = { _, _ in refresh() }
        voice.onListening = { on in
            if on { brain.ownerSpeaking(); Stage.shared.starts(voice.commandVia) } else { Stage.shared.quiet() }
            refresh()
        }
        voice.onPartial = { t in
            guard !voice.choosing else { return }
            // The brain prepares for these words, so they must match what is sent at the end.
            let fixed = Vocabulary.shared.fix(t, others: []).text, before = Stage.shared.before
            let toWingman = before.isEmpty && !SharedConfig.flowMode && !SharedConfig.useChatGPT
            if toWingman && Stage.shared.hearing == nil { brain.partial(fixed) }
            bubble.update(state: "listening", text: fixed, ackMs: nil)
        }
        voice.onCommand = { t, others in
            let phrase = t.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
            if VisualPrivacy.shared.handle(t) { return }
            if phrase == "stop everything" { brain.kill(); return }
            if LiveCall.shared.active {
                if LiveCall.endsCall(phrase) { LiveCall.shared.end(); return }
                if ["mute", "mute my mic", "mute microphone"].contains(phrase) { LiveCall.shared.mute(); return }
                if voice.commandVia == "live" || voice.commandVia == "wake" {
                    LiveCall.shared.send(Vocabulary.shared.fix(t, others: others).text)
                    return
                }
            }
            if Notes.shared.takes(phrase) { return } // about the notes it is taking, and nothing else
            let fixed = Vocabulary.shared.fix(t, others: others)
            if Stage.shared.heard(fixed.text) { return } // it was said to an agent
            let before = Stage.shared.takeBefore()
            if before == NewAgent.mark { NewAgent.shared.make(fixed.text) } // said on the page for a new agent
            else if SharedConfig.flowMode { brain.dictate(fixed.text) }
            else if !SharedConfig.useChatGPT, Hand.shared.give(fixed.text, on: .wingman, spoken: true) { return } // with what you dropped
            else { brain.say(fixed.text, codex: SharedConfig.useChatGPT, spoken: true, heard: fixed.changed ? t : nil, others: others) }
        }
        // The bubble and the Lock Screen follow what Wingman is really doing. These fire just before the value
        // changes, so look one turn later.
        voice.$mode.map { _ in () }
            .merge(with: voice.$speaking.map { _ in () }, voice.$canTalkFromBackground.map { _ in () }, voice.$noting.map { _ in () })
            .receive(on: DispatchQueue.main)
            .sink { Task { @MainActor in refresh() } }
            .store(in: &watches)
        brain.objectWillChange
            .throttle(for: .milliseconds(50), scheduler: DispatchQueue.main, latest: true)
            .sink { Task { @MainActor in refresh() } }
            .store(in: &watches)
        // Who is at work shows on the Lock Screen too.
        HomeFeed.shared.$agents.map { _ in () }.receive(on: DispatchQueue.main).sink { Task { @MainActor in refresh() } }.store(in: &watches)
        Notify.shared.watch(false) // a notice left from before Wingman was closed
        guard SharedConfig.configured else {
            if Alone.on { startAlone() }
            waitToTalk()
            return
        }
        start()
        onActive()
    }

    /// Without a server: what was said before, and the names it listens for. The microphone is asked for when you first tap Talk, and
    /// notifications not at all, because nothing goes on here while Wingman is closed.
    static func startAlone() {
        Brain.shared.bringBack()
        Task { await Vocabulary.shared.refresh() }
    }

    static func start() {
        Brain.shared.connect()
        Relay.shared.start()
        Bubble.shared.anchor()
        // Asked only once Wingman is connected, so the first thing you see is the welcome screen.
        Task {
            await Vocabulary.shared.refresh()
            Notify.shared.ask()
            guard Voice.wakeEnabled else { return }
            await Voice.shared.requestAuth()
            if Voice.wakeEnabled, Voice.shared.mode == .off {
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
        let brain = Brain.shared, voice = Voice.shared
        let running = brain.requests.contains { !$0.finished && !$0.uncertain }
        let state = shownState(confirm: !brain.pressing.isEmpty, listening: voice.mode == .command, running: running, brain: brain.state)
        Bubble.shared.update(state: state, text: state == "listening" ? Vocabulary.shared.fix(voice.transcript, others: []).text : "", ackMs: nil)
        LiveStatus.update(state: state, text: line(state), ackMs: nil)
        Notify.shared.watch(running || voice.noting) // notes that stop unnoticed are the worst kind
        if state != lastShown {
            lastShown = state
            SharedConfig.lastState = state
            WidgetCenter.shared.reloadTimelines(ofKind: "WingmanHome")
        }
    }

    /// An open approval comes first, whatever else is going on. Once it is answered the job is simply running again.
    static func shownState(confirm: Bool, listening: Bool, running: Bool, brain: String) -> String {
        if confirm { return "needs-you" }
        if listening { return "listening" }
        return running ? "working" : brain
    }

    /// One plain line for the Lock Screen.
    private static func line(_ state: String) -> String {
        let brain = Brain.shared
        switch state {
        case "listening": return ""
        case "working": return brain.liveLine
        case "needs-you": return brain.pressing.first?.text ?? brain.statusText
        case "done": return BubbleFace.first(brain.lastSay)
        default: return Voice.shared.noting ? (Notes.shared.live?.deaf == true ? "I can’t hear the room" : "Taking notes") : Voice.shared.canTalkFromBackground ? "Ready" : "Mic off"
        }
    }

    static func onActive() {
        if Fixture.on { return }
        waitToTalk()
        guard booted, !Alone.on else { return } // boot() calls this again
        Relay.shared.revive(); Brain.shared.revive()
        Bubble.shared.anchor()
        if !Brain.shared.pressing.isEmpty { Brain.shared.showApproval = true }
        refresh()
        LiveStatus.cameToFront()
        Task { await Brain.shared.recover() }
        if SharedConfig.configured { Task { await Vocabulary.shared.refresh() } }
    }

    nonisolated static let refreshName = "wingman.refresh"
    /// Asks iOS to open Wingman again later. iOS picks the moment.
    static func lookAgain() {
        guard SharedConfig.configured, !Fixture.on else { return }
        let next = BGAppRefreshTaskRequest(identifier: refreshName)
        next.earliestBeginDate = Date().addingTimeInterval(15 * 60)
        try? BGTaskScheduler.shared.submit(next)
    }

    static func onLeave() {
        // Nobody could answer behind another app, so it doesn’t listen there either.
        if Alone.on && !LiveCall.shared.active { Voice.shared.stopListening(); return }
        refresh()
        lookAgain()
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
                    // Asked for from outside, so it is for Wingman, whichever page was open here.
                    if SharedConfig.begun, Voice.shared.mode != .command { Stage.shared.listen(for: nil) }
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

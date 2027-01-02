import SwiftUI

extension Notification.Name { static let leftWingman = Notification.Name("leftWingman") }

struct RootView: View {
    /// The first page is behind you.
    @AppStorage("reviewedChoices") private var reviewed = false
    @State private var inside = SharedConfig.begun
    @ObservedObject private var alone = Alone.shared
    var body: some View {
        if let size = Fixture.window {
            // A window larger than this screen is shown smaller, never cut off.
            GeometryReader { geo in
                content.frame(width: size.width, height: size.height).clipShape(RoundedRectangle(cornerRadius: 12))
                    .scaleEffect(min(1, geo.size.width / size.width, geo.size.height / size.height))
                    .position(x: geo.size.width / 2, y: geo.size.height / 2)
            }
            .background(Color.gray)
        } else { content.background { BubbleAnchor() }.onAppear(perform: smallest).onReceive(NotificationCenter.default.publisher(for: .leftWingman)) { _ in LiveCall.shared.end(); inside = false; reviewed = false } }
    }
    @ViewBuilder private var content: some View {
        if Fixture.scene == "bubble" { BubbleGallery() }
        else if Fixture.scene == "hud" { HUDView() }
        else if Fixture.scene == "setup" || Fixture.scene == "alonesetup" || (!inside && !Fixture.on) {
            WelcomeView(onDone: { reviewed = false; inside = true; Wiring.start() }, onAlone: { Alone.shared.begin(); inside = true; Wiring.startAlone() }, alone: Fixture.scene == "alonesetup")
        } else if Fixture.scene == "choices" || (!Fixture.on && !alone.on && SharedConfig.configured && !reviewed) {
            WelcomeChoices { reviewed = true }
        } else {
            ShellView().id(alone.on) // with a server everything starts anew
        }
    }
    /// Smaller than this and an approval would not fit with its buttons.
    private func smallest() {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes { scene.sizeRestrictions?.minimumSize = CGSize(width: 380, height: 480) }
    }
}

/// The pages of Settings, in the order you need them. What is rarely needed is under More.
struct SettingsEntry: Identifiable, Hashable {
    let id: String, title: String, icon: String
    static func all(guest: Bool, alone: Bool = false) -> [SettingsEntry] {
        if alone { return here }
        return [SettingsEntry(id: "connections", title: "Apps and accounts", icon: "link"),
         SettingsEntry(id: "vault", title: "Logins and cards", icon: "key"),
         SettingsEntry(id: "ais", title: "Models & sign-in", icon: "cpu"),
         SettingsEntry(id: "voice", title: "Voice", icon: "waveform"),
        SettingsEntry(id: "calls", title: "Calls and meetings", icon: "phone"),
        SettingsEntry(id: "notifications", title: "Notifications", icon: "bell"),
         SettingsEntry(id: "alone", title: "Autonomy & approvals", icon: "hand.raised"),
         SettingsEntry(id: "use", title: "Device permissions", icon: "checklist"),
         guest ? SettingsEntry(id: "me", title: "My account", icon: "person.crop.circle") : SettingsEntry(id: "people", title: "People", icon: "person.2"),
         SettingsEntry(id: "advanced", title: "More", icon: "ellipsis")]
    }
    /// Without a server: only what works then, and the way to one.
    private static let here = [
        SettingsEntry(id: "ais", title: "Models & sign-in", icon: "cpu"),
        SettingsEntry(id: "voice", title: "Voice", icon: "waveform"),
        SettingsEntry(id: "calls", title: "Calls and meetings", icon: "phone"),
        SettingsEntry(id: "notifications", title: "Notifications", icon: "bell"),
        SettingsEntry(id: "use", title: "Device permissions", icon: "checklist"),
        SettingsEntry(id: "appearance", title: "Appearance", icon: "moon.stars"),
        SettingsEntry(id: "updates", title: "Updates", icon: "arrow.down.circle"),
        SettingsEntry(id: "server", title: "Connect a server", icon: "point.3.connected.trianglepath.dotted"),
    ]
    /// The one that is open when you come in.
    static func first(alone: Bool) -> String { alone ? "ais" : "connections" }
    /// The pages under More, each with what it is for.
    static let more: [(id: String, title: String, detail: String)] = [
        ("tries", "What you can say", "Things that work right now"), ("whens", "When something happens", "“When this happens, do that”"), ("memory", "What it remembers", "Look, change, forget"),
        ("computers", "Computers", "Wingman on your Mac or PC"), ("activity", "Everything it did", "Every request and every run"), ("lock", "Locking in", "Which apps pull you away"), ("typing", "Dictation and keyboard", ""),
    ]
}

extension SettingsEntry {
    struct Group: Identifiable {
        let id: String
        var pages: [SettingsEntry]
    }
    static func groups(guest: Bool, alone: Bool, search: String) -> [Group] {
        var entries = all(guest: guest, alone: alone)
        if !alone {
            entries += [SettingsEntry(id: "appearance", title: "Appearance", icon: "moon.stars"),
                        SettingsEntry(id: "memory", title: "Memory", icon: "brain"),
                        SettingsEntry(id: "typing", title: "Keyboard & dictation", icon: "keyboard")]
        }
        let terms = search.split { $0.isWhitespace || $0 == "-" || $0 == "‑" }.map(String.init)
        if !terms.isEmpty && !alone {
            for page in more where !entries.contains(where: { $0.id == page.id }) {
                entries.append(SettingsEntry(id: page.id, title: page.title, icon: "arrow.turn.down.right"))
            }
            if !entries.contains(where: { $0.id == "server" }) {
                entries.append(SettingsEntry(id: "server", title: "Server", icon: "network"))
            }
        }
        let keywords = ["ais":"your AIs provider model GPT ChatGPT Codex OpenAI Claude Kilo subscription sign in login private local on device offline Winglet Quick Qwen download import GGUF llama wifi home computer",
                        "voice":"speak speech microphone language audio recognition pause", "connections":"MCP Tact Gmail Google GitHub sign in link integration accounts",
                        "alone":"rules proactive look ahead payments confirm approval permissions", "use":"photos contacts calendar reminders screen microphone access",
                        "advanced":"updates reset wipe start fresh erase server", "appearance":"light dark day dusk dim theme",
                        "memory":"forget edit remember context about me profile goals preferences", "activity":"history tasks missions results logs receipts", "calls":"talk phone share screen", "typing":"mouse shortcuts"]
        let sections = [("Assistant", ["ais","voice","calls","alone","memory"]),
                        ("Connections", ["connections","use","vault","people","me","server"]),
                        ("Preferences", ["appearance","notifications","typing","updates","advanced"])]
        var result: [Group] = []
        var rest = entries.filter { e in
            let text = e.title + " " + (keywords[e.id] ?? "")
            let tokens = text.lowercased().split { !$0.isNumber && !$0.isLetter }
            return terms.allSatisfy { term in tokens.contains { $0.hasPrefix(term.lowercased()) } }
        }
        for (name, ids) in sections {
            let pages = ids.compactMap { id in rest.first { $0.id == id } }
            if !pages.isEmpty { result.append(Group(id: name, pages: pages)) }
            rest.removeAll { ids.contains($0.id) }
        }
        if !rest.isEmpty { result.append(Group(id: "More", pages: rest)) }
        return result
    }
}

private struct PreferenceLabel: View {
    let entry: SettingsEntry
    var active = false
    var body: some View {
        let color = ["voice","calls","typing"].contains(entry.id) ? Palette.good :
            ["vault","alone","use"].contains(entry.id) ? Palette.holdText : Palette.accent
        HStack(spacing: 11) {
            Image(systemName: entry.icon).font(.system(size: 15, weight: .semibold))
                .foregroundStyle(active ? Color.white : color).frame(width: 31, height: 31)
                .background(active ? Color.indigo : color.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
                .accessibilityHidden(true)
            Text(entry.title).font(.body.weight(active ? .semibold : .medium)).foregroundStyle(Palette.ink)
                .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }.frame(minHeight: 44).contentShape(Rectangle())
    }
}

private struct SettingsSearch: View {
    @Binding var query: String
    var body: some View {
        HStack {
            Image(systemName: "magnifyingglass").accessibilityHidden(true)
            TextField("Search settings", text: $query).autocorrectionDisabled().foregroundStyle(Palette.ink)
            if !query.isEmpty { Button { query = "" } label: { Image(systemName: "xmark.circle.fill") }.accessibilityLabel("Clear search") }
        }.foregroundStyle(Palette.ink2).padding(.horizontal, 12).frame(minHeight: 44)
         .background(Palette.ink.opacity(0.055), in: RoundedRectangle(cornerRadius: 14))
    }
}

struct SettingsIndex: View {
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    @State private var query = ""
    @Namespace private var selection
    @Environment(\.accessibilityReduceMotion) private var reduced
    var body: some View {
        let groups = SettingsEntry.groups(guest: feed.guest, alone: Alone.on, search: query)
        ScrollView {
            VStack(alignment: .leading, spacing: 3) {
                Text("Settings").headline2().padding(.bottom, 12).accessibilityAddTraits(.isHeader)
                SettingsSearch(query: $query)
                if groups.isEmpty { Text("No matching settings").foregroundStyle(Palette.ink2).padding(.vertical) }
                ForEach(groups) { group in
                    Text(group.id).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink2)
                        .padding(.top, 16).padding(.bottom, 4).accessibilityAddTraits(.isHeader)
                    ForEach(group.pages) { e in
                        let on = (stage.page ?? SettingsEntry.first(alone: Alone.on)) == e.id
                        Button {
                            Haptics.tick()
                            withAnimation(reduced ? nil : Spring.snappy) { stage.page = e.id }
                        } label: {
                            PreferenceLabel(entry: e, active: on).padding(.horizontal, 8).padding(.vertical, 2)
                                .background {
                                    if on { RoundedRectangle(cornerRadius: 14).fill(Palette.accent.opacity(0.12))
                                        .matchedGeometryEffect(id: "selected", in: selection) }
                                }
                        }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
                if !Alone.on && query.isEmpty { PaperLinks().padding(.top, 18) }
            }.padding(.horizontal, 14).padding(.top, 24).padding(.bottom, 24)
        }.scrollDismissesKeyboard(.interactively).scrollBounceBehavior(.basedOnSize)
    }
}

/// The page itself, in the room.
struct SettingsRoom: View {
    @ObservedObject private var stage = Stage.shared
    var body: some View {
        let id = stage.page ?? SettingsEntry.first(alone: Alone.on)
        NavigationStack { SettingsPage(id: id).navigationDestination(for: String.self) { SettingsPage(id: $0) } }.id(id).tint(Palette.signal).padding(.top, 6)
    }
}

/// Without the columns: the list, then the page.
struct SettingsStack: View {
    var back: (() -> Void)?
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    @State private var query = ""
    @State private var path: [String] = []
    var body: some View {
        NavigationStack(path: $path) {
            let groups = SettingsEntry.groups(guest: feed.guest, alone: Alone.on, search: query)
            Listing {
                SettingsSearch(query: $query).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                if groups.isEmpty { Text("No matching settings").foregroundStyle(Palette.ink2) }
                if feed.muted && query.isEmpty {
                    NavigationLink(value: "notifications") {
                        Label { VStack(alignment: .leading, spacing: 2) { Text("Notifications are off").font(.body.weight(.medium)).foregroundStyle(Palette.ink); Text("Set up alerts for requests and reminders.").font(.subheadline).foregroundStyle(Palette.ink2) } } icon: { Image(systemName: "bell.slash.fill").foregroundStyle(Palette.signal) }
                    }
                }
                ForEach(groups) { group in
                    Section(group.id) {
                        ForEach(group.pages) { e in
                            NavigationLink(value: e.id) { PreferenceLabel(entry: e) }
                        }
                    }
                }
                if !Alone.on && query.isEmpty { Section { PaperLinks().listRowBackground(Color.clear) } }
            }
            .titled("Settings")
            .navigationDestination(for: String.self) { SettingsPage(id: $0) }
            .toolbar { if let back { ToolbarItem(placement: .topBarLeading) { Button("Wingman", systemImage: "chevron.left", action: back) } } }
        }
        .tint(Palette.signal)
        .onAppear { if let page = stage.page { path = [page]; stage.page = nil } }
        .onChange(of: stage.page) { _, now in if let now { path = [now]; stage.page = nil } }
    }
}

struct SettingsPage: View {
    let id: String
    @ObservedObject private var prefs = Prefs.shared
    var body: some View { if Alone.on, !Alone.has(page: id) { NeedsServer() } else { page } }
    @ViewBuilder private var page: some View {
        switch id {
        case "connections": ServicesView()
        case "vault": VaultPage()
        case "use": UsesPage()
        case "notifications": NotificationSetup()
        case "calls": CallsPage()
        case "voice": VoicePage()
        case "voices": VoicePicker()
        case "ais": AisView()
        case "learned": LessonsView(who: "wingman-self", name: "Wingman")
        case "lock": LockApps()
        case "people": PeopleView()
        case "computers": ComputersPage()
        case "me": MyAccountView()
        case "memory": MemoryView()
        case "rules": RulesView()
        case "alone": alone
        case "whens": WhensPage()
        case "tries": TriesPage()
        case "activity": RunsView()
        case "review": ReviewView(groups: Fixture.review)
        case "brain": BrainPage()
        case "typing": TypingPage()
        case "server": ServerPage()
        case "appearance": Listing { LightSettings() }.titled("Appearance")
        case "updates": UpdatesPage()
        default: MorePage()
        }
    }

    @State private var revisiting = false
    /// How forward Wingman is. Money, access and public posts always need your yes.
    private var alone: some View {
        Listing {
            Section { Button("Talk through my settings") { revisiting = true } }
            Section {
                Picker("Ask me first", selection: Binding(get: { prefs.ask }, set: { prefs.set("ask", $0) })) {
                    Text("Only for big things").tag("big")
                    Text("Before every send or delete").tag("everything")
                }
                .pickerStyle(.inline).labelsHidden()
            } header: { Text("Ask me first") } footer: { Footnote("Payments need your OK. For each agent, choose More to review exceptions for messages and posts.") }
            Section {
                Toggle("Look ahead for me", isOn: Binding(get: { prefs.proactive }, set: { on in Task { _ = await prefs.saveChoices(["proactive": on, "lookNow": on]) } }))
                Picker("Quiet at night", selection: Binding(get: { prefs.quiet }, set: { prefs.set("quiet", $0) })) {
                    ForEach(Prefs.nights(prefs.quiet), id: \.self) { Text(Prefs.night($0)).tag($0) }
                }
            } footer: { Footnote("Get suggestions during the day and a follow-up when work stalls. Wingman won’t retry a task from a follow-up. Reminders still ring during quiet hours.") }
            Section { NavigationLink("Rules", value: "rules") } footer: { Footnote("Things it must never do, or always ask about.") }
            if !prefs.problem.isEmpty { Text(prefs.problem).font(.callout).foregroundStyle(Palette.bad) }
        }
        .sheet(isPresented: $revisiting) { WelcomeChoices { revisiting = false } }
        .titled("What it may do alone").disabled(!prefs.loaded).task { await prefs.load() }
    }
}

private struct LightSettings: View {
    @AppStorage("lightMode") private var light = "system"
    var body: some View {
            Section {
                Picker("Light", selection: $light) {
                    Text("System").tag("system")
                    Text("Day").tag("day")
                    Text("Dusk").tag("dim")
                }.pickerStyle(.segmented)
            } header: { Text("Appearance") } footer: { Footnote("Dusk brings out the night landscape and softer colors.") }
    }
}

/// Updates, the other screen, and starting over.
struct MorePage: View {
    @ObservedObject private var assistant = AssistantState.shared
    @ObservedObject private var bubble = Bubble.shared
    @State private var wiping = false
    @State private var wiped = ""
    @Environment(\.openWindow) private var openWindow
    @Environment(\.supportsMultipleWindows) private var multiWindow

    var body: some View {
        Listing {
            LightSettings()
            if !Alone.on {
                Section {
                    NavigationLink("What Wingman learned", value: "learned")
                    NavigationLink { ChangesView() } label: { Label("Improve Wingman", systemImage: "wrench.and.screwdriver") }
                }
            }
            Section { ForEach(SettingsEntry.more, id: \.id) { row($0.id, $0.title, $0.detail) } }
            Section {
                LiveCallButton()
            } footer: { Footnote(bubble.problem.isEmpty ? "Start a call to keep Wingman in the corner over other apps. End the call to turn it off." : bubble.problem) }
            Section {
                if multiWindow { Button("Open the second window") { openWindow(id: "hud") } }
            } header: { Text("Second screen") } footer: { Footnote("On iPad, drag it to your monitor. On iPhone, plug into a display and it appears there.") }
            Section { UpdateSwitch() } footer: { Footnote("When a new version is out, Wingman opens SideStore for you. Tap Install there.") }
            Section {
                if !HomeFeed.shared.guest { row("brain", "Default assistant", assistant.active ? "ChatGPT" : "Server") }
                row("server", "Server", URL(string: SharedConfig.brainURL)?.host ?? "Not connected")
                row("review", "Automatic activity", "Review what Wingman did in the background")
            }
            Section {
                Button("Start fresh", role: .destructive) { wiping = true }
                    .confirmationDialog("Clear everything Wingman remembers and lists?", isPresented: $wiping, titleVisibility: .visible) {
                        Button("Start fresh", role: .destructive) { wipe() }
                    } message: { Text("Memory, history, agents, reminders, drafts and routines go. Rules and sign-ins stay. A copy is saved on your server first.") }
                if !wiped.isEmpty { Text(wiped).font(.callout) }
            }
        }
        .titled("More").task { await assistant.refresh() }
    }
    private func row(_ id: String, _ title: String, _ detail: String) -> some View {
        NavigationLink(value: id) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(2) }
            }
        }
    }
    private func wipe() {
        Task {
            do {
                _ = try await SharedConfig.post("/v1/wipe", ["confirm": "wipe"])
                Brain.shared.forgetAll()
                Vocabulary.shared.forgetAll()
                await HomeFeed.shared.load()
                wiped = "Done. You’re starting fresh."
            } catch { wiped = error.localizedDescription }
        }
    }
}

struct UpdateSwitch: View {
    @AppStorage("autoUpdate") private var on = true
    var body: some View { Toggle("Update automatically", isOn: $on) }
}

/// The only thing Wingman asks for by itself on this device alone, so it says what it asks and lets you turn it off.
struct UpdatesPage: View {
    var body: some View {
        Listing {
            Section { UpdateSwitch() } footer: { Footnote("Now and then Wingman looks on GitHub if there is a new version. Nothing of yours goes along. When there is one, it opens SideStore for you: tap Install there. Off, it doesn’t look.") }
        }
        .titled("Updates")
    }
}

struct TypingPage: View {
    @AppStorage("flowPolish", store: SharedConfig.defaults) private var polish = false
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    var body: some View {
        Listing {
            Section {
                Toggle("Dictation mode", isOn: $flowMode)
                if flowMode { Toggle("Polish long dictation with AI", isOn: $polish) }
            } footer: { Footnote("What you say is typed into the current text field instead of being done.") }
            Section("Wingman keyboard") {
                Text("In the Settings app: General, Keyboard, Keyboards, Add New Keyboard, Wingman. Then turn on Allow Full Access. Switch to it in any text field and whatever you dictate is typed for you.").font(.callout)
            }
        }
        .titled("Dictation and keyboard")
    }
}

struct ServerPage: View {
    @State private var saving = false
    @State private var url = SharedConfig.brainURL.isEmpty ? "https://wingman-brain-production.up.railway.app" : SharedConfig.brainURL
    @State private var token = SharedConfig.token
    @State private var check = ""
    @State private var said = ""
    @State private var copied = false
    var body: some View {
        Listing {
            Section {
                LabeledContent("Mode", value: Alone.on ? "On this device" : "Server paired")
                Text("Your server is the computer that runs agents, stores sign-ins and handles tasks while the app is closed. Only connect one you trust.").font(.callout)
                if !Alone.on { Text("You’re already paired. To sign in with ChatGPT, open Models & sign-in. For GitHub, open Apps and accounts.").font(.callout) }
            }
            if Alone.on { link }
            Section(Alone.on ? "By hand" : "Connection") {
                TextField("https://wingman-brain-production.up.railway.app", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                SecureField("Owner key", text: $token)
                Button(saving ? "Checking" : "Save and connect", action: reconnect)
                    .disabled(saving || token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                if !check.isEmpty { Text(check).font(.callout) }
            }
            if SharedConfig.configured {
                Section {
                    Button(copied ? "Copied" : "Copy Claude connector link") {
                        Task {
                            guard let link = (await Brain.shared.get("/v1/connector") as? [String: Any])?["url"] as? String else { check = "Couldn’t get the link."; return }
                            UIPasteboard.general.string = link
                            copied = true
                        }
                    }
                } header: { Text("Use Wingman in Claude") } footer: { Footnote("Add it as a custom connector. The link works like a password, so don’t share it.") }
            }
        }
        .titled(Alone.on ? "Connect a server" : "Server")
    }

    /// From this device alone to a server: the link does it in one tap.
    private var link: some View {
        Section {
            Button("Paste my Wingman link", action: paste).disabled(saving)
            if !said.isEmpty { Text(said).font(.callout).foregroundStyle(Palette.holdText) }
        } footer: { Footnote("Open the Wingman page you were sent and copy its link. With a server there are agents, the web, your mail and larger AIs. Everything you have here stays.") }
    }
    private func paste() {
        let text = (UIPasteboard.general.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard let link = URL(string: text).flatMap({ ConnectLink($0) }) else { said = "The clipboard doesn’t hold a Wingman link. Copy it from your Wingman page first."; return }
        saving = true; said = ""
        Task {
            defer { saving = false }
            if await LinkRouter.shared.connect(link) { Wiring.start() } else { said = LinkRouter.shared.note }
        }
    }

    private func reconnect() {
        saving = true
        let address = url, key = token.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            defer { saving = false }
            do {
                let base = try await SharedConfig.verify(address, key: key)
                guard address == url, key == token.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
                Brain.shared.disconnect()
                Relay.shared.stop()
                SharedConfig.brainURL = base
                SharedConfig.token = key
                Alone.shared.end()
                check = "Connected."
                Wiring.start()
            } catch { check = error.localizedDescription }
        }
    }
}

/// How it sounds, and the names it has learned to hear.
struct VoicePage: View {
    @AppStorage(Voice.languageKey) private var language = ""
    @AppStorage("speechExtraPause") private var longerPause = false
    @ObservedObject private var call = LiveCall.shared
    @AppStorage("alwaysListen") private var alwaysListen = false
    @AppStorage("followUp") private var followUp = false
    @AppStorage("speakWhen") private var speak = Speech.When.spoke
    @ObservedObject private var voice = Voice.shared
    @ObservedObject private var words = Vocabulary.shared
    @AppStorage("speechVoice") private var source: String?
    @AppStorage("serverVoice") private var server = VoiceNames.usual
    @AppStorage(Speech.paceKey) private var pace = 100
    @AppStorage("airpodsControl") private var airpods = false
    @AppStorage(DeviceTools.lookUpKey) private var lookUp = false
    @State private var asked = false

    var body: some View {
        Listing {
            Section {
                NavigationLink(value: "voices") { LabeledContent("Voice", value: ServerVoice.usesDevice(alone: Alone.on, selection: source) ? Speech.voice()?.name ?? "" : VoiceNames.title(server)) }
                Button(voice.speaking ? "Stop" : "Hear it now") { voice.speaking ? voice.stopSpeaking() : voice.preview() }
                if pace != 100 { Button("Talk at the usual speed again") { pace = 100 } }
                if LocalAnswer.on && !Alone.on && source != "device" {
                    Text("Private answers stay on this device. Choose an installed voice to hear them.").font(.callout)
                }
                if !voice.speechProblem.isEmpty { Text(voice.speechProblem).font(.callout).foregroundStyle(Palette.bad) }
            }
            Section {
                Picker("Speech language", selection: $language) {
                    Text("Device language").tag("")
                    ForEach(Voice.languageOptions, id: \.self) { id in
                        Text(Voice.languageTitle(id)).tag(id)
                    }
                }
                .disabled(call.active || voice.noting || voice.talkMode || voice.mode == .command)
                .onChange(of: language) { _, _ in voice.updateLanguage() }
                Toggle("Give me more time to finish", isOn: $longerPause)
            } header: { Text("Understanding you") } footer: {
                Text(voice.localRecognition ? "\(voice.languageName) · Speech recognition runs on this device." : "\(voice.languageName) · On-device speech recognition unavailable. Private mode and calls need a supported language.")
            }
            Section {
                Picker("Speak answers", selection: $speak) { ForEach(Speech.When.allCases) { Text($0.title).tag($0) } }
                    .onChange(of: speak) { _, now in if now == .never { voice.stopSpeaking() } }
                Toggle("Listen for “Hey Wingman”", isOn: $alwaysListen).onChange(of: alwaysListen) { _, _ in Voice.shared.applySettings() }
                if alwaysListen { Toggle("Keep listening after an answer", isOn: $followUp) }
            }
            Section { Toggle("Press AirPods to talk", isOn: $airpods).onChange(of: airpods) { _, _ in Voice.shared.applySettings() } } footer: { Footnote("This pauses your music.") }
            Section {
                if words.unasked, !asked { Button("Use names from my contacts") { Task { await words.askForContacts(); asked = true } } }
                ForEach(words.lessons) { l in
                    LabeledContent(l.heard, value: l.meant)
                        .swipeActions(allowsFullSwipe: false) { Button("Forget", role: .destructive) { words.forget(l) } }
                }
            } header: { Text("Names") } footer: { Footnote("When a name is heard wrong, edit your request and ask again. Wingman remembers it. The names it listens for stay on this device.") }
            if !Alone.on { Section { Toggle("Look people up", isOn: $lookUp) } footer: { Footnote("When you or an agent need someone’s number or email, Wingman finds that person in your contacts and sends their details to your server.") } }
        }
        .titled("Voice")
    }
}

/// Everything Wingman keeps about you, in one list: facts, and lessons from your corrections.
struct MemoryView: View {
    private typealias Row = MemoryLookup.Row
    @State private var lookup = MemoryLookup()
    @State private var refreshing = false
    @State private var fact = ""
    @State private var editing: Row?
    @State private var scope: DraftBook?
    @State private var saving = false
    @State private var loadID = UUID()
    @State private var problem = ""
    @State private var loaded = false

    var body: some View {
        let shown = lookup.visible
        Listing {
            Section {
                if editing != nil { Button("Cancel edit") { editing = nil; fact = "" } }
                HStack {
                    TextField("Remember that I…", text: $fact, axis: .vertical).lineLimit(1...4)
                    Button(editing == nil ? "Save" : "Update") { save() }.buttonStyle(.borderedProminent).tint(Palette.button).foregroundStyle(Palette.buttonText).frame(minHeight: 44)
                        .disabled(saving || fact.utf16.count > 300 || fact.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                Text("Saving adds this preference to your Wingman server. Future AI providers may see it. Never enter passwords, codes or payment details. Forget removes this preference. Past chats and backups can still contain it.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Section { NavigationLink("What it learned from you", value: "learned") }
            if !problem.isEmpty { Text(problem).foregroundStyle(Palette.bad) }
            if lookup.pending != nil { ProgressView("Searching your server…") }
            if loaded, let hint = lookup.hint { Footnote(hint) }
            if loaded && shown.facts.isEmpty && shown.lessons.isEmpty && problem.isEmpty &&
                lookup.pending == nil && !shown.restricted && !lookup.failed && lookup.query.utf16.count <= 300 {
                ContentUnavailableView(lookup.query.isEmpty ? "Nothing remembered yet" : "No match in this list", systemImage: "brain.head.profile",
                                       description: Text(lookup.query.isEmpty ? "Tell Wingman what you like and how you work." : "Try another word."))
            }
            rows("About you", shown.facts)
            rows("Your corrections", shown.lessons)
        }
        .searchable(text: $lookup.text, prompt: "Search memory")
        .onSubmit(of: .search) { find() }
        .onChange(of: lookup.text) { _, text in
            if text.isEmpty && !saving && !refreshing { Task { await load() } }
        }
        .titled("What it remembers").task { await load() }.refreshable { await load() }
    }

    @ViewBuilder private func rows(_ title: String, _ list: [Row]) -> some View {
        if !list.isEmpty {
            Section(title) {
                ForEach(list) { row in
                    VStack(alignment: .leading) {
                        Text(row.body).textSelection(.enabled)
                        if row.revision != nil {
                            Button("Edit preference") { editing = row; fact = row.body }
                                .disabled(saving || (!fact.isEmpty && editing?.key != row.key))
                                .frame(minHeight: 44)
                        }
                    }
                        .swipeActions(allowsFullSwipe: false) { Button("Forget", role: .destructive) { forget(row) } }
                }
            }
        }
    }

    private func save() {
        let text = fact.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let scope, scope === DraftBook.shared, !saving else { return }
        let original = fact
        var payload: [String: Any] = ["text": text, "consent": true]
        if let editing, let revision = editing.revision { payload["revision"] = revision; payload["id"] = editing.key }
        saving = true
        Task {
            defer { saving = false }
            guard scope === DraftBook.shared else { return }
            do {
                let result = try await SharedConfig.postFromChat("/v1/context/fact", payload)
                guard scope === DraftBook.shared, result["id"] is Int, result["revision"] is String else { return }
                if let editing { lookup.remove(editing) }
                if fact == original { fact = ""; editing = nil }
                lookup.text = ""
                await load()
            } catch { if scope === DraftBook.shared { problem = error.localizedDescription } }
        }
    }
    private func forget(_ row: Row) {
        guard let scope, scope === DraftBook.shared, !saving else { return }
        var payload: [String: Any] = ["kind": row.kind, "id": row.key]
        if let revision = row.revision { payload["revision"] = revision }
        Task {
            guard scope === DraftBook.shared else { return }
            do {
                _ = try await SharedConfig.postFromChat("/v1/context/forget", payload)
                guard scope === DraftBook.shared else { return }
                if editing?.id == row.id { editing = nil; fact = "" }
                lookup.remove(row)
                await load()
            } catch { if scope === DraftBook.shared { problem = error.localizedDescription } }
        }
    }
    private func find() {
        guard let book = scope, book === DraftBook.shared, !refreshing, !saving,
              let request = lookup.begin() else { return }
        Task {
            guard book === DraftBook.shared, lookup.pending == request else { return }
            do {
                let response = try await SharedConfig.postFromChat(request.path, request.payload, timeout: 20)
                guard book === DraftBook.shared, !Task.isCancelled else { return }
                lookup.finish(request, page: MemoryLookup.Page.parse(response))
            } catch {
                guard book === DraftBook.shared, !Task.isCancelled else { return }
                lookup.finish(request, page: nil)
            }
        }
    }

    private func load() async {
        let book = DraftBook.shared, token = UUID()
        if scope !== book {
            if scope != nil { editing = nil; fact = ""; lookup = MemoryLookup(); loaded = false }
            scope = book
        }
        loadID = token
        refreshing = true
        lookup.invalidate()
        defer { if loadID == token { refreshing = false } }
        do {
            let data = try await SharedConfig.readFromChat("/v1/context?preferences=all")
            guard loadID == token, book === DraftBook.shared, !Task.isCancelled else { return }
            guard let page = MemoryLookup.Page.parse(data) else { throw SharedConfig.APIError.invalid }
            lookup.replace(page, supportsFind: data["localFind"] as? Int == 1)
            problem = ""
        } catch {
            guard loadID == token, book === DraftBook.shared, !Task.isCancelled else { return }
            problem = error.localizedDescription
        }
        loaded = true
    }
}

struct RulesView: View {
    @State private var rules: [[String: Any]] = []
    @State private var problem = ""
    @State private var loaded = false
    var body: some View {
        Listing {
            if !problem.isEmpty { Text(problem).foregroundStyle(Palette.bad) }
            if loaded && rules.isEmpty && problem.isEmpty {
                ContentUnavailableView("No rules yet", systemImage: "hand.raised", description: Text("Say “never post without asking me” and Wingman offers to keep it as a rule."))
            }
            Section {
                ForEach(rules.indices, id: \.self) { i in
                    Toggle(isOn: Binding(get: { rules[i]["active"] as? Int == 1 }, set: { set(i, $0) })) {
                        Text(rules[i]["text"] as? String ?? "")
                        Text(rules[i]["effect"] as? String == "block" ? "Wingman refuses" : "Wingman asks first")
                    }
                }
            } footer: { if !rules.isEmpty { Footnote("Rules apply to everything Wingman does, including background work.") } }
        }
        .titled("Rules").task { await load() }.refreshable { await load() }
    }
    private func set(_ i: Int, _ on: Bool) {
        guard let id = rules[i]["id"] as? Int else { return }
        Task {
            do { _ = try await SharedConfig.post("/v1/rules/\(id)", ["active": on]) } catch { problem = error.localizedDescription }
            await load()
        }
    }
    private func load() async {
        do { rules = try await SharedConfig.get("/v1/rules") as? [[String: Any]] ?? [] }
        catch { if !Task.isCancelled { problem = error.localizedDescription } }
        loaded = true
    }
}

struct PastTask: Identifiable {
    let id: Int, date: Date, text: String, reply: String, ok: Bool, from: String
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? Int, let text = row["text"] as? String else { return nil }
        self.id = id
        self.text = text
        date = Date(timeIntervalSince1970: (row["ts"] as? Double ?? 0) / 1000)
        reply = row["reply"] as? String ?? row["error"] as? String ?? ""
        ok = row["ok"] as? Int == 1
        switch row["from"] as? String {
        case "wingman": from = "Started by Wingman"
        case "test": from = "Test run"
        case "elsewhere": from = "Not sent from this app"
        default: from = ""
        }
    }
}

struct HistoryView: View {
    @State private var tasks: [PastTask] = []
    @State private var q = ""
    @State private var problem = ""
    @State private var loaded = false
    private var days: [(day: Date, items: [PastTask])] {
        let hits = q.isEmpty ? tasks : tasks.filter { $0.text.localizedCaseInsensitiveContains(q) || $0.reply.localizedCaseInsensitiveContains(q) }
        return Dictionary(grouping: hits) { Calendar.current.startOfDay(for: $0.date) }.map { (day: $0.key, items: $0.value) }.sorted { $0.day > $1.day }
    }
    var body: some View {
        Listing {
            if !problem.isEmpty { Text(problem).foregroundStyle(Palette.bad) }
            if loaded && days.isEmpty && problem.isEmpty {
                ContentUnavailableView(q.isEmpty ? "Nothing yet" : "No match", systemImage: "clock")
            }
            ForEach(days, id: \.day) { group in
                Section(group.day.formatted(date: .complete, time: .omitted)) {
                    ForEach(group.items) { item in
                        NavigationLink { detail(item) } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(item.text).lineLimit(2)
                                if !item.reply.isEmpty { Text(Speech.plain(item.reply)).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(2) }
                                HStack(spacing: 6) {
                                    Text(item.date.formatted(date: .omitted, time: .shortened))
                                    if !item.from.isEmpty { Text(item.from).fontWeight(.semibold) }
                                    if !item.ok { Text("Didn’t finish").foregroundStyle(Palette.bad) }
                                }
                                .font(.caption).foregroundStyle(Palette.ink2)
                            }
                        }
                    }
                }
            }
        }
        .searchable(text: $q, prompt: "Search history")
        .titled("History").task { await load() }.refreshable { await load() }
    }
    private func detail(_ item: PastTask) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(item.text).font(.title3.weight(.semibold)).textSelection(.enabled)
                if item.reply.isEmpty { Text("No answer was saved.").foregroundStyle(Palette.ink2) } else { Formatted(source: item.reply) }
            }
            .padding(.vertical, 24).padding(.horizontal, 16).frame(maxWidth: Page.column, alignment: .leading).frame(maxWidth: .infinity)
        }
        .background(Palette.page)
        .titled(item.date.formatted(date: .abbreviated, time: .shortened))
        .toolbar { if !item.reply.isEmpty { ShareLink(item: item.reply) } }
    }
    private func load() async {
        do {
            tasks = (try await SharedConfig.get("/v1/tasks?n=200") as? [[String: Any]] ?? []).compactMap(PastTask.init)
            problem = ""
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
        loaded = true
    }
}

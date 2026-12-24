import SwiftUI

struct RootView: View {
    @State private var configured = SharedConfig.configured
    var body: some View {
        if let size = Fixture.window {
            // A window larger than this screen is shown smaller, never cut off.
            GeometryReader { geo in
                content.frame(width: size.width, height: size.height).clipShape(RoundedRectangle(cornerRadius: 12))
                    .scaleEffect(min(1, geo.size.width / size.width, geo.size.height / size.height))
                    .position(x: geo.size.width / 2, y: geo.size.height / 2)
            }
            .background(Color.gray)
        } else { content.background { BubbleAnchor() }.onAppear(perform: smallest) }
    }
    @ViewBuilder private var content: some View {
        if Fixture.scene == "bubble" { BubbleGallery() }
        else if Fixture.scene == "hud" { HUDView() }
        else if Fixture.scene == "setup" || (!configured && !Fixture.on) {
            WelcomeView(onDone: { configured = true; Wiring.start() })
        } else {
            HomeView()
        }
    }
    /// Smaller than this and an approval would not fit with its buttons.
    private func smallest() {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes { scene.sizeRestrictions?.minimumSize = CGSize(width: 380, height: 480) }
    }
}

/// What you use most first. Setup and rarely used switches are behind one row.
struct SetupView: View {
    var close: (() -> Void)? = nil
    var onDone: () -> Void
    @State private var saving = false
    @State private var url = SharedConfig.brainURL.isEmpty ? "https://wingman-brain-production.up.railway.app" : SharedConfig.brainURL
    @State private var token = SharedConfig.token
    @AppStorage("alwaysListen") private var alwaysListen = true
    @AppStorage("followUp") private var followUp = true
    @AppStorage("autoUpdate") private var autoUpdate = true
    @AppStorage("speakWhen") private var speak = Speech.When.spoke
    @ObservedObject private var assistant = AssistantState.shared
    @State private var wiping = false
    @State private var wiped = ""
    @AppStorage("flowPolish", store: SharedConfig.defaults) private var polish = false
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    @ObservedObject private var bubble = Bubble.shared
    @ObservedObject private var voice = Voice.shared
    @ObservedObject private var relay = Relay.shared
    @ObservedObject private var control = DeviceControl.shared
    @ObservedObject private var services = Services.shared
    @ObservedObject private var pairing = Pairing.shared
    @ObservedObject private var prefs = Prefs.shared
    @ObservedObject private var feed = HomeFeed.shared
    @State private var check = ""
    @State private var copied = false
    @State private var path: [String] = HomeFeed.shared.opening ?? ["connections", "ais"].filter { $0 == Fixture.scene }
    @Environment(\.openWindow) private var openWindow
    @Environment(\.supportsMultipleWindows) private var multiWindow

    var body: some View {
        NavigationStack(path: $path) {
            Listing {
                Section("Voice") {
                    Picker("Speak answers", selection: $speak) { ForEach(Speech.When.allCases) { Text($0.title).tag($0) } }
                        .onChange(of: speak) { _, now in if now == .never { voice.stopSpeaking() } }
                    Toggle("Listen for “Hey Wingman”", isOn: $alwaysListen)
                        .onChange(of: alwaysListen) { _, _ in Voice.shared.applySettings() }
                    if alwaysListen { Toggle("Keep listening after an answer", isOn: $followUp) }
                    go("voice", "Voice and names", "")
                }
                proactive
                Section {
                    go("ais", "AIs and models", "Yours, on this device, and who does what")
                    go("learned", "What Wingman learned", "")
                    go("lock", "Locking in", "")
                }
                Section("Apps and accounts") {
                    go("apps", "Use my apps", apps)
                    go("connections", "Connections", services.linked.isEmpty ? "Tact, Gmail, GitHub and more" : services.linked.map(\.name).joined(separator: ", "))
                }
                Section {
                    Toggle("Floating bubble", isOn: Binding(get: { bubble.bubbleEnabled }, set: { $0 ? bubble.start() : bubble.stop() }))
                } footer: { Footnote(bubble.problem.isEmpty ? "Shows what Wingman is doing on top of other apps." : bubble.problem) }
                Section {
                    go("memory", "Memory", "")
                    go("rules", "Rules", "")
                }
                Section {
                    if feed.guest { go("me", "My account", "") } else { go("people", "People", "Invite someone to a Wingman of their own") }
                    go("advanced", "Advanced", "Keyboard, second screen, updates and server")
                }
            }
            .navigationDestination(for: String.self) { page($0) }
            .navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
            .toolbar { if let close { ToolbarItem(placement: .confirmationAction) { Button("Done", action: close) } } }
            .task { await assistant.refresh(); await pairing.check() }
            .task { await prefs.load() }
            .onAppear { feed.opening = nil }
            .task { if SharedConfig.configured, services.list.isEmpty { await services.load() } }
        }
        .tint(Palette.signal)
    }

    /// How forward Wingman is. Money, access and public posts always need your yes.
    private var proactive: some View {
        Section {
            Toggle("Look ahead for me", isOn: Binding(get: { prefs.proactive }, set: { prefs.set("proactive", $0) }))
            Picker("Ask me first", selection: Binding(get: { prefs.ask }, set: { prefs.set("ask", $0) })) {
                Text("Only for big things").tag("big")
                Text("Before every send or delete").tag("everything")
            }
            Picker("Quiet at night", selection: Binding(get: { prefs.quiet }, set: { prefs.set("quiet", $0) })) {
                ForEach(Prefs.nights(prefs.quiet), id: \.self) { Text(Prefs.night($0)).tag($0) }
            }
            if !prefs.problem.isEmpty { Text(prefs.problem).font(.callout).foregroundStyle(Palette.bad) }
        } header: { Text("On its own") } footer: { Footnote("Looking ahead, Wingman checks what is going on a few times a day and offers to do what helps. Spending, sharing access and posting in public always need your yes. Reminders ring at night too.") }
            .disabled(!prefs.loaded)
    }

    /// "On" only when all three links really hold.
    private var apps: String {
        if !control.busy.isEmpty { return control.busy }
        if relay.runnerUp { return !pairing.paired ? "Pair it to finish" : relay.connected ? "On" : "Reconnecting" }
        return pairing.paired || control.mounted ? "Turned off" : "Not set up"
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

    private func go(_ id: String, _ title: String, _ detail: String) -> some View {
        NavigationLink(value: id) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(2) }
            }
        }
    }

    @ViewBuilder private func page(_ id: String) -> some View {
        switch id {
        case "connections": ServicesView()
        case "apps": DeviceControlView()
        case "voice": VoicePage()
        case "voices": VoicePicker()
        case "ais": AisView()
        case "learned": LessonsView(who: "wingman-self", name: "Wingman")
        case "lock": LockApps()
        case "people": PeopleView()
        case "me": MyAccountView()
        case "memory": MemoryView()
        case "rules": RulesView()
        case "review": ReviewView(groups: Fixture.review)
        case "brain": BrainPage()
        case "typing": typing
        case "server": server
        default: advanced
        }
    }

    private var advanced: some View {
        Listing {
            Section {
                go("typing", "Dictation and keyboard", flowMode ? "Dictation is on" : "")
                go("brain", "Brain", assistant.active ? "ChatGPT" : "Claude Code")
                go("server", "Server", URL(string: SharedConfig.brainURL)?.host ?? "Not connected")
            }
            Section { Toggle("Update automatically", isOn: $autoUpdate) } footer: { Footnote("When a new version is out, Wingman opens SideStore for you. Tap Install there.") }
            Section {
                if multiWindow { Button("Open the second window") { openWindow(id: "hud") } }
            } header: { Text("Second screen") } footer: { Footnote("On iPad, drag it to your external monitor. On iPhone, plug into a display and it appears there.") }
            Section {
                go("review", "Not started by you", "See what Wingman did on its own and clear it")
                Button("Start fresh", role: .destructive) { wiping = true }
                    .confirmationDialog("Clear everything Wingman remembers and lists?", isPresented: $wiping, titleVisibility: .visible) {
                        Button("Start fresh", role: .destructive) { wipe() }
                    } message: { Text("Memory, history, agents, reminders, drafts and routines go. Rules, sign-ins and pairing stay. A copy is saved on your server first.") }
                if !wiped.isEmpty { Text(wiped).font(.callout) }
            }
        }
        .navigationTitle("Advanced").navigationBarTitleDisplayMode(.inline)
    }

    private var typing: some View {
        Listing {
            Section {
                Toggle("Dictation mode", isOn: $flowMode)
                if flowMode { Toggle("Polish long dictation with AI", isOn: $polish) }
            } footer: { Footnote("What you say is typed into the current text field instead of being done.") }
            Section("Wingman keyboard") {
                Text("In the Settings app: General, Keyboard, Keyboards, Add New Keyboard, Wingman. Then turn on Allow Full Access. Switch to it in any text field and whatever you dictate is typed for you.").font(.callout)
            }
        }
        .navigationTitle("Dictation and keyboard").navigationBarTitleDisplayMode(.inline)
    }

    private var server: some View {
        Listing {
            Section("Connection") {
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
        .navigationTitle("Server").navigationBarTitleDisplayMode(.inline)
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
                check = "Connected."
                onDone()
            } catch { check = error.localizedDescription }
        }
    }
}

/// How it sounds, and the names it has learned to hear.
struct VoicePage: View {
    @ObservedObject private var voice = Voice.shared
    @ObservedObject private var words = Vocabulary.shared
    @AppStorage("speechVoice") private var source = "puck"
    @AppStorage("serverVoice") private var server = VoiceNames.usual
    @AppStorage("airpodsControl") private var airpods = false
    @State private var asked = false

    var body: some View {
        Listing {
            Section {
                NavigationLink(value: "voices") { LabeledContent("Voice", value: source == "device" ? Speech.voice()?.name ?? "" : VoiceNames.title(server)) }
                Button(voice.speaking ? "Stop" : "Hear it now") { voice.speaking ? voice.stopSpeaking() : voice.say("Hi, I’m Wingman. If you can hear this, spoken answers work.") }
                if !voice.speechProblem.isEmpty { Text(voice.speechProblem).font(.callout).foregroundStyle(Palette.bad) }
            }
            Section { Toggle("Press AirPods to talk", isOn: $airpods).onChange(of: airpods) { _, _ in Voice.shared.applySettings() } } footer: { Footnote("This pauses your music.") }
            Section {
                if words.unasked, !asked { Button("Use names from my contacts") { Task { await words.askForContacts(); asked = true } } }
                ForEach(words.lessons) { l in
                    LabeledContent(l.heard, value: l.meant)
                        .swipeActions(allowsFullSwipe: false) { Button("Forget", role: .destructive) { words.forget(l) } }
                }
            } header: { Text("Names") } footer: { Footnote("When a name is heard wrong, edit your request and ask again. Wingman remembers it. Your contacts stay on this device.") }
        }
        .navigationTitle("Voice and names").navigationBarTitleDisplayMode(.inline)
    }
}

/// Everything Wingman keeps about you, in one list: facts, and lessons from your corrections.
struct MemoryView: View {
    private struct Row: Identifiable { let id: String; let key: Int; let kind: String; let body: String }
    @State private var facts: [Row] = []
    @State private var lessons: [Row] = []
    @State private var q = ""
    @State private var fact = ""
    @State private var problem = ""
    @State private var loaded = false

    var body: some View {
        Listing {
            Section {
                HStack {
                    TextField("Remember that I…", text: $fact, axis: .vertical).lineLimit(1...4)
                    Button("Save") { save() }.buttonStyle(.borderedProminent).tint(Palette.button).foregroundStyle(.white).controlSize(.small)
                        .disabled(fact.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            if !problem.isEmpty { Text(problem).foregroundStyle(Palette.bad) }
            if loaded && facts.isEmpty && lessons.isEmpty && problem.isEmpty {
                ContentUnavailableView(q.isEmpty ? "Nothing remembered yet" : "No match", systemImage: "brain.head.profile",
                                       description: Text(q.isEmpty ? "Tell Wingman what you like and how you work." : "Try another word."))
            }
            rows("About you", facts)
            rows("Your corrections", lessons)
        }
        .searchable(text: $q, prompt: "Search memory").onSubmit(of: .search) { Task { await load() } }
        .onChange(of: q) { _, now in if now.isEmpty { Task { await load() } } }
        .navigationTitle("Memory").navigationBarTitleDisplayMode(.inline).task { await load() }.refreshable { await load() }
    }

    @ViewBuilder private func rows(_ title: String, _ list: [Row]) -> some View {
        if !list.isEmpty {
            Section(title) {
                ForEach(list) { row in
                    Text(row.body).textSelection(.enabled)
                        .swipeActions(allowsFullSwipe: false) { Button("Forget", role: .destructive) { forget(row) } }
                }
            }
        }
    }

    private func save() {
        let text = fact.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            do { _ = try await SharedConfig.post("/v1/memory", ["text": text]); fact = ""; await load() }
            catch { problem = error.localizedDescription }
        }
    }
    private func forget(_ row: Row) {
        Task {
            do { _ = try await SharedConfig.post("/v1/context/forget", ["kind": row.kind, "id": row.key]); await load() }
            catch { problem = error.localizedDescription }
        }
    }
    private func parse(_ list: Any?, _ kind: String) -> [Row] {
        (list as? [[String: Any]] ?? []).compactMap { r in
            guard let id = r["id"] as? Int, let body = r["body"] as? String else { return nil }
            return Row(id: kind + String(id), key: id, kind: kind, body: body)
        }
    }
    private func load() async {
        do {
            if q.isEmpty {
                let all = try await SharedConfig.get("/v1/context") as? [String: Any]
                facts = parse(all?["facts"], "fact"); lessons = parse(all?["lessons"], "lesson")
            } else {
                let hits = try await SharedConfig.get("/v1/memory?q=" + (q.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")) as? [[String: Any]] ?? []
                facts = parse(hits.filter { $0["layer"] as? String == "semantic" }, "fact"); lessons = []
            }
            problem = ""
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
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
        .navigationTitle("Rules").navigationBarTitleDisplayMode(.inline).task { await load() }.refreshable { await load() }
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
        .navigationTitle("History").navigationBarTitleDisplayMode(.inline).task { await load() }.refreshable { await load() }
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
        .navigationTitle(item.date.formatted(date: .abbreviated, time: .shortened)).navigationBarTitleDisplayMode(.inline)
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

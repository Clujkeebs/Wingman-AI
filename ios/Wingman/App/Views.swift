import SwiftUI
import PhotosUI

struct RootView: View {
    @State private var configured = SharedConfig.configured
    var body: some View {
        if let size = Fixture.window {
            content.frame(width: size.width, height: size.height).clipShape(RoundedRectangle(cornerRadius: 12))
                .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.gray)
        } else { content }
    }
    @ViewBuilder private var content: some View {
        if Fixture.scene == "setup" || (!configured && !Fixture.on) {
            WelcomeView(onDone: { configured = true; Wiring.start() })
        } else {
            HomeView()
        }
    }
}

/// Settings in the order people look for them. Rarely used switches are one level down.
struct SetupView: View {
    var close: (() -> Void)? = nil
    var onDone: () -> Void
    @State private var saving = false
    @State private var url = SharedConfig.brainURL.isEmpty ? "https://wingman-brain-production.up.railway.app" : SharedConfig.brainURL
    @State private var token = SharedConfig.token
    @AppStorage("alwaysListen") private var alwaysListen = true
    @AppStorage("autoUpdate") private var autoUpdate = true
    @AppStorage("speakWhen") private var speak = Speech.When.spoke
    @AppStorage("speechVoice") private var voiceSource = "puck"
    @ObservedObject private var assistant = AssistantState.shared
    @State private var wiping = false
    @State private var wiped = ""
    @AppStorage("airpodsControl") private var airpods = false
    @AppStorage("flowPolish", store: SharedConfig.defaults) private var polish = false
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    @ObservedObject private var bubble = Bubble.shared
    @ObservedObject private var voice = Voice.shared
    @ObservedObject private var relay = Relay.shared
    @ObservedObject private var control = DeviceControl.shared
    @ObservedObject private var services = Services.shared
    @ObservedObject private var pairing = Pairing.shared
    @State private var check = ""
    @State private var copied = false
    @State private var path: [String] = Fixture.scene == "connections" ? ["connections"] : []
    @Environment(\.openWindow) private var openWindow
    @Environment(\.supportsMultipleWindows) private var multiWindow

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    go("connections", "Connections", services.linked.isEmpty ? "Gmail, GitHub, Notion and more" : services.linked.map(\.name).joined(separator: ", "))
                    go("apps", "Use my apps", apps)
                }
                Section {
                    Picker("Speak answers", selection: $speak) { ForEach(Speech.When.allCases) { Text($0.title).tag($0) } }
                        .onChange(of: speak) { _, now in if now == .never { voice.stopSpeaking() } }
                    if speak != .never {
                        NavigationLink { VoicePicker() } label: { LabeledContent("Voice", value: voiceSource == "device" ? Speech.voice()?.name ?? "" : "Puck") }
                        Button(voice.speaking ? "Stop" : "Hear it now") { voice.speaking ? voice.stopSpeaking() : voice.say("Hi, I’m Wingman. If you can hear this, spoken answers work.") }
                        if !voice.speechProblem.isEmpty { Text(voice.speechProblem).font(.callout).foregroundStyle(.orange) }
                    }
                    Toggle("Listen for “Hey Wingman”", isOn: $alwaysListen)
                        .onChange(of: alwaysListen) { _, _ in Voice.shared.applySettings() }
                    Toggle(isOn: $airpods) { label("Press AirPods to talk", "Pauses your music") }
                        .onChange(of: airpods) { _, _ in Voice.shared.applySettings() }
                }
                Section {
                    go("review", "Not started by you", "See what Wingman did on its own and clear it")
                    NavigationLink("Memory") { MemoryView() }
                    NavigationLink("Rules") { RulesView() }
                    Button("Start fresh", role: .destructive) { wiping = true }
                        .confirmationDialog("Clear everything Wingman remembers and lists?", isPresented: $wiping, titleVisibility: .visible) {
                            Button("Start fresh", role: .destructive) { wipe() }
                        } message: { Text("Memory, history, projects, reminders, drafts and routines go. Rules, sign-ins and pairing stay. A copy is saved on your brain first.") }
                    if !wiped.isEmpty { Text(wiped).font(.callout) }
                }
                Section {
                    go("brain", "Brain", assistant.active ? "ChatGPT" : "Claude Code")
                    go("typing", "Dictation and keyboard", flowMode ? "Dictation is on" : "")
                    go("screens", "Bubble and second screen", bubble.bubbleEnabled ? "Bubble is on" : "")
                    go("server", "Server", URL(string: SharedConfig.brainURL)?.host ?? "Not connected")
                }
            }
            .navigationDestination(for: String.self) { page($0) }
            .navigationTitle("Settings").navigationBarTitleDisplayMode(.inline).tint(Palette.signal)
            .toolbar { if let close { ToolbarItem(placement: .confirmationAction) { Button("Done", action: close) } } }
            .task { await assistant.refresh(); await pairing.check() }
            .task { if SharedConfig.configured, services.list.isEmpty { await services.load() } }
        }
    }

    /// "On" only when all three links really hold.
    private var apps: String {
        if !control.busy.isEmpty { return control.busy }
        if relay.runnerUp { return !pairing.paired ? "Pair it to finish" : relay.connected ? "On" : "Reconnecting" }
        return pairing.paired || control.mounted ? "The helper isn’t running" : "Not set up"
    }

    private func wipe() {
        Task {
            do {
                _ = try await SharedConfig.post("/v1/wipe", ["confirm": "wipe"])
                Brain.shared.requests.removeAll(where: \.finished)
                await HomeFeed.shared.load()
                wiped = "Done. You’re starting fresh."
            } catch { wiped = error.localizedDescription }
        }
    }

    private func label(_ title: String, _ detail: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
            if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(.secondary).lineLimit(2) }
        }
    }
    private func go(_ id: String, _ title: String, _ detail: String) -> some View {
        NavigationLink(value: id) { label(title, detail) }
    }

    @ViewBuilder private func page(_ id: String) -> some View {
        switch id {
        case "connections": ServicesView()
        case "apps": DeviceControlView()
        case "review": ReviewView(groups: Fixture.review)
        case "brain":
            BrainPage()
        case "typing":
            Form {
                Section {
                    Toggle("Dictation mode", isOn: $flowMode)
                    if flowMode { Toggle("Polish long dictation with AI", isOn: $polish) }
                } footer: { Text("What you say is typed into the current text field instead of being done.") }
                Section("Wingman keyboard") {
                    Text("In the Settings app: General, Keyboard, Keyboards, Add New Keyboard, Wingman. Then turn on Allow Full Access. Switch to it in any text field and whatever you dictate is typed for you.").font(.callout)
                }
            }.navigationTitle("Dictation and keyboard")
        case "screens":
            Form {
                Section { Toggle("Floating bubble", isOn: Binding(get: { bubble.bubbleEnabled }, set: { $0 ? bubble.start() : bubble.stop() })) } footer: { Text(bubble.problem.isEmpty ? "Shows what Wingman is doing on top of other apps." : bubble.problem) }
                Section { Toggle("Update automatically", isOn: $autoUpdate) } footer: { Text("When a new version is out, Wingman opens SideStore for you. Tap Install there.") }
                Section("Second screen") {
                    if multiWindow { Button("Open the second window") { openWindow(id: "hud") } }
                    Text("On iPad, drag it to your external monitor. On iPhone, plug into a display and it appears there.").font(.callout)
                }
            }.navigationTitle("Bubble and second screen")
        default:
            Form {
                connection
                if SharedConfig.configured {
                    Section {
                        Button(copied ? "Copied" : "Copy Claude connector link") {
                            Task {
                                guard let link = (await Brain.shared.get("/v1/connector") as? [String: Any])?["url"] as? String else { check = "Couldn’t get the link."; return }
                                UIPasteboard.general.string = link
                                copied = true
                            }
                        }
                    } header: { Text("Use Wingman in Claude") } footer: { Text("Add it as a custom connector. The link works like a password, so don’t share it.") }
                }
            }.navigationTitle("Server")
        }
    }

    private var connection: some View {
                Section("Connection") {
                    TextField("https://wingman-brain-production.up.railway.app", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    SecureField("Owner key", text: $token)
                    Button(saving ? "Checking…" : "Save and connect") {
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
                    }.disabled(saving || token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    if !check.isEmpty { Text(check).font(.callout) }
                }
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
        List {
            Section {
                HStack {
                    TextField("Remember that I…", text: $fact, axis: .vertical).lineLimit(1...4)
                    Button("Save") { save() }.buttonStyle(.borderedProminent).tint(Palette.accentDeep).controlSize(.small)
                        .disabled(fact.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            if !problem.isEmpty { Text(problem).foregroundStyle(.orange) }
            if loaded && facts.isEmpty && lessons.isEmpty && problem.isEmpty {
                ContentUnavailableView(q.isEmpty ? "Nothing remembered yet" : "No match", systemImage: "brain.head.profile",
                                       description: Text(q.isEmpty ? "Tell Wingman what you like and how you work." : "Try another word."))
            }
            rows("About you", facts)
            rows("Your corrections", lessons)
        }
        .searchable(text: $q, prompt: "Search memory").onSubmit(of: .search) { Task { await load() } }
        .onChange(of: q) { _, now in if now.isEmpty { Task { await load() } } }
        .navigationTitle("Memory").task { await load() }.refreshable { await load() }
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
        List {
            if !problem.isEmpty { Text(problem).foregroundStyle(.orange) }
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
            } footer: { if !rules.isEmpty { Text("Rules apply to everything Wingman does, including background work.") } }
        }
        .navigationTitle("Rules").task { await load() }.refreshable { await load() }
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
        List {
            if !problem.isEmpty { Text(problem).foregroundStyle(.orange) }
            if loaded && days.isEmpty && problem.isEmpty {
                ContentUnavailableView(q.isEmpty ? "Nothing yet" : "No match", systemImage: "clock")
            }
            ForEach(days, id: \.day) { group in
                Section(group.day.formatted(date: .complete, time: .omitted)) {
                    ForEach(group.items) { item in
                        NavigationLink { detail(item) } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(item.text).lineLimit(2)
                                if !item.reply.isEmpty { Text(Speech.plain(item.reply)).font(.subheadline).foregroundStyle(.secondary).lineLimit(2) }
                                HStack(spacing: 6) {
                                    Text(item.date.formatted(date: .omitted, time: .shortened))
                                    if !item.from.isEmpty { Text(item.from).fontWeight(.semibold) }
                                    if !item.ok { Text("Didn’t finish").foregroundStyle(.orange) }
                                }
                                .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
        }
        .searchable(text: $q, prompt: "Search history")
        .navigationTitle("History").task { await load() }.refreshable { await load() }
    }
    private func detail(_ item: PastTask) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text(item.text).font(.title3.weight(.semibold)).textSelection(.enabled)
                if item.reply.isEmpty { Text("No answer was saved.").foregroundStyle(.secondary) } else { Formatted(source: item.reply) }
            }
            .padding(20).frame(maxWidth: 720, alignment: .leading).frame(maxWidth: .infinity)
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

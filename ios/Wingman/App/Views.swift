import SwiftUI
import PhotosUI

struct RootView: View {
    @State private var configured = SharedConfig.configured
    var body: some View {
        if Fixture.scene == "setup" || (!configured && !Fixture.on) {
            WelcomeView(onDone: { configured = true; Wiring.start() })
        } else {
            HomeView()
        }
    }
}

struct RunnerHelp: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("The iPad runner isn't up").font(.headline)
            Text("After a restart: 1) connect LocalDevVPN, 2) mount the developer image (Setup → Developer image), 3) tap the iCTRL Runner icon. Wingman reconnects by itself.").font(.callout)
            HStack {
                Button("Open LocalDevVPN") { UIApplication.shared.open(URL(string: "localdevvpn://")!) }
                Button("Open StikDebug") { UIApplication.shared.open(URL(string: "stikdebug://")!) }
            }.buttonStyle(.bordered)
        }.padding().background(.yellow.opacity(0.15), in: RoundedRectangle(cornerRadius: 12))
    }
}

struct SetupView: View {
    var close: (() -> Void)? = nil
    var onDone: () -> Void
    @State private var saving = false
    @State private var url = SharedConfig.brainURL.isEmpty ? "https://wingman-brain-production.up.railway.app" : SharedConfig.brainURL
    @State private var token = SharedConfig.token
    @AppStorage("alwaysListen") private var alwaysListen = true
    @AppStorage("speakReplies") private var speakReplies = true
    @AppStorage("airpodsControl") private var airpods = false
    @AppStorage("flowPolish", store: SharedConfig.defaults) private var polish = false
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var codex = false
    @ObservedObject private var bubble = Bubble.shared
    @State private var check = ""
    @Environment(\.openWindow) private var openWindow
    @Environment(\.supportsMultipleWindows) private var multiWindow
    var body: some View {
        NavigationStack {
            Form {
                if !SharedConfig.configured { connection }
                if SharedConfig.configured {
                    Section {
                        Toggle("Answer with ChatGPT", isOn: $codex)
                        Toggle("Dictation mode", isOn: $flowMode)
                        if flowMode { Toggle("Polish long dictation with AI", isOn: $polish) }
                        Toggle("Floating bubble", isOn: Binding(get: { bubble.active }, set: { $0 ? bubble.start() : bubble.stop() }))
                    } header: { Text("How you talk to Wingman") } footer: {
                        Text("ChatGPT answers are read-only and can include a photo. Dictation types what you say into the current text field instead of running it as a request.")
                    }
                    ChatGPTSection()
                    AssistantSection()
                    DeviceSection()
                    Section("Personalization") {
                        NavigationLink("Memory") { MemoryView() }
                        NavigationLink("Rules") { RulesView() }
                    }
                }
                Section("Listening") {
                    Toggle("Always listen for \"Hey Wingman\"", isOn: $alwaysListen)
                        .onChange(of: alwaysListen) { _, _ in Voice.shared.applySettings() }
                    Toggle("AirPods press talks to Wingman (pauses your music)", isOn: $airpods)
                        .onChange(of: airpods) { _, _ in Voice.shared.applySettings() }
                    Toggle("Speak replies", isOn: $speakReplies)
                }
                #if WINGMAN_DDI
                Section("Developer image (after every restart)") { NavigationLink("Mount without a Mac") { DDIMountView() } }
                #endif
                Section("Second screen") {
                    if multiWindow { Button("Open the HUD window") { openWindow(id: "hud") } }
                    Text("On iPad, drag the HUD window to your external monitor. On iPhone, plug into a display and Wingman shows the HUD there instead of mirroring.").font(.callout)
                }
                Section("Flow keyboard") {
                    Text("Settings → General → Keyboard → Keyboards → Add New Keyboard → Wingman, then turn on Allow Full Access (it only talks to your brain). In any text field, switch to it: whatever you dictate to Wingman in Flow mode appears there and is inserted for you.").font(.callout)
                }
                Section("Use from anywhere") {
                    Text("Claude chats: add a custom connector with the URL from GET /v1/connector. Claude Code: claude mcp add --transport http wingman-hands <brain>/mcp/hands --header \"Authorization: Bearer <token>\".").font(.callout)
                }
                if SharedConfig.configured { connection }
            }
            .navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
            .toolbar { if let close { ToolbarItem(placement: .confirmationAction) { Button("Done", action: close) } } }
        }
    }

    private var connection: some View {
                Section("Connection") {
                    TextField("https://wingman-brain-production.up.railway.app", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    SecureField("Owner token (WINGMAN_TOKEN on Railway)", text: $token)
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

struct ReportsView: View {
    @State private var done: [[String: Any]] = []
    @State private var needs: [[String: Any]] = []
    var body: some View {
        Group {
            List {
                Section("Needs you") { ForEach(needs.indices, id: \.self) { i in Text(needs[i]["text"] as? String ?? "") } }
                Section("Done for you (24h)") { ForEach(done.indices, id: \.self) { i in VStack(alignment: .leading) { Text(done[i]["text"] as? String ?? ""); if let p = done[i]["proof"] as? String { Text(p).font(.caption).foregroundStyle(.secondary) } } } }
            }.navigationTitle("Reports").refreshable { await load() }.task { await load() }
        }
    }
    func load() async { let r = await Brain.shared.get("/v1/reports") as? [String: Any]; done = r?["done"] as? [[String: Any]] ?? []; needs = r?["needs"] as? [[String: Any]] ?? [] }
}

struct MemoryView: View {
    @State private var items: [[String: Any]] = []
    @State private var q = ""
    var body: some View {
        Group {
            List(items.indices, id: \.self) { i in VStack(alignment: .leading) { Text(items[i]["body"] as? String ?? ""); Text(items[i]["layer"] as? String ?? "").font(.caption).foregroundStyle(.secondary) } }
                .searchable(text: $q).onSubmit(of: .search) { Task { await load() } }
                .navigationTitle("Memory").task { await load() }.refreshable { await load() }
        }
    }
    func load() async { items = await Brain.shared.get("/v1/memory" + (q.isEmpty ? "" : "?q=" + (q.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""))) as? [[String: Any]] ?? [] }
}

struct RulesView: View {
    @State private var rules: [[String: Any]] = []
    var body: some View {
        Group {
            List(rules.indices, id: \.self) { i in
                HStack { VStack(alignment: .leading) { Text(rules[i]["text"] as? String ?? ""); Text(rules[i]["effect"] as? String ?? "").font(.caption) }; Spacer(); Text((rules[i]["active"] as? Int) == 1 ? "on" : "off").foregroundStyle(.secondary) }
            }.navigationTitle("Rule cards").task { await load() }.refreshable { await load() }
        }
    }
    func load() async { rules = await Brain.shared.get("/v1/rules") as? [[String: Any]] ?? [] }
}

struct HistoryView: View {
    @State private var tasks: [[String: Any]] = []
    var body: some View {
        Group {
            List(tasks.indices, id: \.self) { i in
                let t = tasks[i]
                VStack(alignment: .leading) {
                    Text(t["text"] as? String ?? "")
                    if let answer = t["reply"] as? String ?? t["error"] as? String, !answer.isEmpty {
                        Text(answer).textSelection(.enabled).foregroundStyle(.secondary)
                        ShareLink(item: answer)
                    }
                    Text("\(t["lane"] as? String ?? "") · ack \(Int((t["ack_ms"] as? Double) ?? 0)) ms · done \(Int((t["done_ms"] as? Double) ?? 0)) ms · \((t["ok"] as? Int) == 1 ? "ok" : "not done")").font(.caption).foregroundStyle(.secondary)
                }
            }.navigationTitle("History").task { await load() }.refreshable { await load() }
        }
    }
    func load() async { tasks = await Brain.shared.get("/v1/tasks?n=100") as? [[String: Any]] ?? [] }
}

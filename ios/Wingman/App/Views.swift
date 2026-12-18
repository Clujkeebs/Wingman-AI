import SwiftUI

struct RootView: View {
    @EnvironmentObject var brain: Brain
    @State private var configured = SharedConfig.configured
    var body: some View {
        if !configured { SetupView(onDone: { configured = true; Wiring.start() }) }
        else {
            TabView {
                DotView().tabItem { Label("Wingman", systemImage: "circle.fill") }
                ReportsView().tabItem { Label("Reports", systemImage: "checklist") }
                MemoryView().tabItem { Label("Memory", systemImage: "brain") }
                RulesView().tabItem { Label("Rules", systemImage: "hand.raised") }
                HistoryView().tabItem { Label("History", systemImage: "clock") }
                SetupView(onDone: { Wiring.start() }).tabItem { Label("Setup", systemImage: "gearshape") }
            }
        }
    }
}

struct DotView: View {
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @EnvironmentObject var relay: Relay
    @EnvironmentObject var bubble: Bubble
    @State private var typed = ""
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    var color: Color { switch voice.mode == .command ? "listening" : brain.state { case "listening": .blue; case "working": .orange; case "needs-you": .red; case "done": .green; default: .gray } }
    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                Picker("Mode", selection: $flowMode) { Text("Command").tag(false); Text("Flow").tag(true) }
                    .pickerStyle(.segmented).frame(maxWidth: 320)
                    .accessibilityHint("Flow types what you say where the cursor is")
                Button { voice.talk() } label: {
                    Circle().fill(color.gradient).frame(width: 140, height: 140).shadow(color: color.opacity(0.6), radius: 24)
                        .overlay(Image(systemName: voice.mode == .command ? "waveform" : "mic.fill").font(.system(size: 44)).foregroundStyle(.white))
                }.buttonStyle(.plain).accessibilityLabel("Talk to Wingman")
                Text(voice.mode == .command ? (voice.transcript.isEmpty ? "Listening…" : voice.transcript) : brain.statusText).font(.title3).multilineTextAlignment(.center)
                HStack(spacing: 24) {
                    Metric("Got it", brain.lastAckMs.map { "\(Int($0)) ms" } ?? "–")
                    Metric("Done", brain.lastDoneMs.map { $0 > 2000 ? String(format: "%.1f s", $0 / 1000) : "\(Int($0)) ms" } ?? "–")
                    Metric("Brain", brain.connected ? "on" : "off")
                    Metric("iPad link", relay.connected ? (relay.runnerUp ? "ready" : "no runner") : "off")
                }
                if flowMode {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Flow").font(.headline)
                        Text(brain.lastFlow.isEmpty ? "Talk and it gets typed where your cursor is, without the ums and with your corrections applied. With no runner, it goes to the clipboard and the Wingman keyboard." : brain.lastFlow)
                            .foregroundStyle(brain.lastFlow.isEmpty ? .secondary : .primary).textSelection(.enabled)
                        if !brain.lastFlowNote.isEmpty { Text(brain.lastFlowNote).font(.caption).foregroundStyle(.secondary) }
                        if !brain.lastFlow.isEmpty { Button("Copy") { UIPasteboard.general.string = brain.lastFlow }.buttonStyle(.bordered) }
                    }.padding().frame(maxWidth: .infinity, alignment: .leading).background(.thinMaterial, in: RoundedRectangle(cornerRadius: 14))
                }
                ForEach(brain.confirms) { c in
                    Card(title: "Needs your OK", text: c.text, sub: c.because.joined(separator: " · ")) { brain.answer(c, true) } no: { brain.answer(c, false) }
                }
                ForEach(brain.rules) { r in
                    Card(title: "New rule card (\(r.effect))", text: r.text, sub: nil) { brain.answer(r, true) } no: { brain.answer(r, false) }
                }
                HStack {
                    TextField(flowMode ? "Type to clean up" : "Type a command", text: $typed).textFieldStyle(.roundedBorder).onSubmit { flowMode ? brain.dictate(typed) : brain.say(typed); typed = "" }
                    Button(flowMode ? "Clean up" : "Send") { flowMode ? brain.dictate(typed) : brain.say(typed); typed = "" }
                }
                HStack {
                    Button(bubble.active ? "Hide bubble" : "Float bubble") { bubble.active ? bubble.stop() : bubble.start() }.buttonStyle(.bordered)
                    Button(role: .destructive) { brain.kill() } label: { Label("Stop everything", systemImage: "stop.circle.fill") }.buttonStyle(.borderedProminent)
                }
                BubbleLayerView().frame(width: 240, height: 68).opacity(0.01) // PiP source; invisible inline
                if !relay.runnerUp { RunnerHelp() }
            }.padding(24).frame(maxWidth: 700)
        }
    }
}

struct Metric: View {
    let label: String, value: String
    init(_ l: String, _ v: String) { label = l; value = v }
    var body: some View { VStack { Text(value).font(.headline.monospacedDigit()); Text(label).font(.caption).foregroundStyle(.secondary) } }
}

struct Card: View {
    let title: String, text: String, sub: String?
    let yes: () -> Void, no: () -> Void
    init(title: String, text: String, sub: String?, yes: @escaping () -> Void, no: @escaping () -> Void) { self.title = title; self.text = text; self.sub = sub; self.yes = yes; self.no = no }
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.headline)
            Text(text)
            if let sub, !sub.isEmpty { Text(sub).font(.caption).foregroundStyle(.secondary) }
            HStack { Button("Approve", action: yes).buttonStyle(.borderedProminent); Button("No", role: .destructive, action: no).buttonStyle(.bordered) }
        }.padding().frame(maxWidth: .infinity, alignment: .leading).background(.thinMaterial, in: RoundedRectangle(cornerRadius: 14))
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
    var onDone: () -> Void
    @State private var url = SharedConfig.brainURL
    @State private var token = SharedConfig.token
    @AppStorage("alwaysListen") private var alwaysListen = true
    @AppStorage("airpodsControl") private var airpods = false
    @State private var check = ""
    @Environment(\.openWindow) private var openWindow
    @Environment(\.supportsMultipleWindows) private var multiWindow
    var body: some View {
        NavigationStack {
            Form {
                Section("Brain") {
                    TextField("https://wingman-brain-production.up.railway.app", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    SecureField("Owner token (WINGMAN_TOKEN on Railway)", text: $token)
                    Button("Save and connect") {
                        SharedConfig.brainURL = url; SharedConfig.token = token
                        Task { let r = await Brain.shared.get("/v1/status") as? [String: Any]; check = r?["status"] as? String ?? "Could not reach the brain with that token."; if r != nil { onDone() } }
                    }
                    if !check.isEmpty { Text(check).font(.callout) }
                }
                Section("Listening") {
                    Toggle("Always listen for \"Hey Wingman\"", isOn: $alwaysListen)
                    Toggle("AirPods press talks to Wingman (pauses your music)", isOn: $airpods)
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
                Section("This device") {
                    LabeledContent("Name on the brain", value: SharedConfig.deviceName)
                    Text("Say \"on my phone\" or \"on the iPad\" to pick a device. Pair each one once from the web dot (Devices → Pair).").font(.callout)
                }
                Section("Use from anywhere") {
                    Text("Claude chats: add a custom connector with the URL from GET /v1/connector. Claude Code: claude mcp add --transport http wingman-hands <brain>/mcp/hands --header \"Authorization: Bearer <token>\".").font(.callout)
                }
            }.navigationTitle("Setup")
        }
    }
}

struct ReportsView: View {
    @State private var done: [[String: Any]] = []
    @State private var needs: [[String: Any]] = []
    var body: some View {
        NavigationStack {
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
        NavigationStack {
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
        NavigationStack {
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
        NavigationStack {
            List(tasks.indices, id: \.self) { i in
                let t = tasks[i]
                VStack(alignment: .leading) {
                    Text(t["text"] as? String ?? "")
                    Text("\(t["lane"] as? String ?? "") · ack \(Int((t["ack_ms"] as? Double) ?? 0)) ms · done \(Int((t["done_ms"] as? Double) ?? 0)) ms · \((t["ok"] as? Int) == 1 ? "ok" : "not done")").font(.caption).foregroundStyle(.secondary)
                }
            }.navigationTitle("History").task { await load() }.refreshable { await load() }
        }
    }
    func load() async { tasks = await Brain.shared.get("/v1/tasks?n=100") as? [[String: Any]] ?? [] }
}

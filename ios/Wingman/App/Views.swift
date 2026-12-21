import SwiftUI
import PhotosUI

struct RootView: View {
    @EnvironmentObject var brain: Brain
    @State private var configured = SharedConfig.configured
    var body: some View {
        if !configured { SetupView(onDone: { configured = true; Wiring.start() }) }
        else {
            TabView {
                DotView().tabItem { Label("Wingman", systemImage: "circle.fill") }
                ReportsView().tabItem { Label("Reports", systemImage: "checklist") }
                RunsView().tabItem { Label("Runs", systemImage: "list.bullet.rectangle") }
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
    @ObservedObject private var assistant = AssistantState.shared
    @Environment(\.scenePhase) private var phase
    @EnvironmentObject var bubble: Bubble
    @State private var typed = ""
    @State private var showAccount = false
    @State private var newChat = false
    @State private var showDevices = false
    @State private var picture: PhotosPickerItem?
    @State private var jpeg: Data?
    @State private var preparing = false
    @AppStorage("flowPolish", store: SharedConfig.defaults) private var polish = false
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var codex = true
    @FocusState private var editing: Bool
    private var mode: Binding<Int> {
        Binding(get: { flowMode ? 2 : codex ? 1 : 0 }, set: { value in
            voice.cancelCommand()
            picture = nil; jpeg = nil
            flowMode = value == 2
            codex = value == 1
        })
    }
    private var listening: Bool { voice.mode == .command }
    private var accent: Color { listening ? .red : Color(red: 1, green: 0.62, blue: 0.22) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    Picker("Mode", selection: mode) {
                        Text("Command").tag(0)
                        Text("Ask").tag(1)
                        Text("Flow").tag(2)
                    }.pickerStyle(.segmented)
                    HStack {
                        Label(brain.connected ? "Live" : "Reconnecting", systemImage: brain.connected ? "bolt.fill" : "arrow.triangle.2.circlepath")
                            .foregroundStyle(brain.connected ? Color.green : Color.orange)
                        Spacer()
                        Button { showDevices = true } label: {
                            Label(relay.runnerUp && relay.connected ? "Runner online" : "Device setup", systemImage: "ipad.and.iphone")
                        }
                    }.font(.caption.weight(.medium))
                    if !flowMode && !codex {
                        HStack {
                            Button { showAccount = true } label: {
                                Label(assistant.title, systemImage: assistant.active ? "checkmark.circle.fill" : "person.crop.circle")
                            }
                            Spacer()
                            NavigationLink { ContextView() } label: { Label("Context", systemImage: "brain.head.profile") }
                        }.font(.subheadline.weight(.medium))
                    }
                    if !brain.notice.isEmpty {
                        Button { brain.notice = "" } label: { Label(brain.notice, systemImage: "xmark.circle") }
                    }
                    ForEach(brain.confirms) { c in
                        Card(title: "Needs your OK", text: c.text, sub: c.because.joined(separator: " · ")) { brain.answer(c, true) } no: { brain.answer(c, false) }
                    }
                    ForEach(brain.rules) { r in
                        Card(title: "New rule (\(r.effect))", text: r.text, sub: nil) { brain.answer(r, true) } no: { brain.answer(r, false) }
                    }
                    if !voice.problem.isEmpty { Text(voice.problem).font(.callout).foregroundStyle(.orange) }
                    if flowMode {
                        Toggle("Polish longer dictation with AI", isOn: $polish)
                        Text(brain.lastFlow.isEmpty ? "Dictate to the current field. If the runner is offline, Wingman copies your text." : brain.lastFlow)
                            .textSelection(.enabled)
                        Text(brain.lastFlowNote).font(.caption).foregroundStyle(.secondary)
                        if !brain.lastFlow.isEmpty { Button("Copy") { UIPasteboard.general.string = brain.lastFlow } }
                    } else {
                        if codex {
                            HStack {
                                Button { showAccount = true } label: { Label(assistant.connected ? "ChatGPT connected" : "Connect ChatGPT", systemImage: assistant.connected ? "checkmark.circle.fill" : "person.crop.circle") }
                                Spacer()
                                Button("New chat") { newChat = true }
                                    .disabled(brain.requests.contains { $0.codex && !$0.finished && !$0.uncertain })
                            }.font(.subheadline)
                            Text("Read-only answers and photo questions. Switch to Command for device actions.")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                        if brain.requests.isEmpty {
                            if codex {
                                VStack(spacing: 12) {
                                    Text("Ask Wingman").font(.title2.weight(.semibold))
                                    if assistant.connected {
                                        Text("Start with one question. Type it or tap the microphone.")
                                            .foregroundStyle(.secondary).multilineTextAlignment(.center)
                                        Button("Try a planning question") {
                                            typed = "Give me a three-step plan to review tomorrow’s priorities in 15 minutes."
                                            editing = true
                                        }.buttonStyle(.bordered)
                                    } else {
                                        Text("Connect ChatGPT to ask questions. No device runner is needed.")
                                            .foregroundStyle(.secondary).multilineTextAlignment(.center)
                                        Button("Connect ChatGPT") { showAccount = true }.buttonStyle(.borderedProminent)
                                    }
                                }.padding(.vertical, 18)
                            } else {
                                Text(brain.statusText).font(.title3).multilineTextAlignment(.center).padding(.vertical, 18)
                                StarterActions { suggestion in
                                    typed = suggestion
                                    editing = true
                                }
                            }
                        }
                        ForEach(brain.requests) { request in
                            RequestView(request: request) {
                                mode.wrappedValue = request.codex ? 1 : 0
                                typed = request.text
                                editing = true
                            }
                        }
                    }
                }.padding().frame(maxWidth: 720).frame(maxWidth: .infinity)
            }
            .sheet(isPresented: $showAccount) {
                NavigationStack {
                    Form { ChatGPTSection(); AssistantSection() }.navigationTitle("Assistant")
                        .toolbar { Button("Done") { showAccount = false } }
                }
            }
            .sheet(isPresented: $showDevices) {
                NavigationStack {
                    Form { DeviceSection() }.navigationTitle("This device")
                        .toolbar { Button("Done") { showDevices = false } }
                }
            }
            .confirmationDialog("Start a new ChatGPT conversation? Previous answers stay in History.", isPresented: $newChat) {
                Button("Start new chat") { picture = nil; jpeg = nil; brain.newChat() }
            }
            .task(id: phase) { if phase == .active { await assistant.refresh() } }
            .task(id: picture) { await prepareImage() }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await brain.recover() }
            .safeAreaInset(edge: .bottom) { inputBar }
            .background { BubbleLayerView().frame(width: 240, height: 68).opacity(0.01) }
            .navigationTitle("Wingman").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { bubble.active ? bubble.stop() : bubble.start() } label: {
                        Label(bubble.active ? "Hide bubble" : "Float bubble", systemImage: bubble.active ? "pip.exit" : "pip.enter")
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button(role: .destructive) { brain.kill() } label: {
                        Label("Stop all", systemImage: "stop.circle.fill").foregroundStyle(.red)
                    }.accessibilityLabel("Stop everything and pause Autopilot")
                }
            }
        }
    }

    private func prepareImage() async {
        jpeg = nil
        guard let selected = picture else { preparing = false; return }
        preparing = true
        let data = try? await selected.loadTransferable(type: Data.self)
        let resized = await Task.detached(priority: .userInitiated) { data.flatMap(WingmanPhoto.jpeg) }.value
        guard !Task.isCancelled, picture == selected else { return }
        preparing = false
        jpeg = resized
        if jpeg == nil { picture = nil; brain.notice = "Couldn’t prepare that image. Try another photo." }
    }

    private var inputBar: some View {
        VStack(spacing: 10) {
            if codex && !flowMode, picture != nil {
                HStack {
                    if let jpeg, let preview = UIImage(data: jpeg) {
                        Image(uiImage: preview).resizable().scaledToFit().frame(width: 58, height: 58)
                        Text("Included with your next typed question").font(.caption)
                    } else { ProgressView("Preparing image…") }
                    Spacer()
                    Button("Remove") { picture = nil; jpeg = nil }
                }
            }
            if listening {
                HStack {
                    Text(voice.transcript.isEmpty ? "Listening…" : voice.transcript).lineLimit(5)
                    Spacer()
                    Button("Cancel") { voice.cancelCommand() }
                }
            }
            HStack(spacing: 12) {
                Button { editing = false; voice.talk() } label: {
                    Image(systemName: listening ? "stop.fill" : "mic.fill")
                        .font(.title2).foregroundStyle(.black).frame(width: 58, height: 58).background(accent.gradient, in: Circle())
                }.accessibilityLabel(listening ? "Finish and send" : "Talk")
                if codex && !flowMode {
                    PhotosPicker(selection: $picture, matching: .images) {
                        Image(systemName: "photo").font(.title3).frame(minWidth: 34, minHeight: 44)
                    }.accessibilityLabel("Attach a screenshot or photo")
                }
                TextField(flowMode ? "Text to clean up" : codex ? "Ask ChatGPT" : "Give a command", text: $typed, axis: .vertical)
                    .lineLimit(1...6).focused($editing).disabled(listening)
                Button {
                    if flowMode { brain.dictate(typed) } else { brain.say(typed, codex: codex, jpeg: codex ? jpeg : nil) }
                    typed = ""; editing = false; picture = nil; jpeg = nil
                } label: { Image(systemName: "arrow.up.circle.fill").font(.largeTitle) }
                    .disabled((picture != nil && jpeg == nil) || preparing || listening || typed.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .accessibilityLabel("Send")
            }
        }.padding().frame(maxWidth: 720).frame(maxWidth: .infinity).background(.regularMaterial)
    }
}

struct RequestView: View {
    let request: Brain.Request
    let edit: () -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(request.codex ? "ChatGPT · Codex" : "Wingman").font(.subheadline.bold())
                Spacer()
                if !request.finished && !request.uncertain { ProgressView().controlSize(.small) }
                Text(request.progress).font(.caption).foregroundStyle(request.failed || request.uncertain ? Color.orange : Color.secondary)
            }
            Text(request.text).foregroundStyle(.secondary).textSelection(.enabled)
            if !request.reply.isEmpty { Text(request.reply).textSelection(.enabled) }
            HStack(spacing: 18) {
                Button("Edit", action: edit)
                if request.finished && !request.reply.isEmpty {
                    Button("Copy") { UIPasteboard.general.string = request.reply }
                    ShareLink(item: request.reply)
                }
            }.font(.subheadline)
        }.padding().frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 18))
    }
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
    @State private var saving = false
    @State private var url = SharedConfig.brainURL.isEmpty ? SharedConfig.defaultBrainURL : SharedConfig.brainURL
    @State private var token = SharedConfig.token
    @AppStorage("alwaysListen") private var alwaysListen = false
    @AppStorage("speakReplies") private var speakReplies = true
    @AppStorage("airpodsControl") private var airpods = false
    @State private var check = ""
    @State private var customServer = SharedConfig.configured && SharedConfig.brainURL != SharedConfig.defaultBrainURL
    @Environment(\.openWindow) private var openWindow
    @Environment(\.supportsMultipleWindows) private var multiWindow
    var body: some View {
        NavigationStack {
            Form {
                if !SharedConfig.configured {
                    Section {
                        Label("1. Connect your private server", systemImage: "lock.shield")
                        Label("2. Connect ChatGPT in Wingman", systemImage: "sparkles")
                        Label("3. Tap Talk or type a question", systemImage: "mic")
                    } header: {
                        Text("Get Wingman running")
                    } footer: {
                        Text("A device runner is not needed for voice questions. Wingman only asks for microphone access when you use voice.")
                    }
                }
                Section("Private server") {
                    if !customServer {
                        LabeledContent("Server", value: "Wingman on Railway")
                    }
                    Toggle("Use a custom server", isOn: $customServer)
                    if customServer {
                        TextField("Server URL", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                        Text("Only change this if you operate a different Wingman server. The owner key is sent to that server.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    SecureField("Owner key", text: $token).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Text("Find WINGMAN_TOKEN in the wingman-brain service’s Railway Variables. Don’t send it in chat.")
                        .font(.footnote).foregroundStyle(.secondary)
                    Button(saving ? "Checking…" : "Save and connect") {
                        saving = true
                        let address = customServer ? url : SharedConfig.defaultBrainURL, key = token.trimmingCharacters(in: .whitespacesAndNewlines)
                        Task {
                            defer { saving = false }
                            do {
                                let base = try await SharedConfig.verify(address, key: key)
                                guard address == (customServer ? url : SharedConfig.defaultBrainURL), key == token.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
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
                if SharedConfig.configured {
                    ChatGPTSection()
                    AssistantSection()
                    DeviceSection()
                    Section("Personalization") {
                        NavigationLink("Memory") { MemoryView() }
                        NavigationLink("Rules") { RulesView() }
                    }
                }
                if SharedConfig.configured {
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

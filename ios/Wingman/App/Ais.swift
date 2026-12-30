// Your own AIs: add a service with its key, pick a model, and say what each is for. Keys go to your server and never come back.
import SwiftUI

struct OwnAi: Identifiable, Equatable {
    let id: Int, preset: String, name: String, model: String, key: String, ok: Bool, why: String, agents: Bool, free: Bool
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? Int, let name = r["name"] as? String else { return nil }
        self.id = id; self.name = name; preset = r["preset"] as? String ?? ""; model = r["model"] as? String ?? ""; key = r["key"] as? String ?? ""
        ok = r["ok"] as? Bool ?? false; why = r["why"] as? String ?? ""; agents = r["agents"] as? Bool ?? false; free = r["free"] as? Bool ?? false
    }
    var speaks: Bool { preset == "openai" || preset == "elevenlabs" }
}
struct AiPreset: Identifiable, Equatable {
    let id: String, name: String, keys: URL?, agents: Bool
    /// Costs nothing and needs no key. `note` says what that means for what you write.
    let free: Bool, note: String
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? String, let name = r["name"] as? String else { return nil }
        self.id = id; self.name = name; keys = (r["keys"] as? String).flatMap { $0.isEmpty ? nil : URL(string: $0) }; agents = r["agents"] as? Bool ?? false
        free = r["free"] as? Bool ?? false; note = r["note"] as? String ?? ""
    }
}
/// Wingman picks the AI for each thing you ask, and what it picked last.
struct AutoPick: Equatable {
    struct Pick: Equatable { let what: String, ai: String, why: String }
    var on: Bool
    let last: [Pick]
    init?(_ r: [String: Any]?) {
        guard let r, let on = r["on"] as? Bool else { return nil }
        self.on = on
        last = (r["last"] as? [[String: Any]] ?? []).prefix(3).compactMap { p in
            guard let ai = p["ai"] as? String, !ai.isEmpty else { return nil }
            return Pick(what: p["what"] as? String ?? "", ai: ai, why: p["why"] as? String ?? "")
        }
    }
}

/// A saved preference is not proof that a model generated an answer. Require
/// the server's exact selection and model, not just a successful HTTP status.
struct AiReceipt: Decodable {
    struct Service: Decodable {
        let id: Int, preset: String, name: String, model: String, ok: Bool
    }
    struct Auto: Decodable { let on: Bool }
    let list: [Service]
    let added: Int?
    let roles: [String: Int?]?
    let auto: Auto?
    let reply: String?
    let ok: Bool?

    init?(_ response: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(response),
              let data = try? JSONSerialization.data(withJSONObject: response),
              let value = try? JSONDecoder().decode(Self.self, from: data),
              value.ok != false, value.list.allSatisfy({ $0.id > 0 }),
              Set(value.list.map(\.id)).count == value.list.count else { return nil }
        self = value
    }

    func connected(_ preset: String) -> Bool {
        guard let added else { return false }
        return list.contains { $0.id == added && $0.preset == preset && $0.ok && !$0.model.isEmpty }
    }

    func selected(_ choice: Any, expected: OwnAi?) -> Bool {
        guard let auto, let reply, !reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              reply != "No server AI" else { return false }
        if let id = choice as? Int, let expected {
            return !auto.on && expected.id == id && expected.ok && !expected.model.isEmpty &&
                expected.preset != "elevenlabs" && roles?["answers"] == id && reply == expected.displayModel &&
                list.contains { $0.id == id && $0.preset == expected.preset && $0.name == expected.name &&
                                $0.model == expected.model && $0.ok }
        }
        switch choice as? String {
        case "auto": return auto.on && reply == "Auto"
        case "server":
            guard let roles, let answer = roles["answers"] else { return false }
            return !auto.on && answer == nil && reply != "Auto"
        default: return false // ChatGPT has its own verified account flow.
        }
    }
}

@MainActor
final class OwnAis: ObservableObject {
    static let shared = OwnAis()
    @Published private(set) var list: [OwnAi] = []
    @Published private(set) var presets: [AiPreset] = []
    @Published private(set) var roles: [String: Int] = [:]
    /// Nil: this server can't pick by itself.
    @Published private(set) var reply = ""
    private weak var routeBook: DraftBook?
    private var binding: String?
    private var workVersion = 0
    var canGroupWork: Bool { workVersion == 1 && sendingRoute != nil }
    var sendingRoute: String? {
        guard !updating, routeBook === DraftBook.shared, let binding, binding.count == 64 else { return nil }
        return binding
    }
    func selectReply(_ choice: Any) async -> Bool {
        let expected = (choice as? Int).flatMap { id in list.first { $0.id == id } }
        if choice is Int, expected?.ok != true || expected?.model.isEmpty != false || expected?.preset == "elevenlabs" {
            problem = "Refresh Your AIs and choose a connected model."
            return false
        }
        return await run(confirm: { $0.selected(choice, expected: expected) }) {
            try await SharedConfig.postFromChat("/v1/ais/reply", ["choice": choice])
        }
    }
    @Published private(set) var auto: AutoPick?
    @Published private(set) var problem = ""
    @Published private(set) var busy = false
    /// The first thing to add: free, and not added yet.
    var gift: AiPreset? { list.contains(where: \.free) ? nil : presets.first(where: \.free) }

    private var revision = UUID()
    private var updating = false
    func load() async {
        guard !Fixture.on, !Alone.on, !updating else { return }
        await run(readOnly: true) { try await SharedConfig.readFromChat("/v1/ais") }
    }
    func take(_ r: [String: Any]) {
        revision = UUID()
        busy = false; updating = false
        list = (r["list"] as? [[String: Any]] ?? []).compactMap(OwnAi.init)
        presets = (r["presets"] as? [[String: Any]] ?? []).compactMap(AiPreset.init)
        roles = (r["roles"] as? [String: Any] ?? [:]).compactMapValues { $0 as? Int }
        routeBook = DraftBook.shared
        workVersion = r["workVersion"] as? Int ?? 0
        binding = (r["boundWrites"] as? Int == 1) ? r["replyBinding"] as? String : nil
        if let name = r["reply"] as? String { reply = name }
        if r["auto"] != nil { auto = AutoPick(r["auto"] as? [String: Any]) } // not every answer has it
    }
    func pick(_ on: Bool) {
        guard !Fixture.on, !busy else { return }
        let scope = DraftBook.shared
        Task { @MainActor in
            guard scope === DraftBook.shared else { return }
            let saved = await run(confirm: { $0.auto?.on == on }) {
                try await SharedConfig.post("/v1/ais/auto", ["on": on])
            }
            if saved, scope === DraftBook.shared { await load() }
        }
    }
    /// True when it was added.
    func add(_ preset: String, key: String, url: String, name: String) async -> Bool {
        var body: [String: Any] = ["preset": preset, "key": key]
        if !url.isEmpty { body["url"] = url }
        if !name.isEmpty { body["name"] = name }
        return await run(confirm: { $0.connected(preset) }) { try await SharedConfig.post("/v1/ais", body, timeout: 40) }
    }
    func use(_ role: String, _ id: Int?) {
        let book = DraftBook.shared, expected = list.first { $0.id == id }
        Task { @MainActor in
            guard book === DraftBook.shared, id == nil || (expected != nil && list.contains(where: { $0 == expected })) else { return }
            await run(confirm: { receipt in
                guard let roles = receipt.roles, let saved = roles[role] else { return false }
                return saved == id
            }) {
                try await SharedConfig.post("/v1/ais/roles", ["role": role, "id": id.map { $0 as Any } ?? NSNull()])
            }
        }
    }
    func change(_ ai: OwnAi, model: String) {
        let book = DraftBook.shared
        Task { @MainActor in
            guard book === DraftBook.shared, list.contains(ai), !model.isEmpty else { return }
            let saved = await run(confirm: { receipt in
                receipt.list.contains { $0.id == ai.id && $0.preset == ai.preset && $0.model == model && $0.ok }
            }) { try await SharedConfig.post("/v1/ais/\(ai.id)", ["model": model]) }
            // The mutation returns the list only. Read the effective chat label.
            if saved, book === DraftBook.shared { await load() }
        }
    }
    func remove(_ ai: OwnAi) {
        let book = DraftBook.shared
        Task { @MainActor in
            guard book === DraftBook.shared, list.contains(ai) else { return }
            let saved = await run(confirm: { !$0.list.contains(where: { $0.id == ai.id }) }) {
                try await SharedConfig.drop("/v1/ais/\(ai.id)")
            }
            if saved, book === DraftBook.shared { await load() }
        }
    }
    func models(_ ai: OwnAi) async throws -> [String] {
        let book = DraftBook.shared
        guard !Fixture.on, !Alone.on, list.contains(ai) else { throw SharedConfig.APIError.invalid }
        let response = try await SharedConfig.get("/v1/ais/\(ai.id)/models", timeout: 30)
        try Task.checkCancellation()
        guard book === DraftBook.shared, list.contains(ai), let r = response as? [String: Any], let rows = r["models"] as? [String] else {
            throw SharedConfig.APIError.invalid
        }
        var seen = Set<String>()
        return rows.filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && seen.insert($0).inserted }
    }
    nonisolated static func testResult(_ r: [String: Any]) -> String {
        guard r["ok"] as? Bool == true, let text = r["text"] as? String,
              !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return "No confirmed reply. Check the selected model and connection."
        }
        let time = (r["ms"] as? Double).map { " in " + String(format: "%.1f", $0 / 1000) + " s" } ?? ""
        return "“" + text + "”" + time
    }
    func test(_ ai: OwnAi) async -> String {
        let book = DraftBook.shared
        guard !Alone.on, !Fixture.on, list.contains(ai) else { return "Refresh the list and choose a connected model." }
        do {
            let r = try await SharedConfig.post("/v1/ais/\(ai.id)/test", timeout: 45)
            guard book === DraftBook.shared, list.contains(ai), !Task.isCancelled else { return "" }
            return Self.testResult(r)
        } catch { return book === DraftBook.shared ? error.localizedDescription : "" }
    }
    @discardableResult private func run(readOnly: Bool = false,
        confirm: (AiReceipt) -> Bool = { _ in true }, _ ask: @MainActor () async throws -> [String: Any]?) async -> Bool {
        guard !Task.isCancelled, !Fixture.on, !Alone.on, !updating else { return false }
        let scope = DraftBook.shared, id = UUID()
        revision = id; updating = !readOnly; busy = true
        defer { if revision == id { busy = false; updating = false } }
        do {
            let response = try await ask()
            guard !Task.isCancelled, scope === DraftBook.shared, !Alone.on, revision == id else { return false }
            guard let response, let receipt = AiReceipt(response), confirm(receipt) else {
                problem = readOnly ? "Couldn’t verify the list of AIs. Refresh to try again."
                    : "Couldn’t confirm the change. Refresh Your AIs before trying again."
                return false
            }
            take(response); problem = ""; return true
        } catch {
            if !Task.isCancelled, scope === DraftBook.shared, revision == id { problem = error.localizedDescription }
            return false
        }
    }
}

/// Your AIs: the one that comes with Wingman, what does what, and your own services. Without a server only what runs right here.
struct AisView: View {
    @ObservedObject private var models = LocalModels.shared
    @ObservedObject private var assistant = AssistantState.shared
    @ObservedObject private var ais = OwnAis.shared
    @ObservedObject private var usage = Usage.shared
    @ObservedObject private var home = HomeComputer.shared
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computer = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var advice = false
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var kept = false
    var body: some View {
        Listing {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 14) {
                        Companion(mood: models.thinking ? .thinking : .idle, size: 42, behind: Palette.raised)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Selected for chat").font(.caption.weight(.medium)).foregroundStyle(Palette.ink2)
                            Text(answering).font(.title3.bold()).foregroundStyle(Palette.ink)
                                .contentTransition(.opacity).fixedSize(horizontal: false, vertical: true)
                        }.layoutPriority(1)
                        Spacer(minLength: 0)
                    }
                    if Alone.on {
                        NavigationLink("Connect a server for ChatGPT and agents") { ServerPage() }
                    } else {
                        Toggle(kept && computer ? "Use my computer for chat" : "Use this device for chat", isOn: Binding(get: { kept }, set: { on in
                            if on { LocalAnswer.chooseDevice(models.chosen) }
                            else { kept = false }
                        }))
                    }
                    if !Alone.on && !kept {
                        Text("New messages go to the selected server service. Choose this device above for local chat.")
                            .font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                    }
                    if Alone.on || kept {
                        Text(localNote)
                            .font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                    }
                }.padding(.vertical, 6)
            }
            Section {
                NavigationLink("Import a model or connect a computer") { LocalModelsView() }
                if !Alone.on && !HomeFeed.shared.guest {
                    NavigationLink("Connect an AI service") { AddAi() }
                }
            }
            if Alone.on || kept { here(Alone.on) }
            if !Alone.on && !HomeFeed.shared.guest {
                ChatGPTSection()
                Section { NavigationLink("Default assistant and photo settings") { BrainPage() } }
            }
            if !Alone.on && !kept { here(false) }
            if !Alone.on { there }
        }
        .titled("Models & sign-in")
        .task { await load() }
        .refreshable { await load() }
    }
    private var answering: String {
        if Alone.on || kept { return LocalAnswer.selectionLabel }
        if advice { return "ChatGPT · advice" }
        if assistant.active { return "ChatGPT" }
        return ais.reply.isEmpty ? "Server" : ais.reply
    }
    private var localNote: String {
        if computer {
            return home.ready ? "New chat messages go to the computer you selected. Use Find to check its models." : "Check your computer connection or choose an on-device model below."
        }
        if LocalAnswer.ready { return "Chat runs here. Online searches only share terms you approve. Agents use your server." }
        return "Device tools work now. Choose a model below for chat or look up public sources without one."
    }
    private func load() async {
        guard !Alone.on else { return }
        await ais.load(); await usage.load()
    }

    /// On this device: Winglet first, the others behind it.
    private func here(_ alone: Bool) -> some View {
        Section {
            if models.states.values.contains(.ready) || (!Fixture.on && BuiltInAnswer.unavailable == nil) {
                Button { LocalAnswer.chooseDevice("") } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Device Auto").font(.headline)
                            Text("Uses installed models first. With both Winglets, Quick handles simple tasks and Winglet answers questions.")
                                .font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                        }
                        Spacer()
                        if (alone || kept) && !computer && models.chosen.isEmpty { Image(systemName: "checkmark") }
                    }
                }
            }
            if !Fixture.on {
                if let issue = BuiltInAnswer.unavailable {
                    DisclosureGroup("Apple Intelligence unavailable") { Text(issue).font(.footnote) }
                } else {
                    Button { LocalAnswer.chooseDevice(BuiltInAnswer.id) } label: {
                        HStack {
                            Text("Apple Intelligence · built in")
                            Spacer()
                            if (alone || kept) && !computer && models.chosen == BuiltInAnswer.id { Image(systemName: "checkmark") }
                        }
                    }
                }
            }
            ModelRow(model: LocalModels.mini)
            if models.states[LocalModels.mini.id] == .ready {
                Text("Try “Draft an email” or “Write a checklist for a launch.”").font(.footnote).foregroundStyle(Palette.ink2)
            }
            ModelRow(model: LocalModels.quick)
            ForEach(models.all.filter { !MiniRules.supports($0.id) && models.states[$0.id] == .ready }) { ModelRow(model: $0) }
        } header: { Text("On this \(UIDevice.word)") } footer: {
            Footnote("Installed means the files are here. Use Test on device to verify the model can answer.")
        }
    }
    @ViewBuilder private var there: some View {
        if let auto = ais.auto { picks(auto) }
        if let gift = ais.gift { free(gift) }
        if let now = usage.now, !now.empty { Section { UsageBars(info: now).padding(.vertical, 6) } header: { Text(now.plan.isEmpty ? "Usage" : "\(now.plan) plan usage") } }
        Section {
            role("Answers questions", "answers", ais.list.filter { $0.preset != "elevenlabs" })
            role("Runs my agents", "agents", ais.list.filter(\.agents))
        } header: { Text("Who does what") } footer: { Footnote("Winglet and Quick answer on this device. Background agents use a server AI so they can keep working when you leave. A model you choose for an individual agent takes priority over Auto.") }
        Section {
            ForEach(ais.list) { ai in
                NavigationLink { AiPage(ai: ai) } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(ai.preset == "kilo" ? "Kilo · free" : ai.name)
                        Text(ai.ok ? ai.model : ai.why).font(.footnote).foregroundStyle(ai.ok ? Palette.ink2 : Palette.bad).lineLimit(2)
                    }
                }
                .swipeActions { Button("Remove", role: .destructive) { ais.remove(ai) } }
            }
        } header: { Text("Connected") } footer: { Footnote("Claude, OpenAI, Gemini, Grok, DeepSeek, OpenRouter and more, each with your own key. The service bills you for what it does. With two or more, say “ask all my AIs” and a question.") }
        if !ais.problem.isEmpty { Text(ais.problem).font(.callout).foregroundStyle(Palette.bad) }
    }
    private func picks(_ auto: AutoPick) -> some View {
        Section {
            Toggle("Auto on the server", isOn: Binding(get: { auto.on }, set: { ais.pick($0) }))
                .disabled(ais.busy || Fixture.on)
            if auto.on {
                ForEach(Array(auto.last.enumerated()), id: \.offset) { _, p in
                    Text([p.what, p.ai, p.why].filter { !$0.isEmpty }.joined(separator: ", ")).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(2)
                }
            }
        } footer: { Footnote("Picks the AI for each thing you ask, and changes it when one is slow, busy or used up.") }
    }
    /// What it costs you is said before the button, not after.
    private func free(_ p: AiPreset) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 4) {
                Text(p.name).font(.body.weight(.medium))
                Text(p.note.isEmpty ? "Others may keep what is written there and train with it, so Wingman never gives it your mail, notes, contacts or calendar." : p.note).font(.subheadline).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.vertical, 2)
            Button(ais.busy ? "Adding" : "Add it") { Task { _ = await ais.add(p.id, key: "", url: "", name: "") } }.disabled(ais.busy)
        }
    }
    private func role(_ title: String, _ id: String, _ list: [OwnAi]) -> some View {
        Picker(title, selection: Binding(get: { ais.roles[id] ?? 0 }, set: { value in
            if id == "answers" {
                let choice: Any = value == 0 ? "server" as Any : value as Any
                let scope = DraftBook.shared, route = LocalAnswer.selection
                let expected = list.first { $0.id == value }
                Task { @MainActor in
                    guard scope === DraftBook.shared, route == LocalAnswer.selection else { return }
                    if value != 0, !ais.list.contains(where: { $0 == expected }) { return }
                    guard await ais.selectReply(choice), scope === DraftBook.shared, route == LocalAnswer.selection else { return }
                    kept = false; SharedConfig.useChatGPT = false; SharedConfig.flowMode = false
                    await assistant.refresh()
                }
            } else { ais.use(id, value == 0 ? nil : value) }
        })) {
            Text("Server default").tag(0)
            ForEach(list) { Text($0.displayModel).tag($0.id) }
        }
        .disabled(list.isEmpty || ais.busy || Fixture.on)
    }
}

private struct AiPage: View {
    let ai: OwnAi
    @ObservedObject private var ais = OwnAis.shared
    @State private var models: [String] = []
    @State private var search = ""
    @State private var said = ""
    @State private var asking = false
    @State private var loading = false
    @State private var failure = ""
    @Environment(\.dismiss) private var dismiss
    private var now: OwnAi { ais.list.first { $0.id == ai.id } ?? ai }
    private var shown: [String] { let all = models; return search.isEmpty ? all : all.filter { $0.localizedCaseInsensitiveContains(search) } }
    var body: some View {
        Listing {
            Section {
                LabeledContent("Key", value: now.key)
                if !now.model.isEmpty { LabeledContent("Service model", value: now.model) }
                Button(asking ? "Waiting for reply…" : "Test with a short greeting") {
                    let ai = now, scope = DraftBook.shared
                    asking = true; said = ""
                    Task {
                        defer { asking = false }
                        guard scope === DraftBook.shared, ai == now else { return }
                        let result = await ais.test(ai)
                        guard scope === DraftBook.shared, ai == now else { return }
                        said = result
                    }
                }.disabled(asking || ais.busy)
                if !now.free { Text("This test uses your service and may cost money.").font(.footnote) }
                if !said.isEmpty { Text(verbatim: said).font(.callout).textSelection(.enabled) }
            } footer: { if !now.agents, now.preset != "elevenlabs" { Footnote("To use this service, choose it in the chat header. A greeting checks replies only. This connection can’t run background agents.") } }
            Section("Model") {
                if loading { ProgressView("Loading models…") }
                if !failure.isEmpty {
                    Text(failure).foregroundStyle(Palette.bad)
                    Button("Retry loading models") { Task { await reload() } }
                }
                if !ais.problem.isEmpty { Text(ais.problem).foregroundStyle(Palette.bad) }
                if !models.isEmpty && shown.isEmpty { Text("No models match this search.") }
                ForEach(shown, id: \.self) { m in
                    Button { said = ""; ais.change(now, model: m) } label: {
                        HStack { Text(m); Spacer(); if now.model == m { Image(systemName: "checkmark").foregroundStyle(Palette.signal) } }
                    }
                    .foregroundStyle(.primary).disabled(asking || ais.busy)
                }
            }
            Section { Button("Remove", role: .destructive) { ais.remove(now); dismiss() } }
        }
        .searchable(text: $search, prompt: "Search models")
        .titled(now.name)
        .task { await reload() }
    }

    private func reload() async {
        guard !loading else { return }
        let scope = DraftBook.shared, service = now
        loading = true; failure = ""
        defer { loading = false }
        do {
            let available = try await ais.models(service)
            guard scope === DraftBook.shared, !Task.isCancelled, service == now, ais.list.contains(service) else { return }
            models = available
            if models.isEmpty { failure = "This service didn’t list any models. Check access or try again." }
        } catch {
            if scope === DraftBook.shared && !Task.isCancelled && service == now { failure = error.localizedDescription }
        }
    }
}

private struct AddAi: View {
    @ObservedObject private var ais = OwnAis.shared
    @State private var preset = "openrouter"
    @State private var key = ""
    @State private var url = ""
    @State private var name = ""
    @Environment(\.dismiss) private var dismiss
    private var chosen: AiPreset? { ais.presets.first { $0.id == preset } }
    private var free: Bool { chosen?.free == true }
    private var ready: Bool { chosen != nil && !ais.busy && (free || (preset == "other" ? !url.isEmpty : !key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)) }
    var body: some View {
        Listing {
            Section {
                if ais.presets.isEmpty {
                    if ais.busy { ProgressView("Loading services…") }
                    else {
                        Text("No services loaded. Check your server connection.")
                        Button("Retry") { Task { await ais.load() } }
                    }
                } else {
                    Picker("Service", selection: $preset) {
                        if chosen == nil { Text("Choose a service").tag(preset) }
                        ForEach(ais.presets) { Text($0.name).tag($0.id) }
                    }.disabled(ais.busy).onChange(of: preset) { _, _ in key = ""; url = ""; name = "" }
                }
                if preset == "other" {
                    TextField("https://my-server.com/v1", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    TextField("Name", text: $name)
                }
                if chosen != nil {
                    SecureField(free ? "Key, if you have one" : "Key", text: $key).textInputAutocapitalization(.never).autocorrectionDisabled()
                }
                if let link = chosen?.keys { Link("Get a key", destination: link) }
            } footer: { Footnote(free ? chosen?.note ?? "" : preset == "elevenlabs" ? "Its voices show up under Voice. Every spoken answer then uses your ElevenLabs credits." : "The key is checked and kept on your server. It is never shown again or given to a model.") }
            Section {
                Button(ais.busy ? "Checking…" : "Connect") {
                    let scope = DraftBook.shared, service = preset
                    Task {
                        guard ready, scope === DraftBook.shared, service == preset else { return }
                        if await ais.add(service, key: key.trimmingCharacters(in: .whitespacesAndNewlines), url: url, name: name) {
                            key = ""; dismiss()
                        }
                    }
                }.disabled(!ready)
                Text("Connecting checks the available models. Choose the service in the chat header to use it.").font(.footnote)
                if !ais.problem.isEmpty { Text(ais.problem).font(.callout).foregroundStyle(Palette.bad) }
            }
        }
        .titled("Add an AI")
        .onDisappear { key = "" }
    }
}

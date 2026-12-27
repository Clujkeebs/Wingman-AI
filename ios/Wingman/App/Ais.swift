// Your own AIs: add a service with its key, pick a model, and say what each is for. Keys go to your server and never come back.
import SwiftUI

struct OwnAi: Identifiable, Equatable {
    let id: Int, preset: String, name: String, model: String, key: String, ok: Bool, why: String, agents: Bool, free: Bool
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? Int, let name = r["name"] as? String else { return nil }
        self.id = id; self.name = name; preset = r["preset"] as? String ?? ""; model = r["model"] as? String ?? ""; key = r["key"] as? String ?? ""
        ok = r["ok"] as? Bool ?? true; why = r["why"] as? String ?? ""; agents = r["agents"] as? Bool ?? false; free = r["free"] as? Bool ?? false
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

@MainActor
final class OwnAis: ObservableObject {
    static let shared = OwnAis()
    @Published private(set) var list: [OwnAi] = []
    @Published private(set) var presets: [AiPreset] = []
    @Published private(set) var roles: [String: Int] = [:]
    /// Nil: this server can't pick by itself.
    @Published private(set) var reply = ""
    func selectReply(_ choice: Any) async -> Bool {
        await run { try await SharedConfig.post("/v1/ais/reply", ["choice": choice]) }
    }
    @Published private(set) var auto: AutoPick?
    @Published private(set) var problem = ""
    @Published private(set) var busy = false
    /// The first thing to add: free, and not added yet.
    var gift: AiPreset? { list.contains(where: \.free) ? nil : presets.first(where: \.free) }

    func load() async { guard !Fixture.on else { return }; await run { try await SharedConfig.get("/v1/ais") as? [String: Any] } }
    func take(_ r: [String: Any]) {
        list = (r["list"] as? [[String: Any]] ?? []).compactMap(OwnAi.init)
        presets = (r["presets"] as? [[String: Any]] ?? []).compactMap(AiPreset.init)
        roles = (r["roles"] as? [String: Any] ?? [:]).compactMapValues { $0 as? Int }
        if let name = r["reply"] as? String { reply = name }
        if r["auto"] != nil { auto = AutoPick(r["auto"] as? [String: Any]) } // not every answer has it
    }
    func pick(_ on: Bool) {
        auto?.on = on // the switch moves at once
        guard !Fixture.on else { return }
        Task {
            do { _ = try await SharedConfig.post("/v1/ais/auto", ["on": on]); await load() }
            catch { let why = error.localizedDescription; await load(); problem = why }
        }
    }
    /// True when it was added.
    func add(_ preset: String, key: String, url: String, name: String) async -> Bool {
        var body: [String: Any] = ["preset": preset, "key": key]
        if !url.isEmpty { body["url"] = url }
        if !name.isEmpty { body["name"] = name }
        return await run { try await SharedConfig.post("/v1/ais", body, timeout: 40) }
    }
    func use(_ role: String, _ id: Int?) { Task { await run { try await SharedConfig.post("/v1/ais/roles", ["role": role, "id": id.map { $0 as Any } ?? NSNull()]) } } }
    func change(_ ai: OwnAi, model: String) { Task { await run { try await SharedConfig.post("/v1/ais/\(ai.id)", ["model": model]) } } }
    func remove(_ ai: OwnAi) { Task { do { try await SharedConfig.delete("/v1/ais/\(ai.id)"); await load() } catch { problem = error.localizedDescription } } }
    func models(_ ai: OwnAi) async -> [String] { (try? await SharedConfig.get("/v1/ais/\(ai.id)/models", timeout: 30) as? [String: Any])?["models"] as? [String] ?? [] }
    /// What it answers to a hello, or why it does not.
    func test(_ ai: OwnAi) async -> String {
        do {
            let r = try await SharedConfig.post("/v1/ais/\(ai.id)/test", timeout: 45)
            return "“\(r["text"] as? String ?? "")” in \(String(format: "%.1f", (r["ms"] as? Double ?? 0) / 1000)) s"
        } catch { return error.localizedDescription }
    }
    @discardableResult private func run(_ ask: () async throws -> [String: Any]?) async -> Bool {
        busy = true
        defer { busy = false }
        do { guard let r = try await ask() else { throw SharedConfig.APIError.invalid }; take(r); problem = ""; return true }
        catch { if !Task.isCancelled { problem = error.localizedDescription }; return false }
    }
}

/// Your AIs: the one that comes with Wingman, what does what, and your own services. Without a server only what runs right here.
struct AisView: View {
    @ObservedObject private var models = LocalModels.shared
    @ObservedObject private var assistant = AssistantState.shared
    @ObservedObject private var ais = OwnAis.shared
    @ObservedObject private var usage = Usage.shared
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var kept = false
    var body: some View {
        Listing {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 14) {
                        Companion(mood: models.thinking ? .thinking : .idle, size: 42, behind: Palette.raised)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Answering now").font(.caption.weight(.medium)).foregroundStyle(Palette.ink2)
                            Text(answering).font(.title3.bold()).foregroundStyle(Palette.ink)
                                .contentTransition(.opacity).fixedSize(horizontal: false, vertical: true)
                        }.layoutPriority(1)
                        Spacer(minLength: 0)
                    }
                    FlightRibbon().frame(height: 36)
                    if Alone.on {
                        NavigationLink("Connect a server for ChatGPT and agents") { ServerPage() }
                    } else {
                        Toggle("Keep chat local", isOn: $kept)
                            .onChange(of: kept) { _, on in if on { SharedConfig.useChatGPT = false } }
                    }
                    if Alone.on || kept {
                        Text(LocalAnswer.ready ? "Local chat uses your device or your chosen computer. Agents stay on the server." : "Device tools are ready. Install a model below for writing and questions.")
                            .font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                    }
                }.padding(.vertical, 6)
            }
            if Alone.on || kept { here(Alone.on) }
            if !Alone.on && !HomeFeed.shared.guest {
                ChatGPTSection()
                Section { NavigationLink("Default assistant and photo settings") { BrainPage() } }
            }
            if !Alone.on && !kept { here(false) }
            if !Alone.on { there }
        }
        .titled("Your AIs")
        .task { await load() }
        .refreshable { await load() }
    }
    private var answering: String {
        if LocalAnswer.on { return LocalAnswer.ready ? LocalAnswer.name : "Device tools" }
        if SharedConfig.useChatGPT { return "ChatGPT · advice" }
        if assistant.active { return "ChatGPT" }
        return ais.reply.isEmpty ? "Server" : ais.reply
    }
    private func load() async {
        guard !Alone.on else { return }
        await ais.load(); await usage.load()
    }

    /// On this device: Winglet first, the others behind it.
    private func here(_ alone: Bool) -> some View {
        Section {
            if models.hasPair {
                Button {
                    models.chosen = ""
                    SharedConfig.defaults.set(false, forKey: LocalAnswer.computerKey)
                    SharedConfig.useChatGPT = false
                    kept = true
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Winglet Auto").font(.headline)
                            Text("Quick for short requests. Winglet for plans, code and follow-ups.")
                                .font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                        }
                        Spacer()
                        if answering == "Winglet Auto" { Image(systemName: "checkmark") }
                    }
                }
            }
            ModelRow(model: LocalModels.mini)
            if models.states[LocalModels.mini.id] == .ready {
                Text("Try “Draft an email” or “Write a checklist for a launch.”").font(.footnote).foregroundStyle(Palette.ink2)
            }
            ModelRow(model: LocalModels.quick)
            ForEach(models.all.filter { !MiniRules.supports($0.id) && models.states[$0.id] == .ready }) { ModelRow(model: $0) }
            NavigationLink("Qwen, import a model or use my computer") { LocalModelsView() }
        } header: { Text("On this \(UIDevice.word)") } footer: {
            Footnote(alone ? "Claude, ChatGPT and other large AIs come with a server." : "Once it’s here, it steps in by itself when your server can’t be reached.")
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
            NavigationLink("Add an AI") { AddAi() }
        } header: { Text("Connected") } footer: { Footnote("Claude, OpenAI, Gemini, Grok, DeepSeek, OpenRouter and more, each with your own key. The service bills you for what it does. With two or more, say “ask all my AIs” and a question.") }
        if !ais.problem.isEmpty { Text(ais.problem).font(.callout).foregroundStyle(Palette.bad) }
    }
    private func picks(_ auto: AutoPick) -> some View {
        Section {
            Toggle("Auto", isOn: Binding(get: { auto.on }, set: { ais.pick($0) }))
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
                Task { if await ais.selectReply(choice) { kept = false; SharedConfig.useChatGPT = false; await assistant.refresh() } }
            } else { ais.use(id, value == 0 ? nil : value) }
        })) {
            Text("Server default").tag(0)
            ForEach(list) { Text($0.displayModel).tag($0.id) }
        }
        .disabled(list.isEmpty)
    }
}

private struct AiPage: View {
    let ai: OwnAi
    @ObservedObject private var ais = OwnAis.shared
    @State private var models: [String] = []
    @State private var search = ""
    @State private var said = ""
    @State private var asking = false
    @Environment(\.dismiss) private var dismiss
    private var now: OwnAi { ais.list.first { $0.id == ai.id } ?? ai }
    private var shown: [String] { let all = models.isEmpty ? [now.model] : models; return search.isEmpty ? all : all.filter { $0.localizedCaseInsensitiveContains(search) } }
    var body: some View {
        Listing {
            Section {
                LabeledContent("Key", value: now.key)
                Button(asking ? "Asking" : "Say hello") { asking = true; Task { said = await ais.test(now); asking = false } }.disabled(asking)
                if !said.isEmpty { Text(said).font(.callout) }
            } footer: { if !now.agents, now.preset != "elevenlabs" { Footnote("\(now.name) can answer and work in your apps. To run agents, add it through OpenRouter.") } }
            Section("Model") {
                ForEach(shown, id: \.self) { m in
                    Button { ais.change(now, model: m) } label: {
                        HStack { Text(m); Spacer(); if now.model == m { Image(systemName: "checkmark").foregroundStyle(Palette.signal) } }
                    }
                    .foregroundStyle(.primary)
                }
            }
            Section { Button("Remove", role: .destructive) { ais.remove(now); dismiss() } }
        }
        .searchable(text: $search, prompt: "Search models")
        .titled(now.name)
        .task { models = await ais.models(ai) }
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
    private var ready: Bool { !ais.busy && (free || (preset == "other" ? !url.isEmpty : !key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)) }
    var body: some View {
        Listing {
            Section {
                Picker("Service", selection: $preset) { ForEach(ais.presets) { Text($0.name).tag($0.id) } }
                if preset == "other" {
                    TextField("https://my-server.com/v1", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    TextField("Name", text: $name)
                }
                SecureField(free ? "Key, if you have one" : "Key", text: $key).textInputAutocapitalization(.never).autocorrectionDisabled()
                if let link = chosen?.keys { Link("Get a key", destination: link) }
            } footer: { Footnote(free ? chosen?.note ?? "" : preset == "elevenlabs" ? "Its voices show up under Voice. Every spoken answer then uses your ElevenLabs credits." : "The key is checked and kept on your server. It is never shown again or given to a model.") }
            Section {
                Button(ais.busy ? "Checking" : "Add") { Task { if await ais.add(preset, key: key, url: url, name: name) { key = ""; dismiss() } } }.disabled(!ready)
                if !ais.problem.isEmpty { Text(ais.problem).font(.callout).foregroundStyle(Palette.bad) }
            }
        }
        .titled("Add an AI")
        .onDisappear { key = "" }
    }
}

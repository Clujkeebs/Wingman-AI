import SwiftUI

enum ReplyName {
    static func label(_ source: String) -> String {
        switch source {
        case "codex": return "ChatGPT"
        case "claude-plan": return "Claude · plan"
        case "anthropic-api": return "Claude · API"
        case "openrouter": return "OpenRouter"
        case "Free AI": return "Kilo · free"
        case "none", "local", "test", "": return ""
        default: return source
        }
    }
}

extension OwnAi {
    var displayModel: String { [preset == "kilo" ? "Kilo" : name, model].filter { !$0.isEmpty }.joined(separator: " · ") }
}

/// The default is visible before sending. The actual source stays with each reply.
struct ReplyPicker: View {
    var compact = false
    @ObservedObject private var ais = OwnAis.shared
    @ObservedObject private var models = LocalModels.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var assistant = AssistantState.shared
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var here = false
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computer = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var advice = false
    @State private var saving = false
    @State private var connect = false
    private var current: String {
        if saving { return "Switching…" }
        if here || Alone.on { return LocalAnswer.ready ? LocalAnswer.name : "Device tools" }
        if advice { return "ChatGPT · advice" }
        if assistant.active { return "ChatGPT" }
        return ais.reply.isEmpty ? "Choose AI" : ais.reply
    }
    var body: some View {
        Menu {
            if current != "Choose AI" { Text("Selected · " + current) }
            Section("On this device") {
                if models.hasPair {
                    Button("Winglet Auto") {
                        models.chosen = ""
                        computer = false; advice = false; here = true
                    }
                }
                ForEach(models.all.filter { models.states[$0.id] == .ready }) { model in
                    Button(model.short) {
                        models.chosen = model.id
                        computer = false; advice = false; here = true
                    }
                }
                if HomeComputer.shared.ready {
                    Button("My computer · " + HomeComputer.shared.model) { computer = true; advice = false; here = true }
                }
                ForEach(models.all.filter { models.states[$0.id] != .ready }) { model in
                    Button(model.short + " · " + availability(models.states[model.id])) { Stage.shared.settings("ais") }
                }
                Button("Get or import a model…") { Stage.shared.settings("ais") }
            }
            if !Alone.on {
                Section("Server · pinned agents keep their AI") {
                    Button("Auto") { select("auto") }
                    Button("Server default") { select("server") }
                    if !feed.guest {
                        Button(assistant.connected ? "ChatGPT options…" : "Connect ChatGPT…") { connect = true }
                    }
                    ForEach(ais.list.filter { $0.ok && $0.preset != "elevenlabs" }) { ai in
                        Button(ai.displayModel) { select(ai.id) }
                    }
                }
            }
            if !ais.problem.isEmpty && !Alone.on {
                Button("Retry loading server models") { Task { await ais.load(); await assistant.refresh() } }
            }
            if Alone.on { Button("Pair a server for ChatGPT…") { Stage.shared.settings("ais") } }
            if !Alone.on { Button("Apps and accounts…") { Stage.shared.settings("connections") } }
            Button("Voice and microphone…") { Stage.shared.settings("voice") }
            Button("Your AIs and sign-in…") { Stage.shared.settings("ais") }
        } label: {
            HStack(spacing: 6) {
                if compact {
                    Image(systemName: "cpu")
                } else {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 6) { Image(systemName: "cpu"); Text(current) }.fixedSize()
                        Text(current).fixedSize()
                        Text("AI").fixedSize()
                        Image(systemName: "cpu")
                    }
                    Image(systemName: "chevron.down").font(.caption2.weight(.bold))
                }
            }
            .font(.subheadline.weight(.medium)).foregroundStyle(Palette.ink2).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .accessibilityIdentifier("chat.route").help(current).accessibilityLabel("Choose AI. " + current).hoverEffect(.highlight).disabled(saving)
        .sheet(isPresented: $connect) {
            NavigationStack {
                Form { ChatGPTSection() }
                    .navigationTitle("ChatGPT")
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { connect = false } } }
            }
        }
        .task { if !Alone.on && !Fixture.on && !here { await ais.load(); await assistant.refresh() } }
    }
    private func availability(_ state: LocalModels.State?) -> String {
        switch state {
        case .loading(let part): return "Downloading " + String(min(99, Int(part * 100))) + "%"
        case .checking: return "Checking"
        case .failed: return "Retry"
        default: return "Get"
        }
    }
    private func select(_ choice: Any) {
        guard !saving else { return }
        saving = true
        Task { @MainActor in
            defer { saving = false }
            let book = DraftBook.shared, selected = LocalAnswer.selection
            let accepted = await ais.selectReply(choice)
            guard book === DraftBook.shared, selected == LocalAnswer.selection else { return }
            if accepted {
                here = false; advice = false; SharedConfig.flowMode = false
                await assistant.refresh()
            } else { Brain.shared.notice = ais.problem }
        }
    }
}

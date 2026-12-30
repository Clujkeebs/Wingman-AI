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
    @ObservedObject private var home = HomeComputer.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var assistant = AssistantState.shared
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var here = false
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computer = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var advice = false
    @State private var saving = false
    @State private var connect = false
    private var current: String {
        if saving { return "Switching…" }
        if here || Alone.on {
            if computer && !home.ready { return "Computer unavailable" }
            return LocalAnswer.selectionLabel
        }
        if advice { return "ChatGPT · advice" }
        if assistant.selected { return assistant.active ? "ChatGPT" : "Reconnect ChatGPT" }
        return ais.reply.isEmpty ? "Choose AI" : ais.reply
    }
    var body: some View {
        Menu {
            if current != "Choose AI" { Text("Selected · " + current) }
            Section("On this device") {
                if models.states.values.contains(.ready) || (!Fixture.on && BuiltInAnswer.unavailable == nil) {
                    Button("Device Auto") { LocalAnswer.chooseDevice("") }
                }
                if !Fixture.on && BuiltInAnswer.unavailable == nil {
                    Button(BuiltInAnswer.name) { LocalAnswer.chooseDevice(BuiltInAnswer.id) }
                }
                ForEach(models.all.filter { models.states[$0.id] == .ready }) { model in
                    Button(model.short) { LocalAnswer.chooseDevice(model.id) }
                }
                Button("Get or import a model…") { Stage.shared.settings("ais") }
            }
            if home.ready {
                Button("Use my computer · " + home.model) { LocalAnswer.chooseComputer() }
            }
            if !Alone.on {
                Section("Server · pinned agents keep their AI") {
                    Button("Server Auto") { select("auto") }
                    Button("Server default") { select("server") }
                    if !feed.guest {
                        Button(assistant.connected ? "ChatGPT options…" : "Connect ChatGPT…") { connect = true }
                    }
                    ForEach(ais.list.filter { $0.ok && !$0.model.isEmpty && $0.preset != "elevenlabs" }) { ai in
                        Button(ai.displayModel) { select(ai.id) }
                    }
                }
            }
            if (!ais.problem.isEmpty || ais.sendingRoute == nil) && !Alone.on {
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
    private func select(_ choice: Any) {
        guard !saving else { return }
        let book = DraftBook.shared, selected = LocalAnswer.selection
        let expected = (choice as? Int).flatMap { id in ais.list.first { $0.id == id } }
        saving = true
        Task { @MainActor in
            defer { saving = false }
            guard book === DraftBook.shared, selected == LocalAnswer.selection else { return }
            if choice is Int, !ais.list.contains(where: { $0 == expected }) { return }
            let accepted = await ais.selectReply(choice)
            guard book === DraftBook.shared, selected == LocalAnswer.selection else { return }
            if accepted {
                here = false; advice = false; SharedConfig.flowMode = false
                await assistant.refresh()
            } else { Brain.shared.notice = ais.problem }
        }
    }
}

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
    @ObservedObject private var ais = OwnAis.shared
    @ObservedObject private var models = LocalModels.shared
    @ObservedObject private var assistant = AssistantState.shared
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var here = false
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computer = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var advice = false
    @State private var saving = false
    private var current: String {
        if saving { return "Switching…" }
        if here || Alone.on { return LocalAnswer.ready ? LocalAnswer.name : "Device tools" }
        if advice { return "ChatGPT · advice" }
        if assistant.active { return "ChatGPT" }
        return ais.reply.isEmpty ? "Choose AI" : ais.reply
    }
    var body: some View {
        Menu {
            Section("On this device") {
                ForEach(models.all.filter { models.states[$0.id] == .ready }) { model in
                    Button(model.short) {
                        models.chosen = model.id
                        computer = false; advice = false; here = true
                    }
                }
                if HomeComputer.shared.ready {
                    Button("My computer · " + HomeComputer.shared.model) { computer = true; advice = false; here = true }
                }
                Button("Get or import a model…") { Stage.shared.settings("ais") }
            }
            if !Alone.on {
                Section("Server · pinned agents keep their AI") {
                    Button("Auto") { select("auto") }
                    Button("Server default") { select("server") }
                    if assistant.connected { Button("ChatGPT") { select("chatgpt") } }
                    ForEach(ais.list.filter { $0.ok && $0.preset != "elevenlabs" }) { ai in
                        Button(ai.displayModel) { select(ai.id) }
                    }
                }
            }
            Button("Your AIs and sign-in…") { Stage.shared.settings("ais") }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "cpu")
                Text(current).lineLimit(1).truncationMode(.middle)
                Image(systemName: "chevron.down").font(.caption2.weight(.bold))
            }
            .font(.subheadline.weight(.medium)).foregroundStyle(Palette.ink2).frame(minHeight: 40).contentShape(Rectangle())
        }
        .accessibilityLabel("Choose AI. " + current).hoverEffect(.highlight).disabled(saving)
        .task { if !Alone.on && !Fixture.on { await ais.load() } }
    }
    private func select(_ choice: Any) {
        guard !saving else { return }
        saving = true
        Task { @MainActor in
            defer { saving = false }
            if await ais.selectReply(choice) {
                here = false; advice = false
                await assistant.refresh()
            } else { Brain.shared.notice = ais.problem }
        }
    }
}

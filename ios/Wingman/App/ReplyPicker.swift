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

/// The header and Settings use the same choices and the same confirmed selection.
struct ReplyPicker: View {
    var compact = false
    @State private var showing = false
    @ObservedObject private var ais = OwnAis.shared
    @ObservedObject private var models = LocalModels.shared
    @ObservedObject private var home = HomeComputer.shared
    @ObservedObject private var assistant = AssistantState.shared
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var here = false
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computer = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var advice = false

    var body: some View {
        let current = ChatModelChoices.label(here: here || Alone.on, advice: advice, ais: ais, assistant: assistant)
        Button { showing = true } label: {
            HStack(spacing: 4) {
                ViewThatFits(in: .horizontal) {
                    Text(current).fixedSize()
                    Text("Models").fixedSize()
                    Image(systemName: "cpu")
                }
                if !compact { Image(systemName: "chevron.down").font(.caption2.weight(.bold)) }
            }
            .font(.subheadline.weight(.medium)).foregroundStyle(Palette.ink2)
            .frame(minWidth: 44, maxWidth: compact ? 82 : 240, minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityIdentifier("chat.route").help(current).accessibilityLabel("Models. " + current).hoverEffect(.highlight)
        .sheet(isPresented: $showing) {
            NavigationStack {
                Form { ChatModelChoices() }
                    .navigationTitle("Models").navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { showing = false } } }
            }
        }
        .task { if !Alone.on && !Fixture.on && !here { await ais.load(); await assistant.refresh() } }
    }
}

struct ChatModelChoices: View {
    @ObservedObject private var ais = OwnAis.shared
    @ObservedObject private var models = LocalModels.shared
    @ObservedObject private var home = HomeComputer.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var assistant = AssistantState.shared
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var here = false
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computer = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var advice = false
    @State private var saving = false

    private var local: Bool { here || Alone.on }
    private var usingServer: Bool { !local && !advice && ais.sendingRoute != nil }
    @MainActor static func label(here: Bool, advice: Bool, ais: OwnAis, assistant: AssistantState) -> String {
        if here { return LocalAnswer.selectionLabel }
        if advice { return "ChatGPT · answers only" }
        if assistant.selected && !assistant.active { return "Reconnect ChatGPT" }
        guard !ais.selectionChanged, ais.sendingRoute != nil else { return "Choose model" }
        return ais.reply == "No server AI" || ais.reply.isEmpty ? "Choose model" : ais.reply
    }
    private func row(_ name: String, _ selected: Bool) -> some View {
        HStack {
            Text(verbatim: name).multilineTextAlignment(.leading)
            Spacer()
            if selected { Image(systemName: "checkmark").foregroundStyle(Palette.good).accessibilityHidden(true) }
        }.frame(minHeight: 44).contentShape(Rectangle())
            .accessibilityAddTraits(selected ? .isSelected : [])
    }
    var body: some View {
        Group {
            Section {
                LabeledContent("This chat", value: Self.label(here: local, advice: advice, ais: ais, assistant: assistant))
                if saving { ProgressView("Checking selection…") }
                if !local && !advice && ais.selectionChanged {
                    Text("Your model changed or disconnected. Choose a model to resume.").foregroundStyle(Palette.holdText)
                }
            }
            Section {
                if !feed.guest || Alone.on {
                    NavigationLink {
                        if Alone.on {
                            ServerPage()
                        } else {
                            Form { ChatGPTSection() }.navigationTitle("ChatGPT").navigationBarTitleDisplayMode(.inline)
                        }
                    } label: {
                        VStack(alignment: .leading) {
                            row("ChatGPT", !local && (advice || (usingServer && assistant.active && ais.reply == "ChatGPT")))
                            if Alone.on { Text("Pair your Wingman server to sign in").font(.footnote) }
                            else if !assistant.connected { Text("Sign in with OpenAI").font(.footnote) }
                        }
                    }
                }
                if !Fixture.on && BuiltInAnswer.unavailable == nil {
                    Button { LocalAnswer.chooseDevice(BuiltInAnswer.id) } label: {
                        row(BuiltInAnswer.name, local && !computer && models.chosen == BuiltInAnswer.id)
                    }
                }
                ForEach(models.all.filter { models.states[$0.id] == .ready }) { model in
                    Button { LocalAnswer.chooseDevice(model.id) } label: {
                        row(model.short, local && !computer && models.chosen == model.id)
                    }
                }
                if home.ready {
                    Button { LocalAnswer.chooseComputer() } label: { row(home.model + " · my computer", local && computer) }
                }
                if !Alone.on && ais.sameAccount {
                    ForEach(ais.list.filter { $0.ok && !$0.model.isEmpty && $0.preset != "elevenlabs" }) { ai in
                        Button { select(ai.id) } label: {
                            row(ai.displayModel, usingServer && ais.roles["answers"] == ai.id && ais.reply == ai.displayModel)
                        }
                    }
                    if !ais.reply.isEmpty && !["Auto", "No server AI", "Reconnect ChatGPT", "ChatGPT"].contains(ais.reply)
                        && ais.roles["answers"] == nil {
                        Button { select("server") } label: { row(ais.reply, usingServer) }
                    }
                }
            } header: { Text("Choose a model") }
            Section {
                NavigationLink("Get more models") { LocalModelsView() }
                if !Alone.on && !feed.guest {
                    NavigationLink("Connect a service with an API key") { AddAi() }
                }
            }
            if !Alone.on && (!ais.problem.isEmpty || ais.sendingRoute == nil) {
                Section {
                    if !ais.problem.isEmpty { Text(ais.problem).foregroundStyle(Palette.holdText) }
                    if !ais.busy && ais.sameAccount && !ais.selectionChanged && ais.sendingRoute == nil {
                        Text("Update the paired server to confirm models before sending.")
                    }
                    Button("Refresh models") { Task { await refresh() } }.disabled(ais.busy)
                }
            }
            Section {
                DisclosureGroup("Automatic selection") {
                    if models.states.values.contains(.ready) || (!Fixture.on && BuiltInAnswer.unavailable == nil) {
                        Button { LocalAnswer.chooseDevice("") } label: { row("On this device", local && !computer && models.chosen.isEmpty) }
                    }
                    if !Alone.on && ais.sameAccount && ais.auto != nil && !feed.guest {
                        Button { select("auto") } label: { row("Let the server choose", usingServer && ais.reply == "Auto") }
                    }
                    Text("Automatic selection can change models between requests.").font(.footnote)
                }
            }
        }
        .disabled(saving)
        .task { await refresh() }
    }
    private func refresh() async {
        guard !Alone.on, !Fixture.on else { return }
        await ais.load()
        guard !Task.isCancelled else { return }
        await assistant.refresh()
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

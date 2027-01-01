import SwiftUI

extension Notification.Name {
    static let focusWingmanMessage = Notification.Name("focusWingmanMessage")
}

enum QuickChoice: Hashable {
    case workList, home, compose, skills, fresh, today, tact, settings, models, calls, newAgent, newGroup, board, share, bubble
    case agent(String), group(String), draft(String)

    @MainActor func open() {
        let stage = Stage.shared
        switch self {
        case .home: stage.show(.day)
        case .compose:
            if stage.at == .settings || stage.at == .lock || (stage.at == .wingman && stage.corner != .day) { stage.show(.day) }
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(120))
                NotificationCenter.default.post(name: .focusWingmanMessage, object: nil)
            }
        case .workList: stage.workList = true
        case .skills: stage.skills = true
        case .fresh:
            stage.show(.day)
            Brain.shared.startOver()
        case .today: stage.show(.today)
        case .tact: if !Alone.on && !HomeFeed.shared.guest { stage.show(.tact) }
        case .settings: stage.settings(nil)
        case .models: stage.settings("ais")
        case .calls: stage.settings("calls")
        case .newAgent: if !Alone.on { stage.go(.new) }
        case .newGroup: if !Alone.on { stage.go(.newGroup) }
        case .agent(let slug): if !Alone.on { stage.go(.agent(slug)) }
        case .group(let slug): if !Alone.on { stage.go(.group(slug)) }
        case .board: if !Alone.on { stage.openBoard(beside: false) }
        case .share:
            guard !Alone.on, ScreenShare.can else { Brain.shared.notice = "Screen sharing needs a linked server and the Wingman screen extension."; return }
            Task {
                do { _ = try await ScreenShare.shared.ask() }
                catch { Brain.shared.notice = error.localizedDescription }
            }
        case .bubble:
            LiveCall.shared.toggle()
        case .draft(let seed):
            stage.show(.day)
            let kept = stage.drafts[.wingman] ?? ""
            guard kept.isEmpty, (stage.draft ?? "").isEmpty else {
                Brain.shared.notice = "Your unsent draft is still here. Send or clear it before starting a new one."
                return
            }
            stage.edit(seed)
        }
    }
}

struct QuickItem: Identifiable {
    let id: QuickChoice
    let title: String
    let symbol: String
    let hint: String

    init(_ id: QuickChoice, _ title: String, _ symbol: String, _ hint: String = "") {
        self.id = id; self.title = title; self.symbol = symbol; self.hint = hint
    }

    static func matches(_ list: [Self], _ query: String) -> [Self] {
        let words = query.split(whereSeparator: { $0.isWhitespace }).map(String.init)
        return list.filter { item in
            let extras: String
            switch item.id {
            case .models: extras = "Your AIs Qwen GGUF download import local offline provider ChatGPT Codex Winglet sign in"
            case .board: extras = "agents missions goals tasks approval status"
            case .skills: extras = "skills reusable prompts saved draft templates"
            case .tact: extras = "context memory goals unfinished work resume handoff profile"
            case .settings: extras = "preferences configuration"
            default: extras = ""
            }
            let index = [item.title, item.hint, extras].joined(separator: " ")
            return words.allSatisfy { index.localizedCaseInsensitiveContains($0) }
        }
    }

    static func moved(_ index: Int, _ delta: Int, _ count: Int) -> Int {
        guard count > 0 else { return 0 }
        return (min(max(0, index), count - 1) + delta + count) % count
    }
}

/// One place to jump between conversations, start a draft or find a setting.
struct QuickActions: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var bubble = Bubble.shared
    @State private var search = ""
    @State private var index = 0
    @FocusState private var focus: Bool

    private var choices: [QuickItem] {
        var rows: [QuickItem] = [
            .init(.compose, "Write a message", "square.and.pencil", "⌘L"),
            .init(.workList, "Tasks and chats", "list.bullet.rectangle", "History"),
            .init(.fresh, "New conversation", "bubble.left", "Keep memory"),
            .init(.skills, "Draft templates", "square.grid.2x2", "Drafts"),
            .init(.home, "Wingman", "house", "⌘1"),
            .init(.today, "Today", "calendar", "⌘2"),
            .init(.models, "Models & sign-in", "cpu", "ChatGPT · Winglet"),
            .init(.calls, "Calls and meetings", "phone"),
            .init(.settings, "Settings", "gearshape", "⌘,")
        ]
        if !Alone.on {
            rows += [
                .init(.newAgent, "Create an agent", "bird", "⌘N"),
                .init(.board, "Team board", "rectangle.3.group", "⌘3"),
                .init(.share, "Share my screen", "rectangle.on.rectangle", "⇧⌘S"),
                .init(.bubble, bubble.bubbleEnabled ? "End call" : "Call Wingman", "phone.fill", "⇧⌘B")
            ]
            if !feed.guest { rows.append(.init(.tact, "Tact", "arrow.triangle.branch", "Memory and open work")) }
            if feed.agents.count > 1 { rows.append(.init(.newGroup,"Create a group","person.2")) }
            let resume = Stage.shared.resumeChoice(feed)
            if let resume { rows.insert(resume, at: 0) }
            for a in feed.team + feed.sessions where resume?.id != .agent(a.slug) {
                rows.append(.init(.agent(a.slug), a.name, "person", a.waiting ? "Needs you" : a.working ? "Working" : "Agent"))
            }
            for g in feed.groups where resume?.id != .group(g.slug) { rows.append(.init(.group(g.slug), g.name, "person.2", "Group")) }
        }
        rows += [
            .init(.draft("Help me design an app. Start with a short brief and a first prototype for "), "Design an app", "app.dashed", "Draft"),
            .init(.draft("Draft a short launch post for this audience and product. Keep it unpublished. "), "Draft a launch post", "megaphone", "Draft"),
            .init(.draft("Help me turn this idea into a checklist with owners and a way to verify each result. "), "Plan a project", "checklist", "Draft")
        ]
        return QuickItem.matches(rows, search)
    }

    var body: some View {
        let rows = choices
        VStack(spacing: 12) {
            HStack {
                Text("Quick actions").font(.title2.bold())
                Spacer()
                Button("Done") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            HStack {
                Image(systemName: "magnifyingglass")
                TextField("Find an agent, action or setting", text: $search)
                    .focused($focus).submitLabel(.go)
                    .onSubmit { if rows.indices.contains(index) { choose(rows[index]) } }
                    .onChange(of: search) { _, _ in index = 0 }
            }
            .padding(12).background(Palette.card, in: RoundedRectangle(cornerRadius: 14))
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 3) {
                        if rows.isEmpty { Text("No matches. Try a name or “draft”.").padding() }
                        ForEach(Array(rows.enumerated()), id: \.element.id) { offset, row in
                            choice(row, offset)
                        }
                    }
                }
                .onChange(of: index) { _, next in proxy.scrollTo(next) }
                .onChange(of: rows.map(\.id)) { _, ids in if !ids.indices.contains(index) { index = 0 } }
            }
            Text("⌘K opens this menu. Use ↑ ↓ and Return, or click a row. Drafts stay unsent.")
                .font(.footnote).foregroundStyle(Palette.ink2)
        }
        .padding(20).foregroundStyle(Palette.ink).background(Palette.page)
        .onAppear { focus = !Fixture.on }
        .onKeyPress(.downArrow) { index = QuickItem.moved(index, 1, rows.count); return .handled }
        .onKeyPress(.upArrow) { index = QuickItem.moved(index, -1, rows.count); return .handled }
    }

    private func choice(_ row: QuickItem, _ offset: Int) -> some View {
        Button { choose(row) } label: {
            HStack(spacing: 12) {
                Image(systemName: row.symbol).frame(width: 24)
                Text(row.title).fontWeight(.medium).multilineTextAlignment(.leading)
                Spacer()
                Text(row.hint).font(.footnote).foregroundStyle(Palette.ink2)
            }
            .padding(.horizontal, 12).frame(minHeight: 48)
            .background(index == offset ? Palette.you : .clear, in: RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
        }
        .id(offset).buttonStyle(.plain).hoverEffect(.highlight)
        .onHover { inside in if inside { index = offset } }
    }

    private func choose(_ row: QuickItem) {
        dismiss()
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(360))
            row.id.open()
        }
    }
}

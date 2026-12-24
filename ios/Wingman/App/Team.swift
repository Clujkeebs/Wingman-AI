// Your agents and coding sessions, what Wingman offers, and the few sign-ins it needs. You make and steer agents by
// talking to Wingman; here you see them and can write to one directly.
import SwiftUI

// MARK: - Rows on Home

/// A face for an agent: its first letter in a colour of its own, or a code mark. The dot says what it is doing.
struct AgentFace: View {
    let agent: AgentItem
    var size: CGFloat = 40
    private static let tints: [Color] = [Palette.accent, Color(red: 0.36, green: 0.48, blue: 0.94), Palette.good, Color(red: 0.60, green: 0.40, blue: 0.88), Color(red: 0.86, green: 0.36, blue: 0.60), Color(red: 0.12, green: 0.62, blue: 0.70)]
    private var tint: Color {
        let sum = agent.slug.unicodeScalars.reduce(0) { $0 + Int($1.value) }
        return Self.tints[sum % Self.tints.count]
    }
    private var dot: Color? {
        if agent.waiting { return Palette.hold }
        return agent.working ? Palette.good : nil
    }
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: agent.code ? size * 0.28 : size / 2, style: .continuous)
        shape.fill(tint.opacity(agent.paused ? 0.10 : 0.18)).frame(width: size, height: size)
            .overlay { mark.foregroundStyle(agent.paused ? Palette.ink2 : tint) }
            .overlay(alignment: .bottomTrailing) {
                if let dot { Circle().fill(dot).frame(width: 12, height: 12).overlay(Circle().stroke(Palette.page, lineWidth: 2)) }
            }
            .accessibilityHidden(true)
    }
    @ViewBuilder private var mark: some View {
        if agent.code { Image(systemName: "chevron.left.forwardslash.chevron.right").font(.system(size: size * 0.32, weight: .bold)) }
        else { Text(agent.name.prefix(1).uppercased()).font(.system(size: size * 0.44, weight: .bold, design: .rounded)) }
    }
}

extension AgentItem {
    /// One plain line: what it is doing, else what it said last.
    var line: String {
        if waiting { return "Needs your OK" }
        if working { return OwnerStep.shown(step) ?? "Working" }
        if paused { return "Paused" }
        if !last.isEmpty { return (lastMine ? "You: " : "") + Speech.plain(last).replacing("\n", with: " ") }
        return job.replacing("\n", with: " ")
    }
    var time: String {
        guard at > .distantPast, !working, !waiting else { return "" }
        return Calendar.current.isDateInToday(at) ? at.formatted(date: .omitted, time: .shortened) : at.formatted(.dateTime.day().month(.abbreviated))
    }
}

struct AgentRow: View {
    let agent: AgentItem
    /// The newest step, live.
    var step: String?
    var open: () -> Void
    private var fresh: Bool { agent.unseen > 0 }

    var body: some View {
        Button(action: open) {
            HStack(spacing: 12) {
                AgentFace(agent: agent)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(agent.name).font(.body.weight(fresh ? .semibold : .medium)).lineLimit(1)
                        Spacer(minLength: 8)
                        Text(agent.time).font(.footnote.monospacedDigit()).foregroundStyle(Palette.ink2).lineLimit(1).fixedSize()
                    }
                    Text(agent.working ? step ?? agent.line : agent.line).font(.subheadline).lineLimit(2).multilineTextAlignment(.leading)
                        .foregroundStyle(agent.waiting ? Palette.holdText : fresh ? Palette.ink : Palette.ink2)
                }
                if fresh { Circle().fill(Palette.accent).frame(width: 9, height: 9).accessibilityLabel("New") }
            }
            .padding(.vertical, 12).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityHint("Opens the conversation")
    }
}

/// Something Wingman wants you to know, or offers to do.
struct NoticeRow: View {
    let notice: NoticeItem
    var yes: (() -> Void)?
    var open: (() -> Void)?
    var clear: (() -> Void)?

    private var icon: String {
        switch notice.kind {
        case "idea": return "lightbulb.fill"
        case "problem": return "exclamationmark.triangle.fill"
        case "remind": return "bell.fill"
        case "needs": return "hand.raised.fill"
        case "brief": return "sun.max.fill"
        default: return "checkmark.circle.fill"
        }
    }
    private var tint: Color {
        switch notice.kind {
        case "problem": return Palette.bad
        case "needs", "idea": return Palette.hold
        case "remind", "brief": return Palette.accent
        default: return Palette.good
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon).font(.body).foregroundStyle(tint).frame(width: 24).padding(.top, 2).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(notice.title).font(.body.weight(.medium)).fixedSize(horizontal: false, vertical: true)
                if !notice.body.isEmpty { Text(Speech.plain(notice.body)).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(4) }
                actions
            }
            Spacer(minLength: 0)
            if let clear {
                Button(action: clear) { Image(systemName: "xmark").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                    .buttonStyle(.plain).accessibilityLabel(notice.idea ? "No thanks" : "Clear").padding(.top, -10).padding(.trailing, -12)
            }
        }
        .padding(.vertical, 12)
    }
    @ViewBuilder private var actions: some View {
        if notice.idea, let yes {
            Button(action: yes) {
                Text("Do it").font(.subheadline.weight(.semibold)).foregroundStyle(.white).padding(.horizontal, 16).frame(minHeight: 36)
                    .background(Palette.button, in: Capsule()).frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        } else if let open {
            Button("Open", action: open).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.signal).buttonStyle(.plain)
                .frame(minHeight: 44).contentShape(Rectangle())
        }
    }
}

// MARK: - The sign-ins only you can do

/// Shown on Home until the accounts Wingman depends on are linked, or you put it away.
struct ConnectCard: View {
    @ObservedObject var services: Services
    let missing: [Service]
    var connect: (Service) -> Void
    var later: () -> Void

    /// In the order they matter. One that cannot be linked is not asked for.
    static func missing(_ list: [Service]) -> [Service] {
        ["tact", "composio", "github"].compactMap { id in list.first { $0.id == id && ($0.state == "available" || $0.state == "broken") } }
    }
    static func why(_ id: String) -> String {
        switch id {
        case "tact": return "Your memory, so Wingman and your agents know you and your goals"
        case "composio": return "Mail, calendar, messages and hundreds of other apps"
        default: return "Coding sessions, and Wingman improving itself"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(missing.count == 1 ? "One sign-in left" : "\(missing.count) sign-ins left").font(.headline).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                Button("Not now", action: later).font(.subheadline).foregroundStyle(Palette.ink2).buttonStyle(.plain).frame(minHeight: 44).contentShape(Rectangle())
            }
            ForEach(missing) { s in row(s) }
            if !services.problem.isEmpty { Text(services.problem).font(.footnote).foregroundStyle(Palette.bad) }
        }
        .padding(16).plate()
    }
    private func row(_ s: Service) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(s.name).font(.body.weight(.medium))
                Text(Self.why(s.id)).font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            Button { connect(s) } label: {
                Group { if services.busy == s.id { ProgressView().controlSize(.small) } else { Text("Connect") } }
                    .font(.subheadline.weight(.semibold)).padding(.horizontal, 16).frame(minHeight: 36)
                    .background(Palette.raised, in: Capsule()).overlay(Capsule().strokeBorder(Palette.line)).frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).disabled(!services.busy.isEmpty).accessibilityLabel("Connect \(s.name)")
        }
    }
}

// MARK: - One agent

@MainActor
final class AgentChat: ObservableObject {
    let slug: String
    @Published var agent: AgentItem?
    @Published var messages: [AgentMessage] = []
    @Published var problem = ""
    @Published var sending = false
    @Published var gone = false

    init(_ slug: String) {
        self.slug = slug
        if Fixture.on { agent = HomeFeed.shared.agents.first { $0.slug == slug }; messages = Fixture.talk(slug) }
    }
    private var path: String { "/v1/agents/" + slug }

    func load() async {
        guard !Fixture.on else { return }
        do {
            guard let row = try await SharedConfig.get(path + "?n=80") as? [String: Any] else { throw SharedConfig.APIError.invalid }
            agent = AgentItem(row)
            let now = (row["messages"] as? [[String: Any]] ?? []).compactMap(AgentMessage.init)
            if now != messages { messages = now }
            problem = ""
            if agent?.unseen ?? 0 > 0 { _ = try? await SharedConfig.post(path + "/seen") }
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }

    func say(_ text: String) async -> Bool {
        sending = true
        defer { sending = false }
        do {
            _ = try await SharedConfig.post(path + "/say", ["text": text])
            await load()
            return true
        } catch { problem = "That didn’t reach \(agent?.name ?? "it"). " + error.localizedDescription; return false }
    }

    func change(_ body: [String: Any]) async -> Bool {
        do {
            let row = try await SharedConfig.post(path, body)
            agent = AgentItem(row) ?? agent
            problem = ""
            await HomeFeed.shared.load()
            return true
        } catch { problem = error.localizedDescription; return false }
    }

    func remove() async {
        do {
            try await SharedConfig.delete(path)
            gone = true
            await HomeFeed.shared.load()
        } catch { problem = error.localizedDescription }
    }
}

struct AgentView: View {
    var close: () -> Void
    @StateObject private var chat: AgentChat
    @ObservedObject private var brain = Brain.shared
    @ObservedObject private var feed = HomeFeed.shared
    @State private var typed = ""
    @State private var removing = false
    @State private var editing = false
    @State private var steps = false
    @State private var teaching: AgentMessage?
    @State private var learned = false
    @State private var browsing = false
    @ObservedObject private var ais = OwnAis.shared

    init(slug: String, close: @escaping () -> Void) {
        self.close = close
        _chat = StateObject(wrappedValue: AgentChat(slug))
    }

    private var name: String { chat.agent?.name ?? "" }
    private var clean: String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var question: PendingConfirm? { brain.confirms.first { $0.lasting && $0.agent == chat.slug } }
    private var live: [StepLine] {
        guard let run = chat.agent?.run else { return [] }
        return OwnerStep.shown((brain.jobSteps[run] ?? []).map { StepLine(text: Speech.plain($0.text), at: $0.at) })
    }

    var body: some View {
        GeometryReader { geo in
            let page = Page(width: geo.size.width, height: geo.size.height)
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let agent = chat.agent { about(agent) }
                    ForEach(chat.messages) { bubble($0) }
                    if let agent = chat.agent, let url = agent.browserURL { BrowserCard(slug: agent.slug, title: agent.browserTitle, url: url) { browsing = true } }
                    if let agent = chat.agent, agent.working {
                        let now = OwnerStep.shown(agent.step) ?? "Working"
                        StepList(steps: live.last?.text == now ? Array(live.dropLast()) : live, live: now, keep: 3, expanded: $steps)
                    }
                    if !chat.problem.isEmpty { Text(chat.problem).font(.callout).foregroundStyle(Palette.bad) }
                }
                .padding(.vertical, 20).modifier(Column(page: page))
            }
            .defaultScrollAnchor(.bottom).scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom, spacing: 0) { dock(page) }
        }
        .foregroundStyle(Palette.ink).background { Palette.page.ignoresSafeArea() }
        .navigationTitle(name).navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) { menu }
            ToolbarItem(placement: .confirmationAction) { Button("Done", action: close) }
        }
        .sheet(isPresented: $editing) { AgentEditor(chat: chat) }
        .sheet(item: $teaching) { m in TeachView(who: chat.slug, name: name, ask: asked(before: m), answer: m.text) }
        .sheet(isPresented: $learned) { NavigationStack { LessonsView(who: chat.slug, name: name).toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { learned = false } } } }.tint(Palette.signal) }
        .sheet(isPresented: $browsing) { BrowserView(slug: chat.slug, name: name) { browsing = false } }
        .task { if ais.presets.isEmpty { await ais.load() } }
        .confirmationDialog("Remove \(name)?", isPresented: $removing, titleVisibility: .visible) {
            Button("Remove", role: .destructive) { Task { await chat.remove() } }
        } message: { Text(chat.agent?.code == true ? "It stops working. What it already saved on GitHub stays there." : "It stops working and leaves your list.") }
        .task { await follow() }
        .onChange(of: feed.agents) { _, _ in Task { await chat.load() } }
        .onChange(of: chat.gone) { _, gone in if gone { close() } }
        .onAppear { feed.reading = chat.slug }
        .onDisappear { feed.reading = "" }
    }

    /// What you said last before that answer.
    private func asked(before m: AgentMessage) -> String { chat.messages.last { $0.mine && $0.id < m.id }?.text ?? "" }
    private func follow() async {
        while !Task.isCancelled {
            await chat.load()
            do { try await Task.sleep(for: .seconds(chat.agent?.working == true ? 5 : 20)) } catch { return }
        }
    }

    private func about(_ agent: AgentItem) -> some View {
        HStack(alignment: .top, spacing: 12) {
            AgentFace(agent: agent, size: 48)
            VStack(alignment: .leading, spacing: 4) {
                Text(agent.job).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(4)
                if let next = agent.next, !agent.paused {
                    Text("Next check \(next.formatted(.dateTime.weekday(.wide).hour().minute()))").font(.footnote).foregroundStyle(Palette.ink2)
                }
                if !agent.ai.isEmpty { Text("Runs on \(agent.ai)").font(.footnote).foregroundStyle(Palette.ink2) }
                if let page = agent.page { Link(agent.repo, destination: page).font(.footnote.weight(.semibold)) }
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).plate()
    }

    @ViewBuilder private func bubble(_ m: AgentMessage) -> some View {
        if m.mine {
            Text(m.text).textSelection(.enabled).padding(.horizontal, 16).padding(.vertical, 10)
                .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
                .frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 48)
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Formatted(source: m.text)
                Text(m.at.formatted(date: Calendar.current.isDateInToday(m.at) ? .omitted : .abbreviated, time: .shortened)).font(.caption).foregroundStyle(Palette.ink2)
            }
            .contentShape(Rectangle())
            .contextMenu {
                Button("Teach", systemImage: "graduationcap") { teaching = m }
                Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = m.text }
            }
        }
    }

    private func runOn(_ id: Int?) { Task { _ = await chat.change(["ai": id.map { $0 as Any } ?? NSNull()]) } }
    private var menu: some View {
        Menu {
            let paused = chat.agent?.paused == true
            Button(paused ? "Resume" : "Pause", systemImage: paused ? "play" : "pause") { Task { _ = await chat.change(["paused": !paused]) } }
            if chat.agent?.own != true { Button("Change name or job", systemImage: "pencil") { editing = true } }
            Button("What it learned", systemImage: "graduationcap") { learned = true }
            let able = ais.list.filter(\.agents)
            if chat.agent?.own != true, !able.isEmpty {
                Menu("Runs on", systemImage: "cpu") {
                    Button("Wingman’s own") { runOn(nil) }
                    ForEach(able) { ai in Button(ai.name) { runOn(ai.id) } }
                }
            }
            Divider()
            Button("Remove", systemImage: "trash", role: .destructive) { removing = true }
        } label: { Image(systemName: "ellipsis.circle") }
        .accessibilityLabel("More").disabled(chat.agent == nil)
    }

    private func dock(_ page: Page) -> some View {
        VStack(spacing: 8) {
            if let q = question {
                DecisionCard(kind: "Approve this?", text: q.plain, detail: "", yes: "Approve", no: "Decline", limit: page.decision,
                             approve: { brain.answer(q, true) }, decline: { brain.answer(q, false) })
            }
            HStack(alignment: .bottom, spacing: 4) {
                TextField("Message \(name)", text: $typed, axis: .vertical).lineLimit(1...5).submitLabel(.send).padding(.vertical, 11).padding(.leading, 12)
                    .onChange(of: typed) { _, t in if t.hasSuffix("\n") { typed = String(t.dropLast()); send() } }
                Button(action: send) {
                    Image(systemName: "arrow.up").font(.body.weight(.semibold)).foregroundStyle(.white).frame(width: 44, height: 44)
                        .background(Palette.button.opacity(clean.isEmpty ? 0.35 : 1), in: Circle())
                }
                .buttonStyle(.plain).disabled(clean.isEmpty || chat.sending).accessibilityLabel("Send")
            }
            .padding(4).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.field, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radius.field, style: .continuous).strokeBorder(Palette.line))
        }
        .padding(.vertical, 12).modifier(Column(page: page)).background(Palette.page)
    }

    private func send() {
        let text = clean
        guard !text.isEmpty, !chat.sending else { return }
        typed = ""
        Haptics.tick()
        Task { if !(await chat.say(text)), typed.isEmpty { typed = text } }
    }
}

private struct AgentEditor: View {
    @ObservedObject var chat: AgentChat
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var job = ""
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Listing {
                Section("Name") { TextField("Name", text: $name) }
                Section { TextField("What it does", text: $job, axis: .vertical).lineLimit(4...16) } header: { Text("Its job") } footer: { Footnote("To change when it works, tell it: “check every morning at 8”.") }
                if !chat.problem.isEmpty { Text(chat.problem).foregroundStyle(Palette.bad) }
            }
            .navigationTitle("Change").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(saving || name.trimmingCharacters(in: .whitespaces).isEmpty || job.trimmingCharacters(in: .whitespaces).isEmpty) }
            }
            .onAppear { name = chat.agent?.name ?? ""; job = chat.agent?.job ?? "" }
        }
        .tint(Palette.signal)
    }
    private func save() {
        saving = true
        Task {
            defer { saving = false }
            if await chat.change(["name": name.trimmingCharacters(in: .whitespaces), "role": job.trimmingCharacters(in: .whitespacesAndNewlines)]) { dismiss() }
        }
    }
}

// MARK: - Everything it told you

struct NoticesView: View {
    @ObservedObject private var feed = HomeFeed.shared
    var open: (String) -> Void

    var body: some View {
        Listing {
            if !feed.reminders.isEmpty {
                Section("Coming up") { ForEach(feed.reminders) { r in reminder(r) } }
            }
            if feed.notices.isEmpty {
                ContentUnavailableView("Nothing yet", systemImage: "bell", description: Text("When an agent finishes, something breaks, or Wingman has an idea, it shows here."))
            } else {
                Section(feed.reminders.isEmpty ? "" : "Earlier") {
                    ForEach(feed.notices) { n in
                        NoticeRow(notice: n, yes: n.idea && !n.seen ? { feed.accept(n) } : nil, open: feed.has(n.agent) ? { open(n.agent) } : nil)
                    }
                }
            }
        }
        .navigationTitle("Notifications").navigationBarTitleDisplayMode(.inline)
        .refreshable { await feed.load() }
        // What you have looked at is no longer new. An offer stays open until you answer it.
        .onDisappear { seen() }
    }
    private func seen() {
        let ids = feed.notices.filter { !$0.seen && !$0.idea && $0.approval.isEmpty }.map(\.id)
        guard !ids.isEmpty, !Fixture.on else { return }
        Task { _ = try? await SharedConfig.post("/v1/notices/seen", ["ids": ids]); await feed.load() }
    }
    private func reminder(_ r: ReminderItem) -> some View {
        HStack(spacing: 12) {
            Image(systemName: r.kind == "timer" ? "timer" : r.kind == "alarm" ? "alarm" : "bell").foregroundStyle(Palette.accent).frame(width: 24).accessibilityHidden(true)
            Text(r.text.isEmpty ? r.kind.capitalized : r.text)
            Spacer(minLength: 8)
            if r.kind == "timer", r.at > Date() { Text(r.at, style: .timer).monospacedDigit().foregroundStyle(Palette.ink2) }
            else { Text(r.at.formatted(.dateTime.weekday().hour().minute())).foregroundStyle(Palette.ink2) }
        }
        .swipeActions(allowsFullSwipe: true) {
            Button("Cancel", role: .destructive) { Task { try? await SharedConfig.delete("/v1/reminders/\(r.id)"); await feed.load() } }
        }
    }
}

/// What changed in Wingman, by itself or because you asked.
struct ChangesView: View {
    @State private var changes: [ChangeItem] = []
    @State private var loaded = false
    var body: some View {
        Listing {
            if loaded, changes.isEmpty {
                ContentUnavailableView("Nothing yet", systemImage: "wand.and.stars", description: Text("Tell Wingman what isn’t working well. It changes itself and the result shows here."))
            }
            ForEach(changes) { c in
                VStack(alignment: .leading, spacing: 4) {
                    Text(c.text).fixedSize(horizontal: false, vertical: true)
                    HStack(spacing: 8) {
                        Text(c.at.formatted(date: .abbreviated, time: .shortened)).foregroundStyle(Palette.ink2)
                        if let url = c.url { Link("Details", destination: url).fontWeight(.semibold) }
                    }
                    .font(.footnote)
                }
            }
        }
        .navigationTitle("Improvements").navigationBarTitleDisplayMode(.inline)
        .task { await load() }.refreshable { await load() }
    }
    private func load() async {
        changes = ((try? await SharedConfig.get("/v1/changelog")) as? [[String: Any]] ?? []).compactMap(ChangeItem.init)
        loaded = true
    }
}

// Your agents and what you build with them: their talk, kept while you look elsewhere, and changing one.
import SwiftUI

extension AgentItem {
    /// One plain line: what it is doing now, else what came of it, else when it works again.
    var line: String {
        if waiting { return "Waits for your answer" }
        if working { return OwnerStep.shown(step) ?? "Working" }
        if paused { return "Paused" }
        if failed { return "Stopped: " + Speech.plain(last.replacingOccurrences(of: "I stopped: ", with: "")).replacing("\n", with: " ") }
        if !last.isEmpty, !lastMine { return "Done: " + Speech.plain(last).replacing("\n", with: " ") }
        if let next { return "Next: " + (Calendar.current.isDateInToday(next) ? "" : next.formatted(.dateTime.weekday(.wide)) + ", ") + next.formatted(date: .omitted, time: .shortened) }
        return "Nothing to do right now"
    }
    var time: String {
        guard at > .distantPast, !working, !waiting else { return "" }
        return Calendar.current.isDateInToday(at) ? at.formatted(date: .omitted, time: .shortened) : at.formatted(.dateTime.day().month(.abbreviated))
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
    /// What stands in its room instead of its work.
    enum Panel: Equatable { case none, edit, learned, teach(AgentMessage) }
    @Published var panel = Panel.none { didSet { if panel != oldValue { Stage.shared.objectWillChange.send() } } }
    /// You took over its browser: you tap and type in it yourself.
    @Published var mine = false { didSet { if mine != oldValue { Stage.shared.objectWillChange.send() } } }
    /// Its room is yours for now.
    var inUse: Bool { mine || panel != .none }
    /// Your words that did not reach it, on their way back into the field.
    @Published var unsent = ""

    /// One talk per agent, kept while you look elsewhere.
    private static var all: [String: AgentChat] = [:]
    static func open(_ slug: String) -> AgentChat {
        if let there = all[slug] { return there }
        let new = AgentChat(slug); all[slug] = new
        return new
    }
    /// What you said last before that answer.
    func asked(before m: AgentMessage) -> String { messages.last { $0.mine && $0.id < m.id }?.text ?? "" }

    private init(_ slug: String) {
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
            Cards.shared.put(row["cards"], helper: slug)
            problem = ""
            if agent?.unseen ?? 0 > 0 { _ = try? await SharedConfig.post(path + "/seen") }
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }

    /// Your words, typed or said out loud. What does not arrive goes back into its field, and you are told why wherever you are.
    func say(_ text: String) async {
        guard !Fixture.on else { return }
        let name = agent?.name ?? HomeFeed.shared.agents.first { $0.slug == slug }?.name
        guard !LocalAnswer.on else {
            back(text, "Private is on, so I didn’t send that. \(name ?? "It") works on your server. To talk to it, turn private off in Settings, Your AIs.")
            return
        }
        sending = true
        defer { sending = false }
        do {
            _ = try await SharedConfig.post(path + "/say", ["text": text])
            await load()
        } catch { back(text, "That didn’t reach \(name ?? "your agent"), so your words are back in the field. " + error.localizedDescription) }
    }
    private func back(_ text: String, _ why: String) {
        unsent = unsent.isEmpty ? text : unsent + " " + text
        Brain.shared.notice = why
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
            Self.all[slug] = nil
            Stage.shared.go(.wingman)
            await HomeFeed.shared.load()
        } catch { problem = error.localizedDescription }
    }
}

struct AgentEditor: View {
    @ObservedObject var chat: AgentChat
    @State private var name = ""
    @State private var job = ""
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Listing {
                Section("Name") { TextField("Name", text: $name) }
                Section { TextField("What it does", text: $job, axis: .vertical).lineLimit(4...16) } header: { Text("Its job") } footer: { Footnote("To change when it works, just tell it: “look every morning at 8”.") }
                if !chat.problem.isEmpty { Text(chat.problem).foregroundStyle(Palette.bad) }
            }
            .navigationTitle("Change").titled()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { chat.panel = .none } }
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
            if await chat.change(["name": name.trimmingCharacters(in: .whitespaces), "role": job.trimmingCharacters(in: .whitespacesAndNewlines)]) { chat.panel = .none }
        }
    }
}

/// Everything it told you, for as long as it is kept.
struct NoticesView: View {
    @ObservedObject private var feed = HomeFeed.shared
    var body: some View {
        Listing {
            if feed.notices.isEmpty { ContentUnavailableView("Nothing yet", systemImage: "bell", description: Text("When an agent finishes or something breaks, it is kept here.")) }
            ForEach(feed.notices) { n in
                VStack(alignment: .leading, spacing: 4) {
                    Text(n.title).font(.body.weight(.semibold))
                    if !n.body.isEmpty { Text(Speech.plain(n.body)).font(.callout).foregroundStyle(Palette.ink2) }
                    Text(n.at.formatted(date: .abbreviated, time: .shortened)).font(.footnote).foregroundStyle(Palette.ink2)
                }
                .padding(.vertical, 4)
            }
        }
        .navigationTitle("News").titled().refreshable { await feed.load() }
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
        .navigationTitle("Improvements").titled()
        .task { await load() }.refreshable { await load() }
    }
    private func load() async {
        changes = ((try? await SharedConfig.get("/v1/changelog")) as? [[String: Any]] ?? []).compactMap(ChangeItem.init)
        loaded = true
    }
}

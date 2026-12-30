// Your agents and what you build with them: their talk, kept while you look elsewhere, and changing one.
import SwiftUI

extension AgentItem {
    /// One plain line: what it is doing now, else what came of it, else when it works again.
    var line: String {
        if waiting { return "Waits for your answer" }
        if working { return OwnerStep.shown(step) ?? "Working" }
        if paused { return pause }
        if failed { return "Stopped: " + Speech.plain(last.replacingOccurrences(of: "I stopped: ", with: "")).replacing("\n", with: " ") }
        if !last.isEmpty, !lastMine { return Speech.plain(last).replacing("\n", with: " ") }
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
    private let scope = DraftBook.shared
    var isCurrentBook: Bool { scope === DraftBook.shared }
    @Published private(set) var missionSkills: [MissionSkill] = []
    @Published private(set) var supportsAnimalStyle = false
    private(set) var supportsMissionReceipt = false
    private var catalogLoaded = false
    private var supportsStatus = false
    @Published private(set) var deliveryNote = ""
    @Published var agent: AgentItem?
    @Published var messages: [AgentMessage] = []
    @Published private(set) var target: AgentTarget?
    private var fade: Task<Void, Never>?
    func point(_ mark: AgentTarget) {
        fade?.cancel()
        target = mark
        fade = Task {
            do { try await Task.sleep(for: .milliseconds(1750)) } catch { return }
            target = nil
        }
    }
    @Published var problem = ""
    @Published private(set) var pending = 0
    private var loadVersion = 0
    /// What it does by itself, what it keeps in mind, and what it may use. Nil: this server doesn't say.
    @Published var routines: [Routine]?
    @Published var notes: [AgentNote]?
    @Published var computers: [ComputerItem] = []
    @Published var fileComputer = 0
    @Published var assigning = false
    @Published var apps: [AgentApp] = []
    /// The one thing it is locked in on, its list, the tables it keeps, and how the last month went.
    @Published var goal: AgentGoal?
    @Published var items: [GoalItem] = []
    @Published var tables: [AgentTable] = []
    @Published var how: AgentHow?
    /// This server lets an agent lock in.
    @Published var locks = false
    /// Its details are open over the talk, where there is no place beside it.
    @Published var details = false
    /// The part of its details you chose. Until then it is its browser while there is something to see, else the details.
    @Published var part: AgentPart?
    /// You took over its browser: you tap and type in it yourself, and its room is yours for now.
    @Published var mine = false { didSet { if mine != oldValue { Stage.shared.objectWillChange.send() } } }
    /// Your words that did not reach it, on their way back into the field.
    @Published var unsent = ""

    /// One talk per agent, kept while you look elsewhere.
    private static var all: [String: AgentChat] = [:]
    static func cancelPictures() { for chat in all.values { chat.closeGuide() } }
    static func open(_ slug: String) -> AgentChat {
        if let there = all[slug], there.scope === DraftBook.shared { return there }
        let new = AgentChat(slug); all[slug] = new
        return new
    }
    /// What you said last before that answer.
    func asked(before m: AgentMessage) -> String { messages.last { $0.mine && $0.id < m.id }?.text ?? "" }

    private init(_ slug: String) {
        self.slug = slug
        if Fixture.on { agent = HomeFeed.shared.agents.first { $0.slug == slug }; messages = Fixture.talk(slug); take(Fixture.details(slug)) }
    }
    var path: String { "/v1/agents/" + slug }

    func load() async {
        guard !Fixture.on, scope === DraftBook.shared else { return }
        do {
            loadVersion += 1
            let version = loadVersion
            let row = try await SharedConfig.readFromChat(path + (catalogLoaded ? "?n=80" : "?n=80&agentOptions=1"))
            guard scope === DraftBook.shared, version == loadVersion, !Task.isCancelled else { return }
            if !catalogLoaded {
                supportsMissionReceipt = row["missionReceipt"] as? Int == 1
                supportsAnimalStyle = row["animalStyle"] as? Int == 1
                missionSkills = MissionSkill.catalog(row["missionSkills"])
                catalogLoaded = true
            }
            supportsStatus = row["boundDecisions"] as? Int == 1
            agent = AgentItem(row)
            let now = (row["messages"] as? [[String: Any]] ?? []).compactMap(AgentMessage.init)
            if now != messages { messages = now }
            Cards.shared.put(row["cards"], helper: slug)
            take(row)
            problem = ""
            if agent?.unseen ?? 0 > 0 { _ = try? await SharedConfig.postFromChat(path + "/seen", [:]) }
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }

    private func take(_ row: [String: Any]) {
        let does = (row["routines"] as? [[String: Any]])?.compactMap(Routine.init), keeps = (row["notes"] as? [[String: Any]])?.compactMap(AgentNote.init)
        let may = (row["apps"] as? [[String: Any]] ?? []).compactMap(AgentApp.init)
        if does != routines { routines = does }
        if keeps != notes { notes = keeps }
        if may != apps { apps = may }
        let choices = (row["computers"] as? [[String: Any]] ?? []).compactMap(ComputerItem.init)
        if choices != computers { computers = choices }
        if let id = row["fileComputer"] as? Int, id != fileComputer { fileComputer = id }
        let aim = AgentGoal(row["goal"] as? [String: Any]), todo = (row["items"] as? [[String: Any]] ?? []).compactMap(GoalItem.init)
        if aim != goal { goal = aim }
        if todo != items { items = todo }
        let sheets = (row["data"] as? [[String: Any]] ?? []).compactMap(AgentTable.init), month = AgentHow(row["how"] as? [String: Any])
        if sheets != tables { tables = sheets }
        if month != how { how = month }
        if locks != (row["goal"] != nil) { locks.toggle() } // null when it has none, missing from an older server
    }

    /// Your words, typed or said out loud. What does not arrive goes back into its field, and you are told why wherever you are.
    @Published var screenReply = ""
    private var screenTask: Task<Void, Never>?
    func closeGuide() { screenTask?.cancel(); screenReply = "" }

    static func statusQuestion(_ text: String) -> Bool {
        ["inspect", "clarify"].contains(MiniRules.shared.agentIntent(text))
    }

    func inspect() async {
        guard !Fixture.on, isCurrentBook, !LocalAnswer.on else { return }
        do {
            let row = try await SharedConfig.readFromChat(path + "/status")
            guard isCurrentBook, !Task.isCancelled, !LocalAnswer.on else { return }
            deliveryNote = row["answer"] as? String ?? "Status unavailable."
        } catch {
            if isCurrentBook && !LocalAnswer.on { deliveryNote = "Couldn’t check progress. Refresh or update your server." }
        }
    }

    func say(_ text: String, spoken: Bool = false, reference: String? = nil, questionID: String? = nil) async {
        let book = DraftBook.shared
        guard scope === book else {
            if let reference { book.hold(reference, rejected: true) }
            return
        }
        let ref = reference ?? UUID().uuidString
        var dispatched = false
        defer { if !dispatched && reference != nil { book.finish(ref) } }
        guard !Fixture.on else { return }
        if let held = MiniRules.shared.withdrawn(text) {
            dispatched = true
            if reference != nil { book.hold(ref, rejected: true) }
            deliveryNote = held
            return
        }
        if questionID == nil {
            if VisualPrivacy.shared.handle(text) { return }
            if ScreenLink.covered && ScreenGuide.requested(text, sharing: true) {
                Brain.shared.notice = "Eyes closed. Tap Open eyes to allow screen access."
                return
            }
            Brain.shared.ownerSpeaking()
            closeGuide()
            if ScreenShare.shared.available, ScreenGuide.stops(text) {
                ScreenShare.shared.disconnect()
                Brain.shared.notice = "Screen access is off. Tap the red indicator to stop the iPadOS broadcast."
                return
            }
            if !ScreenShare.shared.available && ScreenGuide.requiresFrame(text) {
                screenReply = ScreenGuide.missing
                return
            }
            if ScreenGuide.requested(text, sharing: ScreenShare.shared.available) {
                screenReply = "Checking the shared screen…"
                let hush = Voice.shared.hushes
                screenTask = Task {
                    do {
                        let result = try await ScreenShare.shared.guide(text, privateOnly: LocalAnswer.on, advice: false, agent: slug)
                        try Task.checkCancellation()
                        screenReply = result.text
                        if spoken && Speech.When.current.allows(spoken: true) && hush == Voice.shared.hushes {
                            if let receipt = result.receipt, ServerVoice.chosen, !LocalAnswer.on { Voice.shared.say(receipt) }
                            else { Voice.shared.say(result.text, kept: result.local) }
                        }
                    } catch { if !Task.isCancelled { screenReply = error.localizedDescription } }
                }
                return
            }
        }
        let name = agent?.name ?? HomeFeed.shared.agents.first { $0.slug == slug }?.name
        guard !LocalAnswer.on else {
            back(text, "Private is on, so I didn’t send that. \(name ?? "It") works on your server. To talk to it, turn private off in Settings, Your AIs.")
            return
        }
        let status = questionID == nil && Self.statusQuestion(text)
        if !supportsStatus && MiniRules.shared.agentIntent(text) != "stop" {
            await load()
            guard book === DraftBook.shared, !Task.isCancelled, !LocalAnswer.on, supportsStatus else {
                dispatched = true
                if reference != nil { book.hold(ref, rejected: true) }
                else if book === DraftBook.shared { back(text, "Refresh the agent or update your server. Nothing sent.") }
                if book === DraftBook.shared { deliveryNote = "Couldn’t verify safe question handling. Refresh the agent or update your server. Nothing sent." }
                return
            }
        }
        deliveryNote = ""
        let last = messages.last?.id ?? 0, hush = Voice.shared.hushes
        pending += 1
        defer { pending -= 1 }
        do {
            dispatched = true
            var payload: [String: Any] = ["text": text, "ref": ref, "direct": true]
            if let questionID { payload["question"] = questionID; payload["intent"] = "answer" }
            let response = try await SharedConfig.postFromChat(path + (status ? "/status" : "/decide"), payload)
            guard book === DraftBook.shared else { book.hold(ref); return }
            if response["kind"] as? String == "blocked", response["ref"] as? String == ref {
                if reference != nil { book.hold(ref, rejected: true) }
                deliveryNote = DraftBook.Receipt.agent(response, ref: ref).message
                return
            }
            guard response["ok"] as? Bool == true else { throw SharedConfig.APIError.invalid }
            if status {
                guard response["kind"] as? String == "status", response["ref"] as? String == ref,
                      let owner = response["ownerId"] as? Int, let reply = response["replyId"] as? Int,
                      reply > owner else { throw SharedConfig.APIError.invalid }
                await load()
                guard book === DraftBook.shared else { book.hold(ref); return }
                guard messages.contains(where: { $0.id == owner && $0.mine }),
                      let result = messages.first(where: { $0.id == reply && !$0.mine }) else {
                    book.hold(ref)
                    deliveryNote = "Status received. Refresh to see the linked messages."
                    return
                }
                book.finish(ref)
                if spoken && hush == Voice.shared.hushes && Speech.When.current.allows(spoken: true) {
                    Voice.shared.say(result.text, kept: true)
                }
                return
            }
            if reference != nil { book.finish(ref) }
            await load()
            guard book === DraftBook.shared else { return }
            if spoken { LiveCall.shared.listenForReply(self, slug: slug, after: last, question: text, hush: hush) }
        } catch {
            guard book === DraftBook.shared else { book.hold(ref); return }
            if reference != nil {
                book.hold(ref, rejected: DraftBook.rejected(error))
                Brain.shared.notice = "Check delivery before sending again. " + error.localizedDescription
            } else { back(text, "Delivery unconfirmed. Check the conversation before sending again. " + error.localizedDescription) }
        }
    }
    private func back(_ text: String, _ why: String) {
        unsent = unsent.isEmpty ? text : unsent + " " + text
        Brain.shared.notice = why
    }

    /// What waits is worth more than what it is doing: it stops for it and reads it.
    func tellNow() async {
        Haptics.tick()
        guard !Fixture.on else { return }
        if let why = await run({ _ = try await SharedConfig.post(path + "/now") }) { Brain.shared.notice = why }
        await load()
    }
    /// It never read this. Your words are back in the field.
    func takeBack(_ m: AgentMessage) async {
        Haptics.tick()
        guard !Fixture.on else { return }
        if let why = await run({
            let text = try await SharedConfig.drop(path + "/waiting/\(m.id)")["text"] as? String ?? m.text
            withAnimation(Spring.answer) { messages.removeAll { $0.id == m.id } }
            unsent = unsent.isEmpty ? text : unsent + " " + text
        }) { Brain.shared.notice = why }
        await load()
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

    // MARK: Its details. What goes wrong comes back as words, to be said where you are.

    /// Why something in its details could not be changed.
    @Published var trouble = ""
    /// Shows it as the server has it again, and says why.
    func tell(_ why: String?) async {
        if why != nil { await load() }
        trouble = why ?? ""
    }
    func run(_ work: () async throws -> Void) async -> String? {
        do { try await work(); return nil } catch { return error.localizedDescription }
    }
    /// "check prices every Monday at 9": the server reads the time out of it.
    func add(routine say: String) async -> String? {
        await run {
            guard !Fixture.on, let new = Routine(try await SharedConfig.post(path + "/routines", ["say": say], timeout: 60)["routine"] as? [String: Any] ?? [:]) else { return }
            withAnimation(Spring.answer) { routines = (routines ?? []).filter { $0.id != new.id } + [new] }
        }
    }
    func set(_ r: Routine, _ change: [String: Any]) async -> String? {
        if let on = change["on"] as? Bool, let i = routines?.firstIndex(where: { $0.id == r.id }) { routines?[i].on = on } // the switch moves at once
        guard !Fixture.on else { return nil }
        return await run {
            let now = try await SharedConfig.patch(path + "/routines/" + r.id, change)["routine"] as? [String: Any]
            if let now = now.flatMap(Routine.init), let i = routines?.firstIndex(where: { $0.id == r.id }) { routines?[i] = now } else { await load() }
        }
    }
    func start(_ r: Routine) async -> String? {
        guard !Fixture.on else { return nil }
        return await run { _ = try await SharedConfig.post(path + "/routines/" + r.id + "/run"); await HomeFeed.shared.load() }
    }
    func remove(_ r: Routine) async -> String? {
        withAnimation(Spring.answer) { routines?.removeAll { $0.id == r.id } }
        guard !Fixture.on else { return nil }
        return await run { try await SharedConfig.delete(path + "/routines/" + r.id) }
    }
    func add(note text: String) async -> String? {
        await run {
            guard !Fixture.on, let new = AgentNote(try await SharedConfig.post(path + "/notes", ["text": text])["note"] as? [String: Any] ?? [:]) else { return }
            withAnimation(Spring.answer) { notes = [new] + (notes ?? []).filter { $0.id != new.id } }
        }
    }
    func set(_ n: AgentNote, _ text: String) async -> String? {
        guard !Fixture.on else { return nil }
        return await run {
            let now = try await SharedConfig.patch(path + "/notes/\(n.id)", ["text": text])["note"] as? [String: Any]
            if let now = now.flatMap(AgentNote.init), let i = notes?.firstIndex(where: { $0.id == n.id }) { notes?[i] = now } else { await load() }
        }
    }
    func remove(_ n: AgentNote) async -> String? {
        withAnimation(Spring.answer) { notes?.removeAll { $0.id == n.id } }
        guard !Fixture.on else { return nil }
        return await run { try await SharedConfig.delete(path + "/notes/\(n.id)") }
    }
    func assignComputer(_ id: Int) async {
        guard !assigning, fileComputer != id else { return }
        assigning = true
        defer { assigning = false }
        if let problem = await look(["fileComputer": id]) { await tell(problem) }
        else { fileComputer = id; await load() }
    }
    func allow(_ app: AgentApp, _ use: AgentApp.Use) async -> String? {
        if let i = apps.firstIndex(where: { $0.id == app.id }) { apps[i].use = use }
        return await look(["apps": [app.id: use.rawValue]])
    }
    func wear(_ bird: Bird) async -> String? {
        guard isCurrentBook, !Task.isCancelled else { return "Open the original agent again." }
        if Fixture.on { agent?.bird = bird; return nil }
        let style = supportsAnimalStyle
        do {
            let row = try await SharedConfig.patch(path, ["bird": bird.payload(styled: style)])
            guard isCurrentBook, !Task.isCancelled else { return "Check the original agent for changes." }
            guard let updated = AgentItem(row), updated.slug == slug, let actual = updated.bird,
                  actual.payload(styled: style) == bird.payload(styled: style) else {
                return "The server didn’t confirm this look. Check the agent before trying again."
            }
            agent = updated
            if let i = HomeFeed.shared.agents.firstIndex(where: { $0.slug == slug }) { HomeFeed.shared.agents[i].bird = actual }
            return nil
        } catch { return error.localizedDescription }
    }
    private func look(_ change: [String: Any]) async -> String? {
        guard !Fixture.on else { return nil }
        return await run { agent = AgentItem(try await SharedConfig.patch(path, change)) ?? agent; await HomeFeed.shared.load() }
    }
    /// The same job, look and notes, with a talk of its own.
    func copy() async -> String? {
        guard !Fixture.on else { return nil }
        return await run {
            let new = AgentItem(try await SharedConfig.post(path + "/copy"))
            await HomeFeed.shared.load()
            if let new { details = false; Stage.shared.go(.agent(new.slug)) }
        }
    }

    func remove() async {
        do {
            try await SharedConfig.delete(path)
            Self.all[slug] = nil
            details = false
            Stage.shared.go(.wingman)
            await HomeFeed.shared.load()
        } catch { problem = error.localizedDescription }
    }
}

struct AgentEditor: View {
    @ObservedObject var chat: AgentChat
    let done: () -> Void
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
            .titled("Change")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: done) }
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
            if await chat.change(["name": name.trimmingCharacters(in: .whitespaces), "role": job.trimmingCharacters(in: .whitespacesAndNewlines)]) { done() }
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
                    Text(n.title).font(.body.weight(.medium))
                    if !n.body.isEmpty { Text(Speech.plain(n.body)).font(.callout).foregroundStyle(Palette.ink2) }
                    Text(n.at.formatted(date: .abbreviated, time: .shortened)).font(.footnote).foregroundStyle(Palette.ink2)
                }
                .padding(.vertical, 4)
            }
        }
        .titled("News").refreshable { await feed.load() }
    }
}

/// What changed in Wingman, by itself or because you asked.
struct ChangesView: View {
    @State private var changes: [ChangeItem] = []
    @State private var issue = ""
    @State private var result = ""
    @State private var loadingError = ""
    @State private var sending = false
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var privateAnswers = false
    private var clean: String { issue.trimmingCharacters(in: .whitespacesAndNewlines) }
    @State private var loaded = false
    var body: some View {
        Listing {
            if !HomeFeed.shared.guest && !Alone.on {
                Section {
                    if privateAnswers { Text("Switch off Private to ask the server to investigate.") }
                    else {
                        TextField("What happened? What did you expect?", text: $issue, axis: .vertical)
                            .lineLimit(2...6).disabled(sending)
                        Button(sending ? "Sending…" : "Start a coding task") { Task { await improve() } }
                            .disabled(sending || clean.isEmpty || clean.count > 2000 || Fixture.on)
                        if clean.count > 2000 { Text("Keep the report under 2,000 characters.") }
                        if !result.isEmpty { Text(result).font(.callout) }
                    }
                } header: { Text("Report a problem") } footer: {
                    Footnote("Starts work on the configured source repository. The coding agent uses your report and recent diagnostics. Changes follow the server’s test and release settings. Leave out passwords and personal details.")
                }
            }
            if !loadingError.isEmpty { Text(loadingError) }
            if loaded, changes.isEmpty && loadingError.isEmpty {
                ContentUnavailableView("Nothing yet", systemImage: "wand.and.stars", description: Text("Changes made by your coding agent appear here."))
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
        .titled("Improvements")
        .task { await load() }.refreshable { await load() }
    }
    private func improve() async {
        guard !sending, !LocalAnswer.on, !HomeFeed.shared.guest, !clean.isEmpty, clean.count <= 2000 else { return }
        sending = true
        defer { sending = false }
        do {
            let r = try await SharedConfig.post("/v1/improve", ["text": clean], timeout: 20)
            result = r["say"] as? String ?? "Check the coding agent for progress."
            if result.hasPrefix("I'm on it") { issue = ""; result = "Sent to the coding agent. You can follow its progress in the team." }
            await HomeFeed.shared.load()
        } catch { result = "I couldn’t verify delivery. Check the team before sending again." }
    }
    private func load() async {
        do {
            guard let rows = try await SharedConfig.get("/v1/changelog") as? [[String: Any]] else { throw SharedConfig.APIError.invalid }
            changes = rows.compactMap(ChangeItem.init)
            loadingError = ""
        } catch { loadingError = "Couldn’t load improvements. Pull down to retry." }
        loaded = true
    }
}

// What the server knows: your helpers and what you build, what Wingman wants to tell you, what still runs, and the session you
// are locked in to.
import SwiftUI
import WidgetKit

struct WorkItem: Identifiable, Equatable { let id: Int; let title: String; let status: String; let step: String }

@MainActor
final class HomeFeed: ObservableObject {
    static let shared = HomeFeed()
    @Published var agents: [AgentItem] = []
    @Published var groups: [GroupItem] = []
    @Published var notices: [NoticeItem] = []
    @Published var reminders: [ReminderItem] = []
    @Published var work: [WorkItem] = []
    @Published var lock = LockState()
    /// Why a session didn't start or change.
    @Published var lockProblem = ""
    /// Someone else's server: no pages about running it.
    @Published var guest = false
    /// Nothing can answer yet.
    @Published var needsAi = false
    @Published var problem = ""
    @Published var busy: Set<Int> = []
    /// An agent to open, asked for from a notification. Empty is Home itself.
    @Published var wanted: String?
    /// A group to open, asked for the same way.
    @Published var wantedGroup: String?
    /// You asked for an agent out loud, without saying what for.
    @Published var hiring = false
    /// An account to sign in to, asked for by voice.
    @Published var linking: String?
    /// The account something is waiting for, until you sign in to it.
    @Published var wants = ""
    private var asked = ""
    /// What the widget was last told.
    private var shownOutside = ""
    /// How many answers in your mail are waiting for you.
    @Published var mail = 0
    /// The weather where you are, in a few words. Empty when nobody knows.
    @Published var sky = ""
    /// iOS shows no notifications of Wingman.
    @Published var muted = false
    /// You said stop: agents and everything else in the background wait until you say resume.
    @Published var paused = false
    /// The conversation on screen: it needs no notification.
    var reading = ""
    var frozen = false
    private var later: Task<Void, Never>?

    var team: [AgentItem] { agents.filter { !$0.code } }
    var sessions: [AgentItem] { agents.filter(\.code) }
    /// What they told you, in the talk.
    var news: [NoticeItem] { Array(notices.filter { $0.inMainChat(Fixture.now ?? Date()) }.prefix(12)) }
    /// What Wingman offers to do, until you answer.
    var ideas: [NoticeItem] { Array(notices.filter { $0.idea && !$0.seen && $0.approval.isEmpty }.prefix(3)) }
    var unseen: Int { notices.filter { !$0.seen }.count }

    /// Nothing of yours is left on this screen.
    func empty() {
        agents = []; groups = []; notices = []; reminders = []; work = []; busy = []
        lock = LockState(); guest = false; needsAi = false; paused = false; problem = ""; wanted = nil; wants = ""; mail = 0
        MiniApps.shared.list = []; Board.shared.forget(); Logins.shared.forget(); Usage.shared.forget(); Online.shared.take([]); Cards.shared.forget(); Notes.shared.empty(); TodayFeed.shared.leave()
        Voice.shared.unsent = nil
        Stage.shared.drafts = [:]; Stage.shared.photo = nil
        Stage.shared.previous = nil; Stage.shared.quickActions = false
        FoldedQuestions.shared.clear()
    }

    func load() async {
        guard !frozen, SharedConfig.configured else { return }
        let book = DraftBook.shared
        do {
            guard let home = try await SharedConfig.get("/v1/home") as? [String: Any] else { throw SharedConfig.APIError.invalid }
            guard !Task.isCancelled, !frozen, book === DraftBook.shared else { return }
            func rows(_ key: String) -> [[String: Any]] { home[key] as? [[String: Any]] ?? [] }
            let fresh = home["fresh"] as? String ?? ""
            let storage = SharedConfig.defaults
            if !fresh.isEmpty, home["setupReset"] as? String == fresh, home["guest"] as? Bool != true,
               storage.string(forKey: "ownerSetupReset") != fresh {
                storage.set(fresh, forKey: "ownerSetupReset")
                storage.set(fresh, forKey: Fresh.key)
                DraftBook.shared.erase()
                Hand.shared.reset()
                Stage.shared.photo = nil
                forgetHistory()
                SharedConfig.useChatGPT = false
                SharedConfig.flowMode = false
                storage.set(false, forKey: LocalAnswer.computerKey)
                HomeComputer.shared.address = ""
                HomeComputer.shared.model = ""
                UserDefaults.standard.set(false, forKey: "reviewedChoices")
                Task { await OwnAis.shared.load(); await AssistantState.shared.refresh() }
            } else {
                startOver(fresh)
            }
            agents = rows("agents").compactMap(AgentItem.init)
            let together = rows("groups").compactMap(GroupItem.init)
            if groups != together { groups = together }
            notices = rows("notices").compactMap(NoticeItem.init)
            let invited = home["guest"] as? Bool ?? false, bare = home["needsAi"] as? Bool ?? false
            if guest != invited { guest = invited }
            if needsAi != bare { needsAi = bare }
            TactDesk.shared.brief(home["tact"] as? [String: Any])
            MiniApps.shared.take(list: rows("minis"))
            let letters = (home["mail"] as? [String: Any])?["open"] as? Int ?? 0, want = home["wants"] as? String ?? ""
            if mail != letters { withAnimation(Spring.answer) { mail = letters } }
            let state = "\(letters) " + agents.filter { $0.waiting || $0.working }.map { $0.slug + $0.status }.joined(separator: " ")
            if state != shownOutside { shownOutside = state; WidgetCenter.shared.reloadTimelines(ofKind: "WingmanWaiting") }
            if want != asked { // it comes up by itself, once
                asked = want; wants = want == "tact" ? "" : want
                if !want.isEmpty, want != "tact" { linking = want }
            }
            let above = home["sky"] as? String ?? ""
            if sky != above { sky = above }
            let held = home["paused"] as? Bool ?? false
            if paused != held { paused = held }
            if let now = LockState(home["lock"] as? [String: Any]), now != lock { lock = now }
            reminders = rows("reminders").compactMap(ReminderItem.init)
            // An agent's question is here too when it was asked while the link was down.
            if home["approvals"] != nil {
                let brain = Brain.shared, now = PendingConfirm.merged(brain.confirms, server: rows("approvals").compactMap(PendingConfirm.init))
                for gone in brain.confirms where !now.contains(where: { $0.id == gone.id }) { Notify.shared.closed(gone.id) }
                if now != brain.confirms { brain.confirms = now }
            }
            await Notify.shared.schedule(reminders)
            guard !Task.isCancelled, !frozen, book === DraftBook.shared else { return }
            if UIApplication.shared.applicationState == .active { Notify.shared.caughtUp(notices) }
            let queue = try await SharedConfig.get("/v1/queue?n=12&active=1") as? [[String: Any]] ?? []
            guard !Task.isCancelled, !frozen, book === DraftBook.shared else { return }
            work = queue.compactMap(Self.job)
            problem = ""
        } catch { if !Task.isCancelled, book === DraftBook.shared { problem = error.localizedDescription } }
    }

    /// An agent's run shows on its own row, so it is not listed twice.
    nonisolated private static func job(_ row: [String: Any]) -> WorkItem? {
        guard let id = row["id"] as? Int, let status = row["status"] as? String, status == "running" || status == "queued",
              row["lane"] as? String != "agent" else { return nil }
        let waiting = row["waiting"] as? String == "device" ? "Waiting for your device" : status == "queued" ? "Queued" : "Working"
        let step = (row["last_step"] as? String).flatMap(OwnerStep.shown)
        return WorkItem(id: id, title: row["title"] as? String ?? "Background job", status: status, step: step ?? waiting)
    }

    func has(_ agent: String) -> Bool { agents.contains { $0.slug == agent } }

    /// Several changes in a moment are one look.
    func soon() {
        later?.cancel()
        later = Task { [weak self] in
            do { try await Task.sleep(for: .milliseconds(300)) } catch { return }
            await self?.load()
        }
    }

    /// The server was cleared: this device forgets the same things, once.
    func startOver(_ id: String) {
        guard let now = Fresh.look(id, noted: SharedConfig.defaults.string(forKey: Fresh.key)) else { return }
        SharedConfig.defaults.set(now.note, forKey: Fresh.key)
        if now.forget { forgetHistory() }
    }

    private func forgetHistory() {
        Brain.shared.forgetAll()
        Vocabulary.shared.forgetAll()
        TodayFeed.shared.leave()
    }

    func stop(_ item: WorkItem) {
        busy.insert(item.id)
        Task {
            defer { busy.remove(item.id) }
            if !frozen { _ = try? await SharedConfig.post("/v1/queue/\(item.id)/cancel") }
            work.removeAll { $0.id == item.id }
            await load()
        }
    }

    /// Agents and everything else in the background go on.
    func resume() {
        guard !frozen else { return }
        Task {
            do { _ = try await SharedConfig.post("/v1/say?json=1", ["text": "resume autopilot"]) }
            catch { Brain.shared.notice = "I couldn’t resume it. " + error.localizedDescription }
            await load()
        }
    }

    /// Yes to something Wingman offered. It starts now and tells you the result.
    func accept(_ n: NoticeItem) {
        notices.removeAll { $0.id == n.id }
        guard !frozen else { return }
        if n.notes.hasPrefix("start:") { // listening happens here, so it needs nobody else
            Notes.shared.follow(n.notes)
            Task { _ = try? await SharedConfig.post("/v1/notices/seen", ["ids": [n.id]]); await load() }
            return
        }
        Task {
            let r = try? await SharedConfig.post("/v1/notices/\(n.id)/do")
            if r?["ok"] as? Bool != true { Brain.shared.notice = "That didn’t start. Ask for it out loud instead." }
            await load()
        }
    }

    func dismiss(_ list: [NoticeItem]) {
        let ids = list.map(\.id)
        notices.removeAll { ids.contains($0.id) }
        guard !frozen, !ids.isEmpty else { return }
        Task { _ = try? await SharedConfig.post("/v1/notices/seen", ["ids": ids]); await load() }
    }
}

/// How forward Wingman is, and when it stays quiet. Kept on the server, so it is the same on every device.
@MainActor
final class Prefs: ObservableObject {
    static let shared = Prefs()
    @Published private(set) var proactive = false
    @Published private(set) var ask = "big"
    @Published private(set) var quiet = "22-8"
    @Published private(set) var loaded = Fixture.on
    @Published private(set) var problem = ""

    /// The usual nights, and the one that is set if you chose another by voice.
    static func nights(_ now: String) -> [String] {
        let usual = ["off", "21-7", "22-8", "0-9"]
        return usual.contains(now) ? usual : usual + [now]
    }
    /// "22-8" as "10 PM to 8 AM".
    static func night(_ v: String) -> String {
        let hours = v.split(separator: "-").compactMap { Int($0) }
        guard hours.count == 2 else { return "Off" }
        func word(_ h: Int) -> String { h == 0 || h == 24 ? "Midnight" : h == 12 ? "Noon" : h > 12 ? "\(h - 12) PM" : "\(h) AM" }
        return word(hours[0]) + " to " + word(hours[1])
    }

    func load() async { await run { try await SharedConfig.get("/v1/prefs") as? [String: Any] } }
    func set(_ key: String, _ value: Any) { Task { await keep(key, value) } }
    func saveChoices(_ values: [String: Any]) async -> Bool { await run { try await SharedConfig.post("/v1/prefs", values, timeout: 15) } }
    /// False when the server doesn't have it.
    @discardableResult func keep(_ key: String, _ value: Any) async -> Bool { await run { try await SharedConfig.post("/v1/prefs", [key: value]) } }

    @discardableResult private func run(_ ask: () async throws -> [String: Any]?) async -> Bool {
        guard !Fixture.on, SharedConfig.configured else { return false }
        do {
            guard let r = try await ask() else { throw SharedConfig.APIError.invalid }
            proactive = r["proactive"] as? Bool ?? proactive
            self.ask = r["ask"] as? String ?? self.ask
            quiet = r["quiet"] as? String ?? quiet
            loaded = true; problem = ""
            return true
        } catch { if !Task.isCancelled { problem = error.localizedDescription }; return false }
    }
}

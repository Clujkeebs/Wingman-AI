// What the server says about your agents, coding sessions, notifications and reminders.
import Foundation

private func moment(_ v: Any?) -> Date? { (v as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } }
private func words(_ v: Any?) -> String { v as? String ?? "" }

/// An agent, or a coding session: the same thing with a repository.
struct AgentItem: Identifiable, Equatable {
    let slug: String, name: String, job: String, repo: String, branch: String, status: String, step: String, last: String
    let code: Bool, lastMine: Bool, paused: Bool
    /// Its last run ended without a result, and what it said last is why.
    let failed: Bool
    /// Wingman's own, like the session that improves it: its name and job are fixed.
    let own: Bool
    /// It sends or posts without asking, because you said so.
    let permissions: [String]
    var free: Bool { !permissions.isEmpty }
    /// The AI of yours it runs on. Empty is Wingman's usual one.
    let ai: String
    let aiId: Int?
    /// The page its own browser is on. Nil while it is closed.
    let browserURL: String?, browserTitle: String
    /// It was closed to save memory while the helper waits. Looking at it opens it again.
    let browserClosed: Bool
    /// That page is one of the pages inside Wingman on your iPad, not a window on the server.
    let onPad: Bool
    let unseen: Int
    /// The number of the run in hand: its live steps carry it.
    let run: Int?
    let at: Date, next: Date?
    /// When its pause ends by itself.
    let until: Date?
    /// When the run in hand began.
    let since: Date?
    /// What it asks, with answers to pick from.
    let question: String, options: [String]
    let questionID: String
    /// The bird it is. Nil from an older server: then one is picked here (see Faces).
    var bird: Bird?
    var id: String { slug }
    var working: Bool { status == "working" }
    var waiting: Bool { status == "waiting" }
    /// "Paused until Monday at 8:00 AM."
    var pause: String { until.map { "Paused until " + Self.said($0) } ?? "Paused" }
    static func said(_ at: Date, now: Date = Date(), calendar: Calendar = .current) -> String {
        let time = at.formatted(date: .omitted, time: .shortened)
        if calendar.isDate(at, inSameDayAs: now) { return time }
        if let next = calendar.date(byAdding: .day, value: 1, to: now), calendar.isDate(at, inSameDayAs: next) { return "tomorrow at " + time }
        let near = at.timeIntervalSince(now) < 6 * 86_400
        return (near ? at.formatted(.dateTime.weekday(.wide)) : at.formatted(.dateTime.month(.wide).day())) + " at " + time
    }

    /// "today at 8:00", "Monday at 9:00".
    static func spell(_ at: Date) -> String { (Calendar.current.isDateInToday(at) ? "today at " : "") + said(at) }

    init?(_ row: [String: Any]) {
        guard let slug = row["slug"] as? String, let name = row["name"] as? String, let status = row["status"] as? String else { return nil }
        self.slug = slug; self.name = name; self.status = status
        job = words(row["role"]); repo = words(row["repo"]); branch = words(row["branch"]); step = words(row["step"])
        code = row["kind"] as? String == "code"
        failed = row["failed"] as? Bool ?? false
        permissions = row["may"] as? [String] ?? []
        paused = status == "paused"; own = row["own"] as? Bool ?? false; ai = words(row["ai"]); aiId = row["aiId"] as? Int
        let web = row["browser"] as? [String: Any]
        browserURL = web?["url"] as? String; browserTitle = words(web?["title"]); browserClosed = web?["closed"] as? Bool ?? false
        onPad = web?["pad"] as? Bool ?? false
        unseen = row["unseen"] as? Int ?? 0
        run = row["run"] as? Int
        let said = row["last"] as? [String: Any]
        last = said?["who"] as? String == "note" ? "" : words(said?["text"])
        lastMine = said?["who"] as? String == "owner"
        at = moment(row["at"]) ?? .distantPast
        next = moment(row["next"]); since = moment(row["since"]); until = moment(row["until"])
        let asks = row["asks"] as? [String: Any]
        questionID = asks?["id"] as? String ?? ""
        question = words(asks?["q"]); options = asks?["options"] as? [String] ?? []
        bird = Bird(row["bird"])
    }

    /// Where the branch it works on can be read.
    var page: URL? {
        guard code, !repo.isEmpty else { return nil }
        return URL(string: "https://github.com/" + repo + (branch.isEmpty ? "" : "/tree/" + branch))
    }
}

struct AgentMessage: Identifiable, Equatable {
    let id: Int, mine: Bool, text: String, at: Date
    /// It hasn't read this yet: it is on something, and reads it when that is done.
    let waits: Bool
    /// How it reached the agent, when a quiet step made it clearer. Empty: as you wrote it.
    let told: String
    /// Wingman's own notes to an agent stay out of the conversation.
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? Int, let who = row["who"] as? String, who != "note", let said = row["text"] as? String, !said.isEmpty else { return nil }
        self.id = id; mine = who == "owner"; text = said; at = moment(row["ts"]) ?? Date()
        waits = mine && row["state"] as? String == "waits"; told = mine && words(row["told"]) != said ? words(row["told"]) : ""
    }
}

/// Something an agent does by itself: at its time, or when something happens.
struct Routine: Identifiable, Equatable {
    let id: String, title: String, when: String, task: String
    /// How the server writes the time. Nil when something else sets it off.
    let schedule: String?
    let event: Bool, next: Date?, last: Date?
    var on: Bool
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? String, let title = row["title"] as? String else { return nil }
        self.id = id; self.title = title
        when = words(row["when"]); task = words(row["task"]); schedule = row["schedule"] as? String
        event = row["kind"] as? String == "event"; on = row["on"] as? Bool ?? true
        next = moment(row["next"]); last = moment(row["last"])
    }
}

/// The days and the time of a routine: "daily 07:30", "weekdays 15:30", "weekly mon 09:00". What reads otherwise is changed in the talk.
struct Hours: Equatable {
    enum Days: Hashable { case every, work, one(String) }
    static let names = [("mon", "Monday"), ("tue", "Tuesday"), ("wed", "Wednesday"), ("thu", "Thursday"), ("fri", "Friday"), ("sat", "Saturday"), ("sun", "Sunday")]
    var days: Days, hour: Int, minute: Int
    init?(_ text: String?) {
        let parts = (text ?? "").lowercased().split(separator: " ").map(String.init)
        guard let clock = parts.last?.split(separator: ":").compactMap({ Int($0) }), clock.count == 2, (0..<24).contains(clock[0]), (0..<60).contains(clock[1]) else { return nil }
        hour = clock[0]; minute = clock[1]
        switch (parts.first, parts.count) {
        case ("daily", 2): days = .every
        case ("weekdays", 2): days = .work
        case ("weekly", 3): guard Self.names.contains(where: { $0.0 == parts[1] }) else { return nil }; days = .one(parts[1])
        default: return nil
        }
    }
    var text: String {
        let clock = String(format: "%02d:%02d", hour, minute)
        switch days {
        case .every: return "daily " + clock
        case .work: return "weekdays " + clock
        case .one(let day): return "weekly " + day + " " + clock
        }
    }
}

/// Something an agent keeps in mind, and where it has it from.
struct AgentNote: Identifiable, Equatable {
    let id: Int, text: String, from: String, at: Date?
    /// It forgets it by itself then.
    let until: Date?
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? Int, let text = row["text"] as? String, !text.isEmpty else { return nil }
        self.id = id; self.text = text; from = words(row["from"]); at = moment(row["at"]); until = moment(row["until"])
    }
    /// "You said it, Tuesday".
    var line: String {
        let day = at.map { Calendar.current.isDateInToday($0) ? "today" : Calendar.current.isDateInYesterday($0) ? "yesterday" : $0.formatted(.dateTime.day().month(.abbreviated)) }
        let held = until.map { "until " + $0.formatted(.dateTime.day().month(.abbreviated)) }
        return [from, day ?? "", held ?? ""].filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

/// One of your connected apps, and what an agent may do in it.
struct AgentApp: Identifiable, Equatable {
    enum Use: String, CaseIterable, Identifiable {
        case all, read, off
        var id: String { rawValue }
        var title: String { self == .all ? "Yes" : self == .read ? "Only look" : "No" }
    }
    let id: String, name: String
    var use: Use
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? String, let name = row["name"] as? String else { return nil }
        self.id = id; self.name = name; use = (row["use"] as? String).flatMap(Use.init(rawValue:)) ?? .off
    }
}

struct NoticeItem: Identifiable, Equatable {
    let id: Int, kind: String, title: String, body: String, agent: String, approval: String, seen: Bool, at: Date
    /// The notes it is about.
    let notes: String
    /// The group it is about.
    let group: String
    /// It has rung. One that is held back for a better moment has not.
    let sent: Bool
    /// Wingman offers to do something: yes starts it.
    let idea: Bool
    /// Answers to pick from.
    let options: [String]
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? Int, let title = row["title"] as? String else { return nil }
        self.id = id; self.title = title
        kind = words(row["kind"]); body = words(row["body"]); agent = words(row["agent"]); approval = words(row["approval"]); group = words(row["group"])
        idea = row["idea"] as? Bool ?? (kind == "idea")
        let key = words(row["key"])
        notes = key.hasPrefix("notes:") ? String(key.dropFirst(6)) : words(row["notes"])
        seen = (row["seen"] as? Int ?? 0) != 0; sent = (row["sent"] as? Int ?? 1) != 0
        at = moment(row["ts"]) ?? Date()
        let raw = (row["options"] as? String).flatMap { $0.data(using: .utf8) }.flatMap { try? JSONSerialization.jsonObject(with: $0) } ?? row["options"]
        options = raw as? [String] ?? []
    }
    /// A helper asks which one, and waits.
    var asksToPick: Bool { kind == "needs" && approval.isEmpty && !options.isEmpty && !agent.isEmpty && !seen }
    /// Part of the talk: news of today, or what you have not seen. A question you answer with yes or no has its own place; one
    /// that needs words stands here, because it stands nowhere else.
    // Only the room that owns an update can acknowledge it. Interactive
    // approvals and options still go through the question inbox.
    func inMainChat(_ now: Date) -> Bool {
        agent.isEmpty && group.isEmpty && inTalk(now)
    }
    func inTalk(_ now: Date, calendar: Calendar = .current) -> Bool { approval.isEmpty && !idea && !asksToPick && (!seen || calendar.isDate(at, inSameDayAs: now)) }
}

struct ReminderItem: Identifiable, Equatable {
    let id: Int, at: Date, text: String, kind: String, repeats: Bool
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? Int, let at = moment(row["at"]) else { return nil }
        self.id = id; self.at = at
        text = words(row["text"]); kind = words(row["kind"])
        repeats = !words(row["schedule"]).isEmpty
    }
    var title: String { kind == "timer" ? "Time’s up" : kind == "lock" ? "Session done" : text.isEmpty ? (kind == "alarm" ? "Alarm" : "Reminder") : text }
    var body: String { kind == "timer" || kind == "lock" ? text : "" }
    /// The same moment always has the same name, so a notice is never shown twice.
    var key: String { Self.prefix(id) + String(Int(at.timeIntervalSince1970)) }
    static func prefix(_ id: Int) -> String { "remind-\(id)-" }
}

/// Something that got better in Wingman, by itself or because you asked.
struct ChangeItem: Identifiable, Equatable {
    let at: Date, text: String, url: URL?
    var id: Double { at.timeIntervalSince1970 }
    init?(_ row: [String: Any]) {
        guard row["kind"] as? String == "self", let at = moment(row["ts"]), let said = row["text"] as? String, !said.isEmpty else { return nil }
        self.at = at; text = said; url = (row["url"] as? String).flatMap { URL(string: $0) }
    }
}

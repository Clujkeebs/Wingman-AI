// Groups: several of your agents and you in one talk. They hand work to each other, and you step in where a yes is needed.
import SwiftUI

private func words(_ v: Any?) -> String { v as? String ?? "" }
private func date(_ v: Any?) -> Date? { (v as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } }

struct GroupItem: Identifiable, Equatable {
    /// Who takes up what you say there.
    enum Answers: String, CaseIterable, Identifiable {
        case lead, all, named
        var id: String { rawValue }
        var title: String { self == .lead ? "One leads" : self == .all ? "Everybody" : "Only who I name" }
        var detail: String {
            switch self {
            case .lead: return "One of them hands out the work and tells you the result."
            case .all: return "Each of them answers what is meant for its job."
            case .named: return "Write @ and a name. The others stay quiet."
            }
        }
    }
    struct Last: Equatable { let who: Speaker, agent: String, text: String, at: Date? }
    let slug: String, name: String, about: String, answers: Answers, lead: String, members: [String], status: String, step: String, last: Last?, unseen: Int
    /// Two agents that sort something out between themselves. You can read along, and nothing rings for it.
    let pair: Bool, count: Int
    var id: String { slug }
    var working: Bool { status == "working" }
    var waiting: Bool { status == "waiting" }

    init?(_ row: [String: Any]) {
        guard let slug = row["slug"] as? String, let name = row["name"] as? String else { return nil }
        self.slug = slug; self.name = name
        about = words(row["about"]); answers = Answers(rawValue: words(row["answers"])) ?? .lead; lead = words(row["lead"])
        members = row["members"] as? [String] ?? []; status = words(row["status"]); step = words(row["step"]); unseen = row["unseen"] as? Int ?? 0
        pair = row["pair"] as? Bool ?? false; count = row["count"] as? Int ?? 0
        let said = row["last"] as? [String: Any]
        last = said.flatMap { l in Speaker(rawValue: words(l["who"])).map { Last(who: $0, agent: words(l["agent"]), text: words(l["text"]), at: date(l["ts"])) } }
    }
    /// One plain line: what is going on, else what was said last.
    func line(_ agents: [AgentItem]) -> String {
        if waiting { return step.hasPrefix("Paused: ") ? step : "Waits for your answer" }
        if working, !step.isEmpty { return Doing.flat(Speech.plain(step)) }
        guard let last, !last.text.isEmpty else { return "Nothing said yet" }
        let who = last.who == .owner ? "You: " : last.who == .agent ? agents.first { $0.slug == last.agent }.map { $0.name + ": " } ?? "" : ""
        return who + Doing.flat(Speech.plain(last.text))
    }
}

enum Speaker: String { case owner, agent, note }

struct GroupMessage: Identifiable, Equatable {
    let id: Int, at: Date, who: Speaker, agent: String, text: String
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? Int, let who = Speaker(rawValue: words(row["who"])), let text = row["text"] as? String, !text.isEmpty else { return nil }
        self.id = id; self.who = who; self.text = text; agent = words(row["agent"]); at = date(row["ts"]) ?? Date()
    }
    /// Said by the same one right after: it needs no name of its own.
    func follows(_ before: GroupMessage?) -> Bool {
        guard let before, who == .agent, before.who == .agent, before.agent == agent else { return false }
        return at.timeIntervalSince(before.at) < 600
    }
}

/// @Names among other words. A name may have spaces in it, and "you" is you.
enum Mentions {
    /// Where someone is named, the longest name first, so that "@Shop page" is not "@Shop".
    static func find(_ text: String, _ names: [String]) -> [(range: Range<String.Index>, name: String)] {
        let all = (names + ["you"]).sorted { $0.count > $1.count }
        var out: [(range: Range<String.Index>, name: String)] = [], at = text.startIndex
        while let sign = text[at...].firstIndex(of: "@") {
            let after = text.index(after: sign)
            at = after
            if sign > text.startIndex, text[text.index(before: sign)].isLetter || text[text.index(before: sign)].isNumber { continue } // an address
            for name in all {
                guard let hit = text.range(of: name, options: [.caseInsensitive, .anchored], range: after..<text.endIndex) else { continue }
                if hit.upperBound < text.endIndex, text[hit.upperBound].isLetter || text[hit.upperBound].isNumber { continue }
                out.append((sign..<hit.upperBound, name)); at = hit.upperBound
                break
            }
        }
        return out
    }
    /// What stands after an @ you are writing right now. Nil when you are not naming anyone.
    static func open(_ text: String, _ names: [String]) -> String? {
        guard let sign = text.lastIndex(of: "@") else { return nil }
        if sign > text.startIndex, !text[text.index(before: sign)].isWhitespace { return nil } // an address
        let part = String(text[text.index(after: sign)...])
        return names.contains { $0.count >= part.count && $0.range(of: part, options: [.caseInsensitive, .anchored]) != nil || part.isEmpty } ? part : nil
    }
    /// The field with that name in it, ready to go on.
    static func complete(_ text: String, _ name: String) -> String {
        guard let sign = text.lastIndex(of: "@") else { return text }
        return String(text[..<sign]) + "@" + name + " "
    }
    /// The same words with the names in the colour of whoever they name.
    static func tinted(_ text: AttributedString, _ kins: [String: Kin]) -> AttributedString {
        var out = text
        let plain = String(out.characters)
        for (range, name) in find(plain, Array(kins.keys)) {
            let from = out.characters.index(out.startIndex, offsetBy: plain.distance(from: plain.startIndex, to: range.lowerBound))
            let to = out.characters.index(from, offsetBy: plain.distance(from: range.lowerBound, to: range.upperBound))
            let kin = kins[name] ?? .you
            out[from..<to].foregroundColor = kin.name; out[from..<to].backgroundColor = kin.tint
        }
        return out
    }
}

// MARK: - One group's talk

@MainActor
final class GroupChat: ObservableObject {
    let slug: String
    @Published var group: GroupItem?
    @Published var messages: [GroupMessage] = []
    /// Questions of its members that belong here.
    @Published var asks: [String] = []
    @Published var problem = ""
    @Published var sending = false
    /// Your words that did not get there, on their way back into the field.
    @Published var unsent = ""

    /// One talk per group, kept while you look elsewhere.
    private static var all: [String: GroupChat] = [:]
    private let scope: DraftBook
    var current: Bool { scope === DraftBook.shared && Self.all[slug] === self }
    static func open(_ slug: String) -> GroupChat { open(slug, in: DraftBook.shared) }
    static func open(_ slug: String, in book: DraftBook) -> GroupChat {
        if let there = all[slug], there.scope === book { return there }
        let new = GroupChat(slug, in: book); all[slug] = new
        return new
    }
    private init(_ slug: String, in book: DraftBook) {
        self.slug = slug
        self.scope = book
        if Fixture.on { group = HomeFeed.shared.groups.first { $0.slug == slug }; take(Fixture.group(slug)) }
    }
    private var path: String { "/v1/groups/" + slug }

    private func take(_ row: [String: Any]) {
        let now = (row["messages"] as? [[String: Any]] ?? []).compactMap(GroupMessage.init), open = row["asks"] as? [String] ?? []
        if now != messages { messages = now }
        if open != asks { asks = open }
    }
    func load() async {
        guard current, !Fixture.on else { return }
        do {
            guard let row = try await SharedConfig.get(path + "?n=80") as? [String: Any] else { throw SharedConfig.APIError.invalid }
            guard current, !Task.isCancelled else { return }
            group = GroupItem(row) ?? group
            take(row)
            problem = ""
            if group?.unseen ?? 0 > 0 { _ = try? await SharedConfig.post(path + "/seen") }
        } catch { if current && !Task.isCancelled { problem = error.localizedDescription } }
    }
    func say(_ text: String, reference: String? = nil) async {
        let book = scope
        guard current else {
            if let reference { book.hold(reference, rejected: true) }
            return
        }
        let ref = reference ?? UUID().uuidString
        var dispatched = false
        defer { if !dispatched && reference != nil { book.finish(ref) } }
        if VisualPrivacy.shared.handle(text) { return }
        guard !Fixture.on else { return }
        guard !LocalAnswer.on else { return back(text, "Your group works on the server. Choose a connected model in Models & sign-in. Nothing was sent.") }
        sending = true
        defer { sending = false }
        do {
            dispatched = true
            let response = try await SharedConfig.post(path + "/say", ["text": text, "ref": ref])
            guard current else { book.hold(ref); return }
            guard response["ok"] as? Bool == true else { throw SharedConfig.APIError.invalid }
            if reference != nil { book.finish(ref) }
            await load()
        } catch {
            guard current else { book.hold(ref); return }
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
    /// Everybody in it stops what they do for it.
    func stop() async {
        guard current, !Fixture.on else { return }
        do { _ = try await SharedConfig.post(path + "/stop") } catch { if current { problem = error.localizedDescription } }
        guard current else { return }
        await load()
        if current { await HomeFeed.shared.load() }
    }
    /// Nil when it is saved, else why not.
    func change(_ body: [String: Any]) async -> String? {
        guard !Fixture.on else { return nil }
        guard current else { return "Reopen this group before editing." }
        do {
            let row = try await SharedConfig.patch(path, body)
            guard current else { return "Account changed. Check the original group." }
            group = GroupItem(row) ?? group
            await HomeFeed.shared.load()
            return nil
        } catch { return error.localizedDescription }
    }
    func remove() async -> String? {
        guard !Fixture.on else { return nil }
        guard current else { return "Reopen this group before removing it." }
        do {
            try await SharedConfig.delete(path)
            guard current else { return "Account changed. Check the original group." }
            Self.all[slug] = nil
            Stage.shared.go(.wingman)
            await HomeFeed.shared.load()
            return nil
        } catch { return error.localizedDescription }
    }
    static func make(_ draft: GroupDraft) async -> String? {
        guard !Fixture.on else { return nil }
        let owner = DraftBook.shared
        do {
            let row = try await SharedConfig.post("/v1/groups", draft.body, timeout: 40)
            guard owner === DraftBook.shared else { return "Account changed. Check the original account." }
            if let new = GroupItem(row), !HomeFeed.shared.groups.contains(where: { $0.slug == new.slug }) { HomeFeed.shared.groups.append(new) }
            await HomeFeed.shared.load()
            guard owner === DraftBook.shared else { return "Account changed. Check the original account." }
            if let slug = row["slug"] as? String { Stage.shared.go(.group(slug)) }
            return nil
        } catch { return error.localizedDescription }
    }
}

/// A group as you are putting it together, or changing it.
struct GroupDraft: Equatable {
    static let most = 8
    var members: [String] = []
    /// Empty until you give it one: then it goes by who is in it.
    var name = ""
    var about = ""
    var answers = GroupItem.Answers.lead
    var lead = ""

    /// "Scout and Inbox", "Scout, Inbox and Trips", "Scout, Inbox and 2 more".
    static func called(_ names: [String]) -> String {
        guard names.count > 3 else { return names.count < 2 ? names.first ?? "" : names.dropLast().joined(separator: ", ") + " and " + names[names.count - 1] }
        return names.prefix(2).joined(separator: ", ") + " and \(names.count - 2) more"
    }
    @MainActor var title: String {
        let own = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return own.isEmpty ? Self.called(members.compactMap { m in HomeFeed.shared.agents.first { $0.slug == m }?.name }) : own
    }
    var ready: Bool { (2...Self.most).contains(members.count) }
    @MainActor var body: [String: Any] {
        var out: [String: Any] = ["name": String(title.prefix(40)), "members": members, "about": about.trimmingCharacters(in: .whitespacesAndNewlines), "answers": answers.rawValue]
        if answers == .lead, let first = members.contains(lead) ? lead : members.first { out["lead"] = first }
        return out
    }
    mutating func toggle(_ slug: String) {
        if let i = members.firstIndex(of: slug) { members.remove(at: i) } else if members.count < Self.most { members.append(slug) }
    }
}

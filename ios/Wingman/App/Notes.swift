// Notes. Wingman listens to a meeting or a class and writes along: the words are made on this device, the sound is never kept.
// They go to your server a few at a time and lie in a file here until it has them, so neither a dead battery nor a dead
// connection loses any. Once it is over the server writes the short version and finds what somebody said they would do.
import Combine
import Foundation
import SwiftUI
import UIKit

struct SaidLine: Equatable, Codable {
    let t: Int, text: String
    /// "12:05"
    var clock: String { "\(t / 60):" + String(format: "%02d", t % 60) }
}

struct NoteTask: Identifiable, Equatable {
    let id: Int, what: String, who: String, due: String, quote: String, state: String, agent: String
    init?(_ i: Int, _ r: [String: Any]) {
        guard let what = r["what"] as? String, !what.isEmpty else { return nil }
        id = i; self.what = what
        who = r["who"] as? String ?? ""; due = r["due"] as? String ?? ""; quote = r["quote"] as? String ?? ""
        state = r["state"] as? String ?? "open"; agent = r["agent"] as? String ?? ""
    }
    private static let reader: DateFormatter = { let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX"); return f }()
    private var date: Date? { Self.reader.date(from: due) }
    /// "Mon, Dec 28"
    var day: String { date.map { $0.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()) } ?? "" }
    var under: String { [who, day].filter { !$0.isEmpty }.joined(separator: ", ") }
    /// Nine in the morning of that day, unless that is over.
    var rings: Date? { date.flatMap { Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: $0) }.flatMap { $0 > Date() ? $0 : nil } }
}

struct Note: Identifiable, Equatable {
    let id: String, title: String, at: Date, secs: Int, state: String, why: String
    let gist: String, points: [String], decided: [String], open: [String], tasks: [NoteTask], lines: [SaidLine], words: Int
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? String else { return nil }
        self.id = id; title = (r["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Notes"
        at = (r["at"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } ?? Date()
        secs = r["secs"] as? Int ?? 0; state = r["state"] as? String ?? "ready"; why = r["why"] as? String ?? ""
        let s = r["sum"] as? [String: Any] ?? [:]
        gist = s["gist"] as? String ?? ""; points = s["points"] as? [String] ?? []; decided = s["decided"] as? [String] ?? []; open = s["open"] as? [String] ?? []
        tasks = (s["tasks"] as? [[String: Any]] ?? []).enumerated().compactMap { NoteTask($0.offset, $0.element) }
        lines = (r["lines"] as? [[String: Any]] ?? []).compactMap { l in (l["text"] as? String).map { SaidLine(t: l["t"] as? Int ?? 0, text: $0) } }
        words = r["words"] as? Int ?? 0
    }
    /// "Friday 3:05 PM, 42 minutes"
    var when: String {
        let day = Calendar.current.isDateInToday(at) ? "Today" : at.formatted(.dateTime.weekday(.wide).month().day())
        let long = secs >= 90 ? ", \(Int((Double(secs) / 60).rounded())) minutes" : ""
        return "\(day) \(at.formatted(date: .omitted, time: .shortened))\(long)"
    }
    /// To send on: the short version first, without the times.
    var shared: String {
        func part(_ name: String, _ list: [String]) -> String { list.isEmpty ? "" : name + "\n" + list.map { "- " + $0 }.joined(separator: "\n") }
        let jobs = tasks.map { $0.what + ($0.under.isEmpty ? "" : " (\($0.under))") }
        let all = [title + "\n" + when, gist, part("What matters", points), part("Decided", decided), part("To do", jobs), part("Still open", open)].filter { !$0.isEmpty }
        return gist.isEmpty ? all[0] + "\n\n" + lines.map(\.text).joined(separator: "\n") : all.joined(separator: "\n\n")
    }
}

/// What is being heard right now. On its own, so that a word redraws the page that shows it and nothing else.
@MainActor
final class RoomEar: ObservableObject {
    @Published var lines: [SaidLine] = []
    @Published var tail = ""
}

@MainActor
final class Notes: ObservableObject {
    static let shared = Notes()
    struct Live: Equatable {
        let id: String, at: Date
        var title: String, paused = false, deaf = false
        /// Seconds listened before the last pause, and when it went on.
        var before: TimeInterval = 0
        var since: Date?
        func secs(_ now: Date = Date()) -> TimeInterval { before + (since.map { max(0, now.timeIntervalSince($0)) } ?? 0) }
    }
    /// What lies on this device until the server has all of it.
    struct Paper: Codable { var id: String, at: Double, title: String, secs: Int, lines: [SaidLine] }
    struct Problem: LocalizedError { let errorDescription: String?; init(_ text: String) { errorDescription = text } }

    @Published private(set) var live: Live?
    @Published private(set) var list: [Note] = []
    /// The ones that were opened, with every word.
    @Published private(set) var whole: [String: Note] = [:]
    @Published private(set) var problem = ""
    @Published private(set) var busy: Set<String> = []
    let ear = RoomEar()
    private var room = RoomWords()
    /// When the words in the tail began.
    private var began: Int?
    /// How many lines the server has for sure.
    private var sent = 0
    private var loop: Task<Void, Never>?
    private var watch: AnyCancellable?
    private var lost: Task<Void, Never>?
    private var starting = false

    // MARK: Listening

    /// Asked for by voice, from the plus, or from outside. Throws what stands in the way, in words.
    func start(_ title: String = "") async throws {
        guard live == nil else { Stage.shared.show(.note(live?.id ?? "")); return }
        guard !starting else { return }
        guard SharedConfig.configured else { throw Problem("Connect Wingman to your server first.") }
        guard !LocalAnswer.on else { throw Problem("Private is on, so the words couldn’t go to your server. Turn it off in Settings to take notes.") }
        starting = true
        defer { starting = false }
        let voice = Voice.shared
        voice.onRoom = { [weak self] text, closed in self?.hear(text, closed) }
        voice.onRoomRoll = { [weak self] in self?.roll() }
        room = RoomWords(); began = nil; sent = 0; ear.lines = []; ear.tail = ""
        let now = Live(id: UUID().uuidString.lowercased(), at: Date(), title: title, since: Date())
        live = now
        if let why = await voice.note(true) { live = nil; throw Problem(why) }
        Haptics.tick()
        watch = voice.$canTalkFromBackground.removeDuplicates().sink { [weak self] can in Task { @MainActor in self?.hears(can) } }
        Stage.shared.show(.note(now.id))
        await send(on: true) // the server names it after what is in the calendar right now
        loop = Task { [weak self] in
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(10)) } catch { return }
                await self?.send(on: true)
            }
        }
    }
    func pause() {
        guard var now = live, !now.paused else { return }
        now.before = now.secs(); now.since = nil; now.paused = true
        Task { _ = await Voice.shared.note(false) }
        live = now
    }
    func resume() async throws {
        guard var now = live, now.paused else { return }
        if let why = await Voice.shared.note(true) { throw Problem(why) }
        now.paused = false; now.since = Date(); now.deaf = false
        live = now
    }
    /// It is over. The words are here at once, the short version comes a moment later.
    func finish() async {
        guard let done = live else { return }
        loop?.cancel(); loop = nil; watch = nil; lost?.cancel()
        _ = await Voice.shared.note(false) // hands over the last words
        for _ in 0..<50 where sending { try? await Task.sleep(for: .milliseconds(100)) } // the last piece is still on its way
        let paper = self.paper(live ?? done)
        live = nil
        guard !paper.lines.isEmpty else {
            Self.forget(paper.id)
            if Stage.shared.corner == .note(done.id) { Stage.shared.show(.day) }
            Brain.shared.notice = "I didn’t hear any words, so there are no notes."
            Task { try? await SharedConfig.delete("/v1/notes/\(paper.id)") }
            return
        }
        Self.save(paper)
        Haptics.tick()
        await deliver(paper)
        await load()
    }

    private func hear(_ text: String, _ closed: Bool) {
        guard let now = live, !now.paused else { return }
        let was = room.tail
        let at = began ?? Int(now.secs())
        let done = room.hear(text, closed: closed)
        for line in done { ear.lines.append(SaidLine(t: at, text: line)) }
        // What is left was said just now, unless it is the same stretch still going on.
        began = room.tail.isEmpty ? nil : done.isEmpty && !was.isEmpty ? at : done.isEmpty ? Int(now.secs()) : max(at, Int(now.secs()) - 4)
        if ear.tail != room.tail { ear.tail = room.tail }
    }
    private func roll() {
        guard live != nil, var last = room.roll() else { return }
        // "Hey" of "Hey Wingman" is no part of what was said.
        if let end = last.range(of: #"(^|\s)(hey|okay|ok|hi)[,.]?$"#, options: [.regularExpression, .caseInsensitive]) { last.removeSubrange(end) }
        if !last.isEmpty { ear.lines.append(SaidLine(t: began ?? Int(live?.secs() ?? 0), text: last)) }
        began = nil; ear.tail = ""
    }
    /// Another app or a call took the microphone. You hear about it at once: nothing is worse than notes that stopped unnoticed.
    private func hears(_ can: Bool) {
        lost?.cancel()
        guard live != nil else { return }
        if can { live?.deaf = false; return }
        lost = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(4)) } catch { return }
            guard let self, let now = self.live, !now.paused, !now.deaf, !Voice.shared.canTalkFromBackground else { return }
            self.live?.deaf = true
            if UIApplication.shared.applicationState != .active { Notify.shared.finished("I can’t hear the room any more", "Another app has the microphone. Open Wingman to go on with your notes.") }
        }
    }

    // MARK: To the server

    private func paper(_ l: Live) -> Paper { Paper(id: l.id, at: l.at.timeIntervalSince1970 * 1000, title: l.title, secs: Int(l.secs()), lines: ear.lines) }
    private var sending = false
    private func send(on: Bool) async {
        guard let l = live, !sending else { return }
        sending = true
        defer { sending = false }
        let paper = paper(l)
        Self.save(paper)
        // The tail goes along as the last line. The next message writes over it.
        var rows = Array(paper.lines.dropFirst(sent))
        if !ear.tail.isEmpty { rows.append(SaidLine(t: began ?? paper.secs, text: ear.tail)) }
        guard let have = try? await Self.put(paper, from: sent, rows, on: on) else { return } // it lies here and goes with the next one
        guard live?.id == l.id else { return }
        sent = min(have, paper.lines.count)
    }
    /// How many lines are there now.
    private static func put(_ p: Paper, from: Int, _ rows: [SaidLine], on: Bool) async throws -> Int {
        let body: [String: Any] = ["at": Int(p.at), "from": from, "lines": rows.prefix(3500).map { ["t": $0.t, "text": $0.text] as [String: Any] }, "secs": p.secs, "on": on, "title": p.title]
        let r = try await SharedConfig.post("/v1/notes/\(p.id)", body, timeout: 40)
        return r["have"] as? Int ?? 0
    }
    /// All of it, and that it is over. The file goes once the server has said so.
    private func deliver(_ p: Paper) async {
        busy.insert(p.id)
        defer { busy.remove(p.id) }
        do {
            var from = 0
            while p.lines.count - from > 3500 { from = max(from + 1, try await Self.put(p, from: from, Array(p.lines.dropFirst(from)), on: true)) }
            _ = try await Self.put(p, from: from, Array(p.lines.dropFirst(from)), on: false)
            Self.forget(p.id)
            problem = ""
        } catch { problem = "Your notes are safe on this device. They go to your server as soon as it answers." }
    }
    /// What is still lying here: the connection was gone, or Wingman was closed in the middle of it.
    func bring() async {
        guard !Fixture.on, SharedConfig.configured else { return }
        for p in Self.kept() where p.id != live?.id && !busy.contains(p.id) {
            if p.lines.isEmpty { Self.forget(p.id) } else { await deliver(p) }
        }
    }

    private static var folder: URL { URL.applicationSupportDirectory.appending(path: "notes") }
    private static func file(_ id: String) -> URL { folder.appending(path: id + ".json") }
    /// Readable after the first unlock: it is written while the iPad is locked, too.
    private static func save(_ p: Paper) {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? JSONEncoder().encode(p).write(to: file(p.id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
    private static func forget(_ id: String) { try? FileManager.default.removeItem(at: file(id)) }
    private static func kept() -> [Paper] {
        let all = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return all.compactMap { try? JSONDecoder().decode(Paper.self, from: Data(contentsOf: $0)) }
    }

    // MARK: The finished ones

    func load() async {
        guard !Fixture.on, SharedConfig.configured else { return }
        guard let rows = try? await SharedConfig.get("/v1/notes") as? [[String: Any]] else { return }
        take(rows)
    }
    func take(_ rows: [[String: Any]]) {
        let now = rows.compactMap(Note.init)
        if now != list { withAnimation(Spring.answer) { list = now } }
        whole = whole.filter { w in now.contains { $0.id == w.key } }
    }
    func open(_ id: String) async {
        guard !Fixture.on, !id.isEmpty, live?.id != id else { return }
        if let r = try? await SharedConfig.get("/v1/notes/\(id)") as? [String: Any] { show(r) }
    }
    func show(_ r: [String: Any]) { if let n = Note(r), whole[n.id] != n { withAnimation(Spring.answer) { whole[n.id] = n } } }
    /// The server changed one.
    func changed(_ id: String) { Task { await load(); if whole[id] != nil || Stage.shared.corner == .note(id) { await open(id) } } }
    /// Someone else is signed in on this device now.
    func empty() { list = []; whole = [:]; problem = "" }

    private func ask(_ id: String, _ path: String, _ body: [String: Any] = [:]) async -> [String: Any]? {
        guard !Fixture.on else { return nil }
        let key = id + path
        busy.insert(key)
        defer { busy.remove(key) }
        do {
            let r = try await SharedConfig.post("/v1/notes/\(id)/\(path)", body, timeout: 60)
            if let n = r["note"] as? [String: Any] { show(n) } else if r["id"] != nil { show(r) }
            return r
        } catch { Brain.shared.notice = error.localizedDescription; return nil }
    }
    func again(_ id: String) { Task { _ = await ask(id, "again"); await open(id) } }
    func rename(_ id: String, _ title: String) { Task { _ = await ask(id, "name", ["title": title]); await load() } }
    func keep(_ n: Note) { Haptics.tick(); Task { if await ask(n.id, "keep") != nil { Brain.shared.notice = "It’s in Tact. Every AI you use there knows it now." } } }
    func drop(_ id: String) {
        withAnimation(Spring.answer) { list.removeAll { $0.id == id } }
        whole[id] = nil
        Stage.shared.show(.notes)
        guard !Fixture.on else { return }
        Task { try? await SharedConfig.delete("/v1/notes/\(id)"); await load() }
    }
    func tick(_ n: Note, _ t: NoteTask) { Haptics.tick(); Task { _ = await ask(n.id, "tasks/\(t.id)/\(t.state == "done" ? "open" : "done")") } }
    /// Into Reminders on this device, with the sentence it came from.
    func remind(_ n: Note, _ t: NoteTask) {
        Haptics.tick()
        guard !Fixture.on else { return }
        Task {
            var a: [String: Any] = ["title": t.what, "notes": "“\(t.quote)”\n\(n.title)"]
            if let at = t.rings { a["due"] = at.formatted(.iso8601) }
            do { _ = try await DeviceTools.run("add_todo", a) } catch { Brain.shared.notice = error.localizedDescription; return }
            _ = await ask(n.id, "tasks/\(t.id)/added")
            await TodayFeed.shared.load()
        }
    }
    func hand(_ n: Note, _ t: NoteTask) { Haptics.tick(); Task { if await ask(n.id, "tasks/\(t.id)/hand") != nil { await HomeFeed.shared.load() } } }

    /// Only for pictures and tests.
    func pretend(_ l: Live, _ lines: [SaidLine], tail: String) { live = l; ear.lines = lines; ear.tail = tail }
}

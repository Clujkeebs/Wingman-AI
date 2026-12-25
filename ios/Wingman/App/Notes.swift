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
        /// The microphone gives nothing at all, or there was not a word for minutes.
        var silent = ""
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

    /// What a notice leads to: finished notes, or "start:Budget meeting" when it offered to write along.
    func follow(_ link: String) {
        guard link.hasPrefix("start:") else { Stage.shared.show(.note(link)); return }
        Task {
            // Opened from a notification: iOS gives the microphone a moment later.
            for _ in 0..<25 where UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(200)) }
            do { try await start(String(link.dropFirst(6))) } catch { Brain.shared.notice = error.localizedDescription }
        }
    }
    /// Asked for by voice, from the plus, or from outside. Throws what stands in the way, in words.
    @discardableResult func start(_ title: String = "") async throws -> String {
        if let now = live {
            Stage.shared.show(.note(now.id))
            guard now.paused || now.deaf else { return "already" }
            try await resume()
            return "resumed"
        }
        guard !starting else { return "already" }
        guard SharedConfig.configured else { throw Problem("Taking notes needs a Wingman server. You can connect one in Settings.") }
        guard !LocalAnswer.on else { throw Problem("Private is on, so the words couldn’t go to your server. Turn it off in Settings to take notes.") }
        starting = true
        defer { starting = false }
        let voice = Voice.shared
        voice.onRoom = { [weak self] text, closed in self?.hear(text, closed) }
        voice.onRoomRoll = { [weak self] in self?.roll() }
        room = RoomWords(); began = nil; sent = 0; ear.lines = []; ear.tail = ""; wordAt = Date(); ending = false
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
                self?.look()
                await self?.send(on: true)
            }
        }
        return "started"
    }
    /// Is it still worth listening? A closed cover switches the microphone off without telling anyone.
    private func look() {
        guard let now = live, !now.paused, !now.deaf else { return }
        if LocalAnswer.on { pause(); Brain.shared.notice = "Private is on, so your notes are paused. Nothing more goes to your server."; return }
        let still = Date().timeIntervalSince(Voice.shared.soundAt) > 25, mute = Date().timeIntervalSince(wordAt) > 240
        let why = still ? "The microphone gives no sound. Is the cover closed?" : mute ? "I haven’t heard a word for a few minutes." : ""
        guard why != now.silent else { return }
        live?.silent = why
        if !why.isEmpty, UIApplication.shared.applicationState != .active { Notify.shared.finished("Your notes are quiet", why) }
    }
    private var wordAt = Date()
    private var ending = false

    /// Words that are about these notes while they are being taken. They work on this device, also without the server.
    enum Order { case stop, pause, resume, all }
    static func order(_ text: String) -> Order? {
        let t = text.lowercased().replacing("’", with: "'").trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters)).replacing(/^(?:please|okay|ok|now)[, ]+/, with: "")
        if t.wholeMatch(of: /(?:stop|stop everything|abort)(?: now)?/) != nil { return .all }
        if t.wholeMatch(of: /(?:pause|hold on|hold)(?: (?:the |my |taking )?(?:notes?|recording|listening))?/) != nil { return .pause }
        if t.wholeMatch(of: /(?:resume|continue|go on|keep going|carry on)(?: (?:with )?(?:the |my |taking )?(?:notes?|recording|listening))?/) != nil { return .resume }
        if t.wholeMatch(of: /(?:stop|end|finish)(?: (?:taking|with|writing|the|my|these|down|meeting|class|lecture))* ?(?:notes?|note[- ]taking|recording|listening|writing)/) != nil { return .stop }
        if t.wholeMatch(of: /(?:(?:the|this) )?(?:meeting|class|lecture|lesson|call|talk|interview)(?:'s| is| has)(?: now)? (?:over|done|finished|ended)/) != nil { return .stop }
        return nil
    }
    /// True when that was all you meant. "Stop" also ends everything else, so it goes on to the server.
    func takes(_ text: String) -> Bool {
        guard let now = live, !ending, let order = Self.order(text) else { return false }
        if order == .pause && now.paused || order == .resume && !now.paused && !now.deaf { return false } // then it is about something else
        switch order {
        case .stop: Task { await finish() }; return true
        case .all: Task { await finish() }; return false
        case .pause: Haptics.tick(); pause(); return true
        case .resume: Task { do { try await resume() } catch { Brain.shared.notice = error.localizedDescription } }; return true
        }
    }
    func pause() {
        guard var now = live, !now.paused else { return }
        now.before = now.secs(); now.since = nil; now.paused = true
        Task { if live?.paused == true { _ = await Voice.shared.note(false) } } // it may go on again before this gets its turn
        live = now
    }
    func resume() async throws {
        if live?.deaf == true { pause() }
        guard var now = live, now.paused else { return }
        guard !LocalAnswer.on else { throw Problem("Private is on, so the words couldn’t go to your server. Turn it off in Settings to go on.") }
        _ = await Voice.shared.note(false) // a fresh start: after a lost microphone the old one is dead
        if let why = await Voice.shared.note(true) { throw Problem(why) }
        now.paused = false; now.since = Date(); now.deaf = false; now.silent = ""; wordAt = Date()
        live = now
    }
    /// It is over. The words are here at once, the short version comes a moment later.
    func finish() async {
        guard let done = live, !ending else { return }
        ending = true
        defer { ending = false }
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
        wordAt = Date()
        if !now.silent.isEmpty { live?.silent = "" }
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

    /// With what is being said right now as its last line, so a crash costs none of it.
    private func paper(_ l: Live) -> Paper {
        let tail = ear.tail.isEmpty ? [] : [SaidLine(t: began ?? Int(l.secs()), text: ear.tail)]
        return Paper(id: l.id, at: l.at.timeIntervalSince1970 * 1000, title: l.title, secs: Int(l.secs()), lines: ear.lines + tail)
    }
    private var sending = false
    private func send(on: Bool) async {
        guard let l = live, !sending else { return }
        sending = true
        defer { sending = false }
        let paper = paper(l), sure = ear.lines.count
        Self.save(paper)
        guard !LocalAnswer.on else { return }
        // The line that is still being said goes along as the last one. The next message writes over it.
        guard let have = try? await Self.put(paper, from: sent, Array(paper.lines.dropFirst(sent)), on: on) else { return } // it lies here and goes with the next one
        guard live?.id == l.id else { return }
        sent = min(have, sure)
    }
    /// How many lines are there now.
    private static func put(_ p: Paper, from: Int, _ rows: [SaidLine], on: Bool) async throws -> Int {
        let body: [String: Any] = ["at": Int(p.at), "from": from, "lines": rows.prefix(3500).map { ["t": $0.t, "text": $0.text] as [String: Any] }, "secs": p.secs, "on": on, "title": p.title]
        let r = try await SharedConfig.post("/v1/notes/\(p.id)", body, timeout: 40)
        return r["have"] as? Int ?? 0
    }
    /// All of it, and that it is over. The file goes once the server has said so.
    private func deliver(_ p: Paper) async {
        guard !LocalAnswer.on else { problem = "Private is on, so your notes stay on this device until you turn it off."; return }
        busy.insert(p.id)
        defer { busy.remove(p.id) }
        do {
            var from = 0
            while p.lines.count - from > 3500 { from = max(from + 1, try await Self.put(p, from: from, Array(p.lines.dropFirst(from)), on: true)) }
            _ = try await Self.put(p, from: from, Array(p.lines.dropFirst(from)), on: false)
            Self.forget(p.id)
            problem = ""
        } catch { problem = Self.safe }
    }
    /// What is still lying here: the connection was gone, or Wingman was closed in the middle of it.
    func bring() async {
        guard !Fixture.on, SharedConfig.configured, !LocalAnswer.on else { return }
        for p in Self.kept() where p.id != live?.id && !busy.contains(p.id) {
            if p.lines.isEmpty { Self.forget(p.id); try? await SharedConfig.delete("/v1/notes/\(p.id)") } else { await deliver(p) }
        }
    }

    /// Over, and still only on this device.
    func waits(_ id: String) -> Bool { live?.id != id && FileManager.default.fileExists(atPath: Self.file(id).path) }
    static let safe = "Your notes are safe on this device. They go to your server as soon as it answers."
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
    func empty() {
        loop?.cancel(); loop = nil; watch = nil; lost?.cancel()
        if live != nil { live = nil; Task { _ = await Voice.shared.note(false) } }
        ear.lines = []; ear.tail = ""; list = []; whole = [:]; problem = ""
        try? FileManager.default.removeItem(at: Self.folder)
    }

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

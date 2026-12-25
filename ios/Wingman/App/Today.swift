// Today: what is next in your calendar and your Reminders, three things at most. Each can be ticked off, handed to an agent, or
// made the one thing you lock in on. It is read on this device and sent nowhere.
import EventKit
import SwiftUI

struct TodayItem: Identifiable, Equatable {
    let id: String, title: String, at: Date?, event: Bool
    /// Due on a day, without a time.
    var whole = false
    func late(_ now: Date, calendar: Calendar = .current) -> Bool { !event && (at.map { $0 < (whole ? calendar.startOfDay(for: now) : now) } ?? false) }

    /// What matters next: an event until it is over, then what is due, the soonest first. Something forgotten for weeks stays in Reminders.
    static func pick(_ all: [TodayItem], now: Date, calendar: Calendar = .current, most: Int = 3) -> [TodayItem] {
        guard let night = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) else { return [] }
        let open = all.filter { i in
            guard let at = i.at else { return false }
            return at < night && at > now.addingTimeInterval(i.event ? -900 : -14 * 86_400)
        }
        // Without a time it can wait until the end of the day. What is next in the calendar always has its place.
        func order(_ i: TodayItem) -> Date { i.whole && !i.late(now, calendar: calendar) ? night : i.at ?? night }
        let sorted = open.sorted { (order($0), $0.title) < (order($1), $1.title) }
        var first = Array(sorted.prefix(most))
        if !first.contains(where: \.event), let next = sorted.first(where: \.event), first.count == most { first[most - 1] = next }
        return first
    }
    /// "10:30", or "Yesterday" for one that is late.
    func when(_ now: Date, calendar: Calendar = .current) -> String {
        guard let at else { return "" }
        if calendar.isDate(at, inSameDayAs: now) { return whole ? "Today" : at.formatted(date: .omitted, time: .shortened) }
        func day(_ n: Int) -> Bool { calendar.date(byAdding: .day, value: n, to: now).map { calendar.isDate(at, inSameDayAs: $0) } ?? false }
        if day(-1) { return "Yesterday" }
        let clock = whole || at < now ? "" : ", " + at.formatted(date: .omitted, time: .shortened)
        return (day(1) ? "Tomorrow" : at.formatted(.dateTime.month().day())) + clock
    }
}

extension TodayItem {
    /// What Wingman was told to remind you of, once. It is something to do like the rest. What comes every day is not: it can't be done with.
    init?(own r: ReminderItem) {
        guard r.kind == "reminder", !r.repeats, !r.text.isEmpty else { return nil }
        self.init(id: "own:\(r.id)", title: r.text, at: r.at, event: false)
    }
    /// The number of that reminder.
    var own: Int? { id.hasPrefix("own:") ? Int(id.dropFirst(4)) : nil }
    /// Your day and those reminders as one list, the soonest first. Something that stands in both is there once.
    static func together(_ day: [TodayItem], _ rings: [ReminderItem], calendar: Calendar = .current) -> [TodayItem] {
        let there = Set(day.map { $0.title.lowercased() })
        let mine = rings.compactMap { TodayItem(own: $0) }.filter { !there.contains($0.title.lowercased()) }
        // Without a time it can wait until the end of its day.
        func due(_ i: TodayItem) -> Date {
            guard let at = i.at else { return .distantFuture }
            return i.whole ? calendar.startOfDay(for: at).addingTimeInterval(86_399) : at
        }
        return (day + mine).sorted { (due($0), $0.title) < (due($1), $1.title) }
    }
}

@MainActor
final class TodayFeed: ObservableObject {
    static let shared = TodayFeed()
    @Published var items: [TodayItem] = []
    /// You want your calendar and Reminders on the Today page. Nobody sees them there before you said so, whatever iOS allows.
    @Published private(set) var on = Fixture.on || UserDefaults.standard.bool(forKey: "todayHere")
    /// iOS gives Wingman neither your calendar nor your Reminders, which is not the same as an empty day.
    @Published private(set) var blocked = false
    /// On its way to an agent right now.
    @Published private var handing: Set<String> = []

    func load() async {
        guard !Fixture.on else { return }
        let now = on ? TodayItem.pick(await DeviceTools.day(), now: Date(), most: 8) : []
        if now != items { items = now }
        let shut = on && !DeviceTools.seesDay
        if shut != blocked { blocked = shut }
    }
    func connect() { set(true); Task { await DeviceTools.askForDay(); await load() } }
    func leave() { set(false); items = [] }
    private func set(_ now: Bool) { on = now; UserDefaults.standard.set(now, forKey: "todayHere") }

    func finish(_ i: TodayItem) {
        if let own = i.own {
            HomeFeed.shared.reminders.removeAll { $0.id == own }
            guard !Fixture.on else { return }
            Task {
                do { try await SharedConfig.delete("/v1/reminders/\(own)") } catch { Brain.shared.notice = error.localizedDescription }
                await HomeFeed.shared.load()
            }
            return
        }
        items.removeAll { $0.id == i.id }
        guard !Fixture.on else { return }
        Task {
            do { _ = try await DeviceTools.run("finish_todo", ["id": i.id]) } catch { Brain.shared.notice = error.localizedDescription }
            await load()
        }
    }
    private static func job(_ i: TodayItem) -> String { ("Get this done for the owner, as far as it can be done without them, and tell them the result: " + i.title).trimmingCharacters(in: .whitespacesAndNewlines) }
    /// An agent has it. The list of agents says so, also after a restart and when its answer was lost on the way.
    func handed(_ i: TodayItem) -> Bool {
        guard !i.event else { return false }
        let job = Self.job(i)
        return handing.contains(i.id) || HomeFeed.shared.agents.contains { $0.job == job }
    }
    /// An agent takes it from here and reports back. It asks before it spends or sends.
    func hand(_ i: TodayItem) {
        guard !Fixture.on, !handed(i) else { return }
        handing.insert(i.id)
        Haptics.tick()
        Task {
            let feed = HomeFeed.shared
            do {
                let row = try await SharedConfig.post("/v1/agents", ["name": String(i.title.prefix(32)), "role": Self.job(i), "start": true])
                if let new = AgentItem(row), !feed.has(new.slug) { feed.agents.append(new) }
            } catch { Brain.shared.notice = "That didn’t start. " + error.localizedDescription }
            await feed.load() // it may have started all the same: the list knows, before the button can be tapped again
            handing.remove(i.id)
        }
    }
}

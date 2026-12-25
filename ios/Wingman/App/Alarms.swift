// Real alarms, set with Apple's own AlarmKit: they ring through silent mode and a Focus, also when Wingman is closed and without a
// server. iPadOS has that from version 26 on. Before it, "alarm" is not among the things this device can do.
import SwiftUI
import UIKit
#if canImport(AlarmKit)
import AlarmKit
#endif

/// What was asked for, looked at before anything is set.
struct AlarmPlan: Equatable {
    /// In the order of the calendar, whose Sunday is 1.
    static let week = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
    let title: String, at: Date, days: [String]

    init(_ a: [String: Any], now: Date = Date()) throws {
        guard let at = DeviceTools.date(a["at"] as? String ?? "") else { throw DeviceTools.Problem("An alarm needs a time.") }
        let asked = (a["repeat"] as? [String] ?? []).map { String($0.lowercased().prefix(3)) }
        guard asked.allSatisfy(Self.week.contains) else { throw DeviceTools.Problem("An alarm can only repeat on days of the week.") }
        // With days, only the time of day counts.
        guard !asked.isEmpty || at > now else { throw DeviceTools.Problem("That time is over already.") }
        let name = (a["title"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        title = name.isEmpty ? "Alarm" : String(name.prefix(80))
        self.at = at
        days = Self.week.filter(asked.contains)
    }

    /// The time on the clock where you are.
    func clock(_ calendar: Calendar = .current) -> (hour: Int, minute: Int) {
        (calendar.component(.hour, from: at), calendar.component(.minute, from: at))
    }
    /// The next moment with this time on one of these days.
    static func next(hour: Int, minute: Int, days: [String], after now: Date, _ calendar: Calendar = .current) -> Date? {
        func soonest(_ weekday: Int?) -> Date? {
            var when = DateComponents(hour: hour, minute: minute)
            when.weekday = weekday
            return calendar.nextDate(after: now, matching: when, matchingPolicy: .nextTime)
        }
        guard !days.isEmpty else { return soonest(nil) }
        return days.compactMap { day in week.firstIndex(of: day).flatMap { soonest($0 + 1) } }.min()
    }
}

@MainActor
enum Alarms {
    enum Leave { case unasked, yes, no }

    nonisolated static var here: Bool {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) { return true }
        #endif
        return false
    }
    static var leave: Leave {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) { return Bell.leave }
        #endif
        return .no
    }
    static func ask() async {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) { try? await Bell.allow() }
        #endif
    }
    static func run(_ a: [String: Any]) async throws -> Any {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            switch a["do"] as? String ?? "" {
            case "set": return try await Bell.set(AlarmPlan(a))
            case "list": return try Bell.list()
            case "cancel": return try Bell.cancel(a["id"] as? String ?? "")
            default: throw DeviceTools.Problem("This version of Wingman can’t do that yet.")
            }
        }
        #endif
        throw DeviceTools.Problem("Alarms need version 26 or newer of the \(UIDevice.current.model)’s system.")
    }
}

#if canImport(AlarmKit)
/// Apple wants a kind of note for each alarm. There is nothing to say in it.
@available(iOS 26.0, *)
struct AlarmNote: AlarmMetadata {}

@available(iOS 26.0, *)
@MainActor
private enum Bell {
    private static var manager: AlarmManager { .shared }
    /// AlarmKit tells when an alarm rings, never what it is called. So the names are kept here.
    private static var names: [String: String] {
        get { UserDefaults.standard.dictionary(forKey: "alarmNames") as? [String: String] ?? [:] }
        set { UserDefaults.standard.set(newValue, forKey: "alarmNames") }
    }

    static var leave: Alarms.Leave {
        switch manager.authorizationState {
        case .authorized: return .yes
        case .notDetermined: return .unasked
        default: return .no
        }
    }
    /// iPadOS shows its question only while Wingman is in front, and only once.
    static func allow() async throws {
        if leave == .unasked {
            guard UIApplication.shared.applicationState == .active else { throw DeviceTools.Problem("Wingman has to ask once if it may set alarms. Open Wingman and ask again.") }
            guard try await manager.requestAuthorization() == .authorized else { throw DeviceTools.Problem("You said no to alarms. You can change that in the Settings app, under Wingman.") }
        }
        guard leave == .yes else { throw DeviceTools.Problem("Wingman may not set alarms. You can change that in the Settings app, under Wingman.") }
    }

    static func set(_ plan: AlarmPlan) async throws -> [String: Any] {
        try await allow()
        let id = UUID(), clock = plan.clock()
        // Version 26.0 wants its stop button described. Later ones bring their own and leave this one out.
        let stop = AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.fill")
        let alert = AlarmPresentation.Alert(title: LocalizedStringResource(stringLiteral: plan.title), stopButton: stop)
        let look = AlarmAttributes<AlarmNote>(presentation: AlarmPresentation(alert: alert), tintColor: Color(hex: 0x2742D0))
        var when = Alarm.Schedule.fixed(plan.at)
        if !plan.days.isEmpty {
            let time = Alarm.Schedule.Relative.Time(hour: clock.hour, minute: clock.minute)
            when = .relative(Alarm.Schedule.Relative(time: time, repeats: .weekly(plan.days.compactMap { Locale.Weekday(rawValue: $0) })))
        }
        let whole = AlarmManager.AlarmConfiguration<AlarmNote>.alarm(schedule: when, attributes: look)
        do { _ = try await manager.schedule(id: id, configuration: whole) }
        catch AlarmManager.AlarmError.maximumLimitReached { throw DeviceTools.Problem("There are as many alarms as this device can hold. Take one out first.") }
        catch { throw DeviceTools.Problem("The alarm didn’t get set. " + error.localizedDescription) }
        names[id.uuidString] = plan.title
        return ["id": id.uuidString]
    }

    /// One that rang and was stopped is gone from Apple's list, and with it its name here.
    static func list() throws -> [[String: Any]] {
        let set = try manager.alarms, known = Set(set.map(\.id.uuidString)), now = Date()
        names = names.filter { known.contains($0.key) }
        let rows = set.map { one -> (Date, [String: Any]) in
            let (at, days) = when(one.schedule, after: now), id = one.id.uuidString
            var row: [String: Any] = ["id": id, "title": names[id] ?? "Alarm", "repeat": days]
            row["at"] = at?.formatted(.iso8601) ?? ""
            return (at ?? .distantFuture, row)
        }
        return rows.sorted { $0.0 < $1.0 }.map(\.1)
    }
    private static func when(_ schedule: Alarm.Schedule?, after now: Date) -> (Date?, [String]) {
        switch schedule {
        case .fixed(let at)?: return (at, [])
        case .relative(let r)?:
            var days: [String] = []
            if case .weekly(let list) = r.repeats { days = AlarmPlan.week.filter(list.map(\.rawValue).contains) }
            return (AlarmPlan.next(hour: r.time.hour, minute: r.time.minute, days: days, after: now), days)
        default: return (nil, [])
        }
    }

    static func cancel(_ id: String) throws -> String {
        guard let one = UUID(uuidString: id), try manager.alarms.contains(where: { $0.id == one }) else { throw DeviceTools.Problem("That alarm is gone.") }
        try manager.cancel(id: one)
        names[one.uuidString] = nil
        return "ok"
    }
}
#endif

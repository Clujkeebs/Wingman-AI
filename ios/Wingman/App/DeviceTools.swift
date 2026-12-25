// Your calendar, Reminders and contacts, read and changed through Apple's own interfaces when Wingman's server asks. Nothing
// opens and nothing moves on your screen, so it works while you do something else. iOS asks you once for each of them.
import Contacts
import EventKit
import UIKit

@MainActor
enum DeviceTools {
    /// A person's details go to your server when you ask for them, so you decide that once, apart from the names Wingman listens for.
    static let lookUpKey = "contactsLookUp"
    /// What the server may ask this device for.
    static var can: [String] {
        var can = ["calendar", "reminders", "places", "contacts", "copy", "undo", "notes", "eyes", "watch", "open", "dial", "web", "around", "voice", "photos", "lists", "out", "texts", "go", "music", "shortcut"]
        if Wallet.shared.pays { can.append("card") } // a card kept on the iPhone is not on the iPad
        if Alarms.here { can.append("alarm") }
        if ScreenShare.can { can.append("screen") }
        return can
    }
    struct Problem: LocalizedError { let errorDescription: String?; init(_ text: String) { errorDescription = text } }
    private static let store = EKEventStore()

    static func run(_ what: String, _ a: [String: Any]) async throws -> Any {
        func text(_ key: String) -> String { (a[key] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
        switch what {
        case "notes": // listening to the room, asked for by voice
            let notes = Notes.shared
            switch text("do") {
            case "start": return try await notes.start(text("title"))
            case "pause": guard notes.live != nil else { throw Problem("I’m not taking notes on this device.") }; notes.pause()
            case "resume": guard notes.live != nil else { throw Problem("I’m not taking notes on this device.") }; try await notes.resume()
            default: guard notes.live != nil else { throw Problem("I’m not taking notes on this device.") }; Task { await notes.finish() }
            }
            return "ok"
        case "open": return await Opener.open(a["urls"] as? [String] ?? [], name: text("name"))
        case "go":
            guard Wiring.go(text("to")) else { throw Problem("There is no such place in this version of Wingman.") }
            return UIApplication.shared.applicationState == .active ? "there" : "behind"
        case "web": return try await Pages.shared.run(a)
        case "around": return try await Around.run(a)
        case "photos": return try await Library.run(a)
        case "out": return try await Handing.run(a)
        case "alarm": return try await Alarms.run(a)
        case "music": return try await Tunes.run(a)
        case "shortcut": return try await ShortcutRuns.shared.run(a)
        case "screen": return try await ScreenShare.shared.run(a)
        case "card": return try await Wallet.shared.run(a)
        case "dial": return try await Dials.turn(text("turn"), a)
        case "eyes": try await Eyes.shared.obey(text("do"), a); return "ok"
        case "events":
            try await allow(.event)
            let from = date(text("from")) ?? Date(), to = date(text("to")) ?? from.addingTimeInterval(7 * 86_400)
            guard to > from else { throw Problem("The end has to be after the start.") }
            let found = store.events(matching: store.predicateForEvents(withStart: from, end: min(to, from.addingTimeInterval(370 * 86_400)), calendars: nil))
            return found.sorted { $0.startDate < $1.startDate }.prefix(120).map(row)
        case "add_event":
            try await allow(.event)
            guard let start = date(text("start")), !text("title").isEmpty else { throw Problem("An event needs a title and a start.") }
            guard let home = store.defaultCalendarForNewEvents else { throw Problem("There is no calendar on this device that new events can go into.") }
            let e = EKEvent(eventStore: store)
            e.calendar = store.calendar(withIdentifier: text("calendar_id")) ?? home
            try fill(e, a, start: start)
            try store.save(e, span: .thisEvent, commit: true)
            return row(e)
        case "change_event":
            try await allow(.event)
            guard let e = event(text("id")) else { throw Problem("That event is gone.") }
            // Its alerts only go along when this touches them: there may be more than one.
            let was = whole(e).filter { $0.key != "remind_minutes" || a["remind_minutes"] != nil }
            try fill(e, a, start: date(text("start")) ?? e.startDate)
            try store.save(e, span: .thisEvent, commit: true)
            return row(e).merging(["was": was]) { $1 }
        case "remove_event":
            try await allow(.event)
            guard let e = event(text("id")) else { throw Problem("That event is gone.") }
            let was = whole(e)
            try store.remove(e, span: .thisEvent, commit: true)
            return was
        case "todos":
            try await allow(.reminder)
            return await open(on: text("list"))
        case "add_todo":
            try await allow(.reminder)
            guard !text("title").isEmpty else { throw Problem("It needs a title.") }
            let (list, new) = try list(named: text("list"))
            let r = EKReminder(eventStore: store)
            r.calendar = list; r.title = text("title")
            if !text("notes").isEmpty { r.notes = text("notes") }
            if let due = date(text("due")) {
                r.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: due)
                r.addAlarm(EKAlarm(absoluteDate: due))
            }
            var said = ["id": "", "title": r.title ?? "", "undo": "yes", "list": list.title]
            if new { said["new"] = "yes" }
            if !text("place").isEmpty {
                let place = try await Places.find(text("place"))
                r.addAlarm(Places.alarm(place, leaving: a["leaving"] as? Bool ?? false))
                said["place"] = place.name
                said["address"] = place.address
            }
            try store.save(r, commit: true)
            said["id"] = r.calendarItemIdentifier
            return said
        case "finish_todo":
            try await allow(.reminder)
            guard let r = store.calendarItem(withIdentifier: text("id")) as? EKReminder else { throw Problem("That one is gone.") }
            r.isCompleted = true
            try store.save(r, commit: true)
            return ["id": r.calendarItemIdentifier, "title": r.title ?? ""]
        case "reopen_todo", "remove_todo": // only to take back what Wingman did itself
            try await allow(.reminder)
            guard let r = store.calendarItem(withIdentifier: text("id")) as? EKReminder else { throw Problem("That one is gone.") }
            if what == "remove_todo" { try store.remove(r, commit: true); return "removed" }
            r.isCompleted = false
            try store.save(r, commit: true)
            return "open"
        case "contacts": return try await people(text("name"))
        case "copy":
            UIPasteboard.general.string = text("text")
            return "copied"
        default: throw Problem("This version of Wingman can’t do that yet.")
        }
    }

    // MARK: Today on Home. It never asks by itself.

    static func day() async -> [TodayItem] {
        var out: [TodayItem] = []
        if EKEventStore.authorizationStatus(for: .event) == .fullAccess {
            let now = Date(), found = store.events(matching: store.predicateForEvents(withStart: now.addingTimeInterval(-3600), end: now.addingTimeInterval(86_400), calendars: nil))
            out += found.filter { !$0.isAllDay }.map { TodayItem(id: key($0), title: $0.title ?? "", at: $0.startDate, event: true) }
        }
        if EKEventStore.authorizationStatus(for: .reminder) == .fullAccess {
            for r in await open() { if let id = r["id"], let due = date(r["due"] ?? "") { out.append(TodayItem(id: id, title: r["title"] ?? "", at: due, event: false, whole: r["all_day"] != nil)) } }
        }
        return out
    }
    static var seesDay: Bool { [EKEntityType.event, .reminder].contains { EKEventStore.authorizationStatus(for: $0) == .fullAccess } }
    static func askForDay() async { try? await allow(.event); try? await allow(.reminder) }
    /// From the page that lists what Wingman can use.
    static func ask(_ kind: EKEntityType) async { try? await allow(kind) }

    // MARK: Permission

    /// iOS shows its question only while Wingman is in front.
    private static func allow(_ kind: EKEntityType) async throws {
        let name = kind == .event ? "calendar" : "Reminders"
        switch EKEventStore.authorizationStatus(for: kind) {
        case .fullAccess: return
        case .notDetermined:
            guard UIApplication.shared.applicationState == .active else { throw Problem("Wingman has to ask for the \(name) once. Open Wingman and ask again.") }
            let yes = kind == .event ? try await store.requestFullAccessToEvents() : try await store.requestFullAccessToReminders()
            guard yes else { throw Problem("You said no to the \(name). You can change that in the Settings app, under Wingman.") }
        default: throw Problem("Wingman may not use the \(name). You can change that in the Settings app, under Wingman.")
        }
    }

    // MARK: What it reads and writes

    nonisolated static func date(_ s: String) -> Date? {
        guard !s.isEmpty else { return nil }
        if let d = try? Date(s, strategy: .iso8601) { return d }
        return try? Date(s, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    }
    private static func fill(_ e: EKEvent, _ a: [String: Any], start: Date) throws {
        let long = e.startDate == nil || e.endDate == nil ? 3600 : e.endDate.timeIntervalSince(e.startDate)
        if let t = a["title"] as? String, !t.isEmpty { e.title = t }
        if let whole = a["all_day"] as? Bool { e.isAllDay = whole }
        e.startDate = start
        e.endDate = (a["end"] as? String).flatMap(date) ?? start.addingTimeInterval(long)
        guard e.endDate >= start else { throw Problem("The end has to be after the start.") }
        if let place = a["place"] as? String { e.location = place }
        if let notes = a["notes"] as? String { e.notes = notes }
        if let minutes = a["remind_minutes"] as? Double, minutes >= -1 { e.alarms = minutes < 0 ? nil : [EKAlarm(relativeOffset: -minutes * 60)] }
    }
    /// Everything that can be set, so that it can be set again.
    private static func whole(_ e: EKEvent) -> [String: Any] {
        var ahead: Double = -1
        if let first = e.alarms?.first, first.absoluteDate == nil { ahead = -first.relativeOffset / 60 }
        var all: [String: Any] = ["title": e.title ?? "", "all_day": e.isAllDay, "remind_minutes": ahead]
        all["start"] = e.startDate.formatted(.iso8601)
        all["end"] = e.endDate.formatted(.iso8601)
        all["place"] = e.location ?? ""
        all["notes"] = e.notes ?? ""
        all["calendar_id"] = e.calendar?.calendarIdentifier ?? ""
        return all
    }
    /// Every date of a repeating event has the same identifier, so the date goes along.
    private static func key(_ e: EKEvent) -> String { (e.eventIdentifier ?? UUID().uuidString) + "|" + (e.startDate ?? .distantPast).formatted(.iso8601) }
    private static func event(_ key: String) -> EKEvent? {
        guard let cut = key.lastIndex(of: "|"), let start = date(String(key[key.index(after: cut)...])) else {
            return store.event(withIdentifier: key).flatMap { $0.hasRecurrenceRules ? nil : $0 }
        }
        let id = String(key[..<cut])
        let near = store.events(matching: store.predicateForEvents(withStart: start.addingTimeInterval(-60), end: start.addingTimeInterval(86_400), calendars: nil))
        if let found = near.first(where: { $0.eventIdentifier == id && abs($0.startDate.timeIntervalSince(start)) < 1 }) { return found }
        // It was moved since then. That is certain only when there is just one of it.
        return store.event(withIdentifier: id).flatMap { $0.hasRecurrenceRules ? nil : $0 }
    }
    private static func row(_ e: EKEvent) -> [String: Any] {
        var r: [String: Any] = ["id": key(e), "title": e.title ?? "", "start": e.startDate.formatted(.iso8601), "end": e.endDate.formatted(.iso8601), "all_day": e.isAllDay, "calendar": e.calendar?.title ?? ""]
        if let place = e.location, !place.isEmpty { r["place"] = place }
        return r
    }
    /// "Grocery" is their list "Groceries". Without a name it is the one iOS uses for new ones, and a name there is no list for makes one.
    private static func list(named name: String) throws -> (EKCalendar, Bool) {
        let usual = store.defaultCalendarForNewReminders()
        if !name.isEmpty {
            let key = listKey(name)
            if let there = store.calendars(for: .reminder).first(where: { listKey($0.title) == key && $0.allowsContentModifications }) { return (there, false) }
            guard let home = usual?.source ?? store.sources.first(where: { $0.sourceType == .local }) else { throw Problem("There is no place for a new list in Reminders. Make one there first.") }
            let list = EKCalendar(for: .reminder, eventStore: store)
            list.title = key == "grocery" ? "Groceries" : name.prefix(1).uppercased() + name.dropFirst()
            list.source = home
            try store.saveCalendar(list, commit: true)
            return (list, true)
        }
        guard let usual else { throw Problem("There is no list in Reminders yet. Make one there first.") }
        return (usual, false)
    }
    /// The same rule as on the server.
    nonisolated static func listKey(_ s: String) -> String {
        var k = s.lowercased().filter { $0.isLetter || $0.isNumber || $0 == " " }.replacing(/\blist\b/, with: "").trimmingCharacters(in: .whitespaces)
        if k.hasSuffix("ies") { k = String(k.dropLast(3)) + "y" }
        if k.count > 3, k.hasSuffix("s") { k.removeLast() }
        return k
    }
    /// What is still open in Reminders, the soonest first.
    private static func open(on list: String = "") async -> [[String: String]] {
        let key = listKey(list)
        return await withCheckedContinuation { done in
            store.fetchReminders(matching: store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: nil)) { found in
                let meant = (found ?? []).filter { key.isEmpty || listKey($0.calendar?.title ?? "") == key }
                let rows = meant.map { r -> (Date, [String: String]) in
                    let due = r.dueDateComponents.flatMap { Calendar.current.date(from: $0) }
                    var row = ["id": r.calendarItemIdentifier, "title": r.title ?? "", "list": r.calendar?.title ?? ""]
                    if let due { row["due"] = due.formatted(.iso8601) }
                    if due != nil, r.dueDateComponents?.hour == nil { row["all_day"] = "true" }
                    return (due ?? .distantFuture, row)
                }
                done.resume(returning: rows.sorted { $0.0 < $1.0 }.prefix(100).map(\.1))
            }
        }
    }
    private static func people(_ name: String) async throws -> [[String: Any]] {
        guard name.count > 1 else { throw Problem("Say who.") }
        guard UserDefaults.standard.bool(forKey: lookUpKey) else { throw Problem("Looking people up is off. They can turn it on in Wingman: Settings, Voice and names, Look people up.") }
        let book = CNContactStore()
        switch CNContactStore.authorizationStatus(for: .contacts) {
        case .authorized, .limited: break
        case .notDetermined:
            guard UIApplication.shared.applicationState == .active, (try? await book.requestAccess(for: .contacts)) == true else { throw Problem("Wingman has to ask for your contacts once. Open Wingman and ask again.") }
        default: throw Problem("Wingman may not use your contacts. You can change that in the Settings app, under Wingman.")
        }
        let keys = [CNContactGivenNameKey, CNContactFamilyNameKey, CNContactPhoneNumbersKey, CNContactEmailAddressesKey] as [CNKeyDescriptor]
        return try book.unifiedContacts(matching: CNContact.predicateForContacts(matchingName: name), keysToFetch: keys).prefix(8).map { c in
            ["name": c.givenName + (c.familyName.isEmpty ? "" : " " + c.familyName), "phones": c.phoneNumbers.map(\.value.stringValue), "emails": c.emailAddresses.map { $0.value as String }]
        }
    }
}

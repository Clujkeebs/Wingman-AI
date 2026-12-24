// Today on Home: what is next in your calendar and your Reminders, three things at most. Each can be ticked off, handed to an
// agent, or made the one thing you lock in on. It is read on this device and sent nowhere.
import EventKit
import SwiftUI

struct TodayItem: Identifiable, Equatable {
    let id: String, title: String, at: Date?, event: Bool
    func late(_ now: Date) -> Bool { !event && (at.map { $0 < now } ?? false) }

    /// What matters next: an event until it is over, then what is due, the soonest first. Something forgotten for weeks stays in Reminders.
    static func pick(_ all: [TodayItem], now: Date, calendar: Calendar = .current, most: Int = 3) -> [TodayItem] {
        guard let night = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) else { return [] }
        let open = all.filter { i in
            guard let at = i.at else { return false }
            return at < night && at > now.addingTimeInterval(i.event ? -900 : -14 * 86_400)
        }
        return Array(open.sorted { ($0.at ?? night, $0.title) < ($1.at ?? night, $1.title) }.prefix(most))
    }
    /// "10:30", or "Yesterday" for one that is late.
    func when(_ now: Date, calendar: Calendar = .current) -> String {
        guard let at else { return "" }
        if calendar.isDate(at, inSameDayAs: now) { return at.formatted(date: .omitted, time: .shortened) }
        return calendar.isDateInYesterday(at) ? "Yesterday" : at.formatted(.dateTime.month().day())
    }
}

@MainActor
final class TodayFeed: ObservableObject {
    static let shared = TodayFeed()
    @Published var items: [TodayItem] = []
    /// iOS has not asked you yet, and you have not said "not now".
    @Published var canAsk = false
    private static let laterKey = "todayLater"

    func load() async {
        guard !Fixture.on else { return }
        let new = [EKEventStore.authorizationStatus(for: .event), EKEventStore.authorizationStatus(for: .reminder)]
        canAsk = new.allSatisfy { $0 == .notDetermined } && !UserDefaults.standard.bool(forKey: Self.laterKey)
        let now = TodayItem.pick(await DeviceTools.day(), now: Date())
        if now != items { items = now }
    }
    func connect() { canAsk = false; Task { await DeviceTools.askForDay(); await load() } }
    func later() { canAsk = false; UserDefaults.standard.set(true, forKey: Self.laterKey) }

    func finish(_ i: TodayItem) {
        items.removeAll { $0.id == i.id }
        guard !Fixture.on else { return }
        Task {
            do { _ = try await DeviceTools.run("finish_todo", ["id": i.id]) } catch { Brain.shared.notice = error.localizedDescription }
            await load()
        }
    }
    /// An agent takes it from here and reports back. It asks before it spends or sends.
    func hand(_ i: TodayItem) {
        guard !Fixture.on else { return }
        Task {
            do {
                _ = try await SharedConfig.post("/v1/agents", ["name": String(i.title.prefix(32)), "role": "Get this done for the owner, as far as it can be done without them, and tell them the result: " + i.title, "start": true])
                Haptics.tick(); await HomeFeed.shared.load()
            } catch { Brain.shared.notice = "That didn’t start. " + error.localizedDescription }
        }
    }
}

struct TodayRows: View {
    @ObservedObject var today: TodayFeed
    var lock: (TodayItem) -> Void
    private var now: Date { Fixture.now ?? Date() }
    var body: some View {
        if today.canAsk { ask } else if !today.items.isEmpty { Rows(title: "Today", items: today.items) { i in row(i) } }
    }
    private var ask: some View {
        HStack(spacing: 12) {
            Image(systemName: "calendar").foregroundStyle(Palette.accent).frame(width: 24).accessibilityHidden(true)
            Text("See what’s next today, from your calendar and Reminders").font(.subheadline)
            Spacer(minLength: 0)
            Button("Not now") { today.later() }.foregroundStyle(Palette.ink2)
            Button("Show") { today.connect() }.foregroundStyle(Palette.signal)
        }
        .font(.subheadline.weight(.semibold)).buttonStyle(.plain).padding(16).plate()
    }
    private func row(_ i: TodayItem) -> some View {
        HStack(spacing: 12) {
            if i.event { Image(systemName: "calendar").foregroundStyle(Palette.accent).frame(width: 44, height: 44).accessibilityHidden(true) }
            else {
                Button { Haptics.tick(); withAnimation(Spring.snappy) { today.finish(i) } } label: { Image(systemName: "circle").font(.title3).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                    .buttonStyle(.plain).accessibilityLabel("Done: \(i.title)")
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(i.title).font(.body).lineLimit(2)
                Text(i.when(now)).font(.footnote).foregroundStyle(i.late(now) ? Palette.bad : Palette.ink2)
            }
            Spacer(minLength: 0)
            Menu {
                if !i.event { Button("Do it for me", systemImage: "sparkles") { today.hand(i) } }
                Button("Lock in on this", systemImage: "lock") { lock(i) }
            } label: { Image(systemName: "ellipsis").foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                .accessibilityLabel("More for \(i.title)")
        }
        .padding(.leading, -10).frame(minHeight: 56)
    }
}

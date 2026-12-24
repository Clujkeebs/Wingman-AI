// Lock Screen / Dynamic Island Live Activity, updated locally (the app keeps running on background
// audio). Its Stop button fires StopTaskIntent without opening the app. Every update carries a date after
// which iOS marks it stale, so a suspended Wingman never looks as if it were still working.
import ActivityKit
import Foundation
import UIKit

@MainActor
enum LiveStatus {
    private static var activity: Activity<WingmanActivityAttributes>?
    private static var shown = WingmanActivityAttributes.ContentState(state: "idle", text: "", ackMs: nil)
    private static var changedAt = Date()
    private static var chain: Task<Void, Never>?
    private static var pulse: Task<Void, Never>?

    /// `ackMs` is no longer shown: it was not the wait you feel.
    static func update(state: String, text: String, ackMs: Double?) {
        let next = WingmanActivityAttributes.ContentState(state: state, text: String(text.prefix(120)), ackMs: nil, helpers: helpers, ask: ask)
        guard next != shown else { return } // cameToFront() starts a new one
        shown = next
        changedAt = Date()
        push()
    }

    private static var helpers: [WingmanActivityAttributes.Helper] {
        HomeFeed.shared.agents.filter { $0.waiting || $0.working }.sorted { $0.waiting && !$1.waiting }.prefix(3).map { .init(name: $0.name, line: String($0.line.prefix(60)), asks: $0.waiting) }
    }
    /// What holds the job in hand up comes first, then a helper's question. One line and two buttons is all there is room for.
    private static var ask: WingmanActivityAttributes.Ask? {
        let brain = Brain.shared
        guard let c = brain.pressing.first ?? brain.confirms.first else { return nil }
        return .init(id: c.id, text: String(((c.from.isEmpty ? "" : c.from + ": ") + Answer.asked(c.plain)).prefix(140)), yes: Answer.yes(c.plain))
    }

    /// iOS ends an activity after some hours, and you can swipe it away. A new one can only start in front.
    static func cameToFront() { push() }

    private static func alive(_ a: Activity<WingmanActivityAttributes>) -> Bool { a.activityState == .active || a.activityState == .stale }

    private static func push() {
        if let a = activity, !alive(a) { activity = nil }
        if activity == nil {
            // One may be left from before the app was closed. Take it over, and end any extra ones.
            let left = Activity<WingmanActivityAttributes>.activities.filter { alive($0) }
            activity = left.first
            for extra in left.dropFirst() { Task { await extra.end(nil, dismissalPolicy: .immediate) } }
        }
        let content = ActivityContent(state: shown, staleDate: Date().addingTimeInterval(180))
        if let a = activity {
            let before = chain
            chain = Task { await before?.value; await a.update(content) } // in order
        } else if ActivityAuthorizationInfo().areActivitiesEnabled, UIApplication.shared.applicationState == .active {
            activity = try? Activity.request(attributes: WingmanActivityAttributes(startedAt: Date()), content: content)
        }
        if activity != nil { keepFresh() }
    }

    private static func keepFresh() {
        guard pulse == nil else { return }
        pulse = Task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                guard activity != nil else { pulse = nil; return }
                // An old answer should not sit on the Lock Screen all day.
                if shown.state == "done", Date().timeIntervalSince(changedAt) > 240 {
                    shown = WingmanActivityAttributes.ContentState(state: "idle", text: "", ackMs: nil, helpers: helpers, ask: ask)
                }
                push()
            }
        }
    }

    static func end() {
        pulse?.cancel(); pulse = nil
        let a = activity
        activity = nil
        Task { await a?.end(nil, dismissalPolicy: .immediate) }
    }
}

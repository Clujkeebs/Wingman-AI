// Lock Screen / Dynamic Island Live Activity, updated locally (the app keeps running on background
// audio). Its Stop button fires StopWingmanIntent without opening the app.
import ActivityKit
import Foundation

@MainActor
enum LiveStatus {
    private static var activity: Activity<WingmanActivityAttributes>?
    static func update(state: String, text: String, ackMs: Double?) {
        let content = ActivityContent(state: WingmanActivityAttributes.ContentState(state: state, text: String(text.prefix(120)), ackMs: ackMs.map { Int($0) }), staleDate: nil)
        if let a = activity { Task { await a.update(content) }; return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        activity = try? Activity.request(attributes: WingmanActivityAttributes(startedAt: Date()), content: content)
    }
    static func end() { Task { await activity?.end(nil, dismissalPolicy: .immediate); activity = nil } }
}

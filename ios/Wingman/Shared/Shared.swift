// Shared by the app and the widget extension: config in the App Group, the Live Activity model and
// the intents that the Live Activity, Control Center and widgets can fire.
import Foundation
import ActivityKit
import AppIntents

struct WingmanActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var state: String      // listening | working | done | needs-you | idle
        var text: String       // transcript or status line
        var ackMs: Int?
    }
    var startedAt: Date
}

/// Kill switch from the Lock Screen / Dynamic Island / Control Center. Runs without opening the app.
struct StopWingmanIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Stop Wingman"
    static var description = IntentDescription("Stops everything Wingman is doing and pauses Autopilot.")
    func perform() async throws -> some IntentResult {
        _ = try? await SharedConfig.post("/v1/kill")
        return .result()
    }
}

/// Opens Wingman listening. Used by the Control Center control, the widget and the Action button.
struct TalkToWingmanIntent: AppIntent {
    static var title: LocalizedStringResource = "Talk to Wingman"
    static var openAppWhenRun: Bool = true
    func perform() async throws -> some IntentResult {
        SharedConfig.defaults.set(Date().timeIntervalSince1970, forKey: "talkRequestedAt")
        return .result()
    }
}

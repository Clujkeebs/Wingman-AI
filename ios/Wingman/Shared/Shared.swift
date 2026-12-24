// Shared by the app and the widget extension: config in the App Group, the Live Activity model and
// the intents that the Live Activity, Control Center and widgets can fire.
import Foundation
import ActivityKit
import AppIntents
import WidgetKit

struct WingmanActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var state: String      // listening | working | done | needs-you | idle
        var text: String       // transcript or status line
        var ackMs: Int?
    }
    var startedAt: Date
}

/// What only the running app can do. The widget extension compiles this file too and leaves them empty.
@MainActor
enum InApp {
    static var talk: (() -> Void)?
    /// Ends listening and speech on this device.
    static var quiet: (() -> Void)?
    /// Checks the links to the server and replaces dead ones.
    static var revive: (() -> Void)?
    static var stopFailed: ((String) -> Void)?
}

/// A failure Siri and Shortcuts can say in plain words.
struct IntentProblem: Error, CustomLocalizedStringResourceConvertible {
    let text: String
    var localizedStringResource: LocalizedStringResource { "\(text)" }
}

enum StopRequest {
    /// "cancel" ends one task. The word "stop" would end everything and pause Autopilot.
    /// Throws when the server could not be told, so nobody is told it stopped when it did not.
    static func send(everything: Bool) async throws {
        await MainActor.run {
            InApp.quiet?()
            InApp.revive?()
        }
        do {
            let answer = everything ? try await SharedConfig.post("/v1/kill", timeout: 12)
                : try await SharedConfig.post("/v1/say?json=1", ["text": "cancel", "originDevice": SharedConfig.deviceName], timeout: 12)
            if answer["ok"] as? Bool == false { throw SharedConfig.APIError.said(answer["say"] as? String ?? "Nothing was stopped.") }
        } catch {
            let why = "Stop may not have reached Wingman. " + error.localizedDescription
            SharedConfig.lastStatus = why
            SharedConfig.lastState = "needs-you"
            WidgetCenter.shared.reloadTimelines(ofKind: "WingmanHome")
            await MainActor.run { InApp.stopFailed?(why) }
            throw IntentProblem(text: why)
        }
    }
}

/// The full stop, for Siri and Shortcuts. Runs without opening the app.
struct StopWingmanIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Stop Wingman"
    static var description = IntentDescription("Stops everything Wingman is doing and pauses Autopilot.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await StopRequest.send(everything: true)
        return .result(dialog: "Stopped everything.")
    }
}

/// The ordinary stop on the Lock Screen and the widget: only the job in hand. Autopilot is left alone.
struct StopTaskIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Stop This Task"
    static var description = IntentDescription("Stops what Wingman is doing now. Autopilot keeps running.")
    func perform() async throws -> some IntentResult {
        try await StopRequest.send(everything: false)
        return .result()
    }
}

/// Opens Wingman listening. Used by the Control Center control, the widget and the Action button.
struct TalkToWingmanIntent: AppIntent {
    static var title: LocalizedStringResource = "Talk to Wingman"
    static var openAppWhenRun: Bool = true
    func perform() async throws -> some IntentResult {
        // Saved first: on a cold launch the app reads it once it is ready to listen.
        SharedConfig.defaults.set(Date().timeIntervalSince1970, forKey: "talkRequestedAt")
        await MainActor.run { InApp.talk?() }
        return .result()
    }
}

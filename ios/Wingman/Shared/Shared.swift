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
        /// Who is at work or waits for you, three at most.
        var helpers: [Helper]?
        /// A question that can be answered right there: its number, its words, and what yes says.
        var ask: Ask?
    }
    struct Helper: Codable, Hashable { var name: String, line: String, asks: Bool }
    struct Ask: Codable, Hashable { var id: String, text: String, yes: String }
    var startedAt: Date
}

/// What only the running app can do. The widget extension compiles this file too and leaves them empty.
@MainActor
enum InApp {
    static var talk: (() -> Void)?
    /// Ends listening and speech on this device.
    static var quiet: (() -> Void)?
    /// Ends what this device itself is thinking about.
    static var halt: (() -> Void)?
    /// Checks the links to the server and replaces dead ones.
    static var revive: (() -> Void)?
    static var stopFailed: ((String) -> Void)?
    /// A question was answered outside the app.
    static var answered: ((String) -> Void)?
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
        if SharedConfig.alone { await MainActor.run { InApp.halt?() }; return } // everything there is runs right here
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

/// Yes or no to the question on the Lock Screen. iOS asks for Face ID, Touch ID or the passcode first when the device is locked.
struct AnswerIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Answer Wingman"
    static var isDiscoverable = false
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
    @Parameter(title: "Question") var question: String
    @Parameter(title: "Yes") var yes: Bool
    init() {}
    init(question: String, yes: Bool) { self.question = question; self.yes = yes }
    func perform() async throws -> some IntentResult {
        do {
            let r = try await SharedConfig.post("/v1/confirm", ["id": question, "ok": yes], timeout: 12)
            await MainActor.run { InApp.answered?(question) }
            if r["ok"] as? Bool != true { throw IntentProblem(text: "That question was answered already.") }
        } catch let e as IntentProblem { throw e } catch { throw IntentProblem(text: "Your answer didn’t reach Wingman. " + error.localizedDescription) }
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

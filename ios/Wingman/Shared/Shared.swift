// Shared by the app and the widget extension: config in the App Group, the Live Activity model and
// the intents that the Live Activity, Control Center and widgets can fire.
import Foundation
import ActivityKit
import AppIntents

enum SharedConfig {
    static var group: String { (Bundle.main.object(forInfoDictionaryKey: "WingmanAppGroup") as? String) ?? "group.wingman" }
    static var defaults: UserDefaults { UserDefaults(suiteName: group) ?? .standard }
    static var brainURL: String {
        get { defaults.string(forKey: "brainURL") ?? "" }
        set { defaults.set(newValue.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/")), forKey: "brainURL") }
    }
    /// The owner token. Kept in the shared keychain-less App Group container so the widget's Stop works;
    /// it only grants access to your own brain.
    static var token: String {
        get { defaults.string(forKey: "token") ?? "" }
        set { defaults.set(newValue.trimmingCharacters(in: .whitespacesAndNewlines), forKey: "token") }
    }
    static var lastStatus: String {
        get { defaults.string(forKey: "lastStatus") ?? "Idle" }
        set { defaults.set(newValue, forKey: "lastStatus") }
    }
    static var configured: Bool { !brainURL.isEmpty && !token.isEmpty }

    static func post(_ path: String, _ body: [String: Any] = [:]) async throws -> [String: Any] {
        guard let url = URL(string: brainURL + path) else { throw URLError(.badURL) }
        var req = URLRequest(url: url, timeoutInterval: 120)
        req.httpMethod = "POST"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, _) = try await URLSession.shared.data(for: req)
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }
}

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

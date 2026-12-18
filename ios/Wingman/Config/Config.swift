// App Group config shared by the app, the widgets and the Flow keyboard. Foundation + UIKit only, so
// every extension can compile it.
import Foundation
import UIKit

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
    /// This device's name on the brain: "ipad" or "iphone". Commands say "on my phone" to pick one.
    static var deviceName: String { UIDevice.current.userInterfaceIdiom == .phone ? "iphone" : "ipad" }
    /// Flow mode: what you say is dictation (cleaned and typed where the cursor is), not a command.
    static var flowMode: Bool {
        get { defaults.bool(forKey: "flowMode") }
        set { defaults.set(newValue, forKey: "flowMode") }
    }
    static var wsBase: String { brainURL.replacingOccurrences(of: "https://", with: "wss://").replacingOccurrences(of: "http://", with: "ws://") }

    static func get(_ path: String) async throws -> Any {
        guard let url = URL(string: brainURL + path) else { throw URLError(.badURL) }
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, _) = try await URLSession.shared.data(for: req)
        return try JSONSerialization.jsonObject(with: data)
    }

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


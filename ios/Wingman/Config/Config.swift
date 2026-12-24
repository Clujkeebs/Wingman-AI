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

    enum APIError: LocalizedError {
        case rejected, invalid, server(Int), said(String)
        var errorDescription: String? {
            switch self {
            case .rejected: return "The owner key was rejected. Check Setup."
            case .invalid: return "That server didn't return a Wingman response."
            case .said(let text): return text
            case .server(let status): return "Wingman returned HTTP \(status). Check the connection before retrying."
            }
        }
    }

    static func checked(_ data: Data, _ response: URLResponse) throws -> Any {
        guard let http = response as? HTTPURLResponse else { throw APIError.invalid }
        if http.statusCode == 401 { throw APIError.rejected }
        guard (200..<300).contains(http.statusCode) else {
            if let text = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String, !text.isEmpty, text.count < 240 { throw APIError.said(text) }
            throw APIError.server(http.statusCode)
        }
        return try JSONSerialization.jsonObject(with: data)
    }

    // Verify changes before replacing the working app, widget and keyboard connection.
    static func verify(_ address: String, key: String) async throws -> String {
        let base = address.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: base + "/v1/status"), url.host != nil, url.user == nil,
              url.password == nil, url.query == nil, url.fragment == nil,
              url.scheme == "https" || (url.scheme == "http" && ["localhost", "127.0.0.1"].contains(url.host ?? "")) else { throw URLError(.badURL) }
        var req = URLRequest(url: url, timeoutInterval: 15)
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: req)
        guard let obj = try checked(data, response) as? [String: Any], obj["status"] is String else { throw APIError.invalid }
        return base
    }

    static func get(_ path: String) async throws -> Any {
        guard let url = URL(string: brainURL + path) else { throw URLError(.badURL) }
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: req)
        return try checked(data, response)
    }

    static func post(_ path: String, _ body: [String: Any] = [:]) async throws -> [String: Any] {
        guard let url = URL(string: brainURL + path) else { throw URLError(.badURL) }
        var req = URLRequest(url: url, timeoutInterval: 330)
        req.httpMethod = "POST"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: req)
        guard let obj = try checked(data, response) as? [String: Any] else { throw APIError.invalid }
        return obj
    }
}


extension SharedConfig {
    static var useChatGPT: Bool {
        get { defaults.bool(forKey: "useChatGPT") }
        set { defaults.set(newValue, forKey: "useChatGPT") }
    }
}

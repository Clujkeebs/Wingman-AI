// App Group config shared by the app, the widgets, the screen sharing part and the Flow keyboard. Foundation + UIKit only, so
// every extension can compile it.
import Foundation
import UIKit

/// Finds the App Group this install really has. SideStore renames it when it signs (it adds the team ID)
/// and writes the real names to ALTAppGroups in each Info.plist. Builds before this one had no group at
/// all, so the saved connection sat in a private file inside the app; it is copied over, never deleted.
enum GroupStore {
    static let configured = (Bundle.main.object(forInfoDictionaryKey: "WingmanAppGroup") as? String) ?? "group.wingman"
    static let isApp = Bundle.main.bundleURL.pathExtension == "app"

    /// The real group, or nil when this install was given none.
    static let resolved: String? = resolve(listed: Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? [], configured: configured) {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) != nil
    }

    static let store: UserDefaults = {
        let store = UserDefaults(suiteName: resolved ?? configured) ?? .standard
        guard isApp else { return store }
        let own = UserDefaults.standard
        let mine = own.persistentDomain(forName: Bundle.main.bundleIdentifier ?? "") ?? [:]
        // What earlier builds read: the same private file, asked for by name.
        let earlier = UserDefaults(suiteName: configured)
        var named: [String: Any] = [:]
        for key in pair { if let value = earlier?.string(forKey: key) { named[key] = value } }
        recover(into: store, from: [mine, privateFile(configured), named])
        // A copy in the app itself, in case a later signing takes the group away again.
        for key in pair { if let value = store.string(forKey: key), own.string(forKey: key) != value { own.set(value, forKey: key) } }
        return store
    }()

    static let pair = ["brainURL", "token"]

    static func resolve(listed: [String], configured: String, reachable: (String) -> Bool) -> String? {
        let ours = listed.filter { $0 == configured || $0.hasPrefix(configured + ".") }.sorted()
        return (ours + [configured]).first(where: reachable)
    }

    static func privateFile(_ name: String, home: String = NSHomeDirectory()) -> [String: Any] {
        guard let data = FileManager.default.contents(atPath: home + "/Library/Preferences/" + name + ".plist"),
              let found = try? PropertyListSerialization.propertyList(from: data, options: [], format: nil) as? [String: Any] else { return [:] }
        return found
    }

    /// Fills a store that has no complete connection. The address and key always come from the same
    /// place, so a key is never sent to a server it does not belong to. Returns whether it is connected.
    @discardableResult
    static func recover(into store: UserDefaults, from sources: [[String: Any]]) -> Bool {
        func complete(_ value: (String) -> Any?) -> Bool { pair.allSatisfy { !((value($0) as? String) ?? "").isEmpty } }
        if complete({ store.object(forKey: $0) }) { return true }
        // Both were saved and one is empty: you disconnected on purpose. Never bring that back.
        if pair.allSatisfy({ store.object(forKey: $0) != nil }) { return false }
        let saved = sources.first { source in complete({ source[$0] }) }
        if let saved { for key in pair { store.set(saved[key], forKey: key) } }
        for source in sources {
            for (key, value) in source where !pair.contains(key) && store.object(forKey: key) == nil { store.set(value, forKey: key) }
        }
        return saved != nil
    }
}

enum SharedConfig {
    static var group: String { GroupStore.resolved ?? GroupStore.configured }
    static var defaults: UserDefaults { GroupStore.store }
    /// False when this install has no shared group: the widget and keyboard then can't see the connection.
    static var sharesGroup: Bool { GroupStore.resolved != nil }
    private static func save(_ value: String, _ key: String) {
        defaults.set(value, forKey: key)
        if GroupStore.isApp { UserDefaults.standard.set(value, forKey: key) }
    }
    static var brainURL: String {
        get { defaults.string(forKey: "brainURL") ?? "" }
        set { save(newValue.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/")), "brainURL") }
    }
    /// The owner token. Kept in the shared App Group container, not the keychain, so the widget's Stop works;
    /// it only grants access to your own brain.
    static var token: String {
        get { defaults.string(forKey: "token") ?? "" }
        set { save(newValue.trimmingCharacters(in: .whitespacesAndNewlines), "token") }
    }
    static var lastStatus: String {
        get { defaults.string(forKey: "lastStatus") ?? "Idle" }
        set { defaults.set(newValue, forKey: "lastStatus") }
    }
    /// idle | listening | working | needs-you | done, next to lastStatus so the widget shows the real state.
    static var lastState: String {
        get { defaults.string(forKey: "lastState") ?? "idle" }
        set { defaults.set(newValue, forKey: "lastState"); defaults.set(Date().timeIntervalSince1970, forKey: "lastStateAt") }
    }
    static var lastStateAt: Date { Date(timeIntervalSince1970: defaults.double(forKey: "lastStateAt")) }
    static var configured: Bool { !brainURL.isEmpty && !token.isEmpty }
    /// Wingman on this device alone: you chose that on the first page. A server ends it, so the two are never true together.
    static var alone: Bool {
        get { defaults.bool(forKey: "alone") && !configured }
        set {
            defaults.set(newValue, forKey: "alone")
            if GroupStore.isApp { UserDefaults.standard.set(newValue, forKey: "alone") } // like the connection, in case a later signing takes the group away
        }
    }
    /// The first page is behind you, with a server or without one.
    static var begun: Bool { configured || alone }
    /// This device's name on the brain: "ipad" or "iphone". Commands say "on my phone" to pick one.
    static var deviceName: String { UIDevice.current.userInterfaceIdiom == .phone ? "iphone" : "ipad" }
    /// Flow mode: what you say is dictation (cleaned and typed where the cursor is), not a command.
    static var flowMode: Bool {
        get { defaults.bool(forKey: "flowMode") }
        set { defaults.set(newValue, forKey: "flowMode") }
    }
    static var wsBase: String { brainURL.replacingOccurrences(of: "https://", with: "wss://").replacingOccurrences(of: "http://", with: "ws://") }

    enum APIError: LocalizedError {
        case rejected, invalid, server(Int), said(String), serverless
        var errorDescription: String? {
            switch self {
            case .serverless: return "That needs a Wingman server. You can connect one in Settings."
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

    /// Every request to the server starts here. Without a server nothing is sent anywhere.
    private static func address(_ path: String) throws -> URL {
        guard configured else { throw APIError.serverless }
        guard let url = URL(string: brainURL + path) else { throw URLError(.badURL) }
        return url
    }

    static func get(_ path: String, timeout: TimeInterval = 20) async throws -> Any {
        let url = try address(path)
        var req = URLRequest(url: url, timeoutInterval: timeout)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: req)
        return try checked(data, response)
    }

    // Capture the destination and authorization before the caller's actor yields.
    // Reconciliation and preference search can also return arrays.
    @MainActor static func readChatValue(_ path: String) async throws -> Any {
        var req = URLRequest(url: try address(path), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: req)
        return try checked(data, response)
    }

    @MainActor static func readFromChat(_ path: String) async throws -> [String: Any] {
        guard let result = try await readChatValue(path) as? [String: Any] else { throw APIError.invalid }
        return result
    }

    /// A picture or a file, as it is.
    static func bytes(_ path: String, timeout: TimeInterval = 60) async throws -> Data {
        let url = try address(path)
        var req = URLRequest(url: url, timeoutInterval: timeout)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: req)
        if (response as? HTTPURLResponse)?.statusCode != 200 { _ = try checked(data, response); throw APIError.invalid }
        return data
    }

    /// A file of yours on its way in. Its name goes in a header, encoded, so any language works.
    static func upload(_ path: String, _ data: Data, name: String) async throws -> [String: Any] {
        try await uploadRequest(uploadHeader(path), data, name: name)
    }
    @MainActor static func uploadFromChat(_ path: String, _ data: Data, name: String) async throws -> [String: Any] {
        let request = try uploadHeader(path)
        return try await uploadRequest(request, data, name: name)
    }
    private static func uploadHeader(_ path: String) throws -> URLRequest {
        let url = try address(path)
        var req = URLRequest(url: url, timeoutInterval: 180)
        req.httpMethod = "POST"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        return req
    }
    private static func uploadRequest(_ request: URLRequest, _ data: Data, name: String) async throws -> [String: Any] {
        var req = request
        req.setValue(name.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "file", forHTTPHeaderField: "x-name")
        let (answer, response) = try await URLSession.shared.upload(for: req, from: data)
        guard let obj = try checked(answer, response) as? [String: Any] else { throw APIError.invalid }
        return obj
    }

    static func delete(_ path: String) async throws { _ = try await drop(path) }
    /// The same, with what the server says about it.
    static func drop(_ path: String) async throws -> [String: Any] {
        let url = try address(path)
        var req = URLRequest(url: url, timeoutInterval: 30)
        req.httpMethod = "DELETE"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: req)
        return try checked(data, response) as? [String: Any] ?? [:]
    }

    static func post(_ path: String, _ body: [String: Any] = [:], timeout: TimeInterval = 330) async throws -> [String: Any] { try await send("POST", path, body, timeout) }
    /// Changes only what is in it.
    static func patch(_ path: String, _ body: [String: Any]) async throws -> [String: Any] { try await send("PATCH", path, body, 60) }
    /// Bind the URL and owner in the same actor turn as the caller's scope check.
    @MainActor static func postFromChat(_ path: String, _ body: [String: Any], timeout: TimeInterval = 330) async throws -> [String: Any] {
        let request = try jsonRequest("POST", path, timeout)
        return try await send(request, body)
    }

    private static func send(_ method: String, _ path: String, _ body: [String: Any], _ timeout: TimeInterval) async throws -> [String: Any] {
        try await send(jsonRequest(method, path, timeout), body)
    }

    private static func jsonRequest(_ method: String, _ path: String, _ timeout: TimeInterval) throws -> URLRequest {
        let url = try address(path)
        var req = URLRequest(url: url, timeoutInterval: timeout)
        req.httpMethod = method
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return req
    }
    private static func send(_ request: URLRequest, _ body: [String: Any]) async throws -> [String: Any] {
        var req = request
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

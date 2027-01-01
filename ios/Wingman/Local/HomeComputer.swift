// A model on your own Mac or PC, over your home network. Ollama, LM Studio and llama.cpp's server all speak the same
// language, so one address is enough. What you ask goes to that computer and nowhere else.
import Foundation
import Combine

@MainActor
final class HomeComputer: ObservableObject {
    static let shared = HomeComputer()

    // A Find must be fresh. A model endpoint is never an authenticated browser
    // session and cannot redirect a prompt or share cookies with another app API.
    nonisolated private static let transport: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.urlCredentialStorage = nil
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        return URLSession(configuration: config, delegate: StayPut(), delegateQueue: nil)
    }()

    // A pasted address may contain credentials. Don't save a field as it's
    // typed. Persist only a validated address after a successful catalogue read.
    @Published var address: String {
        didSet {
            if address != oldValue {
                contextID = UUID()
                if address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    SharedConfig.defaults.removeObject(forKey: "homeComputer")
                }
                forget()
            }
        }
    }
    @Published private(set) var models: [String] = []
    /// Labels and model names are not endpoint identities. Never persist this token.
    private(set) var contextID = UUID()
    @Published var model: String {
        didSet {
            if model != oldValue { contextID = UUID(); SharedConfig.defaults.set(model, forKey: "homeModel") }
        }
    }
    @Published private(set) var problem = ""
    @Published private(set) var checking = false
    /// Where it answered last time.
    private var base: URL? {
        didSet {
            if base != oldValue { contextID = UUID() }
            SharedConfig.defaults.set(base?.absoluteString, forKey: "homeBase")
        }
    }

    private var discovered = false
    var ready: Bool { base != nil && !model.isEmpty && (!discovered || models.contains(model)) }
    func select(_ name: String) {
        guard !checking, base != nil, models.contains(name) else { return }
        model = name
        problem = ""
        LocalAnswer.chooseComputer()
    }

    init() {
        let store = SharedConfig.defaults
        address = store.string(forKey: "homeComputer") ?? ""
        model = store.string(forKey: "homeModel") ?? ""
        if let saved = store.string(forKey: "homeBase").flatMap(URL.init(string:)),
           (try? Self.places(address))?.contains(saved) == true { base = saved }
        else { base = nil }
    }

    private func forget() { base = nil; models = []; model = ""; problem = ""; discovered = false }

    /// Find checks model names only. Keep the selected endpoint pinned. If the
    /// user has not chosen one, a valid but empty default port need not hide
    /// another supported server on the same computer.
    func check() async {
        let asked = address, epoch = contextID
        guard !Fixture.on, !checking, !asked.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        checking = true
        defer { checking = false }
        @MainActor func current() -> Bool {
            !Task.isCancelled && epoch == contextID && address == asked
        }
        do {
            var places = try Self.places(asked)
            if let base, !model.isEmpty, places.contains(base) { places = [base] }
            var empty: URL?, last: Error?
            for place in places {
                guard current() else { return }
                do {
                    let found = try await Self.list(place)
                    guard current() else { return }
                    if found.isEmpty { empty = empty ?? place; continue }
                    accept(place, found)
                    return
                } catch { last = error }
            }
            guard current() else { return }
            if let empty { accept(empty, []); return }
            throw last ?? Problem.address
        } catch {
            guard current() else { return }
            // Retain the saved selection, but never present an old list as a
            // successful refresh. Checking again can revive the same choice.
            models = []; discovered = true
            problem = Self.why(error).localizedDescription
        }
    }

    private func accept(_ place: URL, _ names: [String]) {
        if base != place { model = "" }
        base = place; models = names; discovered = true
        SharedConfig.defaults.set(address, forKey: "homeComputer")
        if names.isEmpty { problem = "Connected, but no chat models were listed. Install a model on that computer." }
        else if !model.isEmpty && !names.contains(model) { problem = Problem.missing.localizedDescription }
        else { problem = "" }
    }

    nonisolated static func require(_ model: String, in available: [String]) throws {
        guard !model.isEmpty, available.contains(model) else { throw Problem.missing }
    }

    /// `onText` gets each new piece of the answer, in order. The whole answer is returned.
    func answer(_ turns: [LocalTurn], onText: @escaping @MainActor (String) -> Void) async throws -> String {
        guard let base, !model.isEmpty else { throw Problem.unset }
        let selection = LocalAnswer.selection, book = DraftBook.shared
        guard selection.source == .computer else { throw CancellationError() }
        @MainActor func checkRoute() throws {
            guard !Task.isCancelled, selection == LocalAnswer.selection, base == self.base,
                  book === DraftBook.shared else { throw CancellationError() }
        }
        try checkRoute()
        let offered: [String]
        do { offered = try await HomeComputer.list(base) }
        catch { try checkRoute(); throw HomeComputer.why(error) }
        try checkRoute()
        models = offered; discovered = true
        try HomeComputer.require(selection.computerModel, in: offered)
        // Send only the portable chat fields once. A 400 is not evidence that
        // the server rejected a particular optional field before inference.
        let body = Self.chat(model, turns)
        var stream = AnswerStream()
        do {
            let (bytes, status) = try await HomeComputer.ask(base, body)
            try checkRoute()
            if let failure = Self.failure(status) { throw failure }
            if status != 200 {
                var error: [UInt8] = []
                for try await byte in bytes {
                    if error.count >= 1 << 20 { break }
                    error.append(byte)
                }
                throw Problem.said(HomeComputer.trouble(String(decoding: error, as: UTF8.self)) ?? "HTTP \(status)")
            }
            for try await byte in bytes {
                if byte == 10 { try checkRoute() }
                if let piece = try stream.push(byte) { onText(piece) }
                if stream.finished { break }
            }
            try checkRoute()
            let answer = try stream.finish(onText)
            try checkRoute()
            return answer
        } catch {
            try checkRoute()
            if error is CancellationError || error is LocalProblem || error is Problem { throw error }
            if stream.hasText { throw Problem.interrupted }
            throw HomeComputer.why(error)
        }
    }

    /// One OpenAI-compatible chat choice. A transport EOF alone never proves completion.
    struct AnswerStream {
        private var line: [UInt8] = []
        private var reply = Reply()
        private(set) var finished = false
        var hasText: Bool { !reply.text.isEmpty }

        mutating func push(_ byte: UInt8) throws -> String? {
            guard !finished else { return nil }
            if byte == 10 { return try consume() }
            guard line.count < 1 << 20 else { throw Problem.interrupted }
            line.append(byte)
            return nil
        }

        private mutating func consume() throws -> String? {
            defer { line.removeAll(keepingCapacity: true) }
            guard let raw = String(bytes: line, encoding: .utf8) else { throw Problem.interrupted }
            let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if text.isEmpty || [":", "event:", "id:", "retry:"].contains(where: { text.hasPrefix($0) }) { return nil }
            if let why = HomeComputer.trouble(text) { throw Problem.said(why) }
            guard text.hasPrefix("data:") else { throw Problem.interrupted }
            let data = text.dropFirst(5)
            if data.trimmingCharacters(in: .whitespaces) == "[DONE]" { finished = true; return nil }
            guard let row = HomeComputer.json(data), row["error"] == nil,
                  let choices = row["choices"] as? [[String: Any]] else { throw Problem.interrupted }
            if choices.isEmpty { return nil } // usage
            guard choices.count == 1, let choice = choices.first,
                  choice["index"] == nil || (choice["index"] as? Int) == 0 else { throw Problem.interrupted }
            if let reason = choice["finish_reason"], !(reason is NSNull) {
                if reason as? String == "length" { throw Problem.limit }
                guard reason as? String == "stop" else { throw Problem.interrupted }
                finished = true
            }
            if finished && choice["delta"] == nil { return nil }
            guard let delta = choice["delta"] as? [String: Any] else { throw Problem.interrupted }
            for key in ["tool_calls", "function_call"] {
                if let value = delta[key], !(value is NSNull) { throw Problem.interrupted }
            }
            guard let content = delta["content"], !(content is NSNull) else { return nil }
            guard let piece = content as? String else { throw Problem.interrupted }
            let visible = reply.add(Array(piece.utf8))
            return visible.isEmpty ? nil : visible
        }

        mutating func finish(_ emit: (String) -> Void) throws -> String {
            if !line.isEmpty, let tail = try consume() { emit(tail) }
            guard finished else { throw Problem.interrupted }
            let rest = reply.end()
            if !rest.isEmpty { emit(rest) }
            let text = reply.text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { throw LocalProblem.silent }
            return text
        }
    }

    nonisolated private static func ask(_ base: URL, _ body: [String: Any]) async throws -> (URLSession.AsyncBytes, Int) {
        // The first answer can take minutes while the computer loads a large model.
        var r = URLRequest(url: base.appendingPathComponent("v1/chat/completions"), timeoutInterval: 300)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (bytes, response) = try await transport.bytes(for: r, delegate: StayPut())
        guard response.url == r.url else { throw Problem.redirect }
        return (bytes, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }

    nonisolated static func chat(_ model: String, _ turns: [LocalTurn]) -> [String: Any] {
        let roles: [LocalTurn.Who: String] = [.system: "system", .owner: "user", .wingman: "assistant"]
        return ["model": model, "stream": true, "messages": turns.map { ["role": roles[$0.who]!, "content": $0.text] }]
    }

    nonisolated static func failure(_ status: Int) -> Problem? {
        switch status {
        case 300...399: return .redirect
        case 401, 403: return .access
        case 429, 503: return .busy
        default: return nil
        }
    }

    enum Problem: LocalizedError, Equatable {
        case address, listen, access, redirect, busy, catalogLarge, endpoint, open, unset, silent, blocked, interrupted, limit, missing, said(String)
        var errorDescription: String? {
            switch self {
            case .address: return "Use a host and optional port, like mac.local:1234. Leave out passwords and query strings."
            case .listen: return "That’s a listening address. Enter the computer’s Wi-Fi address instead, such as 192.168.1.20."
            case .access: return "This server requires sign-in or a key. This connection doesn’t send credentials. Don’t put a key in the address."
            case .redirect: return "The server redirected the request. Enter the model server’s direct address and check it again."
            case .busy: return "The model server is busy or unavailable. Wait a moment before trying again."
            case .catalogLarge: return "The model list is too large. Check that this address serves the model API."
            case .endpoint: return "Reached the server, but it didn’t list models at /v1/models. Check the port and the model server’s API settings."
            case .open: return "An address outside your home needs https."
            case .unset: return "Add your computer in Models & sign-in → Get more models."
            case .missing: return "Your computer no longer lists the selected model. Choose another in Models & sign-in. No prompt sent."
            case .silent: return "No answer from your computer. Is it on, on the same Wi-Fi, and open to your network?"
            case .blocked: return "This device can’t reach your network. Check the Wi-Fi, and allow Local Network for Wingman in the Settings app."
            case .limit: return "Your computer reached its answer limit. Ask for a shorter reply."
            case .interrupted: return "Your computer didn’t confirm a complete reply. Check the connection and try again."
            case .said(let why): return "Your computer says: \(why)"
            }
        }
    }

    /// iOS says "offline" when it may not use the local network.
    nonisolated private static func why(_ error: Error) -> Problem {
        error as? Problem ?? ((error as? URLError)?.code == .notConnectedToInternet ? .blocked : .silent)
    }

    // MARK: The address

    /// The usual ports of Ollama, LM Studio and llama.cpp's server.
    nonisolated static let ports = [11434, 1234, 8080]

    /// Where to look for what was typed. Plain http only at home: anything else has to be https.
    nonisolated static func places(_ typed: String) throws -> [URL] {
        let typed = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        let named = typed.contains("://")
        // An IPv6 address needs its brackets.
        let bare = !named && typed.filter { $0 == ":" }.count > 1 && !typed.hasPrefix("[") ? "[\(typed)]" : typed
        guard var c = URLComponents(string: named ? bare : "http://" + bare), let host = c.host?.lowercased(), !host.isEmpty, !host.contains(" "),
              c.user == nil, c.password == nil, c.query == nil, c.fragment == nil, ["http", "https"].contains(c.scheme?.lowercased() ?? "") else { throw Problem.address }
        c.scheme = c.scheme?.lowercased()
        // "mac" is short for mac.local.
        if !host.contains("."), !host.contains(":"), host != "localhost" { c.host = host + ".local" } else { c.host = host }
        if let port = c.port, !(1...65535).contains(port) { throw Problem.address }
        if ["0.0.0.0", "::", "[::]"].contains(host) { throw Problem.listen }
        // Drop only a complete, known endpoint suffix. Keep any proxy prefix
        // and its encoding. No chat or other endpoint is called during Find.
        var path = c.percentEncodedPath
        while path.hasSuffix("/") { path.removeLast() }
        let suffixes = ["/v1/chat/completions", "/v1/models", "/v1", "/api/tags", "/api/chat"]
        if let suffix = suffixes.first(where: { path.hasSuffix($0) }) { path.removeLast(suffix.count) }
        c.percentEncodedPath = path
        guard let target = c.host else { throw Problem.address }
        if !isHome(target) {
            guard !named || c.scheme == "https" else { throw Problem.open }
            c.scheme = "https"
        }
        guard c.scheme == "http", c.port == nil else { return try [c.url.orThrow(Problem.address)] }
        return try ports.map { c.port = $0; return try c.url.orThrow(Problem.address) }
    }

    /// Private addresses, .local names, this device, and Tailscale's own range.
    nonisolated static func isHome(_ host: String) -> Bool {
        let host = host.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        if host == "localhost" || host.hasSuffix(".local") { return true }
        if host.contains(":") { // fc00::/7 private, fe80::/10 on the same cable or Wi-Fi
            guard host != "::1" else { return true }
            guard let first = host.split(separator: ":", omittingEmptySubsequences: false).first.flatMap({ UInt16($0, radix: 16) }) else { return false }
            return first & 0xFE00 == 0xFC00 || first & 0xFFC0 == 0xFE80
        }
        // Written the usual way only: "010" means 8 to the network.
        let p = host.split(separator: ".", omittingEmptySubsequences: false).map { s in UInt8(s).flatMap { String($0) == s ? $0 : nil } }
        guard p.count == 4, let a = p[0], let b = p[1], p[2] != nil, p[3] != nil else { return false }
        return a == 10 || a == 127 || (a == 172 && (16...31).contains(b)) || (a == 192 && b == 168) || (a == 169 && b == 254) || (a == 100 && (64...127).contains(b))
    }

    // MARK: What it says

    nonisolated private static func list(_ base: URL) async throws -> [String] {
        let request = URLRequest(url: base.appendingPathComponent("v1/models"), timeoutInterval: 4)
        let (bytes, response) = try await transport.bytes(for: request, delegate: StayPut())
        guard response.url == request.url else { throw Problem.redirect }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if let issue = failure(status) { throw issue }
        guard status == 200 else { throw (status == 404 || status == 405) ? Problem.endpoint : Problem.silent }
        guard response.expectedContentLength <= catalogLimit else { throw Problem.catalogLarge }
        var data = Data()
        for try await byte in bytes {
            guard data.count < catalogLimit else { throw Problem.catalogLarge }
            if data.count % 4096 == 0 { try Task.checkCancellation() }
            data.append(byte)
        }
        return try names(data)
    }

    nonisolated private static let catalogLimit = 1 << 20
    nonisolated static func names(_ data: Data) throws -> [String] {
        guard data.count <= catalogLimit else { throw Problem.catalogLarge }
        guard let response = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let all = response["data"] as? [[String: Any]] else { throw Problem.silent }
        // Those that only sort texts can't talk.
        let names = all.compactMap { $0["id"] as? String }.filter {
            !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !$0.lowercased().contains("embed")
        }
        return Set(names).sorted()
    }

    nonisolated static func trouble(_ line: String) -> String? {
        guard let why = json(line.hasPrefix("data:") ? line.dropFirst(5) : line[...])?["error"] else { return nil }
        let text = why as? String ?? (why as? [String: Any])?["message"] as? String ?? ""
        return text.isEmpty ? nil : String(text.prefix(200))
    }

    nonisolated private static func json(_ s: Substring) -> [String: Any]? { try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any] }
}

/// What you ask goes to the address you typed, not to one it sends us on to.
private final class StayPut: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

private extension Optional {
    func orThrow(_ error: Error) throws -> Wrapped { if let self { return self }; throw error }
}

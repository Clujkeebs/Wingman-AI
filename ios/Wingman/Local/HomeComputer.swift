// A model on your own Mac or PC, over your home network. Ollama, LM Studio and llama.cpp's server all speak the same
// language, so one address is enough. What you ask goes to that computer and nowhere else.
import Foundation
import Combine

@MainActor
final class HomeComputer: ObservableObject {
    static let shared = HomeComputer()

    @Published var address: String { didSet { if address != oldValue { SharedConfig.defaults.set(address, forKey: "homeComputer"); forget() } } }
    @Published private(set) var models: [String] = []
    @Published var model: String { didSet { if model != oldValue { SharedConfig.defaults.set(model, forKey: "homeModel") } } }
    @Published private(set) var problem = ""
    @Published private(set) var checking = false
    /// Where it answered last time.
    private var base: URL? { didSet { SharedConfig.defaults.set(base?.absoluteString, forKey: "homeBase") } }

    var ready: Bool { base != nil && !model.isEmpty }

    init() {
        let store = SharedConfig.defaults
        address = store.string(forKey: "homeComputer") ?? ""
        model = store.string(forKey: "homeModel") ?? ""
        base = store.string(forKey: "homeBase").flatMap(URL.init(string:))
    }

    private func forget() { base = nil; models = []; problem = "" }

    /// Looks for a model server at the address and lists what it has.
    func check() async {
        let asked = address
        guard !Fixture.on, !checking, !asked.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        checking = true
        defer { checking = false }
        do {
            var last: Error?
            for place in try HomeComputer.places(asked) {
                do {
                    let found = try await HomeComputer.list(place)
                    guard asked == address else { return } // changed while it looked
                    base = place; models = found
                    problem = found.isEmpty ? "It answered, but has no models yet. Download one there first." : ""
                    if !found.contains(model) { model = found.first ?? "" }
                    return
                } catch { last = error }
            }
            throw last ?? Problem.address
        } catch {
            // You may only be away from home: the address that worked is kept.
            guard asked == address, !Task.isCancelled else { return }
            problem = HomeComputer.why(error).localizedDescription
        }
    }

    /// Is it there right now? Four seconds at most.
    func awake() async -> Bool {
        guard let base else { return false }
        return (try? await HomeComputer.list(base)) != nil
    }

    /// `onText` gets each new piece of the answer, in order. The whole answer is returned.
    func answer(_ turns: [LocalTurn], onText: @escaping @MainActor (String) -> Void) async throws -> String {
        guard let base, !model.isEmpty else { throw Problem.unset }
        let selection = LocalAnswer.selection, book = DraftBook.shared
        guard selection.source == .computer else { throw CancellationError() }
        guard await awake() else { throw Problem.silent }
        guard !Task.isCancelled, selection == LocalAnswer.selection, base == self.base,
              book === DraftBook.shared else { throw CancellationError() }
        let roles: [LocalTurn.Who: String] = [.system: "system", .owner: "user", .wingman: "assistant"]
        var body: [String: Any] = ["model": model, "stream": true, "messages": turns.map { ["role": roles[$0.who]!, "content": $0.text] }]
        // Answer right away instead of thinking for minutes first.
        body["reasoning_effort"] = "none"
        var reply = Reply()
        do {
            var (bytes, status) = try await HomeComputer.ask(base, body)
            if status == 400 { // not every server knows that word
                guard !Task.isCancelled, selection == LocalAnswer.selection, base == self.base,
                      book === DraftBook.shared else { throw CancellationError() }
                body["reasoning_effort"] = nil
                (bytes, status) = try await HomeComputer.ask(base, body)
            }
            var line: [UInt8] = []
            for try await byte in bytes {
                // A refusal comes as one piece, an answer line by line.
                guard byte == 10, status == 200 else { if line.count < 1 << 20 { line.append(byte) }; continue }
                let text = String(decoding: line, as: UTF8.self)
                line = []
                if let why = HomeComputer.trouble(text) { throw Problem.said(why) }
                if let new = HomeComputer.piece(text).map({ reply.add(Array($0.utf8)) }), !new.isEmpty { onText(new) }
            }
            guard status == 200 else { throw Problem.said(HomeComputer.trouble(String(decoding: line, as: UTF8.self)) ?? "HTTP \(status)") }
        } catch let error as Problem { throw error }
        catch { try Task.checkCancellation(); throw HomeComputer.why(error) }
        try Task.checkCancellation()
        let rest = reply.end()
        if !rest.isEmpty { onText(rest) }
        let text = reply.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw LocalProblem.silent }
        return text
    }

    nonisolated private static func ask(_ base: URL, _ body: [String: Any]) async throws -> (URLSession.AsyncBytes, Int) {
        // The first answer can take minutes while the computer loads a large model.
        var r = URLRequest(url: base.appendingPathComponent("v1/chat/completions"), timeoutInterval: 300)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (bytes, response) = try await URLSession.shared.bytes(for: r, delegate: StayPut())
        return (bytes, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }

    enum Problem: LocalizedError, Equatable {
        case address, open, unset, silent, blocked, said(String)
        var errorDescription: String? {
            switch self {
            case .address: return "Write it like 192.168.1.20 or mac.local."
            case .open: return "An address outside your home needs https."
            case .unset: return "Add your computer first, under Your AIs."
            case .silent: return "No answer from your computer. Is it on, on the same Wi-Fi, and open to your network?"
            case .blocked: return "This device can’t reach your network. Check the Wi-Fi, and allow Local Network for Wingman in the Settings app."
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
        // The links these apps show often end in /v1.
        while c.path.hasSuffix("/") { c.path.removeLast() }
        if c.path.hasSuffix("/v1") { c.path.removeLast(3) }
        if !isHome(c.host!) {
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
        let (data, response) = try await URLSession.shared.data(for: URLRequest(url: base.appendingPathComponent("v1/models"), timeoutInterval: 4), delegate: StayPut())
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Problem.silent }
        return try names(data)
    }

    nonisolated static func names(_ data: Data) throws -> [String] {
        guard let all = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]).map({ $0["data"] as? [[String: Any]] ?? [] }) else { throw Problem.silent }
        // Those that only sort texts can't talk.
        return all.compactMap { $0["id"] as? String }.filter { !$0.lowercased().contains("embed") }.sorted()
    }

    /// The words in one line of a streamed answer.
    nonisolated static func piece(_ line: String) -> String? {
        guard line.hasPrefix("data:"), let row = json(line.dropFirst(5)), let first = (row["choices"] as? [[String: Any]])?.first else { return nil }
        return (first["delta"] as? [String: Any])?["content"] as? String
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

// "Run my shortcut Good night": your own shortcuts, run by their name, with words going in and the answer coming back. Every app that
// offers something to Apple's Shortcuts can be used this way, without your screen. It opens the Shortcuts app for a moment, so iOS allows
// it only while Wingman is in front. From behind another app it takes one tap of yours on a notification, like opening an app does.
import UIKit

/// The two addresses: the one that runs a shortcut, and the one it comes back with.
enum ShortcutLink {
    enum Answer: Equatable { case done(String), failed(String), stopped }

    static func run(_ name: String, input: String?, id: String) -> URL? {
        let back = "wingman://shortcut/" + id + "/"
        var items = [URLQueryItem(name: "name", value: name)]
        if let input { items += [URLQueryItem(name: "input", value: "text"), URLQueryItem(name: "text", value: input)] }
        items += [("x-success", "done"), ("x-error", "failed"), ("x-cancel", "stopped")].map { URLQueryItem(name: $0.0, value: back + $0.1) }
        var link = URLComponents()
        link.scheme = "shortcuts"; link.host = "x-callback-url"; link.path = "/run-shortcut"
        link.queryItems = items
        link.percentEncodedQuery = link.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B") // a plus would arrive as a space
        return link.url
    }
    /// What Shortcuts adds is called "result" when it worked and "errorMessage" when it didn't.
    static func answer(_ url: URL) -> (id: String, answer: Answer)? {
        guard url.scheme == "wingman", url.host == "shortcut", url.pathComponents.count == 3 else { return nil }
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func said(_ key: String, _ most: Int) -> String { String((items.first { $0.name == key }?.value ?? "").prefix(most)) }
        switch url.pathComponents[2] {
        case "done": return (url.pathComponents[1], .done(said("result", 8000)))
        case "failed": return (url.pathComponents[1], .failed(said("errorMessage", 300)))
        case "stopped": return (url.pathComponents[1], .stopped)
        default: return nil
        }
    }
}

/// Which answers are waited for. Any app can open a wingman:// address, so each one counts only with a name nobody can guess, and once.
struct ShortcutDesk {
    private var open: [String: (name: String, until: Date)] = [:]
    mutating func expect(_ id: String, _ name: String, until: Date, now: Date = Date()) { open = open.filter { $0.value.until > now }; open[id] = (name, until) }
    mutating func forget(_ id: String) { open[id] = nil }
    mutating func accept(_ url: URL, now: Date = Date()) -> (id: String, name: String, answer: ShortcutLink.Answer)? {
        guard let (id, answer) = ShortcutLink.answer(url), let one = open.removeValue(forKey: id), now < one.until else { return nil }
        return (id, one.name, answer)
    }
}

@MainActor
final class ShortcutRuns {
    static let shared = ShortcutRuns()
    private var desk = ShortcutDesk()
    /// Waited for right now, and what has come back.
    private var waiting: Set<String> = []
    private var back: [String: ShortcutLink.Answer] = [:]

    /// True when the address was one of these, also when it came too late or from somebody else.
    func take(_ url: URL) -> Bool {
        guard url.scheme == "wingman", url.host == "shortcut" else { return false }
        guard let got = desk.accept(url) else { return true }
        if waiting.contains(got.id) { back[got.id] = got.answer; return true }
        // It was started from a notification, and nobody waits for it any more. You see how it went.
        switch got.answer {
        case .done(let text): if !text.isEmpty { Brain.shared.notice = "“\(got.name)”: " + text.prefix(400) }
        case .failed(let why): Brain.shared.notice = Self.failed(got.name, why)
        case .stopped: break
        }
        return true
    }

    func run(_ a: [String: Any]) async throws -> [String: Any] {
        let name = (a["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines), input = a["input"] as? String
        guard !name.isEmpty else { throw DeviceTools.Problem("Which shortcut?") }
        guard (input ?? "").count <= 20_000 else { throw DeviceTools.Problem("That is too much text for a shortcut.") }
        let id = UUID().uuidString
        guard let url = ShortcutLink.run(name, input: input, id: id) else { throw DeviceTools.Problem("I can’t run a shortcut with that name.") }
        if UIApplication.shared.applicationState != .background {
            let until = Date().addingTimeInterval(60)
            desk.expect(id, name, until: until.addingTimeInterval(1))
            waiting.insert(id)
            defer { waiting.remove(id); back[id] = nil; desk.forget(id) }
            if await UIApplication.shared.open(url) { return try said(await answer(id, until: until), name) }
        }
        guard UIApplication.shared.applicationState != .active else { throw DeviceTools.Problem("The Shortcuts app isn’t on this device.") }
        guard Opener.may(url) else { throw DeviceTools.Problem("That is a lot of text. Open Wingman and ask again.") }
        guard await Notify.shared.allowed() else { throw DeviceTools.Problem("To run a shortcut while you’re in another app, Wingman needs notifications. Turn them on in the Settings app.") }
        desk.expect(id, name, until: Date().addingTimeInterval(600))
        Notify.shared.opens([url], name: name, title: "Tap to run “\(name)”")
        return ["how": "waits"]
    }
    private func answer(_ id: String, until: Date) async -> ShortcutLink.Answer? {
        while Date() < until, back[id] == nil { try? await Task.sleep(for: .milliseconds(100)) }
        return back[id]
    }
    private func said(_ answer: ShortcutLink.Answer?, _ name: String) throws -> [String: Any] {
        switch answer {
        case .done(let text): return text.isEmpty ? ["how": "ran"] : ["how": "ran", "result": text]
        case .failed(let why): throw DeviceTools.Problem(Self.failed(name, why))
        case .stopped: throw DeviceTools.Problem("The shortcut “\(name)” was stopped before it was done.")
        case nil: throw DeviceTools.Problem("The shortcut “\(name)” started, but it didn’t come back within a minute. It may still be at work.")
        }
    }
    private static func failed(_ name: String, _ why: String) -> String { "The shortcut “\(name)” didn’t work." + (why.isEmpty ? "" : " Shortcuts says: " + why) }
}

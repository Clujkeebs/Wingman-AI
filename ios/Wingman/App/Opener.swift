// Opening another app or a page, done by Wingman itself: an address is all it takes, so nothing uses your screen and Apple's
// "Automation Running" label stays away. iOS lets an app do that only while it is in front. From behind another app it takes one tap of
// yours, on a notification that opens the thing itself.
import UIKit

@MainActor
enum Opener {
    /// Addresses that start something in Wingman or its screen control, or that are no place at all, stay shut.
    nonisolated static func may(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), url.absoluteString.count < 4000 else { return false }
        return !["javascript", "data", "file", "blob", "about", "wingman", "ictrl", "sidestore-source"].contains(scheme)
    }

    /// "opened" and which one it was, "waits" for your tap, or "none" when nothing here answers to any of them.
    static func open(_ list: [String], name: String) async -> [String: String] {
        let urls = list.prefix(6).compactMap { URL(string: $0) }.filter(may)
        guard !urls.isEmpty else { return ["how": "none"] }
        // Behind another app iOS refuses all of them, and says so for each.
        if UIApplication.shared.applicationState != .background, let one = await first(of: urls) { return ["how": "opened", "url": one.absoluteString] }
        guard UIApplication.shared.applicationState != .active else { return ["how": "none"] }
        guard await Notify.shared.allowed() else { throwAway(); return ["how": "none"] }
        Notify.shared.opens(urls, name: name)
        return ["how": "waits"]
    }
    /// The first one that something on this device answers to.
    static func first(of urls: [URL]) async -> URL? {
        for url in urls { if await UIApplication.shared.open(url) { return url } }
        return nil
    }
    private static func throwAway() { Brain.shared.notice = "To open things while you’re in another app, Wingman needs notifications. Turn them on in the Settings app." }

    /// You tapped the notification: Wingman is in front now, so it opens at once.
    static func tapped(_ list: [String]) {
        Task {
            // iOS says a moment later that Wingman is in front.
            for _ in 0..<20 where UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(100)) }
            if await first(of: list.compactMap { URL(string: $0) }.filter(may)) == nil { Brain.shared.notice = "That didn’t open. Is the app installed?" }
        }
    }
}

// An agent's own browser, live. You can watch it work, and take over: tap, scroll and type in it, for example to sign in. The
// room that shows it is in Rooms.swift.
import SwiftUI

@MainActor
final class BrowserFeed: ObservableObject {
    @Published private(set) var picture: UIImage?
    @Published private(set) var problem = ""
    let slug: String
    init(_ slug: String) { self.slug = slug }
    private var path: String { "/v1/agents/" + slug + "/browser" }

    /// A new picture now and then, for as long as you can see it. Wingman stays awake behind other apps, and each look keeps the
    /// browser open on the server.
    func follow(every seconds: Double) async {
        while !Task.isCancelled {
            if UIApplication.shared.applicationState != .background { await look() }
            do { try await Task.sleep(for: .seconds(seconds)) } catch { return }
        }
    }
    func look() async {
        if Fixture.on { picture = Fixture.page(slug); return }
        guard let url = URL(string: SharedConfig.brainURL + path + ".jpg") else { return }
        var req = URLRequest(url: url, timeoutInterval: 40) // a closed page is opened again first
        req.setValue("Bearer \(SharedConfig.token)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = try? await URLSession.shared.data(for: req), let code = (response as? HTTPURLResponse)?.statusCode else { return }
        if code == 200, let now = UIImage(data: data) { picture = now; problem = "" } else if code == 404 { problem = "Its browser is closed." }
    }
    func send(_ body: [String: Any]) {
        Task {
            do { _ = try await SharedConfig.post(path, body, timeout: 25); problem = "" } catch { problem = error.localizedDescription }
            await look()
        }
    }
    /// From 0 to 1, across and down.
    nonisolated static func place(_ at: CGPoint, in size: CGSize) -> [Double]? {
        guard size.width > 0, size.height > 0 else { return nil }
        return [min(max(at.x / size.width, 0), 1), min(max(at.y / size.height, 0), 1)]
    }
}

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

/// Only verified browser targets, scoped to the visible agent. No guesses from page text.
struct AgentTarget: Equatable {
    let point: CGPoint
    let typing: Bool
    let id = UUID()
    init?(_ event: [String: Any]) {
        guard let x = event["x"] as? Double, let y = event["y"] as? Double,
              (0.0...1.0).contains(x), (0.0...1.0).contains(y),
              let action = event["action"] as? String, action == "click" || action == "type" else { return nil }
        point = CGPoint(x: x, y: y)
        typing = action == "type"
    }
}

struct AgentCursor: View {
    @ObservedObject var chat: AgentChat
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var pulse = false
    var body: some View {
        GeometryReader { box in
            if let target = chat.target {
                ZStack(alignment: .topLeading) {
                    Circle().stroke(Color.blue, lineWidth: 2)
                        .frame(width: 40, height: 40).offset(x: -20, y: -20)
                        .scaleEffect(pulse ? 1.6 : 0.35, anchor: .topLeading).opacity(pulse || reduced ? 0 : 0.9)
                    Image(systemName: target.typing ? "text.cursor" : "cursorarrow")
                        .font(.system(size: 23, weight: .bold)).foregroundStyle(.white)
                        .shadow(color: .black.opacity(0.55), radius: 2, y: 1)
                    Text(chat.agent?.name ?? "Agent")
                        .font(.caption.weight(.semibold)).lineLimit(1)
                        .foregroundStyle(.white).padding(.horizontal, 8).padding(.vertical, 4)
                        .background(Color(hex: 0x304BD9), in: Capsule())
                        .frame(width: 98, alignment: target.point.x > 0.65 ? .trailing : .leading)
                        .offset(x: target.point.x > 0.65 ? -102 : 14, y: target.point.y > 0.8 ? -26 : 22)
                }
                .offset(x: target.point.x * box.size.width, y: target.point.y * box.size.height)
                .animation(reduced ? nil : .easeInOut(duration: 0.20), value: target.point)
                .task(id: target.id) {
                    pulse = false
                    if !reduced {
                        try? await Task.sleep(for: .milliseconds(110))
                        if !Task.isCancelled { withAnimation(.easeOut(duration: 0.48)) { pulse = true } }
                    }
                }
            }
        }
        .allowsHitTesting(false).accessibilityHidden(true)
    }
}

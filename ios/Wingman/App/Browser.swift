// An agent's own browser, live. You can watch it work, and take over: tap, scroll and type in it, for example to sign in.
import SwiftUI

@MainActor
final class BrowserFeed: ObservableObject {
    @Published private(set) var picture: UIImage?
    @Published private(set) var problem = ""
    let slug: String
    init(_ slug: String) { self.slug = slug }
    private var path: String { "/v1/agents/" + slug + "/browser" }

    /// A new picture now and then, for as long as it is on screen.
    func follow(every seconds: Double) async {
        while !Task.isCancelled {
            await look()
            do { try await Task.sleep(for: .seconds(seconds)) } catch { return }
        }
    }
    func look() async {
        guard !Fixture.on, let url = URL(string: SharedConfig.brainURL + path + ".jpg") else { return }
        var req = URLRequest(url: url, timeoutInterval: 12)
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
}

/// On the agent's page while its browser is open.
struct BrowserCard: View {
    let title: String, url: String
    var open: () -> Void
    @StateObject private var feed: BrowserFeed
    init(slug: String, title: String, url: String, open: @escaping () -> Void) { self.title = title; self.url = url; self.open = open; _feed = StateObject(wrappedValue: BrowserFeed(slug)) }
    var body: some View {
        Button(action: open) {
            VStack(alignment: .leading, spacing: 0) {
                if let picture = feed.picture { Image(uiImage: picture).resizable().scaledToFit().accessibilityHidden(true) }
                HStack(spacing: 8) {
                    Image(systemName: "globe").foregroundStyle(Palette.ink2).accessibilityHidden(true)
                    Text(title.isEmpty ? host : title).font(.subheadline.weight(.medium)).lineLimit(1)
                    Spacer(minLength: 0)
                    Text("Open").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.signal)
                }
                .padding(.horizontal, 16).frame(minHeight: 44)
            }
            .plate().clipShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel("Its browser: " + (title.isEmpty ? host : title))
        .task { await feed.follow(every: 3) }
    }
    private var host: String { URL(string: url)?.host() ?? "Its browser" }
}

/// The browser itself. What you type goes to the page only.
struct BrowserView: View {
    let name: String
    var close: () -> Void
    @StateObject private var feed: BrowserFeed
    @State private var typed = ""
    @FocusState private var typing: Bool
    init(slug: String, name: String, close: @escaping () -> Void) { self.name = name; self.close = close; _feed = StateObject(wrappedValue: BrowserFeed(slug)) }

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                page
                if !feed.problem.isEmpty { Text(feed.problem).font(.callout).foregroundStyle(Palette.bad) }
                HStack(spacing: 8) {
                    SecureField("Tap a field above, then type here", text: $typed).focused($typing).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.send).onSubmit(type)
                        .padding(.horizontal, 16).frame(minHeight: 44).background(Palette.card, in: Capsule())
                    key("delete.left", "Delete") { feed.send(["key": "Backspace"]) }
                    key("return", "Return") { if typed.isEmpty { feed.send(["key": "Enter"]) } else { type() } }
                    key("chevron.up", "Up") { feed.send(["scroll": -0.8]) }
                    key("chevron.down", "Down") { feed.send(["scroll": 0.8]) }
                }
                Text("What you type goes straight to the page. \(name) and Wingman’s log never see it.").font(.footnote).foregroundStyle(Palette.ink2).multilineTextAlignment(.center)
            }
            .padding(16).frame(maxHeight: .infinity, alignment: .top).background { Palette.page.ignoresSafeArea() }
            .navigationTitle("\(name)’s browser").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", action: close) } }
        }
        .tint(Palette.signal)
        .task { await feed.follow(every: 1.5) }
        .onDisappear { typed = "" }
    }
    @ViewBuilder private var page: some View {
        if let picture = feed.picture {
            Image(uiImage: picture).resizable().scaledToFit()
                .clipShape(RoundedRectangle(cornerRadius: Radius.small, style: .continuous))
                .overlay { GeometryReader { geo in Color.clear.contentShape(Rectangle()).onTapGesture { at in tap(at, geo.size) } } }
                .accessibilityLabel("The page")
        } else { ProgressView().frame(maxWidth: .infinity, minHeight: 240) }
    }
    private func tap(_ at: CGPoint, _ size: CGSize) {
        guard let place = Self.place(at, in: size) else { return }
        Haptics.tick(); feed.send(["tap": place])
    }
    /// From 0 to 1, across and down.
    nonisolated static func place(_ at: CGPoint, in size: CGSize) -> [Double]? {
        guard size.width > 0, size.height > 0 else { return nil }
        return [min(max(at.x / size.width, 0), 1), min(max(at.y / size.height, 0), 1)]
    }
    private func type() { let t = typed; typed = ""; guard !t.isEmpty else { return }; feed.send(["text": t]) }
    private func key(_ icon: String, _ label: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).background(Palette.card, in: Circle()).contentShape(Circle()) }
            .buttonStyle(.plain).accessibilityLabel(label)
    }
}

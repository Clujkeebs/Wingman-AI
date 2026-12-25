// What your agents put online for you: pages and small services with an address of their own. And the two papers about Wingman itself.
import SwiftUI

struct OnlineThing: Identifiable, Equatable {
    let slug: String, name: String, url: URL, by: String, people: Int, rows: Int, data: Bool
    var id: String { slug }
    init?(_ r: [String: Any]) {
        guard let slug = r["slug"] as? String, let url = (r["url"] as? String).flatMap({ URL(string: $0) }), ["https", "http"].contains(url.scheme?.lowercased() ?? "") else { return nil }
        self.slug = slug; self.url = url; name = r["name"] as? String ?? slug; by = r["by"] as? String ?? ""
        people = r["people"] as? Int ?? 0; rows = r["rows"] as? Int ?? 0; data = r["data"] as? Bool ?? false
    }
    /// "12 people have an account, 340 entries". Empty for a plain page.
    var line: String {
        let who = people == 0 ? "" : people == 1 ? "1 person has an account" : "\(people) people have an account"
        let what = rows == 0 ? (data && people == 0 ? "Nothing in it yet" : "") : rows == 1 ? "1 entry" : "\(rows) entries"
        return [who, what].filter { !$0.isEmpty }.joined(separator: ", ")
    }
    /// The address as people say it.
    var address: String { (url.host() ?? "") + (url.path().count > 1 ? url.path() : "") }
}

@MainActor
final class Online: ObservableObject {
    static let shared = Online()
    @Published private(set) var list: [OnlineThing] = []
    @Published var problem = ""
    func take(_ rows: [[String: Any]]) { let now = rows.compactMap(OnlineThing.init); if now != list { list = now } }
    func load() async {
        guard !Fixture.on, SharedConfig.configured, let rows = try? await SharedConfig.get("/v1/hosted") as? [[String: Any]] else { return }
        take(rows)
    }
    func remove(_ t: OnlineThing) {
        withAnimation(Spring.answer) { list.removeAll { $0.id == t.id } }
        guard !Fixture.on else { return }
        Task { do { try await SharedConfig.delete("/v1/hosted/" + t.slug); problem = "" } catch { problem = error.localizedDescription }; await load() }
    }
}

struct OnlineRoom: View {
    let page: Page
    @ObservedObject private var online = Online.shared
    var body: some View {
        CornerPage(title: "Online", page: page) { EmptyView() } content: {
            if !online.problem.isEmpty { Text(online.problem).font(.callout).foregroundStyle(Palette.bad) }
            if online.list.isEmpty { Text("What an agent puts online for you stands here, with its address.").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
            VStack(spacing: 16) { ForEach(online.list) { OnlineCard(thing: $0) } }
        }
        .task { await online.load() }
    }
}

private struct OnlineCard: View {
    let thing: OnlineThing
    @State private var removing = false
    @ObservedObject private var feed = HomeFeed.shared
    private var maker: String { feed.agents.first { $0.slug == thing.by }.map { "Made by \($0.name)" } ?? "" }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(thing.name).font(.body.weight(.semibold)).lineLimit(2)
                Text(thing.address).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(1).truncationMode(.middle)
                ForEach([thing.line, maker].filter { !$0.isEmpty }, id: \.self) { Text($0).font(.footnote).foregroundStyle(Palette.ink2) }
            }
            HStack(spacing: 8) {
                Link(destination: thing.url) { QuietLabel(text: "Open", filled: true) }
                Button { removing = true } label: { QuietLabel(text: "Take offline") }
            }
            .buttonStyle(Pressed())
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Palette.raised, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .contextMenu { Button("Copy the address", systemImage: "link") { UIPasteboard.general.url = thing.url } }
        .confirmationDialog("Take “\(thing.name)” offline?", isPresented: $removing, titleVisibility: .visible) { Button("Take offline", role: .destructive) { Online.shared.remove(thing) } } message: {
            Text(thing.people + thing.rows > 0 ? "The address stops working, and \(thing.line.prefix(1).lowercased() + thing.line.dropFirst()): that goes too." : "The address stops working for everybody.")
        }
    }
}

/// "Privacy" and "Terms", quiet, at the end of Settings. Only from a server that has them.
struct PaperLinks: View {
    @State private var here = PaperLinks.found
    @MainActor private static var found = Fixture.on
    var body: some View {
        HStack(spacing: 20) { if here { link("Privacy", "/privacy"); link("Terms", "/terms") } }
            .task { await look() }
    }
    @ViewBuilder private func link(_ name: String, _ path: String) -> some View {
        if let url = URL(string: SharedConfig.brainURL + path) { Link(name, destination: url).font(.footnote).foregroundStyle(Palette.ink2).frame(minHeight: 44).contentShape(Rectangle()) }
    }
    private func look() async {
        guard !here, let url = URL(string: SharedConfig.brainURL + "/privacy"), url.scheme != nil, let (_, response) = try? await URLSession.shared.data(from: url) else { return }
        if (response as? HTTPURLResponse)?.statusCode == 200 { Self.found = true; here = true }
    }
}

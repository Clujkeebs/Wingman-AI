// Several finished designs of one thing: a page, a flyer, a post. Under the answer they stand side by side and fill in while
// they are being made. A tap opens the big room, where one of them is large and the others are a tap away.
import SwiftUI

struct LookSet: Equatable {
    struct One: Equatable, Identifiable {
        let id: Int, name: String, note: String, state: String, version: Int, page: URL?
        /// There is something to see: finished, or being changed.
        var there: Bool { state == "ready" || (state == "making" && version > 1) }
    }
    let id: String, title: String, shape: String, picked: Int?, url: URL?, items: [One]
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? String, let rows = r["items"] as? [[String: Any]] else { return nil }
        self.id = id; title = r["title"] as? String ?? ""; shape = r["shape"] as? String ?? "page"; picked = r["picked"] as? Int
        url = (r["url"] as? String).flatMap { URL(string: $0) }
        items = rows.enumerated().map { i, x in
            One(id: i, name: x["name"] as? String ?? "", note: x["note"] as? String ?? "", state: x["state"] as? String ?? "ready", version: x["v"] as? Int ?? 1, page: (x["page"] as? String).flatMap { URL(string: $0) })
        }
    }
    /// How wide for its height.
    var ratio: CGFloat {
        switch shape {
        case "sheet": return 1000.0 / 1414
        case "square": return 1
        case "slide": return 1280.0 / 720
        default: return 1180.0 / 1475
        }
    }
    var paper: String { shape == "square" ? "Save the picture" : "Save as PDF" }
}

@MainActor
final class LooksDesk: ObservableObject {
    static let shared = LooksDesk()
    @Published private(set) var sets: [String: LookSet] = [:]
    @Published private(set) var busy: Set<String> = []
    /// Cleared on the server.
    @Published private(set) var gone: Set<String> = []
    /// The one you look at, for each set.
    @Published private var aimed: [String: Int] = [:]
    /// Just begun, because you asked: the big room opens by itself where there is one.
    @Published var newest: String?
    /// Shown somewhere, so worth keeping up to date.
    private var wanted: Set<String> = []
    private static let kept = NSCache<NSString, UIImage>()

    func load(_ id: String) async {
        wanted.insert(id)
        guard !Fixture.on else { return }
        do { if let r = try await SharedConfig.get("/v1/looks/\(id)") as? [String: Any] { take(r) } }
        catch { if sets[id] == nil, error.localizedDescription.contains("gone") { gone.insert(id) } }
    }
    func take(_ r: [String: Any]) { if let s = LookSet(r), sets[s.id] != s { withAnimation(Spring.answer) { sets[s.id] = s } } }
    /// Something about it changed on the server.
    func changed(_ id: String) { if wanted.contains(id) { Task { await load(id) } } }
    /// The link was down, and what was finished meanwhile was never heard of.
    func reload() { for id in wanted where !gone.contains(id) { Task { await load(id) } } }

    func aim(_ set: String, _ one: Int) { withAnimation(Spring.answer) { aimed[set] = one } }
    /// The one you tapped, else the one you took, else the first that is there.
    func shown(_ s: LookSet) -> LookSet.One? {
        let i = aimed[s.id] ?? s.picked ?? s.items.first(where: \.there)?.id ?? 0
        return s.items.first { $0.id == i } ?? s.items.first
    }

    func picture(_ set: String, _ one: LookSet.One) async -> UIImage? {
        let key = "\(set)/\(one.id)/\(one.version)" as NSString
        if let there = Self.kept.object(forKey: key) { return there }
        guard !Fixture.on, one.there, let data = try? await SharedConfig.bytes("/v1/looks/\(set)/\(one.id)?v=\(one.version)") else { return nil }
        let ready = await Task.detached(priority: .utility) { UIImage(data: data)?.preparingForDisplay() }.value
        if let ready { Self.kept.setObject(ready, forKey: key) }
        return ready
    }
    func act(_ set: String, _ one: Int, _ what: String) {
        Haptics.tick()
        guard !Fixture.on else { return }
        busy.insert(set)
        Task {
            defer { busy.remove(set) }
            do {
                let r = try await SharedConfig.post("/v1/looks/\(set)/\(one)/\(what)", timeout: 120)
                take(r)
                if r["file"] is Int { await Shelf.shared.load(); Brain.shared.notice = "It lies with your files." }
            } catch { Brain.shared.notice = error.localizedDescription }
        }
    }
}

/// All of them at once under the answer, small. A tap opens the one in the big room.
struct LooksCard: View {
    let id: String
    @ObservedObject private var desk = LooksDesk.shared
    var body: some View {
        Group {
            if let s = desk.sets[id] {
                VStack(alignment: .leading, spacing: 12) {
                    if !s.title.isEmpty { Text(s.title).headline3().accessibilityAddTraits(.isHeader) }
                    HStack(alignment: .top, spacing: 12) {
                        ForEach(s.items) { one in
                            Button { desk.aim(s.id, one.id); Stage.shared.show(.looks(s.id)) } label: { LookTile(set: s, one: one, on: false) }.buttonStyle(Pressed()).disabled(one.state == "failed")
                        }
                    }
                }
            } else if desk.gone.contains(id) { Text("These designs are gone.").font(.callout).foregroundStyle(Palette.ink2) }
            else { HStack(spacing: 12) { Spinner(); Text("Designs").foregroundStyle(Palette.ink2) } }
        }
        .task(id: id) { await desk.load(id) }
    }
}

private struct LookPicture: View {
    let set: LookSet, one: LookSet.One
    var radius: CGFloat = 14
    var ring = false
    @State private var picture: UIImage?
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        Color.clear.aspectRatio(set.ratio, contentMode: .fit)
            .overlay(alignment: .top) { inside }
            .background(Palette.raised).clipShape(shape)
            .overlay { shape.strokeBorder(ring ? Palette.accent : Palette.line, lineWidth: ring ? 3 : 1) }
            .task(id: "\(one.id)/\(one.version)/\(one.state)") {
                if !one.there { picture = nil }
                // A picture that didn't come through is asked for again while you look.
                while one.there, !Task.isCancelled {
                    if let new = await LooksDesk.shared.picture(set.id, one) { picture = new; return }
                    if Fixture.on { return }
                    do { try await Task.sleep(for: .seconds(4)) } catch { return }
                }
            }
    }
    @ViewBuilder private var inside: some View {
        if let picture {
            Image(uiImage: picture).resizable().scaledToFill().opacity(one.state == "making" ? 0.35 : 1).overlay { if one.state == "making" { Spinner(size: 28) } }
        } else if one.state == "failed" { Text("Didn’t work out").font(.footnote).multilineTextAlignment(.center).foregroundStyle(Palette.ink2).padding(8).frame(maxHeight: .infinity) }
        else if Fixture.on, one.there { FixtureLook(which: one.id) }
        else { Spinner(size: 28).frame(maxHeight: .infinity) }
    }
}

private struct LookTile: View {
    let set: LookSet, one: LookSet.One, on: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            LookPicture(set: set, one: one, ring: on)
            Text(one.name).font(.subheadline.weight(.semibold)).lineLimit(1).foregroundStyle(on ? Palette.ink : Palette.ink2)
        }
        .frame(maxWidth: set.shape == "slide" ? 260 : 190).contentShape(Rectangle())
        .accessibilityElement(children: .ignore).accessibilityLabel("\(one.name). \(one.note)").accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
    }
}

/// One of them large, the others a tap away.
struct LooksRoom: View {
    let id: String, page: Page
    @ObservedObject private var desk = LooksDesk.shared
    @Environment(\.openURL) private var openURL
    var body: some View {
        CornerPage(title: desk.sets[id]?.title ?? "Designs", page: page, back: .day) { EmptyView() } content: {
            if let s = desk.sets[id], let one = desk.shown(s) {
                if s.items.count > 1 {
                    HStack(alignment: .top, spacing: 12) {
                        ForEach(s.items) { x in Button { Haptics.tick(); desk.aim(s.id, x.id) } label: { LookTile(set: s, one: x, on: x.id == one.id) }.buttonStyle(Pressed()) }
                        Spacer(minLength: 0)
                    }
                    .frame(maxWidth: 460, alignment: .leading)
                }
                VStack(alignment: .leading, spacing: 14) {
                    Text(one.note).font(.title3.weight(.medium)).fixedSize(horizontal: false, vertical: true)
                    if one.there { actions(s, one) }
                    Button { if let p = one.page { openURL(p) } } label: { LookPicture(set: s, one: one, radius: 20) }.buttonStyle(Pressed()).disabled(!one.there).accessibilityLabel("Open \(one.name)")
                }
            } else { Text(desk.gone.contains(id) ? "These designs are gone." : "Designs").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2) }
        }
        .task(id: id) { await desk.load(id) }
    }
    private func actions(_ s: LookSet, _ one: LookSet.One) -> some View {
        let online = s.url != nil && s.picked == one.id
        return VStack(alignment: .leading, spacing: 10) {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    if let p = online ? s.url : one.page { Button { openURL(p) } label: { QuietLabel(text: "Open", filled: true) } }
                    if s.shape != "page" { Button { desk.act(s.id, one.id, "paper") } label: { QuietLabel(text: s.paper) } }
                    else if online, let url = s.url { ShareLink(item: url) { QuietLabel(text: "Send the address") } }
                    else { Button { desk.act(s.id, one.id, "online") } label: { QuietLabel(text: "Put it online") } }
                    Button { Stage.shared.edit("Change “\(one.name)”: ") } label: { QuietLabel(text: "Change it") }
                }
                .buttonStyle(Pressed()).disabled(desk.busy.contains(s.id) || one.state == "making")
            }
            .scrollIndicators(.hidden)
            if s.shape == "page" { Text(online ? "It’s online. Anyone with the address can see it." : "Only you have this address, until you put it online.").font(.footnote).foregroundStyle(Palette.ink2) }
        }
    }
}

/// Stand-ins for pictures in screenshots.
private struct FixtureLook: View {
    let which: Int
    var body: some View {
        let sets: [(Color, Color, String)] = [(Color(hex: 0x1F3FC4), Color(hex: 0xFFD23F), "WE BUY\nCARDS"), (Color(hex: 0xE4E9EE), Color(hex: 0xC8102E), "Graded.\nRaw.\nSold."), (Color(hex: 0x223A5E), Color(hex: 0xFF7A1A), "Bring your\ncards.")]
        let one = sets[which % sets.count]
        VStack(alignment: .leading, spacing: 14) {
            Text(one.2).font(.system(size: 34, weight: .black)).foregroundStyle(one.1)
            Capsule().fill(one.1).frame(width: 96, height: 28)
            Spacer(minLength: 0)
            HStack(spacing: 8) { ForEach(0..<2, id: \.self) { _ in RoundedRectangle(cornerRadius: 8).fill(one.1.opacity(0.3)).frame(height: 90) } }
        }
        .padding(18).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).background(one.0)
    }
}

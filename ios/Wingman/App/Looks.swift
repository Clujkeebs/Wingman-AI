// Several finished designs of one thing, side by side: a page, a flyer, a post. They fill in while they are being made. Tap one
// to open it for real, have it changed, put it online or get it as a PDF.
import SwiftUI

struct LookSet: Equatable {
    struct One: Equatable, Identifiable {
        let id: Int, name: String, note: String, state: String, version: Int, page: URL?
        var ready: Bool { state == "ready" || (state == "making" && version > 1) }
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
    /// How high for its width, and how wide it stands in the row.
    var form: (ratio: CGFloat, width: CGFloat) {
        switch shape {
        case "sheet": return (1000.0 / 1414, 230)
        case "square": return (1, 270)
        case "slide": return (1280.0 / 720, 380)
        default: return (1180.0 / 1475, 250)
        }
    }
    var paper: String { shape == "square" ? "Save the picture" : "Save as PDF" }
}

@MainActor
final class LooksDesk: ObservableObject {
    static let shared = LooksDesk()
    @Published private(set) var sets: [String: LookSet] = [:]
    @Published private(set) var busy: Set<String> = []
    private static let kept = NSCache<NSString, UIImage>()

    func load(_ id: String) async {
        guard !Fixture.on, let r = try? await SharedConfig.get("/v1/looks/\(id)") as? [String: Any] else { return }
        take(r)
    }
    func take(_ r: [String: Any]) { if let s = LookSet(r), sets[s.id] != s { withAnimation(Spring.answer) { sets[s.id] = s } } }
    /// Something about it changed on the server.
    func changed(_ id: String) { if sets[id] != nil { Task { await load(id) } } }

    func picture(_ set: String, _ one: LookSet.One) async -> UIImage? {
        let key = "\(set)/\(one.id)/\(one.version)" as NSString
        if let there = Self.kept.object(forKey: key) { return there }
        if Fixture.on { return nil }
        guard one.ready, let data = try? await SharedConfig.bytes("/v1/looks/\(set)/\(one.id)?v=\(one.version)") else { return nil }
        let small = await Task.detached(priority: .utility) { UIImage(data: data)?.preparingThumbnail(of: CGSize(width: 800, height: 1100)) ?? UIImage(data: data) }.value
        if let small { Self.kept.setObject(small, forKey: key) }
        return small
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

struct LooksCard: View {
    let id: String
    @ObservedObject private var desk = LooksDesk.shared
    @State private var aimed: Int?
    @Environment(\.openURL) private var openURL

    var body: some View {
        Group {
            if let s = desk.sets[id] {
                VStack(alignment: .leading, spacing: 14) {
                    if !s.title.isEmpty { Text(s.title).headline3().accessibilityAddTraits(.isHeader) }
                    row(s)
                    if let i = aimed ?? s.picked, let one = s.items.first(where: { $0.id == i }), one.ready { actions(s, one) }
                }
            } else { HStack(spacing: 12) { Spinner(); Text("Designs").foregroundStyle(Palette.ink2) } }
        }
        .task(id: id) { await desk.load(id) }
    }
    private func row(_ s: LookSet) -> some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 14) {
                ForEach(s.items) { one in
                    Button { aim(one) } label: { LookTile(set: s, one: one, on: (aimed ?? s.picked) == one.id) }.buttonStyle(Pressed()).disabled(!one.ready)
                }
            }
            .padding(.vertical, 3).padding(.horizontal, 3)
        }
        .scrollIndicators(.hidden).scrollClipDisabled()
    }
    private func aim(_ one: LookSet.One) {
        Haptics.tick()
        withAnimation(Spring.answer) { aimed = one.id }
    }
    private func actions(_ s: LookSet, _ one: LookSet.One) -> some View {
        let online = s.url != nil && s.picked == one.id
        return VStack(alignment: .leading, spacing: 10) {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    if let page = online ? s.url : one.page { Button { openURL(page) } label: { QuietLabel(text: "Open", filled: true) } }
                    if s.shape == "page" { if !online { Button { desk.act(s.id, one.id, "online") } label: { QuietLabel(text: "Put it online") } } } else { Button { desk.act(s.id, one.id, "paper") } label: { QuietLabel(text: s.paper) } }
                    Button { Stage.shared.edit("Change “\(one.name)”: ") } label: { QuietLabel(text: "Change it") }
                    if online, let url = s.url { ShareLink(item: url) { QuietLabel(text: "Send the address") } }
                }
                .buttonStyle(Pressed()).disabled(desk.busy.contains(s.id))
            }
            .scrollIndicators(.hidden)
            Text(online ? "It’s online. Anyone with the address can see it." : s.shape == "page" ? "Only you have this address, until you put it online." : one.note).font(.footnote).foregroundStyle(Palette.ink2)
        }
    }
}

private struct LookTile: View {
    let set: LookSet, one: LookSet.One, on: Bool
    @State private var picture: UIImage?
    var body: some View {
        let form = set.form, shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        VStack(alignment: .leading, spacing: 8) {
            Color.clear.frame(width: form.width, height: form.width / form.ratio)
                .overlay(alignment: .top) { inside }
                .background(Palette.raised).clipShape(shape)
                .overlay { shape.strokeBorder(on ? Palette.accent : Palette.line, lineWidth: on ? 3 : 1) }
            VStack(alignment: .leading, spacing: 1) {
                Text(one.name).font(.body.weight(.semibold))
                Text(one.note).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            }
            .frame(width: form.width, alignment: .leading)
        }
        .contentShape(Rectangle())
        .task(id: "\(one.version)\(one.state)") { if let new = await LooksDesk.shared.picture(set.id, one) { picture = new } }
        .accessibilityElement(children: .combine).accessibilityLabel("\(one.name). \(one.note)").accessibilityAddTraits(on ? .isSelected : [])
    }
    @ViewBuilder private var inside: some View {
        if let picture {
            Image(uiImage: picture).resizable().scaledToFill().opacity(one.state == "making" ? 0.4 : 1)
                .overlay { if one.state == "making" { Spinner(size: 30) } }
        } else if one.state == "failed" { Text("This one didn’t work out").font(.callout).foregroundStyle(Palette.ink2).padding(20).frame(maxHeight: .infinity) }
        else if Fixture.on { FixtureLook(which: one.id) }
        else { Spinner(size: 30).frame(maxHeight: .infinity) }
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

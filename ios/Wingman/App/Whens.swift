// "When this happens, do that": what you asked for out loud, to see, to pause and to take off.
import SwiftUI

struct WhenItem: Identifiable, Equatable {
    let id: Int, title: String, when: String, then: String, fired: Int, last: Date?
    var on: Bool
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? Int, let title = r["title"] as? String else { return nil }
        self.id = id; self.title = title
        when = r["when"] as? String ?? ""; then = r["then"] as? String ?? ""; fired = r["fired"] as? Int ?? 0; on = r["on"] as? Bool ?? true
        last = (r["last"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
    }
}

@MainActor
final class WhenList: ObservableObject {
    static let shared = WhenList()
    @Published var items: [WhenItem] = []
    @Published var problem = ""
    @Published var loaded = Fixture.on

    func load() async {
        guard !Fixture.on, SharedConfig.configured else { return }
        do { take(try await SharedConfig.get("/v1/whens")); problem = ""; loaded = true } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
    func take(_ rows: Any?) { let now = (rows as? [[String: Any]] ?? []).compactMap(WhenItem.init); if now != items { withAnimation(Spring.snappy) { items = now } } }
    func set(_ i: WhenItem, _ on: Bool) {
        if let n = items.firstIndex(where: { $0.id == i.id }) { items[n].on = on }
        guard !Fixture.on else { return }
        Task { do { _ = try await SharedConfig.post("/v1/whens/\(i.id)", ["on": on]) } catch { problem = error.localizedDescription }; await load() }
    }
    func remove(_ i: WhenItem) {
        items.removeAll { $0.id == i.id }
        guard !Fixture.on else { return }
        Task { do { try await SharedConfig.delete("/v1/whens/\(i.id)") } catch { problem = error.localizedDescription }; await load() }
    }
}

struct WhensPage: View {
    @ObservedObject private var list = WhenList.shared
    private let ideas = ["When my landlord writes, tell me right away", "Ten minutes before a meeting, tell me who they are and what we talked about last", "When an invoice comes in, put it in my expenses app"]
    var body: some View {
        Listing {
            if !list.problem.isEmpty { Text(list.problem).font(.callout).foregroundStyle(Palette.bad) }
            ForEach(list.items) { i in
                Toggle(isOn: Binding(get: { i.on }, set: { list.set(i, $0) })) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(i.title).font(.body.weight(.semibold))
                        Text(i.when).font(.subheadline).foregroundStyle(Palette.ink2)
                        Text(i.then).font(.subheadline).lineLimit(4)
                        if let last = i.last { Text("Last time: " + WingmanTalk.moment(last)).font(.footnote).foregroundStyle(Palette.ink2) }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
                .tint(Palette.accent).padding(.vertical, 4)
                .swipeActions { Button("Remove", role: .destructive) { list.remove(i) } }
                .contextMenu { Button("Remove", systemImage: "trash", role: .destructive) { list.remove(i) } }
            }
            if list.loaded, list.items.count < 3 {
                Section { ForEach(ideas, id: \.self) { s in Button { Stage.shared.edit(s) } label: { Text("“\(s)”").multilineTextAlignment(.leading).foregroundStyle(Palette.ink) } } } header: { Text("Say something like") }
            }
        }
        .navigationTitle("When something happens").titled().task { await list.load() }.refreshable { await list.load() }
    }
}

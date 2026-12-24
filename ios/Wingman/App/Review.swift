// Everything in your account that you did not start, in one list. Tick, clear, undo.
import SwiftUI

struct ReviewItem: Identifiable, Equatable {
    let kind: String, key: String, title: String, detail: String, suggested: Bool
    var id: String { kind + ":" + key }
}
struct ReviewGroup: Identifiable, Equatable {
    let kind: String, title: String, note: String
    let items: [ReviewItem]
    var id: String { kind }
    init(kind: String, title: String, note: String, items: [ReviewItem]) { self.kind = kind; self.title = title; self.note = note; self.items = items }
    init?(_ row: [String: Any]) {
        guard let kind = row["kind"] as? String, let title = row["title"] as? String else { return nil }
        self.init(kind: kind, title: title, note: row["note"] as? String ?? "", items: (row["items"] as? [[String: Any]] ?? []).compactMap { i in
            guard let key = i["id"] as? String, let title = i["title"] as? String else { return nil }
            return ReviewItem(kind: kind, key: key, title: title, detail: i["detail"] as? String ?? "", suggested: i["suggested"] as? Bool ?? false)
        })
    }
}

struct ReviewView: View {
    @State var groups: [ReviewGroup] = []
    @State private var picked: Set<String> = []
    @State private var loaded = false
    @State private var working = false
    @State private var asking = false
    @State private var problem = ""
    @State private var batch = ""
    @State private var done = ""

    private var all: [ReviewItem] { groups.flatMap(\.items) }
    /// Notes to you come first.
    private var ordered: [ReviewGroup] { groups.filter { $0.kind == "needs" } + groups.filter { $0.kind != "needs" } }
    /// The same failure over and over is one line, not a pile.
    static func unfinished(_ i: ReviewItem) -> Bool { i.kind == "needs" && i.title.hasPrefix("Autopilot couldn") }

    var body: some View {
        Listing {
            if !problem.isEmpty { Text(problem).foregroundStyle(Palette.bad) }
            if !done.isEmpty {
                HStack {
                    Text(done)
                    Spacer()
                    if !batch.isEmpty { Button("Undo") { undo() }.buttonStyle(.bordered).tint(Palette.ink).buttonBorderShape(.capsule) }
                }
            }
            if !loaded { ProgressView() }
            else if all.isEmpty && problem.isEmpty {
                ContentUnavailableView("Only your own things here", systemImage: "checkmark.circle", description: Text("Anything Wingman starts without you shows up in this list."))
            }
            ForEach(ordered) { group in
                Section {
                    let failed = group.items.filter(Self.unfinished), rest = failed.count > 1 ? group.items.filter { !Self.unfinished($0) } : group.items
                    ForEach(rest) { item in line(item.title, item.detail, [item]) }
                    if failed.count > 1 { line("\(failed.count) background jobs didn’t finish", "Clearing them doesn’t run anything again.", failed) }
                } header: {
                    HStack {
                        Text("\(group.kind == "needs" ? "Notes from Wingman" : group.title) (\(group.items.count))")
                        Spacer()
                        let every = group.items.allSatisfy { picked.contains($0.id) }
                        Button(every ? "Untick all" : "Tick all") { group.items.forEach { if every { picked.remove($0.id) } else { picked.insert($0.id) } } }
                            .font(.footnote.weight(.semibold)).textCase(nil)
                    }
                } footer: { if !group.note.isEmpty { Footnote(group.note) } }
            }
        }
        .navigationTitle("Not started by you").navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            if !picked.isEmpty {
                Button { asking = true } label: { Text(working ? "Clearing" : "Clear \(picked.count) ticked").frame(maxWidth: .infinity) }
                    .buttonStyle(.borderedProminent).tint(Palette.button).foregroundStyle(.white).controlSize(.large).disabled(working)
                    .padding(.horizontal, 16).padding(.vertical, 12).frame(maxWidth: Page.column).frame(maxWidth: .infinity).background(Palette.page)
                    .confirmationDialog("Clear \(picked.count) items?", isPresented: $asking, titleVisibility: .visible) {
                        Button("Clear \(picked.count)", role: .destructive) { clear() }
                    } message: { Text("You can undo this for 30 days.") }
            }
        }
        .task { if Fixture.on { loaded = true; tick() } else { await load() } }
        .refreshable { await load() }
    }

    private func line(_ title: String, _ detail: String, _ items: [ReviewItem]) -> some View {
        let ids = Set(items.map(\.id)), on = ids.isSubset(of: picked)
        return Button { if on { picked.subtract(ids) } else { picked.formUnion(ids) } } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(on ? Palette.signal : Palette.ink2)
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).foregroundStyle(.primary).lineLimit(3).multilineTextAlignment(.leading)
                    if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(Palette.ink2).multilineTextAlignment(.leading) }
                }
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain) // or the list paints every line in the button colour
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func tick() { picked = Set(all.filter(\.suggested).map(\.id)) }
    private func load() async {
        do {
            groups = (try await SharedConfig.get("/v1/review") as? [[String: Any]] ?? []).compactMap(ReviewGroup.init)
            problem = ""
            tick()
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
        loaded = true
    }
    private func clear() {
        working = true
        let items = all.filter { picked.contains($0.id) }.map { ["kind": $0.kind, "id": $0.key] }
        Task {
            defer { working = false }
            do {
                let r = try await SharedConfig.post("/v1/review/clear", ["items": items])
                batch = r["batch"] as? String ?? ""
                await load()
                picked = []
                done = "Cleared \(r["cleared"] as? Int ?? items.count)."
                await HomeFeed.shared.load()
            } catch { problem = error.localizedDescription }
        }
    }
    private func undo() {
        let b = batch
        Task {
            do { _ = try await SharedConfig.post("/v1/review/undo", ["batch": b]); batch = ""; done = "Everything is back."; await load(); await HomeFeed.shared.load() }
            catch { problem = error.localizedDescription }
        }
    }
}

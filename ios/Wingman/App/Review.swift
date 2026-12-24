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

    var body: some View {
        List {
            if !problem.isEmpty { Text(problem).foregroundStyle(.orange) }
            if !done.isEmpty {
                HStack {
                    Text(done)
                    Spacer()
                    if !batch.isEmpty { Button("Undo") { undo() }.buttonStyle(.bordered).buttonBorderShape(.capsule) }
                }
            }
            if !loaded { ProgressView() }
            else if all.isEmpty && problem.isEmpty {
                ContentUnavailableView("Only your own things here", systemImage: "checkmark.circle", description: Text("Anything Wingman starts without you shows up in this list."))
            }
            ForEach(groups) { group in
                Section {
                    ForEach(group.items) { item in line(item) }
                } header: {
                    HStack {
                        Text("\(group.title) (\(group.items.count))")
                        Spacer()
                        let every = group.items.allSatisfy { picked.contains($0.id) }
                        Button(every ? "Untick all" : "Tick all") { group.items.forEach { if every { picked.remove($0.id) } else { picked.insert($0.id) } } }
                            .font(.footnote.weight(.semibold)).textCase(nil)
                    }
                } footer: { if !group.note.isEmpty { Text(group.note) } }
            }
        }
        .navigationTitle("Not started by you").navigationBarTitleDisplayMode(.inline).tint(Palette.signal)
        .safeAreaInset(edge: .bottom) {
            if !picked.isEmpty {
                Button { asking = true } label: { Text(working ? "Clearing…" : "Clear \(picked.count) ticked").frame(maxWidth: .infinity) }
                    .buttonStyle(.borderedProminent).tint(Palette.accentDeep).controlSize(.large).disabled(working)
                    .padding(.horizontal, 20).padding(.vertical, 12).frame(maxWidth: 560).frame(maxWidth: .infinity).background(.bar)
                    .confirmationDialog("Clear \(picked.count) items?", isPresented: $asking, titleVisibility: .visible) {
                        Button("Clear \(picked.count)", role: .destructive) { clear() }
                    } message: { Text("You can undo this for 30 days.") }
            }
        }
        .task { if Fixture.on { loaded = true; tick() } else { await load() } }
        .refreshable { await load() }
    }

    private func line(_ item: ReviewItem) -> some View {
        let on = picked.contains(item.id)
        return Button { if on { picked.remove(item.id) } else { picked.insert(item.id) } } label: {
            HStack(alignment: .top, spacing: 14) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(on ? Palette.signal : Color.secondary)
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.title).foregroundStyle(.primary).lineLimit(3).multilineTextAlignment(.leading)
                    Text(item.detail).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.leading)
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

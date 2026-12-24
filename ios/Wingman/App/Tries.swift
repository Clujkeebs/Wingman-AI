// What you can say. The sentences come from your server, which knows what is linked and who your helpers are, so each of them
// works. A tap puts one in the field, where you change the names before you send it.
import SwiftUI

struct TryCard: View {
    let list: [ShownCard.Try]
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(list.enumerated()), id: \.offset) { i, one in
                if i > 0 { Rectangle().fill(Palette.line).frame(height: 1) }
                TryRow(one: one)
            }
        }
    }
}

struct TryRow: View {
    let one: ShownCard.Try
    var body: some View {
        Button { Haptics.tick(); Stage.shared.edit(one.say) } label: {
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("“\(one.say)”").font(.body.weight(.semibold)).foregroundStyle(Palette.ink)
                    Text(one.what).font(.subheadline).foregroundStyle(Palette.ink2)
                }
                .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                Image(systemName: "arrow.up.left").font(.footnote.weight(.bold)).foregroundStyle(Palette.ink2).accessibilityHidden(true)
            }
            .padding(.vertical, 12).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityHint("Puts it in the field. Nothing is sent.")
    }
}

/// All of them, in Settings.
struct TriesPage: View {
    struct Part: Identifiable { let id: String, list: [ShownCard.Try] }
    @State private var parts: [Part] = []
    @State private var problem = ""
    var body: some View {
        Listing {
            if !problem.isEmpty { Text(problem).font(.callout).foregroundStyle(Palette.bad) }
            ForEach(parts) { p in
                Section { ForEach(Array(p.list.enumerated()), id: \.offset) { _, one in TryRow(one: one) } } header: { Text(p.id) }
            }
        }
        .navigationTitle("What you can say").titled().task { await load() }.refreshable { await load() }
    }
    private func load() async {
        if Fixture.on { parts = Self.sorted(Fixture.tries); return }
        do {
            parts = Self.sorted(try await SharedConfig.get("/v1/offers") as? [[String: Any]] ?? [])
            problem = ""
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
    /// In the order they come, one part for each name.
    static func sorted(_ rows: [[String: Any]]) -> [Part] {
        var names: [String] = [], all: [String: [ShownCard.Try]] = [:]
        for r in rows {
            guard let say = r["say"] as? String, let what = r["what"] as? String, let name = r["group"] as? String else { continue }
            if all[name] == nil { names.append(name) }
            all[name, default: []].append(ShownCard.Try(say: say, what: what))
        }
        return names.map { Part(id: $0, list: all[$0] ?? []) }
    }
}

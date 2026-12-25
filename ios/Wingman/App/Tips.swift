// Learning from a post: you send one you saw about how an agent should work, as a link, a picture or words. What could be taken from
// it comes back as a few plain rules, and only those you keep hold from then on.
import PhotosUI
import SwiftUI

private func words(_ v: Any?) -> String { (v as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

struct Offer: Equatable, Identifiable {
    struct Tip: Equatable, Identifiable {
        let n: Int, rule: String, why: String
        var id: Int { n }
    }
    let id: Int, from: String, to: String, tips: [Tip]
    /// Those you kept. Nil: you have not said yet.
    let kept: [Int]?
    init?(_ row: [String: Any]?) {
        guard let row, let id = row["id"] as? Int else { return nil }
        self.id = id; from = words(row["from"]); to = words(row["to"]); kept = row["kept"] as? [Int]
        tips = (row["tips"] as? [[String: Any]] ?? []).compactMap { t in
            guard let n = t["n"] as? Int, !words(t["rule"]).isEmpty else { return nil }
            return Tip(n: n, rule: words(t["rule"]), why: words(t["why"]))
        }
        guard !tips.isEmpty else { return nil }
    }
}

@MainActor
final class Learning: ObservableObject {
    static let shared = Learning()
    /// What you decided, by offer. Missing: not known yet, or not decided.
    @Published private(set) var kept: [Int: [Int]] = [:]
    private var asked: Set<Int> = []
    /// You have not said yet which of them you want.
    static func open(_ o: Offer?, _ kept: [Int: [Int]]) -> Bool { o.map { kept[$0.id] == nil && $0.kept == nil } ?? false }
    /// You may have answered it out loud, or on another device. What the server holds is what stands on the card.
    func look(_ id: Int) async {
        guard !Fixture.on, kept[id] == nil, asked.insert(id).inserted else { return }
        defer { asked.remove(id) }
        if let now = Offer(try? await SharedConfig.get("/v1/learn/\(id)") as? [String: Any])?.kept { withAnimation(Spring.answer) { kept[id] = now } }
    }
    func keep(_ o: Offer, _ which: Set<Int>) async -> String? {
        if Fixture.on { kept[o.id] = which.sorted(); return nil }
        do {
            let path = "/v1/learn/\(o.id)", mine = which.sorted()
            let r = try await SharedConfig.post(path, ["keep": which.count == o.tips.count ? "all" as Any : mine as Any], timeout: 60)
            var now = r["kept"] as? [Int]
            if now == nil { now = Offer(try? await SharedConfig.get(path) as? [String: Any])?.kept } // a server that only says yes
            withAnimation(Spring.answer) { kept[o.id] = now ?? mine }
            return nil
        } catch { return error.localizedDescription }
    }
    /// Nil with words: there was nothing in it to take.
    func read(link: String, text: String, pictures: [Data], agent: String?) async throws -> (offer: Offer?, say: String) {
        var body: [String: Any] = [:]
        if !link.isEmpty { body["link"] = link }
        if !text.isEmpty { body["text"] = String(text.prefix(20_000)) }
        if !pictures.isEmpty { body["pictures"] = pictures.map { $0.base64EncodedString() } }
        if let agent { body["agent"] = agent }
        let r = try await SharedConfig.post("/v1/learn", body, timeout: 120)
        return (Offer(r["offer"] as? [String: Any]), words(r["say"]))
    }
}

/// What could be taken from a post: a tick for each rule, and yes or no.
struct TipsCard: View {
    let offer: Offer
    @ObservedObject private var learning = Learning.shared
    @ObservedObject private var feed = HomeFeed.shared
    @State private var out: Set<Int> = [] // those you don't want
    @State private var busy = false
    @State private var why = ""
    private var kept: [Int]? { learning.kept[offer.id] ?? offer.kept }
    private var who: String { feed.agents.first { $0.slug == offer.to }?.name ?? "Wingman and all your agents" }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 1) {
                Text(offer.from.isEmpty ? "From your post" : "From " + offer.from).font(.body.weight(.medium)).lineLimit(2)
                Text("For " + who).font(.footnote).foregroundStyle(Palette.ink2)
            }
            if let kept { after(kept) } else { before }
            if !why.isEmpty { Text(why).font(.footnote).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
        }
        .padding(18).frame(maxWidth: .infinity, alignment: .leading).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .task { await learning.look(offer.id) }
    }
    @ViewBuilder private var before: some View {
        ForEach(offer.tips) { t in
            let on = !out.contains(t.n)
            Button { Haptics.tick(); withAnimation(Spring.snappy) { if on { out.insert(t.n) } else { out.remove(t.n) } } } label: { row(t, on: on) }
                .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
        }
        HStack(spacing: 8) {
            Button { keep(Set(offer.tips.map(\.n)).subtracting(out)) } label: { QuietLabel(text: "Keep these", filled: true) }.disabled(busy || out.count == offer.tips.count)
            Button { keep([]) } label: { QuietLabel(text: "None of it") }.disabled(busy)
        }
        .buttonStyle(Pressed())
    }
    @ViewBuilder private func after(_ kept: [Int]) -> some View {
        if kept.isEmpty { Text("None of it was kept.").font(.callout).foregroundStyle(Palette.ink2) }
        ForEach(offer.tips.filter { kept.contains($0.n) }) { t in
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: "checkmark").font(.footnote.weight(.bold)).foregroundStyle(Palette.good).frame(width: 24, height: 22).accessibilityHidden(true)
                Text(t.rule).font(.callout).fixedSize(horizontal: false, vertical: true)
            }
            .accessibilityElement(children: .combine).accessibilityValue("Kept")
        }
    }
    private func row(_ t: Offer.Tip, on: Bool) -> some View {
        HStack(alignment: .top, spacing: 12) {
            TickMark(on: on)
            VStack(alignment: .leading, spacing: 2) {
                Text(t.rule).font(.callout).foregroundStyle(on ? Palette.ink : Palette.ink2)
                if !t.why.isEmpty { Text(t.why).font(.footnote).foregroundStyle(Palette.ink2) }
            }
            .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .frame(minHeight: 44, alignment: .top).contentShape(Rectangle())
    }
    private func keep(_ which: Set<Int>) {
        busy = true; why = ""
        Task { why = await learning.keep(offer, which) ?? ""; busy = false; if why.isEmpty { Haptics.tick() } }
    }
}

/// Behind the plus: the post goes in here, and what could be taken from it comes out below.
struct LearnSheet: View {
    /// Who learns. Nil is Wingman and everybody.
    let agent: String?
    let done: () -> Void
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var learning = Learning.shared
    @State private var post = ""
    @State private var picked: [PhotosPickerItem] = []
    @State private var pictures: [Data] = []
    @State private var busy = false
    @State private var offer: Offer?
    @State private var said = ""
    @State private var why = ""
    /// The rules lie there and nothing is kept yet: a swipe must not lose them, and "Done" would not be true.
    private var open: Bool { Learning.open(offer, learning.kept) }
    private var clean: String { post.trimmingCharacters(in: .whitespacesAndNewlines) }
    /// Only an address, and nothing else.
    nonisolated static func link(_ s: String) -> Bool { !s.contains(where: \.isWhitespace) && ["http", "https"].contains(URL(string: s)?.scheme?.lowercased() ?? "") }
    private var name: String { feed.agents.first { $0.slug == agent }?.name ?? "Wingman" }

    var body: some View {
        NavigationStack {
            Listing {
                if let offer { Section { TipsCard(offer: offer).listRowInsets(EdgeInsets()).listRowBackground(Color.clear) } } else { form }
                if !said.isEmpty, offer == nil { Text(said).font(.callout) }
                if !why.isEmpty { Text(why).font(.callout).foregroundStyle(Palette.bad) }
            }
            .navigationTitle("Learn from a post").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if offer == nil {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: done) }
                    ToolbarItem(placement: .confirmationAction) { Button(busy ? "Reading" : "Read it", action: read).disabled(busy || clean.isEmpty && pictures.isEmpty) }
                } else { ToolbarItem(placement: .confirmationAction) { Button(open ? "Not now" : "Done", action: done) } }
            }
        }
        .tint(Palette.signal).presentationDetents([.medium, .large]).interactiveDismissDisabled(busy || open)
        .onChange(of: picked) { _, now in Task { await take(now) } }
    }
    @ViewBuilder private var form: some View {
        Section { TextField("Its link, or what it says", text: $post, axis: .vertical).lineLimit(1...8).textInputAutocapitalization(.never) } footer: { Footnote("Something you saw about how an agent should work. \(name) shows you what could be taken from it, and nothing changes until you keep it.") }
        Section {
            PhotosPicker(selection: $picked, maxSelectionCount: 4, matching: .images) { Label(pictures.isEmpty ? "Add a screenshot" : pictures.count == 1 ? "1 picture added" : "\(pictures.count) pictures added", systemImage: "photo") }
        }
    }
    private func take(_ items: [PhotosPickerItem]) async {
        var all: [Data] = []
        for one in items {
            guard let data = try? await one.loadTransferable(type: Data.self), let small = await Task.detached(priority: .userInitiated, operation: { WingmanPhoto.jpeg(data) }).value else { continue }
            all.append(small)
        }
        pictures = all
        why = all.count == items.count ? "" : "One of the pictures couldn’t be read."
    }
    private func read() {
        guard !LocalAnswer.on else { why = "Private is on, so nothing you send leaves this device. Turn it off in Settings, Your AIs."; return }
        busy = true; why = ""; said = ""
        let link = Self.link(clean)
        Task {
            defer { busy = false }
            do {
                let r = try await Learning.shared.read(link: link ? clean : "", text: link ? "" : clean, pictures: pictures, agent: agent)
                withAnimation(Spring.answer) { offer = r.offer; said = r.say }
                if let agent { await AgentChat.open(agent).load() }
            } catch { why = error.localizedDescription }
        }
    }
}

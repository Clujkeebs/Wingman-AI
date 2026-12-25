// What comes with an answer besides words: things to pick, tick, compare or read off. The server sends a small description and
// the app draws it, so a card can never run anything or load a page. Pictures come through your own server.
import SwiftUI

private func words(_ v: Any?) -> String { v as? String ?? "" }
private func web(_ v: Any?) -> URL? { (v as? String).flatMap { URL(string: $0) }.flatMap { $0.scheme == "https" ? $0 : nil } }

struct ShownCard: Identifiable, Equatable {
    struct Choice: Equatable { let title: String, note: String, value: String, picture: String, link: URL? }
    struct Fact: Equatable { let label: String, value: String, note: String, trend: String }
    struct Point: Equatable { let x: String, y: Double }
    struct Series: Equatable { let name: String, points: [Point] }
    struct Try: Equatable { let say: String, what: String }
    struct Said: Equatable { let name: String, model: String, text: String, why: String }
    struct Crew: Equatable { let slug: String, did: String, needs: String }
    enum What: Equatable {
        case choices([Choice], button: String), checklist([String]), table([String], [[String]]), facts([Fact])
        case chart(bars: Bool, unit: String, [Series]), mini(String), mail(String), file(Int), voices([Said]), tries([Try]), looks(String), agent(String), photos([String], count: Int), text(String), crew([Crew]), tips(Offer)
    }
    let id: Int, title: String, what: What, at: Date
    var ticked: Set<Int>, picked: Int?

    /// Reads {id, card: {kind, …}, state: {ticked, picked}, ts}. Nil for a kind this version cannot draw.
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? Int, let card = row["card"] as? [String: Any], let what = Self.what(card) else { return nil }
        self.id = id; self.what = what; title = words(card["title"])
        let state = row["state"] as? [String: Any] ?? [:]
        ticked = Set(state["ticked"] as? [Int] ?? []); picked = state["picked"] as? Int
        at = (row["ts"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } ?? Date()
    }
    private static func what(_ c: [String: Any]) -> What? {
        let items = c["items"] as? [[String: Any]] ?? []
        switch words(c["kind"]) {
        case "choices":
            let list = items.map { Choice(title: words($0["title"]), note: words($0["note"]), value: words($0["value"]), picture: web($0["picture"])?.absoluteString ?? "", link: web($0["link"])) }
            return list.isEmpty ? nil : .choices(list, button: words(c["button"]))
        case "checklist": return (c["items"] as? [String]).flatMap { $0.isEmpty ? nil : .checklist($0) }
        case "table":
            guard let columns = c["columns"] as? [String], let rows = c["rows"] as? [[String]], columns.count > 1 else { return nil }
            return .table(columns, rows.map { r in (0..<columns.count).map { $0 < r.count ? r[$0] : "" } })
        case "facts":
            let list = items.map { Fact(label: words($0["label"]), value: words($0["value"]), note: words($0["note"]), trend: words($0["trend"])) }
            return list.isEmpty ? nil : .facts(list)
        case "chart":
            let all = (c["series"] as? [[String: Any]] ?? []).map { s in
                Series(name: words(s["name"]), points: (s["points"] as? [[Any]] ?? []).compactMap { p in
                    guard p.count == 2, let x = p[0] as? String, let y = (p[1] as? NSNumber)?.doubleValue, y.isFinite else { return nil }
                    return Point(x: x, y: y)
                })
            }.filter { $0.points.count > 1 }
            return all.isEmpty ? nil : .chart(bars: words(c["type"]) == "bar", unit: words(c["unit"]), Array(all.prefix(4)))
        case "try":
            let list = items.map { Try(say: words($0["say"]), what: words($0["what"])) }.filter { !$0.say.isEmpty }
            return list.isEmpty ? nil : .tries(list)
        case "voices":
            let list = items.map { Said(name: words($0["name"]), model: words($0["model"]), text: words($0["text"]), why: words($0["why"])) }
            return list.isEmpty ? nil : .voices(list)
        case "looks": return words(c["id"]).isEmpty ? nil : .looks(words(c["id"]))
        case "agent": return words(c["slug"]).isEmpty ? nil : .agent(words(c["slug"]))
        case "text": return words(c["text"]).isEmpty ? nil : .text(words(c["text"]))
        case "mini": return words(c["slug"]).isEmpty ? nil : .mini(words(c["slug"]))
        case "mail": return words(c["thread"]).isEmpty ? nil : .mail(words(c["thread"]))
        case "file": return (c["id"] as? Int).map { .file($0) }
        case "crew":
            let list = (c["rows"] as? [[String: Any]] ?? []).map { Crew(slug: words($0["slug"]), did: words($0["did"]), needs: words($0["needs"])) }.filter { !$0.slug.isEmpty }
            return list.isEmpty ? nil : .crew(list)
        case "tips": return Offer(c).map { .tips($0) }
        case "photos":
            let ids = c["ids"] as? [String] ?? []
            return ids.isEmpty ? nil : .photos(ids, count: max(ids.count, c["count"] as? Int ?? 0))
        default: return nil
        }
    }
}

/// Every card this device knows, by the question it answers or the helper it came from.
@MainActor
final class Cards: ObservableObject {
    static let shared = Cards()
    @Published private var tasks: [Int: [ShownCard]] = [:]
    @Published private var helpers: [String: [ShownCard]] = [:]

    /// What an answer changed and can still turn around, by its task.
    @Published private(set) var undo: [Int: Int] = [:]
    func undo(task: Int, _ id: Int?) { if undo[task] != id { undo[task] = id } }
    func takeBack(task: Int) {
        guard let id = undo[task] else { return }
        undo[task] = nil
        Task {
            do { Brain.shared.notice = (try await SharedConfig.post("/v1/back/\(id)", [:]))["say"] as? String ?? "Taken back." }
            catch { undo[task] = id; Brain.shared.notice = error.localizedDescription }
        }
    }

    func of(task: Int?) -> [ShownCard] { task.flatMap { tasks[$0] } ?? [] }
    func of(helper: String) -> [ShownCard] { helpers[helper] ?? [] }

    /// One that just came in.
    func take(_ e: [String: Any]) {
        guard let card = ShownCard(e) else { return }
        if let task = e["task"] as? Int { put([card], task: task) }
        if let slug = e["agent"] as? String { helpers[slug] = Self.joined(helpers[slug] ?? [], [card]) }
        if case .file = card.what { Task { await Shelf.shared.load() } }
    }
    func put(_ rows: Any?, task: Int) { put((rows as? [[String: Any]] ?? []).compactMap(ShownCard.init), task: task) }
    private func put(_ cards: [ShownCard], task: Int) {
        guard !cards.isEmpty else { return }
        let now = Self.joined(tasks[task] ?? [], cards)
        if now != tasks[task] { tasks[task] = now }
    }
    func put(_ rows: Any?, helper: String) {
        let now = (rows as? [[String: Any]] ?? []).compactMap(ShownCard.init)
        if now != helpers[helper] ?? [] { helpers[helper] = now }
    }
    static func joined(_ old: [ShownCard], _ new: [ShownCard]) -> [ShownCard] {
        (old.filter { o in !new.contains { $0.id == o.id } } + new).sorted { $0.id < $1.id }
    }
    func forget() { tasks = [:]; helpers = [:]; undo = [:] }

    /// Ticked or picked: it shows at once, and on your other devices the next time they look.
    func mark(_ card: ShownCard, ticked: Set<Int>? = nil, picked: Int? = nil) {
        var now = card
        if let ticked { now.ticked = ticked }
        if let picked { now.picked = picked }
        for (k, list) in tasks where list.contains(where: { $0.id == card.id }) { tasks[k] = Self.joined(list, [now]) }
        for (k, list) in helpers where list.contains(where: { $0.id == card.id }) { helpers[k] = Self.joined(list, [now]) }
        guard !Fixture.on else { return }
        var body: [String: Any] = [:]
        if let ticked { body["ticked"] = ticked.sorted() }
        if let picked { body["picked"] = picked }
        Task {
            do { _ = try await SharedConfig.post("/v1/cards/\(card.id)", body) }
            catch { Brain.shared.notice = "That tick wasn’t saved. " + error.localizedDescription }
        }
    }
}

// MARK: - On the page

/// The cards of one answer. `helper` is who gets your pick. Nil is Wingman.
struct CardStack: View {
    let cards: [ShownCard]
    var helper: String?
    var body: some View {
        if !cards.isEmpty { VStack(alignment: .leading, spacing: 16) { ForEach(cards) { CardView(card: $0, helper: helper) } }.frame(maxWidth: .infinity, alignment: .leading) }
    }
}

struct CardView: View {
    let card: ShownCard
    var helper: String?
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !card.title.isEmpty { Text(card.title).headline3().fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader) }
            switch card.what {
            case .choices(let list, let button): ChoicesCard(card: card, list: list, button: button, helper: helper)
            case .checklist(let items): ChecklistCard(card: card, items: items)
            case .table(let columns, let rows): TableCard(columns: columns, rows: rows)
            case .facts(let list): FactsCard(list: list)
            case .chart(let bars, let unit, let series): ChartCard(bars: bars, unit: unit, series: series)
            case .mini(let slug): MiniCard(slug: slug)
            case .mail(let thread): MailCard(thread: thread)
            case .file(let id): FileCard(id: id)
            case .voices(let list): RoundCard(list: list)
            case .tries(let list): TryCard(list: list)
            case .looks(let id): LooksCard(id: id)
            case .agent(let slug): AgentLine(slug: slug)
            case .photos(let ids, let count): PhotosCard(ids: ids, count: count)
            case .text(let text): TextCard(text: text)
            case .crew(let rows): CrewCard(rows: rows)
            case .tips(let offer): TipsCard(offer: offer)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Who took it on, under the answer that says so: what that agent is doing right now, and a tap to its own page.
struct AgentLine: View {
    let slug: String
    @EnvironmentObject private var brain: Brain
    @ObservedObject private var feed = HomeFeed.shared
    var body: some View {
        if let a = feed.agents.first(where: { $0.slug == slug }) {
            Button { Stage.shared.go(.agent(slug)) } label: {
                HStack(spacing: 14) {
                    AgentFace(agent: a, size: 42, behind: Palette.card)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(a.name).font(.body.weight(.medium)).lineLimit(1)
                        Text(Doing.of(a, brain)).font(.subheadline).foregroundStyle(a.waiting ? Palette.holdText : Palette.ink2).lineLimit(2).multilineTextAlignment(.leading).contentTransition(.opacity)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2)
                }
                .padding(.horizontal, 16).padding(.vertical, 12).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }
}

/// Who did what, and what needs you: a table where there is room for one, else one under the other. A tap opens the agent.
private struct CrewCard: View {
    let rows: [ShownCard.Crew]
    @ObservedObject private var feed = HomeFeed.shared
    @Environment(\.dynamicTypeSize) private var type
    var body: some View {
        Group {
            if type.isAccessibilitySize { list } else { ViewThatFits(in: .horizontal) { table.frame(minWidth: 470, idealWidth: 470, maxWidth: .infinity); list } }
        }
        .padding(.horizontal, 18).padding(.vertical, 8).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
    private var table: some View {
        VStack(spacing: 0) {
            line { Text("Agent") } did: { Text("What it did") } needs: { Text("Needs you") }.font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2).padding(.vertical, 8)
            ForEach(rows, id: \.slug) { r in
                Palette.line.frame(height: 1)
                open(r) { line { who(r) } did: { Text(r.did) } needs: { needs(r) }.font(.callout).padding(.vertical, 10) }
            }
        }
    }
    private func line<A: View, B: View, C: View>(@ViewBuilder _ who: () -> A, @ViewBuilder did: () -> B, @ViewBuilder needs: () -> C) -> some View {
        HStack(alignment: .top, spacing: 14) {
            who().frame(width: 132, alignment: .leading)
            did().frame(maxWidth: .infinity, alignment: .leading)
            needs().frame(width: 124, alignment: .leading)
        }
        .multilineTextAlignment(.leading)
    }
    private var list: some View {
        VStack(spacing: 0) {
            ForEach(rows, id: \.slug) { r in
                if r != rows.first { Palette.line.frame(height: 1) }
                open(r) {
                    VStack(alignment: .leading, spacing: 4) { who(r); Text(r.did); if !r.needs.isEmpty { needs(r) } }
                        .font(.callout).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 12)
                }
            }
        }
    }
    private func agent(_ r: ShownCard.Crew) -> AgentItem? { feed.agents.first { $0.slug == r.slug } }
    private func who(_ r: ShownCard.Crew) -> some View {
        HStack(spacing: 8) {
            if let a = agent(r) { AgentFace(agent: a, size: 26, behind: Palette.card, plain: true) }
            Text(agent(r)?.name ?? r.slug.capitalized).fontWeight(.medium).lineLimit(2)
        }
    }
    private func needs(_ r: ShownCard.Crew) -> some View {
        Text(r.needs.isEmpty ? "Nothing" : r.needs).foregroundStyle(r.needs.isEmpty ? Palette.ink2 : Palette.holdText).fontWeight(r.needs.isEmpty ? .regular : .medium)
    }
    private func open<L: View>(_ r: ShownCard.Crew, @ViewBuilder _ label: () -> L) -> some View {
        let words = label()
        return Button { Stage.shared.go(.agent(r.slug)) } label: { words.fixedSize(horizontal: false, vertical: true).contentShape(Rectangle()) }
            .buttonStyle(.plain).disabled(agent(r) == nil).accessibilityElement(children: .combine).accessibilityAddTraits(.isButton)
    }
}

/// Tap one, then say yes to it. Nothing is bought or booked by a tap: it tells Wingman, or the agent, which one you want.
private struct ChoicesCard: View {
    let card: ShownCard, list: [ShownCard.Choice], button: String, helper: String?
    @State private var aimed: Int?
    @Environment(\.openURL) private var openURL
    private var chosen: Int? { card.picked ?? aimed }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(list.enumerated()), id: \.offset) { i, one in row(i, one) }
        }
    }
    private func row(_ i: Int, _ one: ShownCard.Choice) -> some View {
        let on = chosen == i, done = card.picked == i
        return VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 14) {
                if !one.picture.isEmpty { WebPicture(address: one.picture).frame(width: on ? 88 : 64, height: on ? 88 : 64).clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous)) }
                VStack(alignment: .leading, spacing: 2) {
                    Text(one.title).font(.body.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                    if !one.note.isEmpty { Text(one.note).font(.subheadline).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
                }
                Spacer(minLength: 8)
                if done { Image(systemName: "checkmark").font(.body.weight(.bold)).foregroundStyle(Palette.signal).accessibilityLabel("Your pick") }
                if !one.value.isEmpty { Text(one.value).font(.title3.weight(.bold).monospacedDigit()).lineLimit(1) }
            }
            if on, !done {
                HStack(spacing: 10) {
                    Button { pick(i, one) } label: { QuietLabel(text: button.isEmpty ? "Take this one" : button, filled: true) }
                    if let link = one.link { Button { openURL(link) } label: { QuietLabel(text: "Look at it") } }
                }
                .buttonStyle(Pressed())
            }
        }
        .padding(.vertical, 12).padding(.horizontal, 14)
        .background(on ? Palette.you : .clear, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).padding(.horizontal, -14)
        .contentShape(Rectangle()).onTapGesture { if card.picked == nil { Haptics.tick(); withAnimation(Spring.answer) { aimed = aimed == i ? nil : i } } }
        .accessibilityElement(children: .combine).accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
    }
    private func pick(_ i: Int, _ one: ShownCard.Choice) {
        Haptics.tick()
        withAnimation(Spring.answer) { Cards.shared.mark(card, picked: i) }
        let said = (button.isEmpty ? "I take this one" : button) + ": " + one.title + (one.value.isEmpty ? "" : ", " + one.value)
        guard !Fixture.on else { return }
        if let helper { Task { await AgentChat.open(helper).say(said) } } else { Brain.shared.say(said) }
    }
}

private struct ChecklistCard: View {
    let card: ShownCard, items: [String]
    private var left: Int { items.indices.filter { !card.ticked.contains($0) }.count }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.offset) { i, text in
                let on = card.ticked.contains(i)
                Button { toggle(i) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 14) {
                        TickMark(on: on)
                        Text(text).strikethrough(on, color: Palette.ink2).foregroundStyle(on ? Palette.ink2 : Palette.ink).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                    }
                    .frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
            }
            Text(left == 0 ? "All done" : "\(left) left").font(.footnote).foregroundStyle(Palette.ink2).padding(.top, 6)
        }
    }
    private func toggle(_ i: Int) {
        Haptics.tick()
        var now = card.ticked
        if now.contains(i) { now.remove(i) } else { now.insert(i) }
        withAnimation(Spring.answer) { Cards.shared.mark(card, ticked: now) }
    }
}

/// The round box in front of something to do.
struct TickMark: View {
    let on: Bool
    var color = Palette.accent
    var body: some View {
        ZStack {
            Circle().strokeBorder(on ? color : Palette.ink2, lineWidth: 2.5)
            if on { Circle().fill(color); Image(systemName: "checkmark").font(.caption.weight(.heavy)).foregroundStyle(Palette.page) }
        }
        .frame(width: 24, height: 24).alignmentGuide(.firstTextBaseline) { d in d[.bottom] - 6 }.accessibilityHidden(true)
    }
}

/// Something written for you to use elsewhere: whole, to copy or send on. A long one starts folded.
private struct TextCard: View {
    let text: String
    @State private var whole = false
    @State private var copied = false
    private var long: Bool { text.count > 900 || text.filter(\.isNewline).count > 14 }
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(text).font(.body).lineSpacing(3).textSelection(.enabled).lineLimit(long && !whole ? 12 : nil)
                .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 10) {
                Button { copy() } label: { QuietLabel(text: copied ? "Copied" : "Copy", filled: true) }
                ShareLink(item: text) { QuietLabel(text: "Send") }
                if long { Button { withAnimation(Spring.answer) { whole.toggle() } } label: { QuietLabel(text: whole ? "Less" : "All of it") } }
            }
            .buttonStyle(Pressed())
        }
        .padding(20).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
    private func copy() {
        Haptics.tick()
        UIPasteboard.general.string = text
        copied = true
        Task { try? await Task.sleep(for: .seconds(2)); copied = false }
    }
}

struct TableCard: View {
    let columns: [String], rows: [[String]]
    /// A column of numbers stands on the right, so its digits line up.
    private func numbers(_ c: Int) -> Bool { c > 0 && rows.allSatisfy { r in r[c].isEmpty || r[c].first.map { $0.isNumber || "$€£+-−~".contains($0) } == true } }
    var body: some View {
        let grid = Grid(alignment: .leading, horizontalSpacing: 20, verticalSpacing: 0) {
            GridRow { ForEach(columns.indices, id: \.self) { c in Text(columns[c]).font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2).gridColumnAlignment(numbers(c) ? .trailing : .leading).padding(.bottom, 8) } }
            ForEach(rows.indices, id: \.self) { r in
                Rectangle().fill(Palette.line).frame(height: 1).gridCellUnsizedAxes(.horizontal)
                GridRow { ForEach(columns.indices, id: \.self) { c in cell(rows[r][c], first: c == 0, right: numbers(c)) } }
            }
        }
        ViewThatFits(in: .horizontal) { grid; ScrollView(.horizontal, showsIndicators: false) { grid } }
    }
    private func cell(_ text: String, first: Bool, right: Bool) -> some View {
        Text(text).font(first ? .callout.weight(.semibold) : .callout.monospacedDigit()).padding(.vertical, 10).frame(maxWidth: 260, alignment: right ? .trailing : .leading).fixedSize(horizontal: false, vertical: true)
    }
}

/// A few numbers to read off, the value large and its name under it.
private struct FactsCard: View {
    let list: [ShownCard.Fact]
    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 20, alignment: .topLeading)], alignment: .leading, spacing: 20) {
            ForEach(Array(list.enumerated()), id: \.offset) { _, f in
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(f.value).headline2().lineLimit(1).minimumScaleFactor(0.6)
                        if let icon = Self.arrow(f.trend) { Image(systemName: icon).font(.callout.weight(.bold)).foregroundStyle(Palette.ink2).accessibilityLabel(f.trend) }
                    }
                    Text(f.label).font(.subheadline.weight(.medium))
                    if !f.note.isEmpty { Text(f.note).font(.footnote).foregroundStyle(Palette.ink2) }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
    static func arrow(_ trend: String) -> String? { trend == "up" ? "arrow.up.right" : trend == "down" ? "arrow.down.right" : trend == "flat" ? "arrow.right" : nil }
}

/// A picture from the web, fetched by your server so the page it lies on never learns about you.
struct WebPicture: View {
    let address: String
    /// What stands there until it has come.
    var empty = Palette.card
    /// True once it is there.
    var here: Binding<Bool> = .constant(false)
    @State private var picture: UIImage?
    private static let kept = NSCache<NSString, UIImage>()
    var body: some View {
        Color.clear.overlay {
            if let picture { Image(uiImage: picture).resizable().scaledToFill() } else { empty }
        }
        .clipped().accessibilityHidden(true)
        .task(id: address) { await load() }
    }
    private func load() async {
        if let there = Self.kept.object(forKey: address as NSString) { picture = there; here.wrappedValue = true; return }
        guard !Fixture.on, let q = address.addingPercentEncoding(withAllowedCharacters: .alphanumerics), let data = try? await SharedConfig.bytes("/v1/picture?u=" + q) else { return }
        let small = await Task.detached(priority: .utility) { UIImage(data: data)?.preparingThumbnail(of: CGSize(width: 300, height: 300)) ?? UIImage(data: data) }.value
        guard let small, !Task.isCancelled else { return }
        Self.kept.setObject(small, forKey: address as NSString); picture = small; here.wrappedValue = true
    }
}

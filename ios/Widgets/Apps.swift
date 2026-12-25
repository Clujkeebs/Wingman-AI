// Your small apps and what waits for you, on the Home Screen and the Lock Screen. A widget asks the server itself, so it is right
// also when Wingman was not opened for days. Ticking something off works from here.
import AppIntents
import SwiftUI
import WidgetKit

/// As in the app: quiet, with the colour of a small app in its sign.
private enum Quiet {
    static let back = pair(0xFFFFFF, 0x1F1F23), ink = pair(0x131316, 0xF4F4F2), ink2 = pair(0x6B6B73, 0xA0A0A8)
    static func sign(_ name: String) -> Color {
        switch name {
        case "red": return pair(0xB24927, 0xF5C9B5)
        case "orange": return pair(0xB34F0B, 0xFFD3AE)
        case "yellow": return pair(0x8A6500, 0xFFEDB0)
        case "green": return pair(0x0B7F42, 0xB6EBC9)
        case "blue": return pair(0x2F5BFF, 0xB9C9FF)
        case "teal": return pair(0x077F8A, 0xB3ECEF)
        case "pink": return pair(0xC61D50, 0xFFC2D2)
        default: return pair(0x6232CF, 0xD8C8FF)
        }
    }
}

/// As much of a small app as fits on a widget.
struct WidgetMini {
    struct Row: Identifiable { let id: Int, title: String, value: String }
    struct Total { let label: String, value: String }
    let slug: String, title: String, icon: String, color: String, done: String
    let totals: [Total], rows: [Row]
    var link: URL? { URL(string: "wingman://open?mini=" + slug) }

    init?(_ r: [String: Any]) {
        guard let slug = r["slug"] as? String, let title = r["title"] as? String, let show = r["show"] as? [String: Any], let name = show["title"] as? String else { return nil }
        let currency = r["currency"] as? String ?? "USD", fields = r["fields"] as? [[String: Any]] ?? []
        func money(_ n: Double) -> String { n.formatted(.currency(code: currency).precision(.fractionLength(n == n.rounded() ? 0 : 2))) }
        func plain(_ n: Double) -> String { n.formatted(.number.precision(.fractionLength(0...2))) }
        self.slug = slug; self.title = title; icon = r["icon"] as? String ?? ""; color = r["color"] as? String ?? ""; done = show["done"] as? String ?? ""
        var sums = (r["totals"] as? [[String: Any]] ?? []).compactMap { t -> Total? in
            guard let label = t["label"] as? String, let v = (t["value"] as? NSNumber)?.doubleValue else { return nil }
            return Total(label: label, value: t["type"] as? String == "money" ? money(v) : plain(v))
        }
        if sums.isEmpty { let n = r["count"] as? Int ?? 0, one = r["one"] as? String ?? "entry"; sums = [Total(label: n == 1 ? one : one + "s", value: String(n))] }
        totals = sums
        let value = show["value"] as? String ?? "", isMoney = fields.first { $0["key"] as? String == value }?["type"] as? String == "money", tick = done
        rows = (r["rows"] as? [[String: Any]] ?? []).compactMap { x -> Row? in
            guard let id = x["id"] as? Int, let data = x["data"] as? [String: Any] else { return nil }
            if !tick.isEmpty, data[tick] as? Bool == true { return nil }
            let n = (data[value] as? NSNumber)?.doubleValue
            return Row(id: id, title: data[name] as? String ?? "", value: n.map { isMoney ? money($0) : plain($0) } ?? data[value] as? String ?? "")
        }
    }
}

// MARK: - Which one

struct MiniChoice: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Small app"
    static var defaultQuery = MiniQuery()
    // One on each line: Apple's tool that reads intents out of the source cannot take two in one.
    var id: String
    var name: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
    static func all() async -> [MiniChoice] {
        ((try? await SharedConfig.get("/v1/minis", timeout: 12)) as? [[String: Any]] ?? []).compactMap { r in
            guard let slug = r["slug"] as? String, let title = r["title"] as? String else { return nil }
            return MiniChoice(id: slug, name: title)
        }
    }
}
struct MiniQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [MiniChoice] { await MiniChoice.all().filter { identifiers.contains($0.id) } }
    func suggestedEntities() async throws -> [MiniChoice] { await MiniChoice.all() }
    func defaultResult() async -> MiniChoice? { await MiniChoice.all().first }
}
struct PickMiniIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Choose an app"
    @Parameter(title: "App") var app: MiniChoice?
}

/// Ticks one entry off. Only that field of that entry is changed.
struct TickEntryIntent: AppIntent {
    static var title: LocalizedStringResource = "Tick Off"
    static var isDiscoverable = false
    @Parameter(title: "App") var app: String
    @Parameter(title: "Entry") var entry: Int
    @Parameter(title: "Field") var field: String
    init() {}
    init(app: String, entry: Int, field: String) { self.app = app; self.entry = entry; self.field = field }
    func perform() async throws -> some IntentResult {
        _ = try await SharedConfig.post("/v1/minis/\(app)/rows/\(entry)", [field: true], timeout: 12)
        return .result()
    }
}

struct MiniEntry: TimelineEntry { let date: Date, mini: WidgetMini?, note: String }
struct MiniProvider: AppIntentTimelineProvider {
    private func now(_ pick: PickMiniIntent) async -> MiniEntry {
        guard SharedConfig.configured else { return MiniEntry(date: .now, mini: nil, note: SharedConfig.alone ? "This needs a Wingman server" : "Open Wingman to connect") }
        var slug = pick.app?.id
        if slug == nil { slug = await MiniChoice.all().first?.id }
        guard let slug else { return MiniEntry(date: .now, mini: nil, note: "Say “make me an app that…” and it shows up here") }
        guard let r = try? await SharedConfig.get("/v1/minis/" + slug, timeout: 12) as? [String: Any], let mini = WidgetMini(r) else { return MiniEntry(date: .now, mini: nil, note: "That app didn’t answer") }
        return MiniEntry(date: .now, mini: mini, note: "")
    }
    func placeholder(in context: Context) -> MiniEntry { MiniEntry(date: .now, mini: nil, note: "") }
    func snapshot(for configuration: PickMiniIntent, in context: Context) async -> MiniEntry { await now(configuration) }
    func timeline(for configuration: PickMiniIntent, in context: Context) async -> Timeline<MiniEntry> {
        let entry = await now(configuration)
        // After a failure it asks again sooner. The app reloads it whenever something changes.
        return Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(entry.mini == nil ? 600 : 2700)))
    }
}

struct MiniWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "WingmanApps", intent: PickMiniIntent.self, provider: MiniProvider()) { MiniWidgetView(entry: $0) }
            .configurationDisplayName("Your small apps").description("The numbers of an app you asked Wingman for.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
    }
}

private struct MiniWidgetView: View {
    let entry: MiniEntry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        if let m = entry.mini { filled(m) } else {
            Text(entry.note).font(.subheadline.weight(.medium)).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading).containerBackground(.fill.tertiary, for: .widget)
        }
    }
    @ViewBuilder private func filled(_ m: WidgetMini) -> some View {
        let top = m.totals[0]
        switch family {
        case .accessoryInline: Text(m.title + ": " + top.value)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 0) {
                Text(m.title).font(.headline).lineLimit(1)
                Text(top.value).font(.title2.weight(.bold)).lineLimit(1).minimumScaleFactor(0.6)
                Text(top.label).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading).containerBackground(.clear, for: .widget).widgetURL(m.link)
        case .systemMedium:
            HStack(alignment: .top, spacing: 20) {
                numbers(m).frame(maxWidth: .infinity, alignment: .leading)
                side(m).frame(maxWidth: .infinity, alignment: .leading)
            }
            .foregroundStyle(Quiet.ink).containerBackground(Quiet.back, for: .widget).widgetURL(m.link)
        default: numbers(m).foregroundStyle(Quiet.ink).containerBackground(Quiet.back, for: .widget).widgetURL(m.link)
        }
    }
    private func numbers(_ m: WidgetMini) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 6) {
                Text(m.title).font(.subheadline.weight(.medium)).lineLimit(2)
                Spacer(minLength: 0)
                Image(systemName: UIImage(systemName: m.icon) == nil ? "square.grid.2x2.fill" : m.icon).font(.footnote.weight(.semibold)).foregroundStyle(Quiet.sign(m.color)).accessibilityHidden(true)
            }
            Spacer(minLength: 6)
            Text(m.totals[0].value).font(.system(size: 34, weight: .semibold)).tracking(-0.9).lineLimit(1).minimumScaleFactor(0.5).contentTransition(.numericText())
            Text(m.totals[0].label).font(.footnote.weight(.medium)).foregroundStyle(Quiet.ink2).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    /// What is still to do, to tick off here. Without that, the other numbers.
    @ViewBuilder private func side(_ m: WidgetMini) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            if !m.done.isEmpty, !m.rows.isEmpty {
                ForEach(m.rows.prefix(4)) { r in
                    Button(intent: TickEntryIntent(app: m.slug, entry: r.id, field: m.done)) {
                        HStack(spacing: 8) {
                            Circle().strokeBorder(Quiet.ink2, lineWidth: 2).frame(width: 18, height: 18)
                            Text(r.title).font(.footnote.weight(.semibold)).lineLimit(1)
                            Spacer(minLength: 4)
                            Text(r.value).font(.footnote.monospacedDigit()).foregroundStyle(Quiet.ink2).lineLimit(1)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).accessibilityLabel("Tick off \(r.title)")
                }
            } else {
                ForEach(m.totals.dropFirst().prefix(3), id: \.label) { t in
                    VStack(alignment: .leading, spacing: 0) {
                        Text(t.value).font(.headline).lineLimit(1)
                        Text(t.label).font(.caption).foregroundStyle(Quiet.ink2).lineLimit(1)
                    }
                }
            }
            Spacer(minLength: 0)
        }
    }
}

// MARK: - What waits

struct WaitingEntry: TimelineEntry {
    struct Line: Identifiable { let id: String, icon: String, text: String, link: String }
    let date: Date, lines: [Line], note: String
}
struct WaitingProvider: TimelineProvider {
    /// Questions first, then the mail, then what is open. Never the words of a mail: a widget can be read over your shoulder.
    static func lines(_ home: [String: Any]) -> [WaitingEntry.Line] {
        typealias Line = WaitingEntry.Line
        let agents = home["agents"] as? [[String: Any]] ?? []
        var out: [Line] = agents.compactMap { a in
            guard let slug = a["slug"] as? String, let name = a["name"] as? String, a["status"] as? String == "waiting" else { return nil }
            return Line(id: "a" + slug, icon: "questionmark.bubble.fill", text: "\(name) needs your answer", link: "agent=" + slug)
        }
        let mail = (home["mail"] as? [String: Any])?["open"] as? Int ?? 0, tact = home["tact"] as? [String: Any]
        if mail > 0 { out.append(Line(id: "mail", icon: "envelope.fill", text: mail == 1 ? "1 reply is ready" : "\(mail) replies are ready", link: "corner=mail")) }
        let yours = tact?["yours"] as? Int ?? 0
        if yours > 0 { out.append(Line(id: "tact", icon: "arrow.triangle.branch", text: yours == 1 ? "1 thing only you can do" : "\(yours) things only you can do", link: "corner=tact")) }
        out += agents.compactMap { a in
            guard let slug = a["slug"] as? String, let name = a["name"] as? String, a["status"] as? String == "working" else { return nil }
            return Line(id: "w" + slug, icon: "circle.dotted", text: "\(name) is working", link: "agent=" + slug)
        }
        return out
    }
    private func now() async -> WaitingEntry {
        guard SharedConfig.configured else { return WaitingEntry(date: .now, lines: [], note: SharedConfig.alone ? "This needs a Wingman server" : "Open Wingman to connect") }
        guard let home = try? await SharedConfig.get("/v1/home", timeout: 12) as? [String: Any] else { return WaitingEntry(date: .now, lines: [], note: "Wingman didn’t answer") }
        return WaitingEntry(date: .now, lines: Self.lines(home), note: "Nothing needs you")
    }
    func placeholder(in context: Context) -> WaitingEntry { WaitingEntry(date: .now, lines: [], note: "") }
    func getSnapshot(in context: Context, completion: @escaping (WaitingEntry) -> Void) { Task { completion(await now()) } }
    func getTimeline(in context: Context, completion: @escaping (Timeline<WaitingEntry>) -> Void) {
        Task { completion(Timeline(entries: [await now()], policy: .after(.now.addingTimeInterval(1800)))) }
    }
}

struct WaitingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "WingmanWaiting", provider: WaitingProvider()) { WaitingView(entry: $0) }
            .configurationDisplayName("What waits for you").description("Questions, replies and what your agents are doing.")
            .supportedFamilies([.systemMedium, .systemSmall, .accessoryRectangular])
    }
}

private struct WaitingView: View {
    let entry: WaitingEntry
    @Environment(\.widgetFamily) private var family
    private var most: Int { family == .systemMedium ? 4 : family == .systemSmall ? 3 : 2 }
    var body: some View {
        let small = family == .accessoryRectangular
        VStack(alignment: .leading, spacing: small ? 2 : 0) {
            if entry.lines.isEmpty { Text(entry.note).font(small ? .headline : .title3.weight(.semibold)) }
            ForEach(entry.lines.prefix(most)) { l in
                Link(destination: URL(string: "wingman://open?" + l.link)!) {
                    HStack(spacing: 12) {
                        Image(systemName: l.icon).font(.footnote.weight(.semibold)).foregroundStyle(small ? AnyShapeStyle(.primary) : AnyShapeStyle(accent)).frame(width: 20)
                        Text(l.text).font(small ? .caption.weight(.semibold) : .subheadline.weight(.semibold)).lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .frame(maxHeight: .infinity)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .containerBackground(.fill.tertiary, for: .widget)
        .widgetURL(entry.lines.first.flatMap { URL(string: "wingman://open?" + $0.link) })
    }
}

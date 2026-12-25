// How much of your plan is used, and who used it: two thin bars and one line.
import SwiftUI

private func moment(_ v: Any?) -> Date? { (v as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) } }
private func words(_ v: Any?) -> String { (v as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

struct UsageInfo: Equatable {
    struct Window: Equatable {
        /// 0 to 1.
        let used: Double, resets: Date?
        init?(_ v: Any?) {
            guard let r = v as? [String: Any], let used = (r["used"] as? NSNumber)?.doubleValue, used.isFinite else { return nil }
            self.used = min(1, max(0, used / 100)); resets = moment(r["resets"])
        }
        var percent: String { "\(Int((used * 100).rounded()))%" }
    }
    struct Worker: Equatable, Identifiable {
        let slug: String, name: String, runs: Int, tokens: Int
        var id: String { slug }
    }
    let plan: String, day: Window?, week: Window?, workers: [Worker]
    /// Tact counts its own calls. Nil without a limit.
    let tact: (used: Int, limit: Int)?
    /// One that is used up, and until when.
    let limited: (ai: String, until: Date?)?
    init(_ r: [String: Any]) {
        let p = r["plan"] as? [String: Any]
        plan = words(p?["name"]); day = Window(p?["day"]); week = Window(p?["week"])
        workers = (r["agents"] as? [[String: Any]] ?? []).compactMap { a in
            guard let slug = a["slug"] as? String, let name = a["name"] as? String else { return nil }
            return Worker(slug: slug, name: name, runs: a["runs"] as? Int ?? 0, tokens: a["tokens"] as? Int ?? 0)
        }.filter { $0.runs > 0 }.sorted { ($0.tokens, $0.runs) > ($1.tokens, $1.runs) }
        let t = r["tact"] as? [String: Any]
        if let used = t?["used"] as? Int, let limit = t?["limit"] as? Int, limit > 0, t?["unlimited"] as? Bool != true { tact = (used, limit) } else { tact = nil }
        limited = (r["limited"] as? [String: Any]).flatMap { l in words(l["ai"]).isEmpty ? nil : (words(l["ai"]), moment(l["until"])) }
    }
    static func == (a: UsageInfo, b: UsageInfo) -> Bool {
        a.plan == b.plan && a.day == b.day && a.week == b.week && a.workers == b.workers && a.tact?.used == b.tact?.used && a.tact?.limit == b.tact?.limit && a.limited?.ai == b.limited?.ai && a.limited?.until == b.limited?.until
    }
    var empty: Bool { day == nil && week == nil && workers.isEmpty && tact == nil && limited == nil }
    /// "Most today: Scout with 12 runs, then Inbox with 8."
    var most: String {
        guard let first = workers.first else { return "" }
        let runs = "\(first.runs) \(first.runs == 1 ? "run" : "runs")"
        return "Most today: \(first.name) with \(runs)" + (workers.count > 1 ? ", then \(workers[1].name) with \(workers[1].runs)" : "")
    }
}

@MainActor
final class Usage: ObservableObject {
    static let shared = Usage()
    /// Nil: this server doesn't count.
    @Published private(set) var now: UsageInfo?
    func take(_ r: [String: Any]) { let next = UsageInfo(r); if next != now { now = next } }
    func load() async {
        guard !Fixture.on, SharedConfig.configured, let r = try? await SharedConfig.get("/v1/usage") as? [String: Any] else { return }
        take(r)
    }
    func forget() { now = nil }
}

struct UsageBars: View {
    let info: UsageInfo
    /// Only the bars, where there is something else to look at.
    var short = false
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let day = info.day { bar("Today’s window", day) }
            if let week = info.week { bar("This week", week) }
            if let l = info.limited { line("\(l.ai) is used up" + (l.until.map { " until " + AgentItem.said($0, now: Fixture.now ?? Date()) } ?? "") + ".", strong: true) }
            if !short {
                if let t = info.tact { line("Tact: \(t.used) of \(t.limit) used") }
                if !info.most.isEmpty { line(info.most) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    private func line(_ text: String, strong: Bool = false) -> some View {
        Text(text).font(.footnote).foregroundStyle(strong ? Palette.holdText : Palette.ink2).fixedSize(horizontal: false, vertical: true)
    }
    private func bar(_ name: String, _ w: UsageInfo.Window) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(name).font(.subheadline.weight(.medium))
                Spacer(minLength: 8)
                Text(w.percent).font(.subheadline.monospacedDigit()).foregroundStyle(w.used >= 0.9 ? Palette.holdText : Palette.ink2)
            }
            ProgressView(value: w.used).tint(w.used >= 0.9 ? Palette.hold : Palette.ink2).accessibilityHidden(true)
            if let at = w.resets { Text("Starts again " + AgentItem.spell(at)).font(.footnote).foregroundStyle(Palette.ink2) }
        }
        .accessibilityElement(children: .combine)
    }
}

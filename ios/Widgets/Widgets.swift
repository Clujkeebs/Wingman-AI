// Widget extension: Lock Screen Live Activity + Dynamic Island, a home-screen widget, and a Control
// Center control. All fire the shared intents (talk / stop).
import WidgetKit
import SwiftUI
import ActivityKit
import AppIntents

@main
struct WingmanWidgetsBundle: WidgetBundle {
    var body: some Widget {
        WingmanLiveActivity()
        WingmanHomeWidget()
        WaitingWidget()
        MiniWidget()
        WingmanControl()
    }
}

private func hex(_ v: UInt32) -> Color { Color(red: Double(v >> 16 & 255) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255) }
/// The main button, as in the app: near-black by day, near-white by night, and the words on it.
let button = pair(0x131316, 0xF4F4F2), buttonText = pair(0xFFFFFF, 0x131316), accent = pair(0x2F5BFF, 0x7C97FF), holds = pair(0xF08A00, 0xFFB454)
func pair(_ light: UInt32, _ dark: UInt32) -> Color {
    Color(uiColor: UIColor { t in
        let v = t.userInterfaceStyle == .dark ? dark : light
        return UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    })
}

/// One of the two wings, in a box of 100 by 100: root, how high it rises, top, tip, how far it falls, lower edge, heel. The same as in the app.
private struct Leaf: Shape {
    let x: CGFloat, y: CGFloat, rise: CGFloat, top: CGFloat, tip: CGFloat, fall: CGFloat, base: CGFloat, heel: CGFloat
    static let big = Leaf(x: 15.6, y: 54.3, rise: 33.7, top: 21.6, tip: 82.7, fall: 43.9, base: 54.3, heel: 39.7)
    static let small = Leaf(x: 34.5, y: 79.2, rise: 63.7, top: 57.7, tip: 82.7, fall: 71.5, base: 79.2, heel: 50.9)
    func path(in r: CGRect) -> Path {
        let k = r.width / 100
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: r.minX + x * k, y: r.minY + y * k) }
        let w = tip - x
        return Path {
            $0.move(to: p(x, y))
            $0.addCurve(to: p(tip, top), control1: p(x, rise), control2: p(x + w * 0.27, top))
            $0.addCurve(to: p(heel, base), control1: p(tip, fall), control2: p(x + w * 0.72, base))
            $0.closeSubpath()
        }
    }
}

/// Wingman itself: two wings on a blue disc, with an orange dot when it needs you and a check when it is done.
private struct WidgetWing: View {
    let state: String
    var size: CGFloat
    var body: some View {
        ZStack {
            Circle().fill(hex(0x2742D0))
            Leaf.big.fill(.white)
            Leaf.small.fill(hex(0x9DB1FF))
        }
        .overlay(alignment: .bottomTrailing) {
            if state == "needs-you" { Circle().fill(holds).frame(width: size * 0.3, height: size * 0.3).offset(x: size * 0.04, y: size * 0.02) }
            else if state == "done" { Image(systemName: "checkmark").font(.system(size: size * 0.18, weight: .heavy)).foregroundStyle(hex(0x2742D0)).frame(width: size * 0.36, height: size * 0.36).background(.white, in: Circle()).offset(x: size * 0.06, y: size * 0.04) }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

private struct ActivityButton: View {
    let working: Bool
    var body: some View {
        if working { Button(intent: StopTaskIntent()) { Image(systemName: "stop.fill") }.tint(.red).accessibilityLabel("Stop this task") }
        else { Button(intent: TalkToWingmanIntent()) { Image(systemName: "mic.fill").foregroundStyle(buttonText) }.buttonStyle(.borderedProminent).tint(button).accessibilityLabel("Talk") }
    }
}

/// Past the stale date Wingman has stopped sending updates: say that, not the last thing it did.
private func shown(_ ctx: ActivityViewContext<WingmanActivityAttributes>) -> (state: String, title: String, text: String) {
    if ctx.isStale { return ("idle", "Paused", "Open Wingman to carry on") }
    return (ctx.state.state, title(ctx.state.state), ctx.state.text)
}

private func title(_ s: String) -> String {
    switch s { case "listening": "Listening"; case "working": "Working"; case "needs-you": "Needs you"; case "done": "Done"; default: "Wingman" }
}

/// A question with its two buttons, answered where it stands.
private struct AskRow: View {
    let ask: WingmanActivityAttributes.Ask
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(ask.text).font(.headline).lineLimit(3)
            HStack(spacing: 10) {
                Button(intent: AnswerIntent(question: ask.id, yes: true)) { Text(ask.yes).fontWeight(.semibold).foregroundStyle(buttonText).frame(maxWidth: .infinity) }.tint(button)
                Button(intent: AnswerIntent(question: ask.id, yes: false)) { Text("Not yet").fontWeight(.semibold).frame(maxWidth: .infinity) }.tint(.gray)
            }
            .buttonStyle(.borderedProminent)
        }
    }
}

/// Who is at work and on what, one line each.
private struct HelperRows: View {
    let list: [WingmanActivityAttributes.Helper]
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(list, id: \.name) { h in
                HStack(spacing: 8) {
                    Circle().fill(h.asks ? holds : accent).frame(width: 8, height: 8)
                    Text(h.name).fontWeight(.semibold)
                    Text(h.line).foregroundStyle(.secondary)
                }
                .font(.subheadline).lineLimit(1)
            }
        }
    }
}

struct WingmanLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WingmanActivityAttributes.self) { ctx in
            let now = shown(ctx), ask = ctx.isStale ? nil : ctx.state.ask, helpers = ctx.isStale ? [] : ctx.state.helpers ?? []
            VStack(alignment: .leading, spacing: 12) {
                if let ask { AskRow(ask: ask) } else {
                    HStack(spacing: 12) {
                        WidgetWing(state: now.state, size: 38)
                        VStack(alignment: .leading) {
                            Text(now.title).font(.headline)
                            if !now.text.isEmpty { Text(now.text).font(.subheadline).lineLimit(2) }
                        }
                        Spacer()
                        ActivityButton(working: now.state == "working")
                    }
                }
                if !helpers.isEmpty { HelperRows(list: ask == nil ? helpers : Array(helpers.prefix(1))) }
            }
            .padding()
        } dynamicIsland: { ctx in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { WidgetWing(state: shown(ctx).state, size: 32) }
                DynamicIslandExpandedRegion(.center) { VStack { Text(shown(ctx).title).font(.headline); Text(shown(ctx).text).font(.subheadline).lineLimit(2) } }
                DynamicIslandExpandedRegion(.trailing) { ActivityButton(working: shown(ctx).state == "working") }
                DynamicIslandExpandedRegion(.bottom) {
                    if let ask = ctx.state.ask, !ctx.isStale { AskRow(ask: ask) } else if let list = ctx.state.helpers, !list.isEmpty { HelperRows(list: list) }
                }
            } compactLeading: { WidgetWing(state: shown(ctx).state, size: 20) }
              compactTrailing: { Text(shown(ctx).state == "working" ? "…" : ctx.state.helpers.map { $0.isEmpty ? "" : String($0.count) } ?? "") }
              minimal: { WidgetWing(state: shown(ctx).state, size: 20) }
        }
    }
}

struct StatusEntry: TimelineEntry { let date: Date; let state: String; let status: String }
struct StatusProvider: TimelineProvider {
    private var now: StatusEntry {
        guard SharedConfig.configured else { return StatusEntry(date: .now, state: "idle", status: SharedConfig.alone ? "Ready" : "Open Wingman to connect") }
        let state = SharedConfig.lastState
        return StatusEntry(date: .now, state: state, status: state == "idle" ? "Ready" : SharedConfig.lastStatus)
    }
    func placeholder(in c: Context) -> StatusEntry { StatusEntry(date: .now, state: "idle", status: "Ready") }
    func getSnapshot(in c: Context, completion: @escaping (StatusEntry) -> Void) { completion(now) }
    func getTimeline(in c: Context, completion: @escaping (Timeline<StatusEntry>) -> Void) {
        var entries = [now]
        // The app reloads this on every change. If nothing came for ten minutes, stop claiming it is still true.
        if entries[0].state != "idle" {
            let old = max(Date().addingTimeInterval(1), SharedConfig.lastStateAt.addingTimeInterval(600))
            let busy = entries[0].state == "working" || entries[0].state == "listening"
            entries.append(StatusEntry(date: old, state: "idle", status: busy ? "Open Wingman to see how it went" : "Ready"))
        }
        completion(Timeline(entries: entries, policy: .after(.now.addingTimeInterval(900))))
    }
}

struct WingmanHomeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "WingmanHome", provider: StatusProvider()) { e in
            VStack(alignment: .leading, spacing: 8) {
                WidgetWing(state: e.state, size: 34)
                if e.state != "idle" { Text(title(e.state)).font(.headline) }
                Text(e.status).font(.subheadline.weight(.medium)).lineLimit(3)
                Spacer(minLength: 0)
                HStack {
                    Button(intent: TalkToWingmanIntent()) { Label("Talk", systemImage: "mic.fill").foregroundStyle(buttonText).frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).tint(button)
                    if e.state == "working" { Button(intent: StopTaskIntent()) { Image(systemName: "stop.fill") }.tint(.red).accessibilityLabel("Stop this task") }
                }
            }.containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("Wingman").description("Talk to Wingman, see what it's doing, stop it.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct WingmanControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "WingmanTalk") {
            ControlWidgetButton(action: TalkToWingmanIntent()) { Label("Wingman", systemImage: "circle.fill") }
        }.displayName("Talk to Wingman")
    }
}

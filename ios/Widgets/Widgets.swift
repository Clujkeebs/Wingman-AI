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
        WingmanControl()
    }
}

private func hex(_ v: UInt32) -> Color { Color(red: Double(v >> 16 & 255) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255) }
/// Dark enough behind white words.
private let button = hex(0xC63D12)

/// The same wing as in the app: a swept shape in a 28-point box, nose up and to the left.
private struct WingShape: Shape {
    func path(in r: CGRect) -> Path {
        let k = r.width / 28
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: r.minX + x * k, y: r.minY + y * k) }
        return Path {
            $0.move(to: p(4, 4)); $0.addQuadCurve(to: p(25, 12), control: p(16, 5.5))
            $0.addLine(to: p(15.8, 15.8)); $0.addLine(to: p(12, 25))
            $0.addQuadCurve(to: p(4, 4), control: p(5.5, 16)); $0.closeSubpath()
        }
    }
}

/// Amber when it needs you, orange for everything else, with a small mark for how it stands.
private struct WidgetWing: View {
    let state: String
    var size: CGFloat
    private var colors: [Color] { state == "needs-you" ? [hex(0xFFD071), hex(0xF2A600)] : [hex(0xFF9C73), hex(0xFF7246), hex(0xF0582B)] }
    private var glyph: String? {
        switch state { case "needs-you": return "pause.fill"; case "done": return "checkmark"; default: return nil }
    }
    var body: some View {
        let k = size / 28
        WingShape().fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
            .overlay(WingShape().stroke(.white, style: StrokeStyle(lineWidth: 1.8 * k, lineJoin: .round)))
            .overlay { if let glyph { Image(systemName: glyph).font(.system(size: 6 * k, weight: .heavy)).foregroundStyle(.white).position(x: 11.4 * k, y: 11.4 * k) } }
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

private struct ActivityButton: View {
    let working: Bool
    var body: some View {
        if working { Button(intent: StopTaskIntent()) { Image(systemName: "stop.fill") }.tint(.red).accessibilityLabel("Stop this task") }
        else { Button(intent: TalkToWingmanIntent()) { Image(systemName: "mic.fill") }.tint(button).accessibilityLabel("Talk") }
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

struct WingmanLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WingmanActivityAttributes.self) { ctx in
            HStack(spacing: 12) {
                WidgetWing(state: shown(ctx).state, size: 38)
                VStack(alignment: .leading) {
                    Text(shown(ctx).title).font(.headline)
                    if !shown(ctx).text.isEmpty { Text(shown(ctx).text).font(.subheadline).lineLimit(2) }
                }
                Spacer()
                ActivityButton(working: shown(ctx).state == "working")
            }.padding()
        } dynamicIsland: { ctx in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { WidgetWing(state: shown(ctx).state, size: 32) }
                DynamicIslandExpandedRegion(.center) { VStack { Text(shown(ctx).title).font(.headline); Text(shown(ctx).text).font(.subheadline).lineLimit(2) } }
                DynamicIslandExpandedRegion(.trailing) { ActivityButton(working: shown(ctx).state == "working") }
            } compactLeading: { WidgetWing(state: shown(ctx).state, size: 20) }
              compactTrailing: { Text(shown(ctx).state == "working" ? "…" : "") }
              minimal: { WidgetWing(state: shown(ctx).state, size: 20) }
        }
    }
}

struct StatusEntry: TimelineEntry { let date: Date; let state: String; let status: String }
struct StatusProvider: TimelineProvider {
    private var now: StatusEntry {
        guard SharedConfig.configured else { return StatusEntry(date: .now, state: "idle", status: "Open Wingman to connect") }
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
                    Button(intent: TalkToWingmanIntent()) { Label("Talk", systemImage: "mic.fill").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).tint(button)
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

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

private let amber = Color(red: 1.0, green: 0.70, blue: 0.28)
private let ember = Color(red: 0.97, green: 0.42, blue: 0.22)

/// The same orb as in the app, still: warm when idle, violet while working, red while listening.
private struct WidgetOrb: View {
    let state: String
    var size: CGFloat
    private var colors: [Color] {
        switch state {
        case "listening": return [Color(red: 1, green: 0.38, blue: 0.36), Color(red: 0.85, green: 0.12, blue: 0.36)]
        case "working": return [amber, Color(red: 0.56, green: 0.42, blue: 1)]
        case "needs-you": return [Color(red: 1, green: 0.86, blue: 0.32), amber]
        default: return [amber, ember]
        }
    }
    var body: some View {
        Circle().fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
            .overlay(Circle().fill(RadialGradient(colors: [.white.opacity(0.6), .clear], center: UnitPoint(x: 0.34, y: 0.28), startRadius: 0, endRadius: size * 0.5)))
            .frame(width: size, height: size)
    }
}

private struct ActivityButton: View {
    let working: Bool
    var body: some View {
        if working { Button(intent: StopTaskIntent()) { Image(systemName: "stop.fill") }.tint(.red).accessibilityLabel("Stop this task") }
        else { Button(intent: TalkToWingmanIntent()) { Image(systemName: "mic.fill") }.tint(ember).accessibilityLabel("Talk") }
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
                WidgetOrb(state: shown(ctx).state, size: 38)
                VStack(alignment: .leading) {
                    Text(shown(ctx).title).font(.headline)
                    if !shown(ctx).text.isEmpty { Text(shown(ctx).text).font(.subheadline).lineLimit(2) }
                }
                Spacer()
                ActivityButton(working: shown(ctx).state == "working")
            }.padding()
        } dynamicIsland: { ctx in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { WidgetOrb(state: shown(ctx).state, size: 32) }
                DynamicIslandExpandedRegion(.center) { VStack { Text(shown(ctx).title).font(.headline); Text(shown(ctx).text).font(.subheadline).lineLimit(2) } }
                DynamicIslandExpandedRegion(.trailing) { ActivityButton(working: shown(ctx).state == "working") }
            } compactLeading: { WidgetOrb(state: shown(ctx).state, size: 20) }
              compactTrailing: { Text(shown(ctx).state == "working" ? "…" : "") }
              minimal: { WidgetOrb(state: shown(ctx).state, size: 20) }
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
                WidgetOrb(state: e.state, size: 34)
                if e.state != "idle" { Text(title(e.state)).font(.headline) }
                Text(e.status).font(.subheadline.weight(.medium)).lineLimit(3)
                Spacer(minLength: 0)
                HStack {
                    Button(intent: TalkToWingmanIntent()) { Label("Talk", systemImage: "mic.fill").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).tint(ember)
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

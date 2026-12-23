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

private func title(_ s: String) -> String {
    switch s { case "listening": "Listening"; case "working": "Working"; case "needs-you": "Needs you"; case "done": "Done"; default: "Wingman" }
}

struct WingmanLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WingmanActivityAttributes.self) { ctx in
            HStack(spacing: 12) {
                WidgetOrb(state: ctx.state.state, size: 38)
                VStack(alignment: .leading) {
                    Text(title(ctx.state.state)).font(.headline)
                    Text(ctx.state.text).font(.subheadline).lineLimit(2)
                }
                Spacer()
                if ctx.state.state == "working" { Button(intent: StopWingmanIntent()) { Image(systemName: "stop.fill") }.tint(.red) }
                else { Button(intent: TalkToWingmanIntent()) { Image(systemName: "mic.fill") }.tint(ember) }
            }.padding()
        } dynamicIsland: { ctx in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { WidgetOrb(state: ctx.state.state, size: 32) }
                DynamicIslandExpandedRegion(.center) { VStack { Text(title(ctx.state.state)).font(.headline); Text(ctx.state.text).font(.subheadline).lineLimit(2) } }
                DynamicIslandExpandedRegion(.trailing) { Button(intent: StopWingmanIntent()) { Image(systemName: "stop.fill") } }
            } compactLeading: { WidgetOrb(state: ctx.state.state, size: 20) }
              compactTrailing: { Text(ctx.state.state == "working" ? "…" : "") }
              minimal: { WidgetOrb(state: ctx.state.state, size: 20) }
        }
    }
}

struct StatusEntry: TimelineEntry { let date: Date; let status: String }
struct StatusProvider: TimelineProvider {
    func placeholder(in c: Context) -> StatusEntry { StatusEntry(date: .now, status: "Idle") }
    func getSnapshot(in c: Context, completion: @escaping (StatusEntry) -> Void) { completion(StatusEntry(date: .now, status: SharedConfig.lastStatus)) }
    func getTimeline(in c: Context, completion: @escaping (Timeline<StatusEntry>) -> Void) {
        completion(Timeline(entries: [StatusEntry(date: .now, status: SharedConfig.lastStatus)], policy: .after(.now.addingTimeInterval(900))))
    }
}

struct WingmanHomeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "WingmanHome", provider: StatusProvider()) { e in
            VStack(alignment: .leading, spacing: 8) {
                WidgetOrb(state: "idle", size: 34)
                Text(e.status).font(.subheadline.weight(.medium)).lineLimit(3)
                Spacer(minLength: 0)
                HStack {
                    Button(intent: TalkToWingmanIntent()) { Label("Talk", systemImage: "mic.fill").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).tint(ember)
                    Button(intent: StopWingmanIntent()) { Image(systemName: "stop.fill") }.tint(.red).accessibilityLabel("Stop everything")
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

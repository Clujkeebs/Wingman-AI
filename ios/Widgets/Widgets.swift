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

private func tint(_ s: String) -> Color { switch s { case "listening": .blue; case "working": .orange; case "needs-you": .red; case "done": .green; default: .gray } }

struct WingmanLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WingmanActivityAttributes.self) { ctx in
            HStack(spacing: 12) {
                Circle().fill(tint(ctx.state.state)).frame(width: 18, height: 18)
                VStack(alignment: .leading) {
                    Text(ctx.state.state == "needs-you" ? "Needs you" : ctx.state.state.capitalized).font(.headline)
                    Text(ctx.state.text).font(.subheadline).lineLimit(2)
                }
                Spacer()
                if let ms = ctx.state.ackMs { Text("\(ms) ms").font(.caption.monospacedDigit()).foregroundStyle(.secondary) }
                Button(intent: StopWingmanIntent()) { Image(systemName: "stop.circle.fill").font(.title2) }.tint(.red)
            }.padding()
        } dynamicIsland: { ctx in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Circle().fill(tint(ctx.state.state)).frame(width: 16, height: 16) }
                DynamicIslandExpandedRegion(.center) { Text(ctx.state.text).lineLimit(2) }
                DynamicIslandExpandedRegion(.trailing) { Button(intent: StopWingmanIntent()) { Image(systemName: "stop.fill") } }
            } compactLeading: { Circle().fill(tint(ctx.state.state)).frame(width: 10, height: 10) }
              compactTrailing: { Text(ctx.state.state == "working" ? "…" : "") }
              minimal: { Circle().fill(tint(ctx.state.state)) }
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
                Text("Wingman").font(.headline)
                Text(e.status).font(.caption).lineLimit(3)
                Spacer()
                HStack {
                    Button(intent: TalkToWingmanIntent()) { Label("Talk", systemImage: "mic.fill") }
                    Button(intent: StopWingmanIntent()) { Image(systemName: "stop.fill") }.tint(.red)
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

// The work itself: what you asked as a headline, the steps in plain words, where Wingman is acting, then the answer.
import SwiftUI

struct StepLine: Equatable { let text: String; let at: Date }

/// What the owner may see of a step. Old brains and stored rows still carry plumbing; it is dropped here.
enum OwnerStep {
    static func shown(_ raw: String) -> String? {
        let t = raw.trimmingCharacters(in: .whitespacesAndNewlines), low = t.lowercased()
        guard !t.isEmpty, low != "working", low != "thinking", !t.contains("_"), !plumbing.contains(where: low.hasPrefix),
              low.firstMatch(of: /\b(tact|mcp|toolsearch)\b/) == nil else { return nil }
        return t
    }
    private static let plumbing = ["screen task", "screen read", "tap:", "recall", "remember:", "project list", "project upsert", "project run", "metric record",
                                   "report:", "recent tasks", "rule list", "rule propose", "heard “", "using chatgpt", "verifying the result", "reading controls",
                                   "checking the selected", "checking the text field", "inspecting the screen", "looking up saved", "planning the steps", "running a check"]
    static func shown(_ steps: [StepLine]) -> [StepLine] {
        steps.reduce(into: []) { out, s in
            if let t = shown(s.text), out.last?.text != t { out.append(StepLine(text: t, at: s.at)) }
        }
    }
}

extension Brain.Request {
    var running: Bool { !finished && !uncertain }
    var answer: String { reply.isEmpty ? (running ? "" : progress) : reply }
    /// "9:41" today, "23 Dec" before that.
    var time: String {
        Calendar.current.isDateInToday(started) ? started.formatted(date: .omitted, time: .shortened) : started.formatted(.dateTime.day().month(.abbreviated))
    }
}

/// A job shown in full. The newest one is always this.
struct JobView: View {
    let request: Brain.Request
    let page: Page
    /// Where it last acted, and whether that is a moment ago.
    var aim: Aim?
    var resting = false
    var waiting = false
    var edit: (String) -> Void
    @State private var whole = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text(request.text).font(.title3.weight(.semibold)).lineLimit(whole ? nil : page.short ? 2 : 5).fixedSize(horizontal: false, vertical: true)
                    .onTapGesture { whole.toggle() }
                    .contextMenu { Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = request.text } }
                    .accessibilityAddTraits(.isHeader).accessibilityLabel(request.text)
                if let heard = request.heard, !(page.short && request.running) {
                    HStack(spacing: 8) {
                        Text("Heard “\(heard)”").lineLimit(1).foregroundStyle(Palette.ink2)
                        Button("Use that") { edit(heard) }.fontWeight(.semibold).foregroundStyle(Palette.signal).buttonStyle(.plain)
                            .frame(minHeight: 44).contentShape(Rectangle()).accessibilityHint("Puts what was heard in the field. Nothing is sent.")
                    }
                    .font(.footnote)
                }
            }
            JobProgress(request: request, page: page, aim: aim, resting: resting, waiting: waiting)
            if !request.answer.isEmpty { Formatted(source: request.answer) }
            if !request.running { JobActions(request: request, edit: { edit(request.text) }) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The steps, with the map of the screen beside them, or below in a narrow window.
struct JobProgress: View {
    let request: Brain.Request
    let page: Page
    var aim: Aim?
    var resting = false
    var waiting = false
    @State private var expanded = false

    var body: some View {
        let steps = OwnerStep.shown(request.steps)
        let layout = page.wide ? AnyLayout(HStackLayout(alignment: .top, spacing: 24)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 16))
        if request.running || !steps.isEmpty {
            layout {
                StepList(steps: steps, live: request.running ? (waiting ? "Waiting for your OK" : request.progress) : nil, waiting: waiting, failed: request.failed, keep: page.short ? 1 : 5, expanded: $expanded)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if let aim, request.running { AimMap(aim: aim, resting: resting, fit: page.map).transition(.opacity) }
            }
            .animation(Spring.snappy, value: steps.count).animation(Spring.snappy, value: aim == nil)
        }
    }
}

/// Finished steps, quiet and in the past tense, then the one in hand. Folded to one line when the job is over.
struct StepList: View {
    let steps: [StepLine]
    var live: String?
    var waiting = false
    var failed = false
    var keep = 5
    @Binding var expanded: Bool
    @ScaledMetric(relativeTo: .caption) private var markWidth: CGFloat = 16
    private var visible: [StepLine] { expanded ? steps : live != nil ? Array(steps.suffix(keep)) : [] }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if steps.count > visible.count || (expanded && (live == nil || steps.count > keep)) {
                Button { withAnimation(Spring.snappy) { expanded.toggle() } } label: {
                    HStack(spacing: 4) {
                        Text(expanded ? "Hide steps" : live != nil ? "\(steps.count - visible.count) earlier" : steps.count == 1 ? "1 step" : "\(steps.count) steps")
                        Image(systemName: "chevron.right").font(.caption2.weight(.semibold)).rotationEffect(.degrees(expanded ? 90 : 0)).accessibilityHidden(true)
                    }
                    .frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).padding(.vertical, -8)
            }
            ForEach(Array(visible.enumerated()), id: \.offset) { i, step in
                let bad = failed && i == visible.count - 1
                row(step.text) { Image(systemName: bad ? "xmark" : "checkmark").font(.caption.weight(.bold)).foregroundStyle(bad ? Palette.bad : Palette.good) }
            }
            if let live {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: waiting ? "pause.fill" : "circle.fill").font(.caption2).foregroundStyle(waiting ? Palette.hold : Palette.accent).frame(width: markWidth).accessibilityHidden(true)
                    Text(live).font(.body.weight(.medium)).shimmer(!waiting).fixedSize(horizontal: false, vertical: true)
                        .contentTransition(.opacity).animation(Spring.snappy, value: live)
                }
                .accessibilityElement(children: .combine).accessibilityAddTraits(.updatesFrequently)
            }
        }
        .font(.subheadline).foregroundStyle(Palette.ink2)
    }
    private func row<Mark: View>(_ text: String, @ViewBuilder mark: () -> Mark) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            mark().frame(width: markWidth).accessibilityHidden(true)
            Text(text).fixedSize(horizontal: false, vertical: true)
        }
        .transition(.opacity)
    }
}

struct JobActions: View {
    let request: Brain.Request
    var edit: () -> Void
    @State private var copied = false
    private var over: Bool { !request.failed && !request.uncertain }

    var body: some View {
        HStack(spacing: 4) {
            if !over {
                // Never repeats a job by itself: the first one may have run.
                Button(action: edit) { Label("Ask again", systemImage: "arrow.clockwise").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.signal).frame(minHeight: 44).contentShape(Rectangle()) }
                    .padding(.trailing, 8)
            }
            if !request.reply.isEmpty {
                glyph(copied ? "Copied" : "Copy", copied ? "checkmark" : "doc.on.doc") {
                    UIPasteboard.general.string = request.reply
                    copied = true
                    Task { try? await Task.sleep(for: .seconds(1.5)); copied = false }
                }
                glyph("Read aloud", "speaker.wave.2") { Voice.shared.stopSpeaking(); Voice.shared.say(Speech.plain(request.reply)) }
                ShareLink(item: request.reply) { icon("square.and.arrow.up") }.accessibilityLabel("Share")
            }
            if over { glyph("Edit and ask again", "pencil", edit) }
        }
        .buttonStyle(.plain).foregroundStyle(Palette.ink2)
        .padding(.leading, over ? -13 : 0).padding(.vertical, -8) // the glyph, not its touch area, lines up with the text
    }
    private func icon(_ name: String) -> some View { Image(systemName: name).font(.subheadline).frame(width: 44, height: 44).contentShape(Rectangle()) }
    private func glyph(_ label: String, _ name: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { icon(name) }.accessibilityLabel(label)
    }
}

/// An older job: what you asked, how it ended and when. Opens in place.
struct PastRow: View {
    let request: Brain.Request
    let open: Bool
    var toggle: () -> Void
    var edit: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button(action: toggle) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(request.text).font(open ? .body.weight(.semibold) : .body).lineLimit(open ? nil : 1)
                        if !open {
                            Text(Speech.plain(request.answer).replacing("\n", with: " ")).font(.subheadline).lineLimit(1)
                                .foregroundStyle(request.failed || request.uncertain ? Palette.bad : Palette.ink2)
                        }
                    }
                    .multilineTextAlignment(.leading)
                    Spacer(minLength: 8)
                    Text(request.time).font(.footnote.monospacedDigit()).foregroundStyle(Palette.ink2).lineLimit(1).fixedSize()
                }
                .frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityHint(open ? "Hides the answer" : "Shows the answer")
            if open {
                Formatted(source: request.answer)
                JobActions(request: request, edit: edit)
            }
        }
        .padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A job that carries on in the background: its title, the latest step and Stop.
struct BackgroundRow: View {
    let item: WorkItem
    var latest: String
    var stop: (() -> Void)?

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(item.title).font(.body).lineLimit(2)
                Text(latest).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(1)
            }
            Spacer(minLength: 8)
            if let stop {
                Button("Stop", action: stop).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink2).buttonStyle(.plain)
                    .frame(minWidth: 44, minHeight: 44, alignment: .trailing).contentShape(Rectangle()).accessibilityLabel("Stop \(item.title)")
            } else { ProgressView().controlSize(.small).frame(height: 44) }
        }
        .padding(.vertical, 12)
    }
}

/// Rows under a small heading, parted by hairlines.
struct Rows<Item: Identifiable, Row: View>: View {
    let title: String
    let items: [Item]
    @ViewBuilder let row: (Item) -> Row
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title).font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2).padding(.bottom, 4).accessibilityAddTraits(.isHeader)
            ForEach(items) { item in
                Palette.line.frame(height: 1)
                row(item)
            }
        }
    }
}

private struct Shimmer: ViewModifier {
    let on: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private var still: Bool { reduceMotion || Fixture.on || !on }
    func body(content: Content) -> some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: still)) { context in
            content.foregroundStyle(Palette.ink).mask { LinearGradient(stops: stops(context.date), startPoint: .leading, endPoint: .trailing) }
        }
    }
    /// A soft dip that crosses the words once every 1.8 seconds.
    private func stops(_ date: Date) -> [Gradient.Stop] {
        guard !still else { return [Gradient.Stop(color: .black, location: 0), Gradient.Stop(color: .black, location: 1)] }
        let turn = (date.timeIntervalSinceReferenceDate / 1.8).truncatingRemainder(dividingBy: 1)
        let at = CGFloat(turn * 1.6 - 0.3)
        func edge(_ x: CGFloat) -> CGFloat { min(max(x, 0), 1) }
        return [Gradient.Stop(color: .black, location: edge(at - 0.2)), Gradient.Stop(color: .black.opacity(0.4), location: edge(at)), Gradient.Stop(color: .black, location: edge(at + 0.2))]
    }
}
extension View {
    func shimmer(_ on: Bool = true) -> some View { modifier(Shimmer(on: on)) }
}

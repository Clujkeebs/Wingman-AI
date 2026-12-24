// Wingman's look: one small companion with clear states, one panel, a sky behind it.
// Colours, radii and springs are adapted from Freefall (MIT, Copyright (c) 2026 Freefall contributors,
// github.com/walidboulanouar/freefall); see NOTICE. The companion's shape and drawing are ours.
import SwiftUI

enum Palette {
    private static func pair(_ light: UInt32, _ dark: UInt32, _ la: CGFloat = 1, _ da: CGFloat = 1) -> Color {
        Color(uiColor: UIColor { t in
            let d = t.userInterfaceStyle == .dark, v = d ? dark : light
            return UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: d ? da : la)
        })
    }
    static let accent = pair(0xFF6233, 0xFF7246)
    static let accentHi = pair(0xFF8F61, 0xFF9C73)
    static let accentDeep = pair(0xE34A1C, 0xF0582B)
    /// Behind white button text: dark enough to read in both modes.
    static let button = pair(0xC63D12, 0xCC4218)
    static let accentSoft = pair(0xFF6233, 0xFF7246, 0.12, 0.18)
    /// Accent-coloured words: darker in light mode so they stay readable.
    static let signal = pair(0xC63D12, 0xFF8A62)
    static let hold = pair(0xF2A600, 0xFFBB2E)
    static let holdText = pair(0x8A5B00, 0xFFBB2E)
    static let bad = pair(0xE3365A, 0xFF5577)
    static let good = pair(0x1FA971, 0x38C98B)
    static let ink = pair(0x15171C, 0xF3F4F7)
    static let ink2 = pair(0x5A606C, 0xA4A9B5)
    static let line = pair(0x15171C, 0xFFFFFF, 0.10, 0.10)
    static let page = pair(0xFFFFFF, 0x1D1F26)
    static let card = pair(0xF2F3F5, 0x15171C)
    static let raised = pair(0xFFFFFF, 0x282B34)
    static let sky: [Color] = [pair(0x8DB3EC, 0x0E1222), pair(0xC9D3EA, 0x1F2140), pair(0xF6C9A8, 0x5B3A4A), pair(0xF4A27C, 0x9A5440)]
}

enum Spring {
    static let snappy = Animation.spring(response: 0.28, dampingFraction: 0.82)
    static let soft = Animation.spring(response: 0.55, dampingFraction: 0.90)
}

/// High and cool to low and warm.
struct Sky: View {
    var body: some View { LinearGradient(colors: Palette.sky, startPoint: .top, endPoint: .bottom).ignoresSafeArea() }
}

enum Mood: Equatable {
    case idle, listening, thinking, working, waiting, connecting, paused, error, done
    var word: String {
        switch self {
        case .idle: return "Ready"
        case .listening: return "Listening"
        case .thinking: return "Thinking"
        case .working: return "Working"
        case .waiting: return "Needs you"
        case .connecting: return "Connecting"
        case .paused: return "Offline"
        case .error: return "Needs a look"
        case .done: return "Done"
        }
    }
    var dot: Color {
        switch self {
        case .idle, .done: return Palette.good
        case .waiting, .paused: return Palette.hold
        case .error: return Palette.bad
        default: return Palette.accent
        }
    }
}

/// A swept wing in a 28-point box, nose up and to the left.
struct Wing: Shape {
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

/// Breathes when idle, rings with your voice, shimmers while it thinks, flies with a trail while it works,
/// goes amber and still when it needs you, shakes once when something failed.
struct Companion: View {
    var mood: Mood
    var level: Float = 0
    var size: CGFloat = 28
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shakes: CGFloat = 0

    private var colors: [Color] {
        switch mood {
        case .waiting, .paused: return [Palette.hold.opacity(0.9), Palette.hold]
        case .error: return [Palette.bad.opacity(0.9), Palette.bad]
        default: return [Palette.accentHi, Palette.accent, Palette.accentDeep]
        }
    }
    private var glyph: String? {
        switch mood {
        case .waiting, .paused: return "pause.fill"
        case .error: return "exclamationmark"
        case .done: return "checkmark"
        default: return nil
        }
    }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: reduceMotion || Fixture.on || mood == .waiting || mood == .paused)) { context in
            let t = Fixture.on ? 0.9 : context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 10_000)
            let still = reduceMotion, k = size / 28
            let loud = CGFloat(min(max(level, 0), 1))
            let flying = mood == .working && !still
            let sway = flying ? CGFloat(sin(t * 1.7)) : 0, lift = flying ? CGFloat(cos(t * 2.3)) : 0
            ZStack {
                if mood == .listening {
                    ForEach([1, 2], id: \.self) { n in
                        Circle().stroke(Palette.accent.opacity(n == 1 ? 0.65 : 0.3), lineWidth: 2 * k)
                            .scaleEffect(1 + CGFloat(n) * (0.16 + (still ? 0.1 : loud * 0.28)))
                    }
                }
                if mood == .working {
                    ForEach([3, 2, 1], id: \.self) { n in
                        Wing().fill(Palette.accent.opacity(0.26 - Double(n) * 0.06))
                            .offset(x: CGFloat(n) * (4 + sway) * k, y: CGFloat(n) * (4 - lift) * k).scaleEffect(1 - CGFloat(n) * 0.09)
                    }
                }
                Wing().fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
                    .overlay {
                        if mood == .thinking {
                            let at = still ? 0.5 : (t * 0.8).truncatingRemainder(dividingBy: 1)
                            LinearGradient(stops: [.init(color: .clear, location: max(0, at - 0.22)), .init(color: .white.opacity(0.75), location: at), .init(color: .clear, location: min(1, at + 0.22))],
                                           startPoint: .topLeading, endPoint: .bottomTrailing).mask(Wing())
                        }
                    }
                    .overlay(Wing().stroke(.white, style: StrokeStyle(lineWidth: 1.8 * k, lineJoin: .round)))
                    .overlay {
                        if let glyph { Image(systemName: glyph).font(.system(size: 6 * k, weight: .heavy)).foregroundStyle(.white).position(x: 11.4 * k, y: 11.4 * k) }
                    }
                    .shadow(color: colors.last!.opacity(0.45), radius: 5 * k, y: 2 * k)
                    .scaleEffect(mood == .idle && !still ? 1 + CGFloat(sin(t * 1.75)) * 0.03 : 1)
                    .rotationEffect(.degrees(Double(sway) * 9))
                    .offset(x: sway * 3 * k, y: lift * 2 * k)
            }
            .frame(width: size, height: size)
        }
        .modifier(Shake(amount: shakes))
        .onChange(of: mood) { _, now in if now == .error, !reduceMotion { withAnimation(.linear(duration: 0.4)) { shakes += 1 } } }
        .accessibilityHidden(true)
    }
}

private struct Shake: GeometryEffect {
    var amount: CGFloat
    var animatableData: CGFloat { get { amount } set { amount = newValue } }
    func effectValue(size: CGSize) -> ProjectionTransform { ProjectionTransform(CGAffineTransform(translationX: 5 * sin(amount * .pi * 6), y: 0)) }
}

extension View {
    /// A quiet card on the panel.
    func plate() -> some View { background(Palette.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous)) }
}

// MARK: - A piece of work

struct StepLine: Equatable { let text: String; let at: Date }

/// What Wingman is doing: the task, a running clock, Stop always in reach, and each step ticked off.
struct RunCard<Extra: View>: View {
    let title: String
    let started: Date
    let steps: [StepLine]
    /// Nil while it is still running.
    var ended: Date? = nil
    var failed = false
    var waiting = false
    var stop: (() -> Void)?
    @ViewBuilder var extra: () -> Extra

    private var now: Date { Fixture.now ?? Date() }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(title).font(.headline).lineLimit(3).textSelection(.enabled)
                Spacer(minLength: 8)
                Group {
                    if let ended { Text(Self.seconds(ended.timeIntervalSince(started))) }
                    else if Fixture.on { Text("0:07") }
                    else { Text(started, style: .timer) }
                }
                .font(.subheadline.monospacedDigit()).foregroundStyle(Palette.ink2).fixedSize()
                if ended == nil, let stop {
                    Button(action: stop) {
                        HStack(spacing: 7) { RoundedRectangle(cornerRadius: 2).fill(Palette.bad).frame(width: 11, height: 11); Text("Stop").font(.subheadline.weight(.semibold)) }
                            .padding(.horizontal, 14).frame(minHeight: 36)
                            .background(Palette.raised, in: Capsule()).overlay(Capsule().strokeBorder(Palette.line))
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain).accessibilityLabel("Stop this")
                }
            }
            if !steps.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(steps.enumerated()), id: \.offset) { i, step in
                        let last = i == steps.count - 1, open = last && ended == nil
                        let took = (last ? ended : steps[i + 1].at)?.timeIntervalSince(step.at)
                        line(step.text, open: open, bad: last && failed, took: took, tail: !last)
                    }
                }
            }
            extra()
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).plate()
    }

    private func line(_ text: String, open: Bool, bad: Bool, took: TimeInterval?, tail: Bool) -> some View {
        HStack(alignment: .top, spacing: 12) {
            ZStack {
                if open { Circle().strokeBorder(waiting ? Palette.hold : Palette.accent, lineWidth: 2.5) }
                else {
                    Circle().fill(bad ? Palette.bad.opacity(0.16) : Palette.accentSoft)
                    Image(systemName: bad ? "xmark" : "checkmark").font(.system(size: 10, weight: .bold)).foregroundStyle(bad ? Palette.bad : Palette.accent)
                }
            }
            .frame(width: 22, height: 22)
            .background(alignment: .top) { if tail { Palette.line.frame(width: 1.5, height: 200).offset(y: 24) } }
            Text(text).font(open ? .body.weight(.semibold) : .body).foregroundStyle(open ? Palette.ink : Palette.ink.opacity(0.85)).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 8)
            if let took, took >= 0.05 { Text(Self.seconds(took)).font(.subheadline.monospacedDigit()).foregroundStyle(Palette.ink2).fixedSize() }
        }
        .padding(.bottom, tail ? 10 : 0).clipped()
    }

    static func seconds(_ s: TimeInterval) -> String { s < 60 ? String(format: "%.1f s", max(0, s)) : String(format: "%d:%02d", Int(s) / 60, Int(s) % 60) }
}
extension RunCard where Extra == EmptyView {
    init(title: String, started: Date, steps: [StepLine], ended: Date? = nil, failed: Bool = false, waiting: Bool = false, stop: (() -> Void)?) {
        self.init(title: title, started: started, steps: steps, ended: ended, failed: failed, waiting: waiting, stop: stop) { EmptyView() }
    }
}

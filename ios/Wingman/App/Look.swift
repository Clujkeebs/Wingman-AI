// Wingman's look: one small companion with clear states on a plain page, and a map of where it is acting.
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
    /// Accent-coloured words: darker in light mode so they stay readable.
    static let signal = pair(0xC63D12, 0xFF8A62)
    static let hold = pair(0xF2A600, 0xFFBB2E)
    static let holdText = pair(0x8A5B00, 0xFFBB2E)
    static let bad = pair(0xE3365A, 0xFF5577)
    static let good = pair(0x1FA971, 0x38C98B)
    static let ink = pair(0x15171C, 0xF3F4F7)
    static let ink2 = pair(0x5A606C, 0xA4A9B5)
    static let line = pair(0x15171C, 0xFFFFFF, 0.10, 0.10)
    /// The page is the furthest back in both modes; cards, then raised controls, come forward from it.
    static let page = pair(0xFFFFFF, 0x121317)
    static let card = pair(0xF2F3F5, 0x1D1F26)
    static let raised = pair(0xFFFFFF, 0x282B34)
    static let sky: [Color] = [pair(0x8DB3EC, 0x0E1222), pair(0xC9D3EA, 0x1F2140), pair(0xF6C9A8, 0x5B3A4A), pair(0xF4A27C, 0x9A5440)]
}

enum Spring {
    static let snappy = Animation.spring(response: 0.28, dampingFraction: 0.82)
    static let soft = Animation.spring(response: 0.55, dampingFraction: 0.90)
}

/// Page sizes in one place. 4-point grid: 4, 8, 12, 16, 24, 32.
struct Page: Equatable {
    var width: CGFloat, height: CGFloat
    static let column: CGFloat = 640
    static let header: CGFloat = 44
    var wide: Bool { width >= 600 }
    var gutter: CGFloat { wide ? 24 : 16 }
    /// Too short for the large companion: a small window, or the keyboard is up.
    var short: Bool { height < 560 }
    /// How tall an approval's words may grow before they scroll. Its frame, the header and the input take the other 272.
    var decision: CGFloat { max(72, min(height * 0.4, height - 272)) }
    /// No room for an approval and the input: the approval wins.
    var tight: Bool { height < 344 }
    /// The room for the map of the screen.
    var map: CGSize { wide ? CGSize(width: min(320, width * 0.45), height: min(260, max(120, height * 0.36))) : CGSize(width: min(400, width - 2 * gutter), height: short ? 112 : min(240, height * 0.28)) }
}
enum Radius { static let small: CGFloat = 12, card: CGFloat = 20, field: CGFloat = 26 }

/// One centred column with the same side margins for the header, the work and the input.
struct Column: ViewModifier {
    let page: Page
    func body(content: Content) -> some View {
        content.frame(maxWidth: Page.column).padding(.horizontal, page.gutter).frame(maxWidth: .infinity)
    }
}

/// High and cool to low and warm. Only on the welcome screen and the second display.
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
            // In the header the rings stay off the title. Kept in small steps: the compiler gives up on one long sum.
            let swell: CGFloat = still ? 0.1 : loud * 0.28
            let reach: CGFloat = size < 32 ? 0.55 : 1
            let spread: CGFloat = (0.16 + swell) * reach
            let flying = mood == .working && !still
            let sway = flying ? CGFloat(sin(t * 1.7)) : 0, lift = flying ? CGFloat(cos(t * 2.3)) : 0
            ZStack {
                if mood == .listening {
                    ForEach([1, 2], id: \.self) { n in
                        Circle().stroke(Palette.accent.opacity(n == 1 ? 0.65 : 0.3), lineWidth: 2 * k)
                            .scaleEffect(1 + CGFloat(n) * spread)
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
    /// A quiet card on the page.
    func plate() -> some View { background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)) }
    /// Lists and forms sit on the same page colour as the rest of Wingman.
    func wingmanList() -> some View { scrollContentBackground(.hidden).background(Palette.page).tint(Palette.signal).textCase(nil) }
}

/// The quiet line under a group of rows.
struct Footnote: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).foregroundStyle(Palette.ink2) }
}

/// A list whose rows are Wingman's cards.
struct Listing<Content: View>: View {
    @ViewBuilder let content: () -> Content
    var body: some View { List { Group { content() }.listRowBackground(Palette.card) }.wingmanList() }
}

// MARK: - Where Wingman is acting

/// The layout of the screen in hand, as plain shapes: rows and buttons as cards, words as bars, pictures as blocks.
struct ScreenOutline: View {
    let boxes: [Aim.Box]
    var body: some View {
        Canvas { c, size in
            for kind in [1, 2, 0] {
                for b in boxes where b.kind == kind {
                    var r = CGRect(x: b.frame.minX * size.width, y: b.frame.minY * size.height, width: b.frame.width * size.width, height: b.frame.height * size.height)
                    if kind == 0 { r = r.insetBy(dx: 0, dy: r.height * 0.25) } else if r.width > 8, r.height > 8 { r = r.insetBy(dx: 1, dy: 1) }
                    let path = Path(roundedRect: r, cornerRadius: min(kind == 0 ? 3 : 6, min(r.width, r.height) / 2))
                    switch kind {
                    case 1: c.fill(path, with: .color(Palette.raised)); c.stroke(path, with: .color(Palette.ink2.opacity(0.35)), lineWidth: 1)
                    case 2: c.fill(path, with: .color(Palette.ink2.opacity(0.22)))
                    default: c.fill(path, with: .color(Palette.ink2.opacity(0.42)))
                    }
                }
            }
        }
    }
}

/// The screen in its real shape, with Wingman's pointer gliding to the point and pressing. Earlier presses stay as small marks.
struct AimMap: View {
    let aim: Aim
    /// Between two actions the pointer rests where it was.
    var resting = false
    var fit = CGSize(width: 320, height: 240)
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var marks: [CGPoint] = []

    static func size(_ aspect: Double, in fit: CGSize) -> CGSize {
        let a = CGFloat(min(max(aspect, 0.3), 3.5))
        let w = min(fit.width, fit.height * a)
        return CGSize(width: w, height: w / a)
    }

    var body: some View {
        let size = Self.size(aim.aspect, in: fit)
        let shape = RoundedRectangle(cornerRadius: min(size.width, size.height) * 0.09, style: .continuous)
        let x = CGFloat(aim.x) * size.width, y = CGFloat(aim.y) * size.height
        ZStack(alignment: .topLeading) {
            ScreenOutline(boxes: aim.boxes).background(Palette.card).clipShape(shape)
                .overlay(shape.strokeBorder(Palette.ink2.opacity(0.6), lineWidth: 2))
            ForEach(marks.indices, id: \.self) { i in
                Circle().fill(Palette.accent.opacity(0.35)).frame(width: 6, height: 6).position(x: marks[i].x * size.width, y: marks[i].y * size.height)
            }
            Circle().stroke(Palette.accent, lineWidth: 2.5).frame(width: 40, height: 40)
                .scaleEffect(aim.pressed ? 1 : 0.3).opacity(aim.pressed ? 1 : 0).position(x: x, y: y)
            // The wing's nose, at 4 of its 28 points, is the exact spot.
            Wing().fill(LinearGradient(colors: [Palette.accentHi, Palette.accent, Palette.accentDeep], startPoint: .topLeading, endPoint: .bottomTrailing))
                .overlay(Wing().stroke(.white, style: StrokeStyle(lineWidth: 2, lineJoin: .round)))
                .frame(width: 28, height: 28).scaleEffect(aim.pressed ? 0.84 : 1, anchor: .topLeading)
                .offset(x: x - 4, y: y - 4).opacity(resting ? 0.55 : 1)
        }
        .frame(width: size.width, height: size.height)
        .animation(still ? nil : Spring.soft, value: aim).animation(still ? nil : Spring.soft, value: resting)
        .onChange(of: aim.pressed, initial: true) { _, down in
            if down { marks = Array((marks + [CGPoint(x: aim.x, y: aim.y)]).suffix(5)) }
        }
        .accessibilityElement(children: .ignore).accessibilityLabel("A map of the screen, showing where Wingman is acting")
    }
}

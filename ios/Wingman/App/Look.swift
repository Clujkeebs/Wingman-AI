// Wingman's look: near-black on white, soft grey cards, tight friendly headlines, and a map of where it is acting. Colour belongs to
// the birds: everything else is neutral.
// The springs and the 4-point grid are adapted from Freefall (MIT, Copyright (c) 2026 Freefall contributors,
// github.com/walidboulanouar/freefall); see NOTICE. Colours, marks and drawing are ours.
import SwiftUI

extension Color {
    init(hex v: UInt32, _ alpha: Double = 1) {
        self.init(.sRGB, red: Double(v >> 16 & 255) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255, opacity: alpha)
    }
    /// One colour by day, another by night.
    static func pair(_ light: UInt32, _ dark: UInt32, _ la: CGFloat = 1, _ da: CGFloat = 1) -> Color {
        Color(uiColor: UIColor { t in
            let d = t.userInterfaceStyle == .dark, v = d ? dark : light
            return UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: d ? da : la)
        })
    }
}

/// Neutral by day and by night. An agent's own colour is in its bird, in the light card of its question and in its name (see Kin).
enum Palette {
    /// Switches, links, what is live, and what you have not seen.
    static let accent = Color.pair(0x2F5BFF, 0x7C97FF)
    /// The same blue for words you can tap.
    static let signal = accent
    /// The main button, and the words on it.
    static let button = Color.pair(0x131316, 0xF4F4F2)
    static let buttonText = Color.pair(0xFFFFFF, 0x131316)
    /// It waits for you: the dot, and the words.
    static let hold = Color.pair(0xF08A00, 0xFFB454)
    static let holdText = Color.pair(0xA85400, 0xFFB454) // a shade darker than on white alone: it is read on the grey rows too
    static let bad = Color.pair(0xC62348, 0xFF7E97)
    static let good = Color.pair(0x0B7A50, 0x66D2A3)
    static let ink = Color.pair(0x131316, 0xF4F4F2)
    static let ink2 = Color.pair(0x6B6B73, 0xC2CCE2)
    static let line = Color.pair(0x131316, 0xFFFFFF, 0.09, 0.10)
    static let page = Color.pair(0xFFFFFF, 0x162239)
    /// The list of who is there.
    static let side = Color.pair(0xF7F7F5, 0x202E49)
    static let card = Color.pair(0xF4F4F2, 0x2A3958)
    static let raised = Color.pair(0xFFFFFF, 0x2D4060)
    /// What you said, the row you are on, and round keys.
    static let you = Color.pair(0xEFEFEC, 0x354563)
    /// Beside the talk: your things, an agent's details, settings.
    static let room = side
}

/// Colours as numbers, to make a light card out of a bright one and words that can be read on it.
enum Shades {
    /// `part` of the second colour in the first.
    static func mix(_ a: UInt32, _ b: UInt32, _ part: Double) -> UInt32 {
        var sum: UInt32 = 0
        for at: UInt32 in [16, 8, 0] {
            let x = Double(a >> at & 255), y = Double(b >> at & 255)
            sum |= UInt32((x + (y - x) * part).rounded()) << at
        }
        return sum
    }
    private static func light(_ c: UInt32) -> Double {
        func part(_ at: UInt32) -> Double {
            let v = Double(c >> at & 255) / 255
            return v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * part(16) + 0.7152 * part(8) + 0.0722 * part(0)
    }
    /// How well one is read on the other, from 1 to 21.
    static func contrast(_ a: UInt32, _ b: UInt32) -> Double {
        let x = light(a), y = light(b)
        return (max(x, y) + 0.05) / (min(x, y) + 0.05)
    }
    /// The same colour, darker or lighter until it can be read on that ground.
    static func readable(_ c: UInt32, on ground: UInt32) -> UInt32 {
        let to: UInt32 = light(ground) > 0.4 ? 0x000000 : 0xFFFFFF
        for step in 0..<20 {
            let now = mix(c, to, Double(step) / 20)
            if contrast(now, ground) >= 4.6 { return now }
        }
        return to
    }
}

/// The typeface of the headlines: Funnel Display (SIL Open Font License, Fonts/OFL.txt). Where it is missing the system's own stands in.
enum Display {
    private static let here = UIFont(name: "FunnelDisplay-Medium", size: 12) != nil
    static func font(_ size: CGFloat, _ style: Font.TextStyle, heavy: Bool, scaled: CGFloat) -> Font {
        guard here else { return .system(size: scaled, weight: heavy ? .semibold : .medium) }
        return .custom(heavy ? "FunnelDisplay-SemiBold" : "FunnelDisplay-Medium", size: size, relativeTo: style)
    }
    /// The large names at the top of lists are drawn by iOS. Called once, before the first of them.
    @MainActor static func titles() {
        guard let large = UIFont(name: "FunnelDisplay-Medium", size: 24), let small = UIFont(name: "FunnelDisplay-Medium", size: 16) else { return }
        UINavigationBar.appearance().largeTitleTextAttributes = [.font: UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: large), .kern: -0.6]
        UINavigationBar.appearance().titleTextAttributes = [.font: UIFontMetrics(forTextStyle: .headline).scaledFont(for: small, maximumPointSize: 24), .kern: -0.2]
    }
}

/// Everything a step smaller than Apple's usual size, so more of the work fits on the screen. Whoever sets larger letters in iPadOS gets
/// larger ones here too, and the very large ones for poor sight stay exactly as they are set.
struct Compact: ViewModifier {
    @Environment(\.dynamicTypeSize) private var set
    static func size(_ set: DynamicTypeSize) -> DynamicTypeSize {
        switch set {
        case .xSmall, .small, .medium: return .xSmall
        case .large: return .small
        case .xLarge: return .medium
        case .xxLarge: return .large
        case .xxxLarge: return .xLarge
        default: return set
        }
    }
    func body(content: Content) -> some View { content.dynamicTypeSize(Self.size(set)) }
}

/// Wingman's own sizes of type. They grow with the size you set in iPadOS.
struct Sized: ViewModifier {
    @ScaledMetric private var scaled: CGFloat
    private let size: CGFloat, style: Font.TextStyle, heavy: Bool, tight: CGFloat
    init(_ size: CGFloat, _ style: Font.TextStyle, heavy: Bool = false, tight: CGFloat) {
        _scaled = ScaledMetric(wrappedValue: size, relativeTo: style)
        self.size = size; self.style = style; self.heavy = heavy; self.tight = tight
    }
    func body(content: Content) -> some View { content.font(Display.font(size, style, heavy: heavy, scaled: scaled)).tracking(-scaled * tight) }
}
extension View {
    /// The one thing on the screen.
    func giant(_ size: CGFloat = 60) -> some View { modifier(Sized(size * 0.8, .largeTitle, tight: 0.04)) }
    func headline1() -> some View { modifier(Sized(32, .largeTitle, tight: 0.035)) }
    func headline2() -> some View { modifier(Sized(23, .title, tight: 0.03)) }
    func headline3() -> some View { modifier(Sized(18, .title3, tight: 0.015)) }
}

enum Spring {
    static let snappy = Animation.spring(response: 0.28, dampingFraction: 0.82)
    static let soft = Animation.spring(response: 0.55, dampingFraction: 0.90)
}

/// Page sizes in one place. 4-point grid: 4, 8, 12, 16, 24, 32.
struct Page: Equatable {
    var width: CGFloat, height: CGFloat
    static let column: CGFloat = 680
    static let header: CGFloat = 44
    /// Who, what was said, and what is happening, side by side.
    var three: Bool { width >= 900 && width > height * 0.95 }
    /// The list beside the talk, with the room above it. In a lower window there is no place for the room, so it is the small one.
    var two: Bool { !three && width >= 620 && height >= 610 }
    var wide: Bool { width >= 600 }
    var gutter: CGFloat { wide ? 24 : 16 }
    /// A small window, or the keyboard is up.
    var short: Bool { height < 560 }
    /// How tall the words of a question may grow before they scroll, so both its buttons are always in sight.
    var decision: CGFloat { max(72, min(height * 0.34, height - 360)) }
    /// The room for the map of the screen.
    var map: CGSize { wide ? CGSize(width: min(320, width * 0.45), height: min(260, max(120, height * 0.36))) : CGSize(width: min(400, width - 2 * gutter), height: short ? 112 : min(240, height * 0.28)) }
}
enum Radius { static let small: CGFloat = 12, window: CGFloat = 16, card: CGFloat = 18 }

/// One centred column with the same side margins for the header, the work and the input.
struct Column: ViewModifier {
    let page: Page
    func body(content: Content) -> some View {
        content.frame(maxWidth: Page.column).padding(.horizontal, page.gutter).frame(maxWidth: .infinity)
    }
}

/// The land from above. Behind the big moments only: the welcome, and an agent's browser. Words never sit on it, only on what stands
/// on top of it.
struct Land: View {
    var body: some View {
        Color.clear.overlay { Image("Land").resizable().scaledToFill() }.clipped().allowsHitTesting(false).accessibilityHidden(true)
    }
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

/// The pointer that shows where Wingman acts: a swept wing in a 28-point box, nose up and to the left.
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

/// Wingman itself, with what it is doing: rings with your voice, a turning ring while it works, a dot when it needs you.
struct Companion: View {
    var mood: Mood
    var level: Float = 0
    var size: CGFloat = 28
    /// What it sits on.
    var behind = Palette.side
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shakes: CGFloat = 0

    private var state: Standing {
        switch mood {
        case .thinking, .working, .connecting: return .working
        case .waiting: return .asks
        case .paused: return .resting
        default: return .still
        }
    }
    private var glyph: String? { mood == .error ? "exclamationmark" : mood == .done ? "checkmark" : nil }

    var body: some View {
        let loud = CGFloat(min(max(level, 0), 1))
        let inner: CGFloat = 1.16 + loud * 0.2, outer: CGFloat = 1.32 + loud * 0.45
        ZStack {
            if mood == .listening {
                Circle().fill(Palette.accent.opacity(0.14)).scaleEffect(reduceMotion ? 1.3 : outer)
                Circle().fill(Palette.accent.opacity(0.22)).scaleEffect(reduceMotion ? 1.15 : inner)
            }
            Mark(size: size, state: state, behind: behind)
            if let glyph {
                Image(systemName: glyph).font(.system(size: size * 0.22, weight: .heavy)).foregroundStyle(.white).frame(width: size * 0.42, height: size * 0.42)
                    .background(mood == .error ? Palette.bad : Palette.good, in: Circle()).offset(x: size * 0.36, y: -size * 0.36)
            }
        }
        .frame(width: size, height: size).animation(reduceMotion ? nil : Spring.snappy, value: level)
        .modifier(Shake(amount: reduceMotion || Fixture.on ? 0 : shakes))
        .onChange(of: mood) { _, now in if now == .error, !reduceMotion, !Fixture.on { withAnimation(.linear(duration: 0.4)) { shakes += 1 } } }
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
    /// Lists and forms sit on the quiet grey, with their name in large letters.
    func wingmanList() -> some View { scrollContentBackground(.hidden).background(Palette.room).tint(Palette.signal).textCase(nil) }
    /// The bar is clear at the top and solid once rows pass under it.
    /// Its name is small and in Wingman's own letters, in the bar, so the page itself begins right below.
    func titled(_ name: String) -> some View {
        navigationTitle(name).navigationBarTitleDisplayMode(.inline).toolbarBackground(Palette.room, for: .navigationBar)
            .toolbar { ToolbarItem(placement: .principal) { Text(name).headline3().lineLimit(1).accessibilityAddTraits(.isHeader) } }
    }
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
    var body: some View { List { Group { content() }.listRowBackground(Palette.raised) }.listSectionSpacing(20).wingmanList() }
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
            Wing().fill(Palette.accent)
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


/// A fixed box follows the angle of the wing. There is no completion fraction.
struct WingMotion {
    let lift: CGFloat
    let trail: CGFloat
    let intensity: Double
    let bank: Double
    let drift: CGFloat

    init(_ seconds: TimeInterval?) {
        // Ease through the top of the stroke, with a small bank proportional
        // to velocity. The trail follows rather than driving the movement.
        let t = seconds.flatMap { $0.isFinite ? $0.truncatingRemainder(dividingBy: 1.6) * (2 * .pi / 1.6) : nil }
        let height = t.map { 0.5 - 0.5 * cos($0) } ?? 0.5
        let velocity = t.map { sin($0) } ?? 0
        let echo = t.map { 0.5 - 0.5 * cos($0 - 0.5) } ?? 0.5
        lift = CGFloat(1.65 * height * height * (3 - 2 * height))
        drift = CGFloat(0.7 * velocity)
        bank = 5 * velocity
        trail = CGFloat(3 + 4 * echo)
        intensity = 0.22 + 0.46 * echo
    }
}

/// One small animation while awaiting text. Neither time nor motion changes
/// transcript geometry, scroll position, accessibility focus or the request.
struct AnswerPulse: View {
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.scenePhase) private var phase
    var body: some View {
        Group {
            if reduced || phase != .active || Fixture.on { wing(WingMotion(nil)) }
            else {
                TimelineView(.animation(minimumInterval: 1.0 / 30)) { clock in
                    wing(WingMotion(clock.date.timeIntervalSinceReferenceDate))
                }
            }
        }.frame(width: 28, height: 18).allowsHitTesting(false).accessibilityHidden(true)
    }
    private func wing(_ frame: WingMotion) -> some View {
        ZStack {
            Capsule().fill(Palette.accent).frame(width: frame.trail, height: 1.5)
                .rotationEffect(.degrees(45)).offset(x: 5.5, y: 5.5).opacity(frame.intensity)
            Wing().fill(Palette.accent).frame(width: 17, height: 17)
                .rotationEffect(.degrees(frame.bank))
                .offset(x: frame.drift - frame.lift, y: -frame.lift)
        }
    }
}

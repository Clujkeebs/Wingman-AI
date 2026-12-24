// Wingman's look: ink on white, one deep blue for Wingman, and a map of where it is acting.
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

/// Night-sky ink on white, and one deep blue that is Wingman itself. Everyone else has a colour of their own (see Kin).
enum Palette {
    static let accent = Color.pair(0x2742D0, 0x7088FF)
    static let accentHi = Color.pair(0x4D67EE, 0x93A6FF)
    static let accentDeep = Color.pair(0x1E36B4, 0x4D67EE)
    /// Behind white button text: dark enough to read in both modes.
    static let button = Color.pair(0x2742D0, 0x3A56E4)
    /// Blue words.
    static let signal = Color.pair(0x2742D0, 0x9DB1FF)
    static let hold = Color.pair(0xFFC53F, 0xFFC53F)
    static let holdText = Color.pair(0x7A5000, 0xFFC53F)
    static let bad = Color.pair(0xC62348, 0xFF7E97)
    static let good = Color.pair(0x0B7A50, 0x66D2A3)
    static let ink = Color.pair(0x0F1538, 0xEEF1FF)
    static let ink2 = Color.pair(0x545C84, 0xA6B0DA)
    static let line = Color.pair(0x0F1538, 0xEEF1FF, 0.10, 0.14)
    static let page = Color.pair(0xFFFFFF, 0x0B1130)
    /// The list of who is there.
    static let side = Color.pair(0xF2F5FD, 0x111840)
    static let card = Color.pair(0xF2F5FD, 0x18214E)
    static let raised = Color.pair(0xFFFFFF, 0x212A5B)
    /// What you said, and round keys.
    static let you = Color.pair(0xE4E9FB, 0x263066)
    /// The calm room: your day, settings.
    static let room = Color.pair(0xE6ECFC, 0x141C47)
    static let sky: [Color] = [Color.pair(0x1E36B4, 0x0B1130), Color.pair(0x2742D0, 0x162782), Color.pair(0x5B78F5, 0x2742D0)]
}

/// Wingman's own sizes of type. They grow with the size you set in iPadOS.
struct Sized: ViewModifier {
    @ScaledMetric private var size: CGFloat
    private let weight: Font.Weight, tight: CGFloat
    init(_ size: CGFloat, _ weight: Font.Weight, _ style: Font.TextStyle, tight: CGFloat) {
        _size = ScaledMetric(wrappedValue: size, relativeTo: style)
        self.weight = weight; self.tight = tight
    }
    func body(content: Content) -> some View { content.font(.system(size: size, weight: weight)).tracking(-size * tight) }
}
extension View {
    /// The one thing on the screen.
    func giant(_ size: CGFloat = 60) -> some View { modifier(Sized(size, .bold, .largeTitle, tight: 0.034)) }
    func headline1() -> some View { modifier(Sized(44, .bold, .largeTitle, tight: 0.03)) }
    func headline2() -> some View { modifier(Sized(30, .bold, .title, tight: 0.026)) }
    func headline3() -> some View { modifier(Sized(21, .semibold, .title3, tight: 0.018)) }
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
    /// Who, what was said, and what is happening, side by side.
    var three: Bool { width >= 900 && width > height * 0.95 }
    /// The list beside the talk, with the room above it. In a lower window there is no place for the room, so it is the small one.
    var two: Bool { !three && width >= 620 && height >= 610 }
    var wide: Bool { width >= 600 }
    var gutter: CGFloat { wide ? 24 : 16 }
    /// A small window, or the keyboard is up.
    var short: Bool { height < 560 }
    /// How tall the words of a question may grow before they scroll, so both its buttons are always in sight.
    var decision: CGFloat { max(72, min(height * 0.34, height - 300)) }
    /// The room for the map of the screen.
    var map: CGSize { wide ? CGSize(width: min(320, width * 0.45), height: min(260, max(120, height * 0.36))) : CGSize(width: min(400, width - 2 * gutter), height: short ? 112 : min(240, height * 0.28)) }
}
extension EnvironmentValues {
    /// The height of the status bar over a room that runs up to the top edge of the window.
    @Entry var topInset: CGFloat = 0
}
enum Radius { static let small: CGFloat = 12, card: CGFloat = 24, field: CGFloat = 28, block: CGFloat = 28, room: CGFloat = 40 }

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

/// Wingman itself, with what it is doing: rings with your voice, a turning ring while it works, a badge when it needs you.
struct Companion: View {
    var mood: Mood
    var level: Float = 0
    var size: CGFloat = 28
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shakes: CGFloat = 0

    private var state: Mark.State {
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
            Mark(art: .wings, kin: .wing, size: size, state: state)
            if let glyph {
                Image(systemName: glyph).font(.system(size: size * 0.22, weight: .heavy)).foregroundStyle(.white).frame(width: size * 0.42, height: size * 0.42)
                    .background(mood == .error ? Palette.bad : Palette.good, in: Circle()).offset(x: size * 0.36, y: -size * 0.36)
            }
        }
        .frame(width: size, height: size).animation(reduceMotion ? nil : Spring.snappy, value: level)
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
    /// Lists and forms sit in the calm room, with their name in large letters.
    func wingmanList() -> some View { scrollContentBackground(.hidden).background(Palette.room).tint(Palette.signal).textCase(nil) }
    /// The bar is clear at the top and solid once rows pass under it.
    func titled() -> some View { navigationBarTitleDisplayMode(.large).toolbarBackground(Palette.room, for: .navigationBar) }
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

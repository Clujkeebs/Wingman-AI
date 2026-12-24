// Wingman's face: the attitude indicator, the instrument that tells a pilot which way is up. Sky above,
// earth below, a yellow aircraft that never moves. Level when all is well. It banks while Wingman works,
// and the horizon line becomes your voice while you talk.
import SwiftUI

enum Palette {
    private static func pair(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(uiColor: UIColor { t in
            let v = t.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
        })
    }
    static let zenith = pair(0x0F3F86, 0x07152B)
    static let sky = pair(0x2F7DD1, 0x173A68)
    static let earth = pair(0x6B4A32, 0x3A291D)
    static let soil = pair(0x3D291B, 0x1C130D)
    /// The aircraft. Reserved for Wingman itself and the one main action on a screen.
    static let symbol = Color(red: 1, green: 0.77, blue: 0.10)
    /// Controls on ordinary pages.
    static let signal = pair(0x1C62B0, 0x86B8F5)
    static let page = Color(uiColor: .systemBackground)
    static let card = Color(uiColor: .secondarySystemBackground)
}

enum Mood { case idle, listening, working, attention }

struct Horizon: View {
    var mood: Mood
    var level: Float = 0
    /// Where the horizon sits, from the top.
    var line: CGFloat = 0.5
    var symbol: CGFloat = 1
    var ladder = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: reduceMotion || Fixture.on)) { context in
            let t = Fixture.on ? 1.2 : context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 10_000)
            Canvas { g, size in draw(&g, size, t) }
        }
        .accessibilityHidden(true)
    }

    private func bank(_ t: Double) -> Double {
        switch mood {
        case .working: return reduceMotion ? 7 : sin(t * 0.9) * 8
        case .idle: return reduceMotion ? 0 : sin(t * 0.35) * 1.1
        case .listening, .attention: return 0
        }
    }

    private func draw(_ g: inout GraphicsContext, _ size: CGSize, _ t: Double) {
        let w = size.width, h = size.height, c = CGPoint(x: w / 2, y: h * line)
        g.fill(Path(CGRect(origin: .zero, size: size)), with: .linearGradient(Gradient(colors: [Palette.zenith, Palette.sky]), startPoint: .zero, endPoint: CGPoint(x: 0, y: c.y)))

        var turned = g
        turned.translateBy(x: c.x, y: c.y)
        turned.rotate(by: .degrees(bank(t)))
        let reach = max(w, h) * 1.2, loud = CGFloat(min(max(level, 0), 1)) * (reduceMotion ? 0 : 1)
        var edge = Path()
        var x = -reach
        while x <= reach {
            var y: CGFloat = 0
            if mood == .listening {
                let near = max(0, 1 - abs(x) / (w * 0.55))
                y = near * loud * 30 * CGFloat(sin(Double(x) * 0.05 + t * 8)) + near * loud * 12 * CGFloat(sin(Double(x) * 0.13 - t * 5))
            }
            if x == -reach { edge.move(to: CGPoint(x: x, y: y)) } else { edge.addLine(to: CGPoint(x: x, y: y)) }
            x += 5
        }
        var ground = edge
        ground.addLine(to: CGPoint(x: reach, y: reach)); ground.addLine(to: CGPoint(x: -reach, y: reach)); ground.closeSubpath()
        turned.fill(ground, with: .linearGradient(Gradient(colors: [Palette.earth, Palette.soil]), startPoint: .zero, endPoint: CGPoint(x: 0, y: max(h - c.y, 1))))
        turned.stroke(edge, with: .color(.white), lineWidth: max(1, 2 * symbol))

        if ladder {
            for k in [1, 2, -1] {
                let half: CGFloat = (k % 2 == 0 ? 34 : 18) * symbol, y = -CGFloat(k) * 26 * symbol
                turned.stroke(Path { $0.move(to: CGPoint(x: -half, y: y)); $0.addLine(to: CGPoint(x: half, y: y)) }, with: .color(.white.opacity(0.45)), lineWidth: 1.5 * symbol)
            }
        }
        guard symbol > 0 else { return }
        // The aircraft: two wings with a drop at the inner end, and the nose.
        let s = symbol, paint = mood == .attention ? Color.white : Palette.symbol
        let plane = Path { p in
            for side in [-1.0, 1.0] as [CGFloat] {
                p.move(to: CGPoint(x: c.x + side * 92 * s, y: c.y)); p.addLine(to: CGPoint(x: c.x + side * 34 * s, y: c.y)); p.addLine(to: CGPoint(x: c.x + side * 34 * s, y: c.y + 13 * s))
            }
        }
        g.stroke(plane, with: .color(.black.opacity(0.55)), style: StrokeStyle(lineWidth: 10 * s, lineCap: .round, lineJoin: .round))
        g.stroke(plane, with: .color(paint), style: StrokeStyle(lineWidth: 6.5 * s, lineCap: .round, lineJoin: .round))
        let nose = Path(ellipseIn: CGRect(x: c.x - 6 * s, y: c.y - 6 * s, width: 12 * s, height: 12 * s))
        g.fill(nose, with: .color(paint)); g.stroke(nose, with: .color(.black.opacity(0.55)), lineWidth: 1.5 * s)
    }
}

/// The instrument on its own, for small places.
struct Dial: View {
    var mood: Mood
    var size: CGFloat = 24
    var body: some View {
        Horizon(mood: mood, symbol: size / 230, ladder: size > 90)
            .frame(width: size, height: size).clipShape(Circle())
            .overlay(Circle().strokeBorder(.white.opacity(0.35), lineWidth: max(1, size / 40)))
    }
}

// MARK: - Surfaces

private struct OnGround: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues { var onGround: Bool { get { self[OnGround.self] } set { self[OnGround.self] = newValue } } }

/// A plate to put things on: lighter earth on the instrument, a plain card on ordinary pages.
private struct Plate: ViewModifier {
    @Environment(\.onGround) private var ground
    func body(content: Content) -> some View {
        content.background(ground ? Color.white.opacity(0.10) : Palette.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}
extension View {
    func plate() -> some View { modifier(Plate()) }
    /// White text and light controls, whatever the system appearance.
    func ground() -> some View { environment(\.onGround, true).environment(\.colorScheme, .dark) }
}

// Draws the birds of Flock.swift. They stand free. While one works its wings beat and its eyes look around, with short pauses and blinks.
import SwiftUI

/// The motion profile changes timing, never status or the size of a tap target.
enum AnimalMotion: String, CaseIterable {
    case still, calm, natural, lively
    var speed: Double {
        switch self { case .still: return 0; case .calm: return 0.68; case .natural: return 1; case .lively: return 1.26 }
    }
    func animates(active: Bool, working: Bool, reduced: Bool, fixture: Bool) -> Bool {
        self != .still && active && working && !reduced && !fixture
    }
}

/// Moves the wing about its shoulder. Smooth pursuit between short fixations
/// avoids jumping pupils. All parts share one clock and rest between beats.
struct AnimalPose: Equatable {
    var angle: Double, gaze: CGPoint, lift: CGFloat, lid: CGFloat
    static let idle = AnimalPose(angle: 0, gaze: .zero, lift: 0, lid: 1)
    static let focused = AnimalPose(angle: -7, gaze: CGPoint(x: 0.13, y: 0.18), lift: 0, lid: 1)
    static func frame(_ seconds: Double, motion: AnimalMotion = .natural) -> AnimalPose {
        guard motion != .still, seconds.isFinite else { return .focused }
        let t = max(0, seconds) * motion.speed
        let flap = t.truncatingRemainder(dividingBy: 2.4)
        let wave = flap < 1.2 ? sin(flap * 2.5 * .pi) : 0
        let angle = -(motion == .calm ? 6.0 : 11.0) * wave * wave
        let phase = t.truncatingRemainder(dividingBy: 6.4)
        func ease(_ start: Double, _ length: Double) -> Double {
            let u = min(1, max(0, (phase - start) / length))
            return u * u * (3 - 2 * u)
        }
        let down = ease(1.25, 0.20), left = ease(3.16, 0.18), back = ease(4.8, 0.24)
        let x = 0.15 - 0.04 * down - 0.30 * left + 0.34 * back
        let y = 0.06 + 0.16 * down - 0.21 * left + 0.05 * back
        let lid = 1 - ease(3.09, 0.075) + ease(3.18, 0.115)
        let rise = 0.5 - 0.5 * cos(t * 2 * .pi / 3.2)
        return AnimalPose(angle: angle, gaze: CGPoint(x: x, y: y),
                          lift: CGFloat(rise * (motion == .calm ? 0.7 : 1.45)), lid: CGFloat(lid))
    }
}

/// Which bird, in which colour.
struct Bird: Equatable, Hashable {
    var shape: BirdShape, colour: BirdColour
    var motion: AnimalMotion = .natural
    var accent: BirdColour?
    init(_ shape: BirdShape, _ colour: BirdColour) { self.shape = shape; self.colour = colour }
    /// Reads {shape, kin}. One this version does not know is drawn as the plainest one.
    init?(_ row: Any?) {
        guard let row = row as? [String: Any], let shape = row["shape"] as? String else { return nil }
        self.init(BirdShape(rawValue: shape) ?? .pip, (row["kin"] as? String).flatMap(BirdColour.init(rawValue:)) ?? .cobalt)
        motion = (row["motion"] as? String).flatMap(AnimalMotion.init(rawValue:)) ?? .natural
        accent = (row["accent"] as? String).flatMap(BirdColour.init(rawValue:))
    }
    var row: [String: String] { payload(styled: false) }
    func payload(styled: Bool) -> [String: String] {
        var data = ["shape": shape.rawValue, "kin": colour.rawValue]
        if styled {
            data["motion"] = motion.rawValue
            data["accent"] = accent?.rawValue ?? "match"
        }
        return data
    }
}

/// The paths of the birds are text, as on the web page: M L H V C Q Z, always absolute, several numbers after one letter allowed.
enum BirdPath {
    static func parse(_ text: String) -> Path {
        var path = Path(), at = CGPoint.zero, start = CGPoint.zero
        var letter: Character?, numbers: [CGFloat] = [], digits = ""

        func number() { if let v = Double(digits) { numbers.append(CGFloat(v)) }; digits = "" }
        func point(_ i: Int) -> CGPoint { CGPoint(x: numbers[i], y: numbers[i + 1]) }
        /// The numbers in groups of so many. What is left over is not drawn.
        func groups(_ n: Int, _ draw: (Int) -> Void) { for i in stride(from: 0, through: numbers.count - n, by: n) { draw(i) } }
        func line(_ to: CGPoint) { path.addLine(to: to); at = to }
        func end() {
            number()
            switch letter {
            case "M": groups(2) { i in if i == 0 { at = point(0); start = at; path.move(to: at) } else { line(point(i)) } }
            case "L": groups(2) { line(point($0)) }
            case "H": groups(1) { line(CGPoint(x: numbers[$0], y: at.y)) }
            case "V": groups(1) { line(CGPoint(x: at.x, y: numbers[$0])) }
            case "C": groups(6) { i in at = point(i + 4); path.addCurve(to: at, control1: point(i), control2: point(i + 2)) }
            case "Q": groups(4) { i in at = point(i + 2); path.addQuadCurve(to: at, control: point(i)) }
            case "Z": path.closeSubpath(); at = start
            default: break
            }
            numbers = []
        }
        for c in text {
            if c.isLetter { end(); letter = c }
            else if c.isNumber || c == "." { digits.append(c) }
            else { number(); if c == "-" { digits = "-" } }
        }
        end()
        return path
    }
}

/// A bird read once and kept, ready to draw.
private struct Drawn {
    enum Part { case fill(Path, BirdShape.Tone), stroke(Path, CGFloat, BirdShape.Tone), wing(Path, BirdShape.Tone, root: CGPoint, back: Bool) }
    let parts: [Part], eyes: [BirdShape.Eye]
    init(_ shape: BirdShape) {
        let pair = shape.parts.contains { if case .wing(_, _, true) = $0 { return true } else { return false } }
        eyes = shape.eyes
        parts = shape.parts.map { part in
            switch part {
            case .path(let d, let tone): return .fill(BirdPath.parse(d), tone)
            case .circle(let x, let y, let r, let tone): return .fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)), tone)
            case .line(let d, let width, let tone): return .stroke(BirdPath.parse(d), width, tone)
            case .wing(let d, let tone, let second):
                // Seen from the front a wing hangs from its top. From the side it is held at the breast, where the bird looks.
                let path = BirdPath.parse(d), box = path.boundingRect
                let root = pair ? CGPoint(x: second ? box.minX + box.width * 0.4 : box.maxX - box.width * 0.4, y: box.minY) : CGPoint(x: box.maxX - box.width * 0.12, y: box.minY + box.height * 0.4)
                return .wing(path, tone, root: root, back: second)
            }
        }
    }
    @MainActor private static var kept: [BirdShape: Drawn] = [:]
    @MainActor static func of(_ shape: BirdShape) -> Drawn {
        if let there = kept[shape] { return there }
        let new = Drawn(shape); kept[shape] = new
        return new
    }
}

/// One bird at any size, with what it is doing.
struct BirdView: View {
    let bird: Bird
    var size: CGFloat = 48
    var state: Standing = .still
    /// What it stands on, so the dot is clear of it.
    var behind: Color = Palette.side
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @Environment(\.scenePhase) private var scene
    var preview = false
    static func beat(_ t: Double) -> Double { AnimalPose.frame(t).angle }
    static func gaze(_ t: Double) -> CGPoint { AnimalPose.frame(t).gaze }

    var body: some View {
        let working = state == .working || preview
        Group {
            if bird.motion.animates(active: scene == .active, working: working, reduced: reduceMotion, fixture: Fixture.on) {
                TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
                    let seconds = context.date.timeIntervalSinceReferenceDate
                    picture(AnimalPose.frame(seconds, motion: bird.motion))
                }
            } else { picture(working ? .focused : .idle) }
        }
        .frame(width: size, height: size).opacity(state == .resting ? 0.6 : 1)
        .overlay(alignment: .bottomTrailing) { StandingDot(state: state, size: size, behind: behind) }
        .accessibilityHidden(true)
    }

    private func colour(_ tone: BirdShape.Tone) -> Color {
        let hex = bird.colour.hex
        switch tone {
        case .body: return Color(hex: hex.body)
        case .shade: return Color(hex: bird.accent?.hex.shade ?? hex.shade)
        case .tint: return Color(hex: bird.accent?.hex.tint ?? hex.tint)
        case .beak: return Color(hex: hex.beak)
        case .white: return .white
        case .dark: return Self.dark
        }
    }
    /// A dark beak, and closed eyes. Lighter by night, or it would be gone.
    private static let dark = Color.pair(0x26262F, 0x5C5C6E)

    private func picture(_ pose: AnimalPose) -> some View {
        let drawn = Drawn.of(bird.shape), rests = state == .resting
        return Canvas { g, box in
            g.scaleBy(x: box.width / 100, y: box.height / 100)
            g.translateBy(x: 0, y: -pose.lift)
            for part in drawn.parts {
                switch part {
                case .fill(let path, let tone): g.fill(path, with: .color(colour(tone)))
                case .stroke(let path, let width, let tone): g.stroke(path, with: .color(colour(tone)), style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
                case .wing(let path, let tone, let root, let back):
                    var w = g
                    w.translateBy(x: root.x, y: root.y)
                    w.rotate(by: .degrees(back ? pose.angle : -pose.angle))
                    w.translateBy(x: -root.x, y: -root.y)
                    w.fill(path, with: .color(colour(tone)))
                }
            }
            for eye in drawn.eyes {
                if rests || pose.lid < 0.12 { Self.closed(eye, &g) }
                else {
                    var eyeLayer = g
                    eyeLayer.translateBy(x: 0, y: eye.y)
                    eyeLayer.scaleBy(x: 1, y: pose.lid)
                    eyeLayer.translateBy(x: 0, y: -eye.y)
                    Self.open(eye, pose.gaze, &eyeLayer)
                }
            }
        }
    }
    private static func open(_ e: BirdShape.Eye, _ gaze: CGPoint, _ g: inout GraphicsContext) {
        func disc(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) -> Path { Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)) }
        g.fill(disc(e.x, e.y, e.r), with: .color(.white))
        g.fill(disc(e.x + e.r * gaze.x, e.y + e.r * gaze.y, e.r * 0.62), with: .color(Color(hex: 0x26262F)))
    }
    private static func closed(_ e: BirdShape.Eye, _ g: inout GraphicsContext) {
        var lid = Path()
        lid.move(to: CGPoint(x: e.x - e.r * 0.8, y: e.y))
        lid.addQuadCurve(to: CGPoint(x: e.x + e.r * 0.8, y: e.y), control: CGPoint(x: e.x, y: e.y + e.r * 0.9))
        g.stroke(lid, with: .color(dark), style: StrokeStyle(lineWidth: 3, lineCap: .round))
    }
}

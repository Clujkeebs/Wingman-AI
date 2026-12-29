// Who is who: Wingman is two wings on a blue disc, every agent a bird of its own (Bird.swift). What each is doing shows on it.
import SwiftUI

/// What someone is doing, as their mark shows it.
enum Standing: Equatable { case still, working, asks, news, resting }

/// What an agent's colour is for besides its bird: the light card of its question, and its name among other words.
struct Kin: Equatable {
    /// Behind a question. The words on it are Palette.ink.
    let tint: Color
    /// Its name, readable on that tint.
    let name: Color
    /// Quieter words on a tint.
    static let quiet = Color.pair(0x131316, 0xF4F4F2, 0.72, 0.72)
    static let wing = Kin(0x2742D0, 0xB9C9FF)
    /// You, where someone names you: the accent.
    static let you = Kin(.cobalt)

    init(_ colour: BirdColour) { self.init(colour.hex.body, colour.hex.tint) }
    private init(_ body: UInt32, _ light: UInt32) {
        let day = Self.day(light), night = Self.night(body)
        tint = .pair(day, night)
        name = .pair(Shades.readable(body, on: day), Shades.readable(light, on: night))
    }
    static func day(_ light: UInt32) -> UInt32 { Shades.mix(light, 0xFFFFFF, 0.5) }
    static func night(_ body: UInt32) -> UInt32 { Shades.mix(body, 0x1F1F23, 0.76) }
}

/// Wingman's two wings, in a box of 100 by 100.
enum Wings {
    static let blue: UInt32 = 0x2742D0, pale: UInt32 = 0x9DB1FF
    static let big: Path = wing(15.6, 54.3, 33.7, 21.6, 82.7, 21.6, 43.9, 54.3, 39.7)
    static let small: Path = wing(34.5, 79.2, 63.7, 57.7, 82.7, 57.7, 71.5, 79.2, 50.9)
    /// For places that draw by hand.
    static func leaves(in r: CGRect) -> [(Path, UIColor)] {
        let fit = CGAffineTransform(translationX: r.minX, y: r.minY).scaledBy(x: r.width / 100, y: r.height / 100)
        return [(big.applying(fit), .white), (small.applying(fit), UIColor(red: 0.616, green: 0.694, blue: 1, alpha: 1))]
    }
    /// One wing: from its root at the lower left up to the tip, and back along the lower edge.
    private static func wing(_ x: CGFloat, _ y: CGFloat, _ rise: CGFloat, _ top: CGFloat, _ tip: CGFloat, _ tipY: CGFloat, _ fall: CGFloat, _ base: CGFloat, _ heel: CGFloat) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: x, y: y))
        p.addCurve(to: CGPoint(x: tip, y: tipY), control1: CGPoint(x: x, y: rise), control2: CGPoint(x: x + (tip - x) * 0.27, y: top))
        p.addCurve(to: CGPoint(x: heel, y: base), control1: CGPoint(x: tip, y: fall), control2: CGPoint(x: x + (tip - x) * 0.72, y: base))
        p.closeSubpath()
        return p
    }
}

/// Wingman itself, with what it is doing on it.
struct Mark: View {
    var size: CGFloat = 48
    var state: Standing = .still
    /// What it sits on, so the dot stands clear of it.
    var behind: Color = Palette.side
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scene

    var body: some View {
        Canvas { g, box in
            g.scaleBy(x: box.width / 100, y: box.height / 100)
            g.fill(Wings.big, with: .color(.white)); g.fill(Wings.small, with: .color(Color(hex: Wings.pale)))
        }
        .background(Color(hex: Wings.blue)).clipShape(Circle())
        .opacity(state == .resting ? 0.6 : 1)
        .frame(width: size, height: size)
        .overlay { if state == .working { ring.padding(-size * 0.11).transition(.opacity) } }
        .animation(reduceMotion || Fixture.on ? nil : .easeOut(duration: 0.16), value: state)
        .overlay(alignment: .bottomTrailing) { StandingDot(state: state, size: size, behind: behind) }
        .accessibilityHidden(true)
    }
    /// A full faint track, so it also says "working" when nothing may move.
    private var ring: some View {
        let width: CGFloat = max(2, size * 0.06)
        return ZStack {
            Circle().stroke(Palette.accent.opacity(0.24), lineWidth: width)
            TimelineView(.animation(minimumInterval: 1.0 / 30, paused: reduceMotion || Fixture.on || scene != .active)) { context in
                let turn = context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1.6) / 1.6
                Circle().trim(from: 0, to: 0.3).stroke(Palette.accent, style: StrokeStyle(lineWidth: width, lineCap: .round)).rotationEffect(.degrees(Fixture.on || reduceMotion || scene != .active ? -60 : turn * 360))
            }
        }
        .padding(width / 2)
    }
}

/// Orange: it waits for you. Blue: there is something you have not seen.
struct StandingDot: View {
    let state: Standing, size: CGFloat, behind: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        Group {
            if state == .asks || state == .news {
                let s = max(9, size * 0.24)
                Circle().fill(state == .asks ? Palette.hold : Palette.accent).frame(width: s, height: s)
                    .background { Circle().fill(behind).padding(-max(2, s * 0.2)) }.offset(x: s * 0.1, y: s * 0.04)
                    .transition(.scale(scale: 0.7).combined(with: .opacity))
            }
        }
        .animation(reduceMotion || Fixture.on ? nil : .easeOut(duration: 0.18), value: state)
    }
}

// MARK: - Who has which bird

/// The bird comes from the server. An older one sends none: then it is picked once, from what the agent does, and kept, so nobody
/// changes because someone new came.
@MainActor
enum Faces {
    private static let key = "birds"
    private static var kept: [String: [String: String]] {
        get { UserDefaults.standard.dictionary(forKey: key) as? [String: [String: String]] ?? [:] }
        set { UserDefaults.standard.set(newValue, forKey: key) }
    }

    /// Which bird goes with a name and a job.
    nonisolated static func shape(name: String, job: String, code: Bool) -> BirdShape {
        let words = (name + " " + job).lowercased()
        func has(_ list: [String]) -> Bool { list.contains { words.contains($0) } }
        if code { return .woodpecker }
        if has(["mail", "inbox", "repl", "message", "invoice", "answer"]) { return .pelican }
        if has(["trip", "travel", "flight", "train", "hotel", "calendar", "weather", "morning"]) { return .flamingo }
        if has(["price", "watch", "monitor", "track", "find", "look", "news", "search", "research", "deal"]) { return .owl }
        if has(["write", "note", "list", "plan", "report", "study", "school", "post"]) { return .toucan }
        let sum = name.unicodeScalars.reduce(0) { $0 + Int($1.value) }
        return [BirdShape.pip, .duck, .penguin, .cockatoo, .kiwi][sum % 5]
    }
    /// The colour that goes with a bird, else the first one nobody has.
    nonisolated static func colour(_ shape: BirdShape, taken: Set<BirdColour>) -> BirdColour {
        let wish: BirdColour
        switch shape {
        case .woodpecker, .duck: wish = .leaf
        case .pelican: wish = .raspberry
        case .flamingo: wish = .tangerine
        case .owl, .pip: wish = .cobalt
        case .toucan, .penguin: wish = .violet
        case .cockatoo: wish = .sun
        case .kiwi: wish = .brick
        default: wish = .cobalt
        }
        return taken.contains(wish) ? BirdColour.allCases.first { !taken.contains($0) } ?? wish : wish
    }

    static func of(_ a: AgentItem) -> Bird {
        if let bird = a.bird { return bird }
        var all = Fixture.on ? [:] : kept
        if let bird = Bird(all[a.slug]) { return bird }
        let there = Set(HomeFeed.shared.agents.map(\.slug)), shape = Self.shape(name: a.name, job: a.job, code: a.code)
        let bird = Bird(shape, Self.colour(shape, taken: Set(all.filter { there.contains($0.key) }.values.compactMap { Bird($0)?.colour })))
        if !Fixture.on { all[a.slug] = bird.row; kept = all }
        return bird
    }
    static func kin(_ a: AgentItem) -> Kin { a.own ? .wing : Kin(of(a).colour) }
}

/// An agent's bird, or Wingman's wings for the session that is its own.
struct AgentFace: View {
    let agent: AgentItem
    var size: CGFloat = 48
    var behind: Color = Palette.side
    /// Only the bird, without what it is doing.
    var plain = false
    private var state: Standing {
        if plain { return .still }
        if agent.waiting { return .asks }
        if agent.working { return .working }
        if agent.paused { return .resting }
        return agent.unseen > 0 ? .news : .still
    }
    var body: some View {
        if agent.own { Mark(size: size, state: state, behind: behind) } else { BirdView(bird: Faces.of(agent), size: size, state: state, behind: behind) }
    }
}

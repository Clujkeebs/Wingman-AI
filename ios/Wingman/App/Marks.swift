// Everyone you can talk to has one mark: a face in the list, the pattern on what they tell you, and, blown up, the room you
// enter when you open them. Helpers are round, things being built are rounded squares.
import SwiftUI

/// A family of colours that belongs to one of them.
struct Kin: Equatable {
    /// The mark and a question: the same by day and by night. `c2` is lighter, `c3` deeper.
    let c: Color, c2: Color, c3: Color
    /// Words on `c`.
    let t: Color, t2: Color
    /// The room, deep by night.
    let room: Color, room2: Color, room3: Color, roomText: Color, roomText2: Color
    /// The main button in the room and on a question.
    let button: Color, buttonText: Color, roomButton: Color, roomButtonText: Color
    /// Quiet: a result, the row you are on.
    let tint: Color, tintText: Color

    private init(_ c: UInt32, _ c2: UInt32, _ c3: UInt32, text t: UInt32, _ t2: UInt32, night n: UInt32, _ n2: UInt32, _ n3: UInt32, text nt: UInt32, _ nt2: UInt32,
                 button b: UInt32, _ bt: UInt32, nightButton nb: UInt32, _ nbt: UInt32, tint: UInt32, _ nightTint: UInt32) {
        self.c = Color(hex: c); self.c2 = Color(hex: c2); self.c3 = Color(hex: c3); self.t = Color(hex: t); self.t2 = Color(hex: t2)
        room = .pair(c, n); room2 = .pair(c2, n2); room3 = .pair(c3, n3); roomText = .pair(t, nt); roomText2 = .pair(t2, nt2)
        button = Color(hex: b); buttonText = Color(hex: bt); roomButton = .pair(b, nb); roomButtonText = .pair(bt, nbt)
        self.tint = .pair(tint, nightTint); tintText = Palette.ink
    }

    static let wing = Kin(0x2742D0, 0x3654E4, 0x1E36B4, text: 0xFFFFFF, 0xD3DCFF, night: 0x1B2F9E, 0x233AB4, 0x162782, text: 0xFFFFFF, 0xD3DCFF,
                          button: 0xFFFFFF, 0x1B2F9C, nightButton: 0xFFFFFF, 0x1B2F9C, tint: 0xDDE5FD, 0x24307A)
    static let marigold = Kin(0xFFC53F, 0xFFD774, 0xF7AE17, text: 0x382300, 0x5C3D00, night: 0x7A5000, 0x8E6005, 0x684300, text: 0xFFEFC9, 0xFFDD93,
                              button: 0x382300, 0xFFF2CF, nightButton: 0xFFC53F, 0x382300, tint: 0xFFF1CD, 0x3A2B0B)
    static let rose = Kin(0xFF9DB0, 0xFFBFCB, 0xF87E97, text: 0x47091B, 0x6E1D33, night: 0x7B2740, 0x8D344E, 0x691D34, text: 0xFFE8EC, 0xFFC4CF,
                          button: 0x47091B, 0xFFE8EC, nightButton: 0xFF9DB0, 0x47091B, tint: 0xFFE6EB, 0x41192A)
    static let sky = Kin(0x80D1E6, 0xAEE5F1, 0x54B7D1, text: 0x042D38, 0x0B4856, night: 0x0F5468, 0x17667C, 0x0A4557, text: 0xE2F8FD, 0xAEE5F1,
                         button: 0x042D38, 0xDDF6FC, nightButton: 0x80D1E6, 0x042D38, tint: 0xDDF4FA, 0x0E3442)
    static let mint = Kin(0x66D2A3, 0x96E6C4, 0x3BB682, text: 0x042D1D, 0x0A4A31, night: 0x0D5B3D, 0x146D4B, 0x094A31, text: 0xE0FAEE, 0xA6EACB,
                          button: 0x042D1D, 0xDDF9EC, nightButton: 0x66D2A3, 0x042D1D, tint: 0xDDF7EA, 0x0E3A2C)
    static let coral = Kin(0xFF966B, 0xFFB899, 0xEE7444, text: 0x401200, 0x662405, night: 0x84361A, 0x964426, 0x702B12, text: 0xFFE7DC, 0xFFC3A8,
                           button: 0x401200, 0xFFE7DC, nightButton: 0xFF966B, 0x401200, tint: 0xFFE9DF, 0x43200F)
    static let lilac = Kin(0xC3A8FF, 0xDACAFF, 0xA585F2, text: 0x210F4F, 0x3F2880, night: 0x4A3391, 0x5A42A5, 0x3D297C, text: 0xF0E9FF, 0xDACAFF,
                           button: 0x210F4F, 0xF0E9FF, nightButton: 0xC3A8FF, 0x210F4F, tint: 0xEFE8FF, 0x2C2057)
    static let all: [Kin] = [.marigold, .rose, .sky, .mint, .coral, .lilac]
}

/// The drawings. Each is made for a box of 100 by 100 and takes three tones: dark, light and accent.
enum Art: Int, CaseIterable {
    case wings, eye, fold, horizon, awning, tiles, stripes, petals

    /// The colours it has as a face.
    var tones: [Color] {
        switch self {
        case .wings: return [Color(hex: 0x9DB1FF), .white, .white]
        case .eye: return [Color(hex: 0x000000, 0.16), Color(hex: 0xFFFFFF, 0.82), Color(hex: 0x000000, 0.80)]
        case .fold: return [Color(hex: 0x000000, 0.10), Color(hex: 0xFFFFFF, 0.72), Color(hex: 0x000000, 0.74)]
        case .horizon: return [Color(hex: 0x000000, 0.34), Color(hex: 0xFFFFFF, 0.94), Color(hex: 0xFFFFFF, 0.42)]
        case .awning: return [Color(hex: 0x000000, 0.55), Color(hex: 0xFFFFFF, 0.92), Color(hex: 0x000000, 0.76)]
        case .tiles: return [Color(hex: 0x000000, 0.72), Color(hex: 0xFFFFFF, 0.70), Color(hex: 0x000000, 0.22)]
        case .stripes: return [Color(hex: 0x000000, 0.62), Color(hex: 0xFFFFFF, 0.74), Color(hex: 0x000000, 0.14)]
        case .petals: return [Color(hex: 0x000000, 0.18), Color(hex: 0xFFFFFF, 0.86), Color(hex: 0x000000, 0.70)]
        }
    }

    func draw(_ g: inout GraphicsContext, _ dark: Color, _ light: Color, _ accent: Color) {
        func fill(_ p: Path, _ c: Color) { g.fill(p, with: .color(c)) }
        func disc(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) -> Path { Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)) }
        func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> Path { Path(CGRect(x: x, y: y, width: w, height: h)) }
        switch self {
        case .wings:
            fill(Self.big, light); fill(Self.small, dark)
        case .eye:
            fill(disc(50, 50, 36), dark); fill(disc(50, 50, 24), light); fill(disc(57, 43, 12), accent)
        case .fold:
            var flap = Path(); flap.move(to: CGPoint(x: 0, y: 0)); flap.addLine(to: CGPoint(x: 100, y: 0)); flap.addLine(to: CGPoint(x: 100, y: 20))
            flap.addLine(to: CGPoint(x: 50, y: 62)); flap.addLine(to: CGPoint(x: 0, y: 20)); flap.closeSubpath()
            var body = Path(); body.move(to: CGPoint(x: 0, y: 100)); body.addLine(to: CGPoint(x: 0, y: 20)); body.addLine(to: CGPoint(x: 50, y: 62))
            body.addLine(to: CGPoint(x: 100, y: 20)); body.addLine(to: CGPoint(x: 100, y: 100)); body.closeSubpath()
            fill(flap, light); fill(body, dark); fill(disc(50, 58, 11), accent)
        case .horizon:
            var sun = Path(); sun.addArc(center: CGPoint(x: 50, y: 58), radius: 28, startAngle: .degrees(180), endAngle: .degrees(0), clockwise: false); sun.closeSubpath()
            fill(sun, light); fill(box(0, 58, 100, 42), dark); fill(box(0, 70, 100, 7), accent); fill(box(0, 86, 100, 6), accent)
        case .awning:
            for i in 0..<5 { fill(Self.scallop(CGFloat(i) * 20, 20, 58), i % 2 == 0 ? light : dark) }
            fill(Path(roundedRect: CGRect(x: 38, y: 68, width: 24, height: 40), cornerRadius: 3), accent)
        case .tiles:
            fill(Self.quarter(CGPoint(x: 0, y: 0), 0), dark); fill(Self.quarter(CGPoint(x: 100, y: 0), 90), light)
            fill(Self.quarter(CGPoint(x: 100, y: 100), 180), accent); fill(Self.quarter(CGPoint(x: 0, y: 100), 270), light)
        case .stripes:
            fill(Path(roundedRect: CGRect(x: 18, y: 26, width: 64, height: 13), cornerRadius: 6.5), dark)
            fill(Path(roundedRect: CGRect(x: 18, y: 45, width: 44, height: 13), cornerRadius: 6.5), light)
            fill(Path(roundedRect: CGRect(x: 18, y: 64, width: 56, height: 13), cornerRadius: 6.5), dark)
        case .petals:
            for i in 0..<4 {
                let turn = CGAffineTransform(translationX: 50, y: 50).rotated(by: CGFloat(i) * .pi / 2).translatedBy(x: -50, y: -50)
                fill(Path(ellipseIn: CGRect(x: 36, y: 8, width: 28, height: 44)).applying(turn), light)
            }
            fill(disc(50, 50, 13), accent)
        }
    }

    private static var big: Path { wing(15.6, 54.3, 33.7, 21.6, 82.7, 21.6, 43.9, 54.3, 39.7) }
    private static var small: Path { wing(34.5, 79.2, 63.7, 57.7, 82.7, 57.7, 71.5, 79.2, 50.9) }
    /// Wingman's two wings, for places that draw by hand.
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
    static func scallop(_ x: CGFloat, _ w: CGFloat, _ h: CGFloat) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: x, y: 0)); p.addLine(to: CGPoint(x: x + w, y: 0)); p.addLine(to: CGPoint(x: x + w, y: h - w / 2))
        p.addArc(center: CGPoint(x: x + w / 2, y: h - w / 2), radius: w / 2, startAngle: .degrees(0), endAngle: .degrees(180), clockwise: false)
        p.closeSubpath()
        return p
    }
    /// A quarter of a disc whose corner sits at a point, turned clockwise.
    private static func quarter(_ at: CGPoint, _ from: Double) -> Path {
        var p = Path()
        p.move(to: at); p.addArc(center: at, radius: 50, startAngle: .degrees(from), endAngle: .degrees(from + 90), clockwise: false); p.closeSubpath()
        return p
    }
}

/// The face, at any size, with what it is doing around it.
struct Mark: View {
    enum State: Equatable { case still, working, asks, news, resting }
    let art: Art, kin: Kin
    var square = false
    var size: CGFloat = 48
    var state: State = .still
    /// What it sits on, so the badge stands clear of it.
    var behind: Color = Palette.side
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var corner: CGFloat { square ? size * 0.29 : size / 2 }
    var body: some View {
        let tones = art.tones
        Canvas { g, box in
            g.scaleBy(x: box.width / 100, y: box.height / 100)
            art.draw(&g, tones[0], tones[1], tones[2])
        }
        .background(kin.c).clipShape(RoundedRectangle(cornerRadius: corner, style: .continuous))
        .saturation(state == .resting ? 0.35 : 1).opacity(state == .resting ? 0.55 : 1)
        .frame(width: size, height: size)
        .overlay { if state == .working { ring.padding(-size * 0.11) } }
        .overlay(alignment: .topTrailing) { badge }
        .accessibilityHidden(true)
    }
    /// A full faint track, so it also says "working" when nothing may move.
    private var ring: some View {
        let width: CGFloat = max(2, size * 0.06), side: CGFloat = size * 1.22 - width, r: CGFloat = square ? corner * 1.2 : side / 2
        let straight: CGFloat = 4 * (side - 2 * r), bent: CGFloat = 2 * CGFloat.pi * r
        let round: CGFloat = straight + bent
        let shape = RoundedRectangle(cornerRadius: r, style: .circular)
        return ZStack {
            shape.stroke(kin.c3.opacity(0.28), lineWidth: width)
            TimelineView(.animation(minimumInterval: 1.0 / 40, paused: reduceMotion || Fixture.on)) { context in
                let turn = context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1.6) / 1.6
                let phase: CGFloat = Fixture.on ? 0 : -round * CGFloat(turn)
                shape.stroke(kin.c3, style: StrokeStyle(lineWidth: width, lineCap: .round, dash: [round * 0.3, round * 0.7], dashPhase: phase))
            }
        }
        .padding(width / 2)
    }
    @ViewBuilder private var badge: some View {
        let s = max(16, size * 0.44)
        if state == .asks {
            Text("?").font(.system(size: s * 0.66, weight: .bold)).foregroundStyle(Palette.page).frame(width: s, height: s)
                .background(Palette.ink, in: UnevenRoundedRectangle(topLeadingRadius: s / 2, bottomLeadingRadius: s * 0.16, bottomTrailingRadius: s / 2, topTrailingRadius: s / 2))
                .background { UnevenRoundedRectangle(topLeadingRadius: s / 2, bottomLeadingRadius: s * 0.16, bottomTrailingRadius: s / 2, topTrailingRadius: s / 2).fill(behind).padding(-2.5) }
                .offset(x: s * 0.32, y: -s * 0.28)
        } else if state == .news {
            Circle().fill(Palette.ink).frame(width: s * 0.6, height: s * 0.6).background { Circle().fill(behind).padding(-2.5) }.offset(x: s * 0.06, y: -s * 0.02)
        }
    }
}

/// The same drawing, large and quiet, low in the corner of the room. Words never sit on it.
struct RoomArt: View {
    let art: Art, kin: Kin
    @Environment(\.topInset) private var top
    var body: some View {
        Canvas { g, box in
            let side = min(box.width, box.height) * 1.05
            if art == .awning { return }
            g.translateBy(x: box.width - side * 0.74, y: box.height - side * 0.62)
            g.scaleBy(x: side / 100, y: side / 100)
            art.draw(&g, kin.room3, kin.room2, kin.room3)
        }
        .overlay(alignment: .top) { if art == .awning { Awning(kin: kin, band: top) } }
        .allowsHitTesting(false).accessibilityHidden(true)
    }
}

/// The shop front: whole stripes across the full width.
struct Awning: View {
    let kin: Kin
    var height: CGFloat = 46
    /// One plain strip above the stripes, where the clock and the battery stand.
    var band: CGFloat = 0
    var body: some View {
        Canvas { g, box in
            if band > 0 { g.fill(Path(CGRect(x: 0, y: 0, width: box.width, height: band + 1)), with: .color(Color(hex: 0x0B6B47))); g.translateBy(x: 0, y: band) }
            let count = max(3, Int((box.width / 40).rounded()) | 1), w = box.width / CGFloat(count)
            for i in 0..<count { g.fill(Art.scallop(CGFloat(i) * w, w + 0.5, height), with: .color(i % 2 == 0 ? Color(hex: 0x0B6B47) : Color(hex: 0xF0FFF8))) }
        }
        .frame(height: height + band)
    }
}

// MARK: - Who has which face

/// A face is picked once, from what the helper does, and kept: nobody changes colour because someone new came.
@MainActor
enum Faces {
    private static let key = "faces"
    private static var kept: [String: String] {
        get { UserDefaults.standard.dictionary(forKey: key) as? [String: String] ?? [:] }
        set { UserDefaults.standard.set(newValue, forKey: key) }
    }

    /// What its drawing should be, from its name and job.
    nonisolated static func art(name: String, job: String, code: Bool) -> Art {
        let words = (name + " " + job).lowercased()
        func has(_ list: [String]) -> Bool { list.contains { words.contains($0) } }
        if code { return has(["shop", "store", "page", "site", "landing"]) ? .awning : .tiles }
        if has(["mail", "inbox", "repl", "message", "invoice", "answer"]) { return .fold }
        if has(["trip", "travel", "flight", "train", "hotel", "calendar", "weather", "morning"]) { return .horizon }
        if has(["price", "watch", "monitor", "track", "find", "look", "news", "search", "research", "deal"]) { return .eye }
        if has(["write", "note", "list", "plan", "report", "study", "school", "post"]) { return .stripes }
        let sum = name.unicodeScalars.reduce(0) { $0 + Int($1.value) }
        return [Art.petals, .stripes, .tiles, .horizon][sum % 4]
    }
    /// The colour that goes with a drawing, else the first one nobody has.
    nonisolated static func colour(_ art: Art, taken: Set<Int>) -> Int {
        let wish: Int
        switch art {
        case .eye: wish = 0
        case .fold: wish = 1
        case .horizon: wish = 2
        case .awning: wish = 3
        case .tiles, .wings: wish = 4
        case .stripes, .petals: wish = 5
        }
        if !taken.contains(wish) { return wish }
        return (0..<Kin.all.count).first { !taken.contains($0) } ?? wish
    }

    static func of(_ a: AgentItem) -> (art: Art, kin: Kin) {
        var all = Fixture.on ? [:] : kept
        if let two = all[a.slug]?.split(separator: "-").compactMap({ Int($0) }), two.count == 2, let art = Art(rawValue: two[0]), Kin.all.indices.contains(two[1]) { return (art, Kin.all[two[1]]) }
        let art = Self.art(name: a.name, job: a.job, code: a.code)
        if a.own { return (.wings, .wing) }
        let there = Set(HomeFeed.shared.agents.map(\.slug))
        let taken = Set(all.filter { there.contains($0.key) }.values.compactMap { $0.split(separator: "-").last.flatMap { Int($0) } })
        let colour = Self.colour(art, taken: Fixture.on ? [] : taken)
        if !Fixture.on { all[a.slug] = "\(art.rawValue)-\(colour)"; kept = all }
        return (art, Kin.all[colour])
    }
}

/// The face of a helper or of something being built.
struct AgentFace: View {
    let agent: AgentItem
    var size: CGFloat = 48
    var behind: Color = Palette.side
    /// Only the face, without what it is doing.
    var plain = false
    private var state: Mark.State {
        if plain { return .still }
        if agent.waiting { return .asks }
        if agent.working { return .working }
        if agent.paused { return .resting }
        return agent.unseen > 0 ? .news : .still
    }
    var body: some View {
        let face = Faces.of(agent)
        Mark(art: face.art, kin: face.kin, square: agent.code, size: size, state: state, behind: behind)
    }
}

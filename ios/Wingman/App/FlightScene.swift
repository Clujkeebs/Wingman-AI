import SwiftUI

/// A small window onto the day. The sun, clouds and mark settle once on arrival.
struct FlightScene: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var landed = false
    private var dusk: Bool { scheme == .dark }
    private var still: Bool { reduced || Fixture.on }
    private var settled: Bool { landed || still }

    var body: some View {
        ZStack {
            horizon
            FlightTrail()
                .trim(from: 0, to: settled ? 1 : 0)
                .stroke(Color.white.opacity(0.88), style: StrokeStyle(lineWidth: 1.6, lineCap: .round, dash: [3, 6]))
                .animation(still ? nil : .easeOut(duration: 0.88), value: landed)
            GeometryReader { box in
                Mark(size: box.size.height * 0.42)
                    .overlay { Circle().stroke(.white.opacity(0.88), lineWidth: 2) }
                    .shadow(color: Color(hex: 0x152A72, 0.26), radius: 10, y: 6)
                    .rotationEffect(.degrees(settled ? -6 : -30))
                    .position(x: box.size.width * (settled ? 0.57 : 0.26), y: box.size.height * (settled ? 0.46 : 0.72))
                    .animation(still ? nil : .spring(response: 0.96, dampingFraction: 0.81), value: landed)
            }
        }
        .aspectRatio(2.65, contentMode: .fit)
        .clipShape(Capsule())
        .overlay { Capsule().strokeBorder(Palette.line) }
        .accessibilityHidden(true)
        .allowsHitTesting(false)
        .onAppear { landed = true }
    }

    private var horizon: some View {
        ZStack {
            LinearGradient(colors: dusk
                ? [Color(hex: 0x22205E), Color(hex: 0x715CBE), Color(hex: 0xF28F93), Color(hex: 0xFFCB93)]
                : [Color(hex: 0x5EACFF), Color(hex: 0xABE2FF), Color(hex: 0xFFF0C9)],
                startPoint: .top, endPoint: .bottom)
            GeometryReader { box in
                let w = box.size.width, h = box.size.height
                Circle().fill(dusk ? Color(hex: 0xFFF4E1) : Color(hex: 0xFFD064))
                    .frame(width: h * 0.29)
                    .shadow(color: .white.opacity(0.7), radius: 16)
                    .position(x: w * 0.29, y: h * (settled ? 0.39 : 0.58))
                    .animation(still ? nil : .easeOut(duration: 1.2), value: landed)
                if dusk {
                    ForEach(0..<19, id: \.self) { i in
                        Circle().fill(.white.opacity(i.isMultiple(of: 3) ? 0.9 : 0.5))
                            .frame(width: i.isMultiple(of: 4) ? 2.5 : 1.4)
                            .position(x: w * CGFloat((37 * i + 7) % 100) / 100, y: h * CGFloat((i * 23 + 9) % 49) / 100)
                    }
                }
                cloud(width: w * 0.25).position(x: w * 0.81, y: h * 0.37)
                    .offset(x: settled ? 0 : 24)
                    .animation(still ? nil : .easeOut(duration: 1.6), value: landed)
                cloud(width: w * 0.17).position(x: w * 0.14, y: h * 0.49)
            }
            Ridge().fill(dusk ? Color(hex: 0x635598) : Color(hex: 0x7BBBE6))
            Ridge().fill(dusk ? Color(hex: 0x37397A) : Color(hex: 0x458CCA))
                .scaleEffect(x: -1).offset(y: 9)
            Ridge().fill(dusk ? Color(hex: 0x202957) : Color(hex: 0x2866A0)).offset(y: 26)
        }
    }

    private func cloud(width: CGFloat) -> some View {
        ZStack(alignment: .bottom) {
            Capsule().frame(width: width, height: width * 0.09)
            Circle().frame(width: width * 0.26).offset(x: -width * 0.1)
            Circle().frame(width: width * 0.18).offset(x: width * 0.085)
        }.foregroundStyle(.white).compositingGroup().opacity(dusk ? 0.22 : 0.85)
    }
}

private struct Ridge: Shape {
    func path(in rect: CGRect) -> Path {
        let w = rect.width, h = rect.height
        var p = Path()
        p.move(to: CGPoint(x: 0, y: h))
        let points: [(CGFloat, CGFloat)] = [(0,0.64), (0.12,0.55), (0.23,0.71), (0.30,0.67), (0.52,0.88), (0.70,0.64), (0.77,0.68), (0.93,0.47), (1,0.60), (1,1)]
        for (x,y) in points { p.addLine(to: CGPoint(x: w * x, y: h * y)) }
        p.closeSubpath()
        return p
    }
}

private struct FlightTrail: Shape {
    func path(in rect: CGRect) -> Path {
        let w = rect.width, h = rect.height
        func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: w * x, y: h * y) }
        var p = Path()
        p.move(to: at(0.09,0.94))
        p.addCurve(to: at(0.40,0.54), control1: at(0.35,0.89), control2: at(0.42,0.87))
        p.addCurve(to: at(0.56,0.46), control1: at(0.38,0.23), control2: at(0.26,0.98))
        return p
    }
}

/// A conversation appears as a unit. Streaming text never retriggers this animation.
struct RoomArrival: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduced
    let destination: Place
    @State private var arrived = false
    func body(content: Content) -> some View {
        let stage = Stage.shared
        let entering = !arrived && !reduced && !Fixture.on && stage.arrival == destination
        return content.opacity(entering ? 0.72 : 1)
            .onAppear {
                guard stage.arrival == destination else { return }
                withAnimation(entering ? .easeOut(duration: 0.18) : nil) { arrived = true }
                stage.arrival = nil
            }
    }
}

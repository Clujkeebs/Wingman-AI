// The camera on the page: the live picture large, and under it either what you can ask, or the list that writes itself.
import SwiftUI

struct EyesRoom: View {
    let page: Page
    @ObservedObject private var eyes = Eyes.shared
    @ObservedObject private var apps = MiniApps.shared
    @EnvironmentObject private var brain: Brain
    private var beside: Bool { page.width >= 700 && page.width > page.height * 0.95 }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            head
            if beside {
                HStack(alignment: .top, spacing: 22) { glass; under.frame(width: 320) }
            } else {
                glass.frame(maxHeight: eyes.list == nil ? .infinity : max(200, page.height * 0.44))
                under
            }
        }
        .padding(.horizontal, page.wide ? 28 : 16).padding(.top, page.height < 460 ? 12 : 22).padding(.bottom, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .onAppear { eyes.appear() }.onDisappear { eyes.vanish() }
    }

    private var head: some View {
        HStack(spacing: 14) {
            Button { Stage.shared.show(.day) } label: { RoundKey(icon: "chevron.left") }.accessibilityLabel("Close")
            Text(title).headline2().lineLimit(1).minimumScaleFactor(0.7).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            Button { eyes.flip() } label: { RoundKey(icon: "arrow.triangle.2.circlepath.camera") }.accessibilityLabel(eyes.front ? "Use the camera on the back" : "Use the camera on the front")
            if eyes.list != nil { Button { eyes.finish() } label: { QuietLabel(text: "Done", filled: true) } }
        }
        .buttonStyle(Pressed())
    }
    private var title: String { eyes.watching != nil ? "Watching" : eyes.list.map { $0.title.isEmpty ? "New list" : $0.title } ?? "Look" }

    // MARK: The live picture

    private var glass: some View {
        let shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
        return ZStack {
            Color.black
            if Fixture.on { FixtureTable() } else { LensView(lens: eyes.lens, on: eyes.on, round: eyes.round).opacity(eyes.on ? 1 : 0) }
            if !eyes.trouble.isEmpty { trouble } else if !eyes.on { Spinner(color: .white, size: 34) }
        }
        .overlay(alignment: .top) { if let s = eyes.same, eyes.list != nil { more(s) } else if !line.isEmpty { Text(line).font(.body.weight(.medium)).lineLimit(2).multilineTextAlignment(.center).foregroundStyle(.white).padding(.horizontal, 18).padding(.vertical, 10).background(.black.opacity(0.55), in: Capsule()).padding(14).transition(.opacity).id(line) } }
        .overlay(alignment: .bottom) { if eyes.on, eyes.watching == nil { shutter.padding(.bottom, 16) } }
        .clipShape(shape).contentShape(shape)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .contain).accessibilityLabel("The camera")
    }
    private func more(_ s: Eyes.Same) -> some View {
        HStack(spacing: 14) {
            Text("\(s.name) is on it, \(s.now) so far").font(.body.weight(.medium)).lineLimit(2).foregroundStyle(.white)
            Button { eyes.more() } label: { Text("+1").font(.headline.monospacedDigit()).foregroundStyle(.black).padding(.horizontal, 16).frame(minHeight: 40).background(.white, in: Capsule()).contentShape(Capsule()) }.buttonStyle(Pressed()).accessibilityLabel("One more of it")
        }
        .padding(.leading, 18).padding(.trailing, 7).padding(.vertical, 7).background(.black.opacity(0.55), in: Capsule()).padding(14).transition(.opacity)
    }
    private var line: String {
        guard eyes.on, eyes.list != nil else { return eyes.on && eyes.watching == nil ? eyes.hint : "" }
        return !eyes.hint.isEmpty ? eyes.hint : eyes.times == 0 && eyes.shots.isEmpty ? "Hold up the first one" : ""
    }
    private var shutter: some View {
        Button { if eyes.list == nil { Haptics.tick(); brain.say("What is this?") } else { eyes.snap() } } label: {
            Circle().fill(.white).frame(width: 58, height: 58).padding(5).overlay { Circle().strokeBorder(.white, lineWidth: 3) }.contentShape(Circle())
        }
        .buttonStyle(Pressed()).accessibilityLabel(eyes.list == nil ? "Ask what this is" : "Take this one now")
    }
    private var trouble: some View {
        VStack(spacing: 18) {
            Text(eyes.trouble).font(.title3.weight(.medium)).multilineTextAlignment(.center).foregroundStyle(.white)
            if eyes.settings { Button { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } } label: { Text("Open Settings").font(.callout.weight(.medium)).foregroundStyle(.black).padding(.horizontal, 20).frame(minHeight: 44).background(.white, in: Capsule()) }.buttonStyle(Pressed()) }
        }
        .padding(28)
    }

    // MARK: Beside or under it

    @ViewBuilder private var under: some View {
        if let e = eyes.watching { guarding(e) } else if let l = eyes.list { listing(l) } else { asks }
    }
    private static let quick = ["What is this?", "Read it to me", "What is it worth?"]
    private var asks: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Ask about anything you see.").font(.title3.weight(.medium)).fixedSize(horizontal: false, vertical: true)
            Flow(spacing: 8) {
                ForEach(Self.quick, id: \.self) { q in Button { Haptics.tick(); brain.say(q) } label: { QuietLabel(text: q) } }
                Button { Stage.shared.edit("Tell me when ") } label: { QuietLabel(text: "Tell me when…") }
                Button { eyes.write() } label: { QuietLabel(text: eyes.starting ? "One moment" : "Make a list of things", filled: true) }.disabled(eyes.starting)
            }
            .buttonStyle(Pressed()).disabled(!eyes.on)
            Text("One picture goes along when you ask. Nothing is recorded.").font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func guarding(_ e: Eyes.Watching) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("I’ll tell you when \(e.what)").font(.title2.weight(.medium)).fixedSize(horizontal: false, vertical: true)
            if !e.see.isEmpty { Text("Now: \(e.see)").font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true).contentTransition(.opacity) }
            Button { Haptics.tick(); eyes.stopWatching() } label: { QuietLabel(text: "Stop watching", filled: true) }.buttonStyle(Pressed())
            Text("Leave Wingman open and the iPad where it stands. Behind other apps iOS takes the camera away.").font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func listing(_ l: Eyes.Listing) -> some View {
        let m = l.slug.isEmpty ? nil : apps.of(l.slug)
        return ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if eyes.shots.isEmpty, m == nil || m?.count == 0 { Text("Hold each one still for a moment. Several side by side work too.").font(.body.weight(.medium)).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
                if let m, m.count > 0 { totals(m) }
                ForEach(eyes.shots) { ShotLine(shot: $0) }
                if let m { ForEach(m.rows.prefix(60)) { r in MiniRow(mini: m, row: r) { Stage.shared.show(.mini(m.slug)) } } }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
    }
    private func totals(_ m: Mini) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 22) {
            ForEach(m.totals.prefix(2), id: \.label) { t in
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(m.written(t)).font(.title2.weight(.semibold)).contentTransition(.numericText())
                    Text(t.label).font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .lineLimit(1).minimumScaleFactor(0.7).padding(.bottom, 8)
    }
}

/// Above the talk: it still keeps an eye on something, also while you are somewhere else in Wingman.
struct EyeLine: View {
    let eye: Eyes.Watching
    var body: some View {
        Button { Stage.shared.show(.eyes) } label: {
            HStack(spacing: 16) {
                Image(systemName: "eye.fill").font(.title3.weight(.medium)).foregroundStyle(Palette.signal).frame(width: 26)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Watching").font(.title3.weight(.medium))
                    Text("Until \(eye.what)").font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(2).multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16).padding(.vertical, 12).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// One that is still being read, or couldn't be.
private struct ShotLine: View {
    let shot: Eyes.Shot
    var body: some View {
        HStack(spacing: 14) {
            Group { if let small = shot.small { Image(uiImage: small).resizable().scaledToFill() } else { Palette.line } }
                .frame(width: 52, height: 52).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous)).opacity(0.7)
            if shot.why.isEmpty { Spinner(); Text("Reading it").foregroundStyle(Palette.ink2) }
            else {
                Text(shot.why).font(.callout).foregroundStyle(Palette.bad).lineLimit(2)
                Spacer(minLength: 0)
                Button("Again") { Eyes.shared.retry(shot) }.font(.callout.weight(.medium)).foregroundStyle(Palette.signal).frame(minHeight: 44)
                Button { Eyes.shared.forget(shot) } label: { Image(systemName: "xmark").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 36, height: 44) }.accessibilityLabel("Leave it out")
            }
            Spacer(minLength: 0)
        }
        .buttonStyle(.plain).frame(minHeight: 52).overlay(alignment: .bottom) { Rectangle().fill(Palette.line).frame(height: 1) }
        .transition(.opacity)
    }
}

/// What the entry looks like, small beside its name or large above its fields.
struct MiniPicture: View {
    let slug: String, row: Mini.Row
    var large = false
    @State private var picture: UIImage?
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: large ? 16 : 10, style: .continuous)
        Group {
            if let picture { if large { Image(uiImage: picture).resizable().scaledToFit() } else { Image(uiImage: picture).resizable().scaledToFill() } }
            else if Fixture.on { FixtureCard(which: row.id) }
            else { Palette.line }
        }
        .frame(width: large ? nil : 44, height: large ? 220 : 56).clipShape(shape)
        .task(id: "\(row.id)/\(row.pic)") { picture = await Pictures.of(slug, row) }
        .accessibilityHidden(true)
    }
}

/// Things beside each other, as many as fit, then the next line.
struct Flow: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let wide = proposal.width ?? 600, spots = place(subviews, wide)
        return CGSize(width: proposal.width ?? (spots.map(\.maxX).max() ?? 0), height: spots.map(\.maxY).max() ?? 0)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (v, spot) in zip(subviews, place(subviews, bounds.width)) { v.place(at: CGPoint(x: bounds.minX + spot.minX, y: bounds.minY + spot.minY), proposal: ProposedViewSize(spot.size)) }
    }
    private func place(_ views: Subviews, _ wide: CGFloat) -> [CGRect] {
        var x: CGFloat = 0, y: CGFloat = 0, tall: CGFloat = 0
        return views.map { v in
            let size = v.sizeThatFits(ProposedViewSize(width: wide, height: nil))
            if x > 0, x + size.width > wide { x = 0; y += tall + spacing; tall = 0 }
            defer { x += size.width + spacing; tall = max(tall, size.height) }
            return CGRect(origin: CGPoint(x: x, y: y), size: size)
        }
    }
}

/// Stand-ins for the camera in screenshots: a table with cards on it.
struct FixtureCard: View {
    let which: Int
    var body: some View {
        let looks: [(Color, Color)] = [(Color(hex: 0xF2B33D), Color(hex: 0xC8442E)), (Color(hex: 0xF5D76E), Color(hex: 0x3E7CB1)), (Color(hex: 0x9FB8AD), Color(hex: 0x2F4858)), (Color(hex: 0xE8E4F3), Color(hex: 0x6C4AB6))]
        let one = looks[which % looks.count]
        GeometryReader { g in
            ZStack(alignment: .top) {
                one.0
                VStack(spacing: g.size.height * 0.05) {
                    RoundedRectangle(cornerRadius: 3).fill(one.1).frame(height: g.size.height * 0.46)
                    ForEach(0..<3, id: \.self) { i in Capsule().fill(.black.opacity(0.35)).frame(height: max(1, g.size.height * 0.025)).padding(.trailing, CGFloat(i) * g.size.width * 0.12) }
                }
                .padding(.horizontal, g.size.width * 0.09).padding(.top, g.size.height * 0.12)
            }
        }
    }
}
private struct FixtureTable: View {
    var body: some View {
        GeometryReader { g in
            let h = min(g.size.height * 0.62, g.size.width * 0.8)
            ZStack {
                LinearGradient(colors: [Color(hex: 0x8A6B4F), Color(hex: 0x5C4433)], startPoint: .top, endPoint: .bottom)
                FixtureCard(which: 0).frame(width: h * 0.71, height: h).clipShape(RoundedRectangle(cornerRadius: h * 0.04)).shadow(color: .black.opacity(0.4), radius: 18, y: 10).rotationEffect(.degrees(4))
            }
        }
    }
}

// The shape of the app. Left: who is there. Middle: what was said. Right: the room of whoever you are with, which always shows
// the work itself: your day, a helper's browser, the thing being built. Nothing opens on top of anything.
import SwiftUI

enum Place: Hashable { case wingman, agent(String), new, lock, settings }

@MainActor
final class Stage: ObservableObject {
    static let shared = Stage()
    @Published var at: Place = .wingman
    /// The page of Settings that is open.
    @Published var page: String?
    /// The list is folded to faces.
    @Published var folded = false
    /// The helper your spoken words are for. Nil is Wingman.
    @Published var hearing: String?
    /// Words to put in the field. Nothing is sent until you send it.
    @Published var draft: String?
    /// What was heard, while you correct it: the difference teaches Wingman your names.
    var correcting: String?

    func go(_ to: Place) {
        guard at != to else { return }
        Haptics.tick()
        withAnimation(Spring.room) { at = to }
    }
    func settings(_ id: String?) { page = id; go(.settings) }
    func edit(_ text: String, heard: String? = nil) { correcting = heard; go(.wingman); draft = text }

    /// The words you just said, for a helper. False when they are for Wingman.
    func heard(_ text: String) -> Bool {
        guard let slug = hearing else { return false }
        hearing = nil
        Task { await AgentChat.open(slug).say(text) }
        return true
    }
    func listen(for slug: String?) { hearing = slug; Voice.shared.talk() }
    /// You stopped without a word: the next thing you say is for Wingman again.
    func quiet() {
        guard let slug = hearing else { return }
        Task {
            try? await Task.sleep(for: .seconds(3))
            if hearing == slug, Voice.shared.mode != .command { hearing = nil }
        }
    }
}

extension Spring {
    static let room = Animation.spring(response: 0.5, dampingFraction: 0.86)
}

/// Colour that grows out from the row you tapped.
struct Spread: Shape {
    var part: CGFloat
    var animatableData: CGFloat { get { part } set { part = newValue } }
    func path(in r: CGRect) -> Path {
        let far = hypot(r.width, r.height) * 1.25 * part
        return Path(ellipseIn: CGRect(x: r.minX - far, y: r.minY + r.height * 0.28 - far, width: far * 2, height: far * 2))
    }
}
private struct SpreadIn: ViewModifier {
    let part: CGFloat
    func body(content: Content) -> some View { content.clipShape(Spread(part: part)) }
}
extension AnyTransition {
    static var spread: AnyTransition { .asymmetric(insertion: .modifier(active: SpreadIn(part: 0.02), identity: SpreadIn(part: 1)), removal: .opacity) }
}

struct ShellView: View {
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var today = TodayFeed.shared
    @ObservedObject private var assistant = AssistantState.shared
    @ObservedObject private var links = LinkRouter.shared
    @ObservedObject private var updates = Updates.shared
    @ObservedObject private var control = DeviceControl.shared
    @ObservedObject private var services = Services.shared
    @Environment(\.scenePhase) private var phase
    /// The window without the keyboard: typing never changes the shape of the app.
    @State private var window = CGSize.zero

    private var busy: Bool { brain.requests.contains(where: \.running) || !feed.work.isEmpty }

    var body: some View {
        GeometryReader { geo in
            let page = Page(width: geo.size.width, height: geo.size.height)
            let form = Page(width: geo.size.width, height: max(geo.size.height, window.height))
            Group {
                if stage.at == .lock { LockRoom(page: page) }
                else if form.three { wide(page) }
                else if form.two { tall(page) }
                else { PhoneShell(page: page) }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .background { GeometryReader { geo in Color.clear.onChange(of: geo.size, initial: true) { _, now in window = now } }.ignoresSafeArea() }
        .background { Palette.page.ignoresSafeArea() }
        .foregroundStyle(Palette.ink).tint(Palette.signal)
        .connectPrompt(links) { Wiring.start() }
        .task(id: phase) { await poll() }
        .onChange(of: brain.requests.filter(\.finished).count) { _, _ in Task { await feed.load() } }
        .onChange(of: brain.showApproval, initial: true) { _, on in if on { brain.showApproval = false; stage.go(.wingman) } }
        // What you ask Wingman, and what it has to ask you, are said where you can see them.
        .onChange(of: brain.pressing.map(\.id)) { was, now in if now.count > was.count { stage.go(.wingman) } }
        .onChange(of: brain.requests.first?.id) { _, _ in if stage.at != .lock, brain.requests.first?.running == true { stage.go(.wingman) } }
        .onChange(of: feed.wanted, initial: true) { _, slug in
            guard let slug else { return }
            feed.wanted = nil
            stage.go(slug.isEmpty ? .wingman : .agent(slug))
        }
        .onChange(of: feed.linking, initial: true) { _, _ in openLink() }
        .onChange(of: feed.agents.map(\.slug)) { _, now in if case .agent(let slug) = stage.at, !now.contains(slug), !Fixture.on { stage.go(.wingman) } }
        .onChange(of: brain.connected) { _, on in if on, services.list.isEmpty { Task { await loadLinks() } } }
    }

    // MARK: Three columns

    private func wide(_ page: Page) -> some View {
        let folded = stage.folded || page.width < 1040, side: CGFloat = folded ? 92 : 264, rest = page.width - side
        let share: CGFloat = stage.at == .settings ? 0.33 : 0.475
        let middle = min(560, max(stage.at == .settings ? 260 : 360, rest * share))
        return HStack(spacing: 0) {
            SideList(style: folded ? .faces : .full, canFold: page.width >= 1040).frame(width: side).background { Palette.side.ignoresSafeArea() }
            MiddleColumn(page: Page(width: middle, height: page.height)).frame(width: middle)
            RoomColumn(page: Page(width: rest - middle, height: page.height), shape: .side).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    // MARK: Upright: faces, and the room above the talk

    private func tall(_ page: Page) -> some View {
        let side: CGFloat = 104, rest = page.width - side
        let high = min(page.height * 0.42, 500)
        return HStack(spacing: 0) {
            SideList(style: .names, canFold: false).frame(width: side).background { Palette.side.ignoresSafeArea() }
            if stage.at == .settings { SettingsStack().frame(maxWidth: .infinity) } else {
                VStack(spacing: 0) {
                    if !page.short { RoomColumn(page: Page(width: rest, height: high), shape: .top).frame(height: high) }
                    MiddleColumn(page: Page(width: rest, height: page.short ? page.height : page.height - high))
                }
            }
        }
    }

    // MARK: Keeping up

    private var atRest: Bool {
        UIApplication.shared.applicationState == .active && control.busy.isEmpty && services.busy.isEmpty && !busy && voice.mode != .command && !voice.speaking
            && brain.pressing.isEmpty && stage.at == .wingman && (stage.draft ?? "").isEmpty && !feed.typing
    }
    /// A sign-in you asked for by voice. iOS shows its page only with Wingman in front, so it waits for that.
    private func openLink() {
        guard phase == .active, let id = feed.linking else { return }
        feed.linking = nil
        stage.settings("connections")
        Task { await services.link(id) }
    }
    private func loadLinks() async {
        guard !Fixture.on, !services.loading else { return }
        await services.load()
    }
    private func poll() async {
        guard phase == .active, !Fixture.on else { return }
        openLink()
        feed.muted = !(await Notify.shared.allowed())
        await Pairing.shared.check()
        await assistant.refresh()
        Task { await loadLinks() }
        while !Task.isCancelled {
            await updates.check()
            updates.offer { atRest }
            await feed.load()
            await today.load()
            do { try await Task.sleep(for: .seconds(busy ? 4 : 25)) } catch { return }
        }
    }
}

/// What was said, with whoever you are with.
struct MiddleColumn: View {
    let page: Page
    @ObservedObject private var stage = Stage.shared
    var body: some View {
        switch stage.at {
        case .agent(let slug): AgentTalk(slug: slug, page: page).id(slug)
        case .new: NewTalk(page: page)
        case .settings: SettingsIndex()
        default: WingmanTalk(page: page)
        }
    }
}

/// The room of whoever you are with.
struct RoomColumn: View {
    enum Side { case side, top }
    let page: Page, shape: Side
    @ObservedObject private var stage = Stage.shared
    var body: some View {
        ZStack {
            switch stage.at {
            case .agent(let slug): HelperRoom(slug: slug, page: page).modifier(RoomBack(shape: shape, look: look(slug))).id(slug).transition(.spread)
            case .new: PickRoom(page: page).modifier(RoomBack(shape: shape, look: (.wings, .wing))).transition(.spread)
            case .settings: SettingsRoom().modifier(RoomBack(shape: shape, look: nil)).transition(.opacity)
            default: DayRoom(page: page, shape: shape)
            }
        }
        .ignoresSafeArea(.keyboard, edges: .bottom)
    }
    private func look(_ slug: String) -> (Art, Kin) {
        guard let a = HomeFeed.shared.agents.first(where: { $0.slug == slug }) else { return (.wings, .wing) }
        return Faces.of(a)
    }
}

/// The colour a room stands in, out to the edges of the window. Without a look it is the calm one.
struct RoomBack: ViewModifier {
    let shape: RoomColumn.Side
    let look: (art: Art, kin: Kin)?
    private var outline: UnevenRoundedRectangle {
        shape == .side ? UnevenRoundedRectangle(topLeadingRadius: Radius.room, bottomLeadingRadius: Radius.room, style: .continuous)
            : UnevenRoundedRectangle(bottomLeadingRadius: Radius.room, bottomTrailingRadius: 0, style: .continuous)
    }
    func body(content: Content) -> some View {
        content.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .foregroundStyle(look?.kin.roomText ?? Palette.ink)
            .background {
                ZStack {
                    look?.kin.room ?? Palette.room
                    if let look { RoomArt(art: look.art, kin: look.kin) }
                }
                .clipShape(outline).ignoresSafeArea()
            }
    }
}

// MARK: - Who is there

struct SideList: View {
    enum Style { case full, faces, names }
    let style: Style, canFold: Bool
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Spacer(minLength: 0)
                if canFold {
                    Button { withAnimation(Spring.room) { stage.folded.toggle() } } label: {
                        Image(systemName: "sidebar.left").font(.body.weight(.medium)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).accessibilityLabel(stage.folded ? "Show names" : "Show only faces")
                }
                if style == .faces { Spacer(minLength: 0) }
            }
            .frame(height: canFold ? 44 : 16)
            ScrollView {
                VStack(spacing: style == .names ? 10 : 2) {
                    SideRow(style: style, title: "Wingman", line: WingmanLine.of(brain, voice, feed), hot: false, on: stage.at == .wingman, kin: .wing, tall: true) {
                        Companion(mood: WingmanLine.mood(brain, voice), level: voice.level, size: 48)
                    } go: { stage.go(.wingman) }
                    ForEach(feed.team) { a in row(a) }
                    if !feed.sessions.isEmpty { Color.clear.frame(height: style == .names ? 2 : 10) }
                    ForEach(feed.sessions) { a in row(a) }
                    SideRow(style: style, title: "New helper", line: "", hot: false, on: stage.at == .new, kin: .wing, tall: false) { NewFace(size: 48) } go: { stage.go(.new) }
                }
                .padding(.top, 4).padding(.bottom, 12)
            }
            .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
            foot
        }
        .padding(.horizontal, style == .full ? 10 : 8).padding(.bottom, 12)
        .ignoresSafeArea(.keyboard, edges: .bottom)
    }

    private func row(_ a: AgentItem) -> some View {
        SideRow(style: style, title: a.name, line: line(a), hot: a.waiting || a.unseen > 0, on: stage.at == .agent(a.slug), kin: Faces.of(a).kin, tall: false) {
            AgentFace(agent: a, behind: stage.at == .agent(a.slug) ? Faces.of(a).kin.tint : Palette.side)
        } go: { stage.go(.agent(a.slug)) }
    }
    /// A question in its own words, else what it does now or said last.
    private func line(_ a: AgentItem) -> String {
        if let q = brain.confirms.first(where: { $0.agent == a.slug }) { return Answer.asked(q.plain) }
        if a.working, let run = a.run, let step = brain.jobSteps[run]?.last.flatMap({ OwnerStep.shown($0.text) }) { return Speech.plain(step).replacing("\n", with: " ") }
        return a.line
    }

    @ViewBuilder private var foot: some View {
        let lock = Button { stage.go(.lock) } label: {
            HStack(spacing: 10) {
                if feed.lock.on { LockPie(lock: feed.lock, left: Palette.accent, gone: Palette.accent.opacity(0.22)).frame(width: 22, height: 22) }
                else { Image(systemName: "timer").font(.body.weight(.semibold)) }
                if style == .full { Text(feed.lock.on ? "Locked in" : "Lock in").font(.body.weight(.semibold)).lineLimit(1); Spacer(minLength: 0) }
            }
            .padding(.horizontal, style == .full ? 18 : 0).frame(maxWidth: style == .full ? .infinity : 52, minHeight: 52).background(Palette.line, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(.plain).accessibilityLabel(feed.lock.on ? "Your session" : "Lock in")
        let gear = Button { stage.go(.settings) } label: {
            Image(systemName: "gearshape.fill").font(.body.weight(.semibold)).foregroundStyle(stage.at == .settings ? Palette.page : Palette.ink).frame(width: 52, height: 52)
                .background(stage.at == .settings ? Palette.ink : Palette.line, in: Circle()).contentShape(Circle())
        }
        .buttonStyle(.plain).accessibilityLabel("Settings")
        if style == .full { HStack(spacing: 8) { lock; gear } } else { VStack(spacing: 8) { lock; gear } }
    }
}

private struct SideRow<Face: View>: View {
    let style: SideList.Style, title: String, line: String, hot: Bool, on: Bool, kin: Kin, tall: Bool
    @ViewBuilder let face: () -> Face
    let go: () -> Void

    var body: some View {
        Button(action: go) {
            Group {
                switch style {
                case .full:
                    HStack(spacing: 14) {
                        face().frame(width: 52, height: 52)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(title).font(tall ? .title3.weight(.bold) : .body.weight(.semibold)).lineLimit(1)
                            if !line.isEmpty { Text(line).font(.subheadline.weight(hot ? .semibold : .regular)).foregroundStyle(hot ? Palette.ink : Palette.ink2).lineLimit(1) }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 10).frame(minHeight: tall ? 78 : 68)
                case .faces: face().frame(width: 72, height: 68)
                case .names:
                    VStack(spacing: 6) { face().frame(width: 52, height: 52); Text(title).font(.footnote.weight(.semibold)).lineLimit(1) }
                        .padding(.vertical, 8).frame(maxWidth: .infinity)
                }
            }
            .background(on ? kin.tint : .clear, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(line.isEmpty ? title : title + ", " + line).accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// An empty place for someone new.
struct NewFace: View {
    var size: CGFloat = 48
    var color = Palette.ink2
    var body: some View {
        Circle().strokeBorder(color.opacity(0.7), style: StrokeStyle(lineWidth: max(1.5, size * 0.025), dash: [size * 0.07, size * 0.075])).frame(width: size, height: size)
            .overlay { Image(systemName: "plus").font(.system(size: size * 0.32, weight: .medium)).foregroundStyle(color) }.accessibilityHidden(true)
    }
}

/// Wingman's state in a few words, the same everywhere.
@MainActor
enum WingmanLine {
    static func mood(_ brain: Brain, _ voice: Voice) -> Mood {
        if voice.mode == .command, Stage.shared.hearing == nil { return .listening }
        if !brain.pressing.isEmpty { return .waiting }
        if let now = brain.requests.first(where: \.running) { return now.steps.isEmpty && now.reply.isEmpty ? .thinking : .working }
        if !brain.connected { return brain.offline ? .paused : .connecting }
        return .idle
    }
    static func of(_ brain: Brain, _ voice: Voice, _ feed: HomeFeed) -> String {
        switch mood(brain, voice) {
        case .listening: return "Listening"
        case .waiting: return Answer.asked(brain.pressing.first?.text ?? "Needs you")
        case .thinking: return "Thinking"
        case .working: return brain.requests.first(where: \.running)?.progress ?? "Working"
        case .paused: return "Offline"
        case .connecting: return "Connecting"
        default: return feed.problem.isEmpty ? "Ready when you are" : "Out of date"
        }
    }
}

// MARK: - Phone and small windows

struct PhoneShell: View {
    let page: Page
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    var body: some View {
        switch stage.at {
        case .settings: SettingsStack(back: { stage.go(.wingman) })
        case .agent(let slug):
            VStack(spacing: 0) {
                if let a = feed.agents.first(where: { $0.slug == slug }) { bar(a.name, Faces.of(a).kin.room) { AgentFace(agent: a, size: 34, behind: Faces.of(a).kin.room, plain: true) } menu: { AgentMenu(slug: slug) } }
                AgentTalk(slug: slug, page: page, alone: true).id(slug)
            }
        case .new:
            VStack(spacing: 0) {
                bar("New helper", Palette.room) { EmptyView() } menu: { EmptyView() }
                NewTalk(page: page, alone: true)
            }
        default:
            VStack(spacing: 0) {
                PhoneBand(short: page.short)
                WingmanTalk(page: page)
            }
        }
    }
    private func bar<Face: View, Menu: View>(_ title: String, _ color: Color, @ViewBuilder face: () -> Face, @ViewBuilder menu: () -> Menu) -> some View {
        HStack(spacing: 10) {
            Button { stage.go(.wingman) } label: { Image(systemName: "chevron.left").font(.body.weight(.semibold)).frame(width: 44, height: 44).contentShape(Rectangle()) }
                .buttonStyle(.plain).accessibilityLabel("Back to Wingman")
            face()
            Text(title).font(.headline).lineLimit(1).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            menu()
        }
        .padding(.leading, 4).padding(.trailing, 12).frame(height: 56)
        .background { UnevenRoundedRectangle(bottomLeadingRadius: 24, bottomTrailingRadius: 24, style: .continuous).fill(color).ignoresSafeArea(edges: .top) }
        .foregroundStyle(Palette.ink)
    }
}

/// The day in one line and everyone's face. Pull it down for the whole day.
struct PhoneBand: View {
    let short: Bool
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var today = TodayFeed.shared
    @State private var open = false
    private var now: Date { Fixture.now ?? Date() }
    private var next: String {
        guard let first = today.items.first else { return "" }
        let at = first.when(now)
        return first.title + (at.isEmpty ? "" : ", " + at)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: short ? 6 : 14) {
            if !short { title }
            if open { DayList(kin: .wing).padding(.horizontal, 20).frame(maxHeight: 320) }
            faces
            if !short { handle }
        }
        .padding(.top, 8).padding(.bottom, short ? 10 : 0)
        .background { UnevenRoundedRectangle(bottomLeadingRadius: 32, bottomTrailingRadius: 32, style: .continuous).fill(Palette.room).ignoresSafeArea(edges: .top) }
        .gesture(DragGesture(minimumDistance: 20).onEnded { d in
            if abs(d.translation.height) > abs(d.translation.width) { withAnimation(Spring.room) { open = d.translation.height > 0 } }
        })
    }
    private var title: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(now.formatted(.dateTime.weekday(.wide))).modifier(Sized(32, .bold, .largeTitle, tight: 0.028)).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 12)
            if !open { Text(next).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink2).lineLimit(1) }
        }
        .padding(.horizontal, 20)
    }
    private var faces: some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 14) {
                ForEach(feed.team + feed.sessions) { a in
                    face(a.name) { AgentFace(agent: a, size: 54, behind: Palette.room) } go: { stage.go(.agent(a.slug)) }
                }
                face("New") { NewFace(size: 54) } go: { stage.go(.new) }
                face(feed.lock.on ? "Session" : "Lock in") { round("timer") } go: { stage.go(.lock) }
                face("Settings") { round("gearshape.fill") } go: { stage.go(.settings) }
            }
            .padding(.horizontal, 20).padding(.top, 6)
        }
        .scrollIndicators(.hidden)
    }
    private var handle: some View {
        Button { withAnimation(Spring.room) { open.toggle() } } label: {
            Capsule().fill(Palette.ink2.opacity(0.35)).frame(width: 44, height: 5).frame(maxWidth: .infinity, minHeight: 24).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(open ? "Fold the day" : "Show the whole day")
    }
    private func round(_ icon: String) -> some View {
        Image(systemName: icon).font(.title3.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 54, height: 54).background(Palette.line, in: Circle())
    }
    private func face<Face: View>(_ name: String, @ViewBuilder _ mark: () -> Face, go: @escaping () -> Void) -> some View {
        let picture = mark()
        return Button(action: go) {
            VStack(spacing: 6) { picture; Text(name).font(.footnote.weight(.semibold)).lineLimit(1) }.frame(width: 68).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

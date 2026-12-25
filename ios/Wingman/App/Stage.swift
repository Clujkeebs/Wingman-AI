// The shape of the app. Left: who is there and what each of them is doing right now. Beside it: the talk, which has the page to itself.
// Only when there is something to look at does a room open next to it: your screen while Wingman uses it, an agent's browser, a file, a
// list. When that is over the room is gone again.
import SwiftUI

enum Place: Hashable { case wingman, agent(String), new, lock, settings }

@MainActor
final class Stage: ObservableObject {
    static let shared = Stage()
    @Published var at: Place = .wingman
    /// The page of Settings that is open.
    @Published var page: String?
    /// What you opened beside the talk with Wingman. `.day` is nothing: the talk is all there is.
    @Published var corner = Corner.day
    /// You are writing something in that corner.
    @Published var cornerTyping = false
    /// Where Wingman acts on this screen right now. Kept between two steps, so the map stays put.
    @Published private(set) var spot: Aim?
    /// Your screen is in use: the room shows where, and Stop.
    var acting: Bool { spot != nil }
    func acts(_ aim: Aim?, running: Bool) {
        let now = running ? aim ?? spot : nil
        if (now == nil) != (spot == nil) { withAnimation(Spring.room) { spot = now } } else if now != spot { spot = now }
    }
    /// Is there something to show beside the talk?
    func room(_ agents: [AgentItem]) -> Bool {
        switch at {
        case .wingman: return corner != .day || acting
        case .settings: return true
        case .new, .lock: return false
        case .agent(let slug):
            if AgentChat.open(slug).panel != .none { return true }
            guard let a = agents.first(where: { $0.slug == slug }) else { return false }
            return a.browserURL != nil && (!a.browserClosed || a.waiting)
        }
    }
    /// The list is folded to faces.
    @Published var folded = false
    /// The helper your spoken words are for. Nil is Wingman.
    @Published var hearing: String?
    /// Words to put in the field. Nothing is sent until you send it.
    @Published var draft: String?
    /// What was heard, while you correct it: the difference teaches Wingman your names.
    var correcting: String?
    /// What you typed on each page and have not sent, kept while you look elsewhere or turn the iPad. Not published: only the
    /// field draws it, so a key press redraws nothing else.
    var drafts: [Place: String] = [:]
    /// The photo that goes with your words to ChatGPT, kept the same way.
    var photo: Data?
    /// The field under the talk is open.
    var typing = false
    /// You are doing something in a helper's room: signing in on its page, changing its job, teaching it.
    var inRoom: Bool {
        if case .agent(let slug) = at { return AgentChat.open(slug).inUse }
        return at == .wingman && corner != .day && cornerTyping
    }

    func go(_ to: Place) {
        guard at != to else { return }
        Haptics.tick()
        withAnimation(Spring.room) { at = to }
    }
    func settings(_ id: String?) { page = id; go(.settings) }
    func show(_ to: Corner) {
        guard at != .wingman || corner != to else { return }
        Haptics.tick()
        cornerTyping = false
        withAnimation(Spring.room) { at = .wingman; corner = to }
    }
    /// Opens the service's sign-in over whatever you are looking at.
    func connect(_ id: String) { Task { await Services.shared.link(id) } }
    func edit(_ text: String, heard: String? = nil) { correcting = heard; go(.wingman); draft = text }

    // MARK: Who your spoken words are for. That belongs to one recording, never to the page you happen to be on.

    /// Put in front of the words of this recording, because you tapped Talk on the New helper page.
    @Published private(set) var before = ""
    /// The helper who got the words before these. Nil is Wingman.
    private var last: String?

    /// You tapped Talk, on the page of this helper or on one of Wingman's.
    func listen(for slug: String?, before: String = "") {
        // Somebody else is being talked to: that ends without sending anything, and this starts.
        if Voice.shared.mode == .command, hearing != slug || self.before != before { Voice.shared.cancelCommand() }
        hearing = slug; self.before = before
        Voice.shared.talk()
    }
    /// The microphone takes words now. After a tap, listen() has said for whom. The rest of a sentence goes to whoever got its
    /// start. "Hey Wingman", or an answer to what Wingman just said, is for Wingman.
    func starts(_ via: String) {
        guard via != "tap" else { return }
        hearing = via == "carry-on" ? last : nil; before = ""
    }
    /// The words you just said, for a helper. False when they are for Wingman.
    func heard(_ text: String) -> Bool {
        last = hearing
        guard let slug = hearing else { return false }
        hearing = nil
        if Hand.shared.give(text, on: .agent(slug)) { return true }
        Task { await AgentChat.open(slug).say(text) }
        return true
    }
    /// What belongs in front of the words you just said to Wingman, once.
    func takeBefore() -> String { defer { before = "" }; return before }
    /// The microphone is done. Words come in the same moment; without any, the next thing you say is for Wingman again.
    func quiet() {
        guard hearing != nil || !before.isEmpty else { return }
        let slug = hearing, put = before
        Task { if hearing == slug, before == put, Voice.shared.mode != .command { hearing = nil; before = "" } }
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
    @ObservedObject private var assistant = AssistantState.shared
    @ObservedObject private var links = LinkRouter.shared
    @ObservedObject private var updates = Updates.shared
    @ObservedObject private var control = DeviceControl.shared
    @ObservedObject private var looks = LooksDesk.shared
    @ObservedObject private var paper = Paper.shared
    @ObservedObject private var services = Services.shared
    @ObservedObject private var tact = TactDesk.shared
    @ObservedObject private var apps = MiniApps.shared
    @ObservedObject private var pages = Pages.shared
    @Environment(\.scenePhase) private var phase
    /// The window without the keyboard: typing never changes the shape of the app.
    @State private var window = CGSize.zero

    private var busy: Bool { brain.requests.contains(where: \.running) || !feed.work.isEmpty }

    // Four parts, one around the other: in one piece the compiler gives up on it.
    var body: some View {
        asking
        .onChange(of: feed.wanted, initial: true) { _, slug in
            guard let slug else { return }
            feed.wanted = nil
            if slug.isEmpty { toTalk() } else { stage.go(.agent(slug)) }
        }
        // Designs you just asked for fill in where they are large. Beside three columns there is room for that.
        .onChange(of: looks.newest) { _, id in
            guard let id else { return }
            looks.newest = nil
            if Page(width: window.width, height: window.height).three, stage.at == .wingman, stage.corner == .day { stage.show(.looks(id)) }
        }
        .onChange(of: feed.hiring) { _, on in if on { feed.hiring = false; stage.go(.new) } } // "make me an agent", without what for
        .onChange(of: feed.linking, initial: true) { _, _ in openLink() }
        .onChange(of: feed.agents.map(\.slug)) { _, now in left(now) }
        .onChange(of: brain.connected) { _, on in if on, services.list.isEmpty { Task { await loadLinks() } } }
    }
    /// The agent on the screen was removed.
    private func left(_ now: [String]) {
        guard case .agent(let slug) = stage.at, !now.contains(slug), !Fixture.on else { return }
        stage.go(.wingman)
    }

    private var running: Bool { brain.requests.contains(where: \.running) }
    private var asking: some View {
        sheets
        .task(id: phase) { await poll() }
        .onChange(of: brain.requests.filter(\.finished).count) { _, _ in Task { await feed.load() } }
        .onChange(of: brain.showApproval, initial: true) { _, on in if on { showQuestion() } }
        // What you ask Wingman, and what it has to ask you, are said where you can see them.
        .onChange(of: brain.pressing.map(\.id)) { was, now in if now.count > was.count { stage.go(.wingman) } }
        .onChange(of: brain.aim, initial: true) { _, now in stage.acts(now, running: running) }
        .onChange(of: running) { _, on in stage.acts(brain.aim, running: on) }
        .onChange(of: brain.requests.first?.id) { _, _ in asked() }
    }
    private func showQuestion() {
        brain.showApproval = false
        if brain.pressing.isEmpty { toTalk() } else { stage.go(.wingman) }
    }
    private func asked() {
        if !Fixture.on { stage.acts(nil, running: false) }
        if stage.at != .lock, stage.at != .wingman, brain.requests.first?.running == true { toTalk() }
    }

    private var offering: Binding<Bool> { Binding(get: { apps.offered != nil }, set: { if !$0 { apps.offered = nil } }) }
    private var coding: Binding<Bool> { Binding(get: { !services.code.isEmpty }, set: { if !$0 { services.code = "" } }) }
    private var sheets: some View {
        layout
        .connectPrompt(links) { Wiring.start() }
        .alert("Add \(apps.offered?.title ?? "")?", isPresented: offering, presenting: apps.offered) { o in
            Button("Add it") { apps.add(o) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in Text("A small app somebody made with Wingman. It comes empty and can’t see anything of yours.") }
        .sheet(isPresented: coding) { CodeSheet() }
        .sheet(isPresented: $services.mailForm) { MailForm() }
        .sheet(item: $pages.showing) { SignInPage(want: $0).presentationSizing(.page) }
        .fullScreenCover(isPresented: $paper.shown) { PaperScanner().ignoresSafeArea() }
    }

    private var layout: some View {
        GeometryReader { geo in
            let page = Page(width: geo.size.width, height: geo.size.height)
            let form = Page(width: geo.size.width, height: max(geo.size.height, window.height))
            Group {
                if tact.needed { TactDoor(page: page) }
                else if stage.at == .lock { LockRoom(page: page) }
                else if form.three { wide(page) }
                else if form.two { tall(page) }
                else { PhoneShell(page: page) }
            }
            .frame(width: geo.size.width, height: geo.size.height).environment(\.topInset, geo.safeAreaInsets.top)
        }
        .background { GeometryReader { geo in Color.clear.onChange(of: geo.size, initial: true) { _, now in window = now } }.ignoresSafeArea() }
        .background { Palette.page.ignoresSafeArea() }
        .foregroundStyle(Palette.ink).tint(Palette.signal)
    }

    /// Where everything that was said and asked stands. In a wide window it always does; else what you opened makes way.
    private func toTalk() {
        if !Page(width: window.width, height: window.height).three { stage.show(.day) }
        stage.go(.wingman)
    }

    // MARK: Wide

    private func wide(_ page: Page) -> some View {
        let open = stage.room(feed.agents), folded = stage.folded || page.width < 940
        let side: CGFloat = folded ? 92 : 300
        let rest: CGFloat = page.width - side
        let middle: CGFloat = open ? talkWidth(rest) : rest
        return HStack(spacing: 0) {
            SideList(style: folded ? .faces : .full, canFold: page.width >= 940).frame(width: side).background { Palette.side.ignoresSafeArea() }
            MiddleColumn(page: Page(width: middle, height: page.height)).frame(width: middle)
            if open { RoomColumn(page: Page(width: rest - middle, height: page.height), shape: .side).frame(maxWidth: .infinity, maxHeight: .infinity).transition(.move(edge: .trailing)) }
        }
        .animation(Spring.room, value: open)
    }

    /// How wide the talk is beside something that is open.
    private func talkWidth(_ rest: CGFloat) -> CGFloat {
        if stage.at == .settings { return max(260, rest * 0.33) }
        return min(560, max(360, rest * 0.475))
    }

    // MARK: Upright: the list, and the talk with the room above it

    private func tall(_ page: Page) -> some View {
        let named = page.width >= 760, side: CGFloat = named ? 264 : 104, rest = page.width - side
        // With the keyboard up there may be place for only one of the two: the one you type in. The room stays the same view, so
        // its field keeps the keyboard and you stay in control of its page.
        let used = stage.inRoom && !stage.typing, whole = page.short && used, open = stage.room(feed.agents)
        // What you opened has the window to itself, with what you say to Wingman in one strip below it.
        let deep = stage.at == .wingman && stage.corner != .day && !stage.acting
        let high = whole ? page.height : roomMost(page)
        return HStack(spacing: 0) {
            SideList(style: named ? .full : .names, canFold: false).frame(width: side).background { Palette.side.ignoresSafeArea() }
            if stage.at == .settings { SettingsStack().frame(maxWidth: .infinity) } else {
                VStack(spacing: 0) {
                    if open, deep || used || !page.short {
                        RoomColumn(page: Page(width: rest, height: deep ? page.height - 130 : high), shape: .top).frame(minHeight: deep ? 0 : high, maxHeight: deep ? .infinity : high)
                    }
                    if deep { if !stage.cornerTyping || !page.short || !brain.pressing.isEmpty { CornerFoot(page: Page(width: rest, height: page.height)) } }
                    else if !whole { MiddleColumn(page: Page(width: rest, height: page.short || !open ? page.height : page.height - high)) }
                }
                // The room stands under the clock, so the time and the battery never lie on its colours.
                .background(alignment: .top) { Palette.side.frame(height: page.short || !open ? 0 : 60).ignoresSafeArea(edges: .top) }
            }
        }
    }

    private func roomMost(_ page: Page) -> CGFloat {
        switch stage.at {
        case .agent(let slug): return AgentChat.open(slug).inUse ? page.height * 0.62 : min(page.height * 0.52, 610)
        default: return min(page.height * 0.46, 540)
        }
    }

    // MARK: Keeping up

    private var atRest: Bool {
        UIApplication.shared.applicationState == .active && control.busy.isEmpty && services.busy.isEmpty && !busy && voice.mode != .command && !voice.speaking
            && Notes.shared.live == nil && !Eyes.shared.on && brain.pressing.isEmpty && !services.mailForm && !stage.cornerTyping && stage.at == .wingman && (stage.draft ?? "").isEmpty && stage.drafts.values.allSatisfy(\.isEmpty)
    }
    /// A sign-in you asked for by voice. iOS shows its page only with Wingman in front, so it waits for that.
    private func openLink() {
        guard phase == .active, let id = feed.linking else { return }
        feed.linking = nil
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
        Task { await Shelf.shared.load(); await Notes.shared.load() }
        while !Task.isCancelled {
            await Notes.shared.bring() // words of a talk that could not be sent yet
            await updates.check()
            updates.offer { atRest }
            await feed.load()
            await TodayFeed.shared.load()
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

/// What there is to look at, of whoever you are with.
struct RoomColumn: View {
    enum Side { case side, top }
    let page: Page, shape: Side
    @ObservedObject private var stage = Stage.shared
    var body: some View {
        ZStack {
            switch stage.at {
            case .agent(let slug): HelperRoom(slug: slug, page: page).modifier(RoomBack(shape: shape, look: look(slug))).id(slug).transition(.spread)
            case .settings: SettingsRoom().modifier(RoomBack(shape: shape, look: nil, square: true)).transition(.opacity)
            default: DayRoom(page: page, shape: shape)
            }
        }
        .ignoresSafeArea(.keyboard, edges: shape == .side ? .bottom : []) // above the talk it already has the height that is left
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
    /// Lists paint their own background into the corners, so there are none to round.
    var square = false
    @Environment(\.topInset) private var top
    private var outline: UnevenRoundedRectangle {
        square ? UnevenRoundedRectangle() : shape == .side ? UnevenRoundedRectangle(topLeadingRadius: Radius.room, bottomLeadingRadius: Radius.room, style: .continuous)
            : UnevenRoundedRectangle(topLeadingRadius: Radius.room, bottomLeadingRadius: Radius.room, style: .continuous)
    }
    func body(content: Content) -> some View {
        content.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .foregroundStyle(look?.kin.roomText ?? Palette.ink)
            .background {
                ZStack {
                    look?.kin.room ?? Palette.room
                    if let look { RoomArt(art: look.art, kin: look.kin) }
                }
                .clipShape(outline).ignoresSafeArea(edges: shape == .side ? .all : .horizontal)
            }
            .environment(\.topInset, shape == .side ? top : 0)
    }
}

// MARK: - Who is there, and what each one is doing

struct SideList: View {
    enum Style { case full, faces, names }
    let style: Style, canFold: Bool
    @Environment(\.dynamicTypeSize) private var type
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
                VStack(spacing: style == .names ? 10 : 4) {
                    SideRow(style: style, title: "Wingman", line: WingmanLine.of(brain, voice, feed), on: stage.at == .wingman, kin: .wing, takes: .wingman) {
                        Companion(mood: WingmanLine.mood(brain, voice), level: voice.level, size: 48)
                    } go: { if stage.at == .wingman { stage.show(.day) } else { stage.go(.wingman) } }
                    if style == .full, !feed.agents.isEmpty { head("Your agents") }
                    ForEach(feed.team + feed.sessions) { a in row(a) }
                    SideRow(style: style, title: "New agent", line: feed.agents.isEmpty && style == .full ? "Say what it should do" : "", on: stage.at == .new, kin: .wing) { NewFace(size: 48) } go: { stage.go(.new) }
                }
                .padding(.top, 4).padding(.bottom, 12)
            }
            .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
            foot
        }
        .padding(.horizontal, style == .full ? 10 : 8).padding(.bottom, 12)
        .ignoresSafeArea(.keyboard, edges: .bottom)
    }
    private func head(_ text: String) -> some View {
        Text(text).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink2).frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 14).padding(.top, 16).padding(.bottom, 2).accessibilityAddTraits(.isHeader)
    }
    private func row(_ a: AgentItem) -> some View {
        SideRow(style: style, title: a.name, line: Doing.of(a, brain), since: a.working ? a.since : nil, tone: a.waiting ? .asks : a.working ? .works : a.unseen > 0 ? .new : .rests, on: stage.at == .agent(a.slug), kin: Faces.of(a).kin, takes: .agent(a.slug)) {
            AgentFace(agent: a, behind: stage.at == .agent(a.slug) ? Faces.of(a).kin.tint : Palette.side)
        } go: { stage.go(.agent(a.slug)) }
    }

    @ViewBuilder private var foot: some View {
        let things = stage.at == .wingman && stage.corner != .day
        let mine = Button { if things, stage.corner == .things { stage.show(.day) } else { stage.show(.things) } } label: {
            HStack(spacing: 10) {
                Image(systemName: "square.grid.2x2.fill").font(.body.weight(.semibold))
                // With large letters the picture says it.
                if style == .full, !type.isAccessibilitySize { Text("My things").font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8); Spacer(minLength: 0) }
            }
            .foregroundStyle(things ? Palette.page : Palette.ink).padding(.horizontal, style == .full ? 18 : 0).frame(maxWidth: style == .full ? .infinity : 52, minHeight: 52).background(things ? Palette.ink : Palette.line, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(.plain).accessibilityLabel("My things")
        let gear = Button { stage.go(.settings) } label: {
            Image(systemName: "gearshape.fill").font(.body.weight(.semibold)).foregroundStyle(stage.at == .settings ? Palette.page : Palette.ink).frame(width: 52, height: 52)
                .background(stage.at == .settings ? Palette.ink : Palette.line, in: Circle()).contentShape(Circle())
        }
        .buttonStyle(.plain).accessibilityLabel("Settings")
        if style == .full { HStack(spacing: 8) { mine; gear } } else { VStack(spacing: 8) { mine; gear } }
    }
}

/// What an agent is doing, in words that need nothing else to be understood.
@MainActor
enum Doing {
    static func of(_ a: AgentItem, _ brain: Brain) -> String {
        if let q = brain.confirms.first(where: { $0.agent == a.slug }) { return "Asks: " + Answer.asked(q.plain) }
        if a.waiting { return a.question.isEmpty ? "Waits for your answer" : "Asks: " + a.question }
        if a.working, let run = a.run, let step = brain.jobSteps[run]?.last.flatMap({ OwnerStep.shown($0.text) }) { return flat(Speech.plain(step)) }
        return a.line
    }
    static func flat(_ s: String) -> String { s.replacing("\n", with: " ") }
    /// "for 4 min", from the first minute on.
    static func spell(_ since: Date?, now: Date = Fixture.now ?? Date()) -> String {
        guard let since else { return "" }
        let m = Int(now.timeIntervalSince(since) / 60)
        return m < 1 ? "" : m < 60 ? "\(m) min" : "\(m / 60) h \(m % 60) min"
    }
}

private struct SideRow<Face: View>: View {
    enum Tone { case plain, works, asks, new, rests }
    let style: SideList.Style, title: String, line: String
    var since: Date?
    var tone = Tone.plain
    let on: Bool, kin: Kin
    /// Who gets what you drop on it.
    var takes: Place?
    @ViewBuilder let face: () -> Face
    let go: () -> Void
    @State private var over = false
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        Button(action: go) {
            Group {
                switch style {
                case .full: full
                case .faces: face().frame(width: 72, height: 68)
                case .names:
                    VStack(spacing: 6) { face().frame(width: 52, height: 52); Text(title).font(.footnote.weight(.semibold)).lineLimit(1) }
                        .padding(.vertical, 8).frame(maxWidth: .infinity)
                }
            }
            .background(on || over ? kin.tint : .clear, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
            .overlay { if over { RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(kin.c, lineWidth: 3) } }
        }
        .buttonStyle(.plain).accessibilityLabel(line.isEmpty ? title : title + ", " + line).accessibilityAddTraits(on ? .isSelected : [])
        .modifier(Takes(place: takes, over: $over))
    }
    private var full: some View {
        HStack(alignment: .top, spacing: 14) {
            face().frame(width: 52, height: 52)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(title).font(.body.weight(.bold)).lineLimit(type.isAccessibilitySize ? 2 : 1)
                    Spacer(minLength: 0)
                    if tone == .works, !type.isAccessibilitySize { TimelineView(.periodic(from: .now, by: 30)) { _ in Text(Doing.spell(since)).font(.footnote.monospacedDigit()).foregroundStyle(Palette.ink2).lineLimit(1).fixedSize() } }
                }
                if !line.isEmpty {
                    // A question and the work in hand are worth two lines. What rests needs one.
                    Text(line).font(.subheadline.weight(tone == .asks || tone == .new ? .semibold : .regular)).foregroundStyle(tone == .asks ? Palette.signal : tone == .works || tone == .new ? Palette.ink : Palette.ink2)
                        .lineLimit(tone == .rests || tone == .plain ? 1 : 2).multilineTextAlignment(.leading).contentTransition(.opacity)
                }
            }
            .frame(minHeight: 52, alignment: .center)
        }
        .padding(.horizontal, 10).padding(.vertical, 10)
    }
}

private struct Takes: ViewModifier {
    let place: Place?
    @Binding var over: Bool
    func body(content: Content) -> some View { if let place { content.takesDrops(place, over: $over) } else { content } }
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
        default: return !feed.problem.isEmpty ? "Out of date" : feed.paused ? "Everything is paused" : "Ready when you are"
        }
    }
}

// MARK: - Phone and small windows

struct PhoneShell: View {
    let page: Page
    @EnvironmentObject private var brain: Brain
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    var body: some View {
        switch stage.at {
        case .settings: SettingsStack(back: { stage.go(.wingman) })
        case .agent(let slug): AgentTalk(slug: slug, page: page, alone: true).id(slug)
        case .new: NewTalk(page: page, alone: true)
        default:
            if stage.corner != .day {
                CornerRoom(corner: stage.corner, page: page).background { Palette.room.ignoresSafeArea() }
                    .safeAreaInset(edge: .bottom, spacing: 0) { if !stage.cornerTyping || !brain.pressing.isEmpty { CornerFoot(page: page) } }
            } else {
                VStack(spacing: 0) {
                    PhoneTop(short: page.short)
                    // A question needs the place more than the map does.
                    if stage.acting, brain.pressing.isEmpty { DayRoom(page: Page(width: page.width, height: min(340, page.height * 0.42)), shape: .top).frame(height: min(340, page.height * 0.42)) }
                    WingmanTalk(page: page)
                }
            }
        }
    }
}

/// Everyone's face with a word on what they do, and the way to your things and Settings.
struct PhoneTop: View {
    let short: Bool
    @EnvironmentObject private var brain: Brain
    @EnvironmentObject private var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared

    var body: some View {
        VStack(alignment: .leading, spacing: short ? 4 : 10) {
            HStack(spacing: 4) {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Wingman").headline3().accessibilityAddTraits(.isHeader)
                    Text(WingmanLine.of(brain, voice, feed)).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(1)
                }
                Spacer(minLength: 8)
                key("square.grid.2x2.fill", "My things") { stage.show(.things) }
                key("gearshape.fill", "Settings") { stage.go(.settings) }
            }
            .padding(.leading, 20).padding(.trailing, 12)
            faces
        }
        .padding(.top, 6).padding(.bottom, short ? 6 : 12)
        .background { UnevenRoundedRectangle(bottomLeadingRadius: 28, bottomTrailingRadius: 28, style: .continuous).fill(Palette.side).ignoresSafeArea(edges: .top) }
    }
    /// In a low window only the faces, so that the talk keeps its place.
    private var size: CGFloat { short ? 34 : 50 }
    private var faces: some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 10) {
                ForEach(feed.team + feed.sessions) { a in
                    face(a.name, a.waiting ? "Asks you" : a.working ? "Working" : a.failed ? "Stopped" : a.unseen > 0 ? "Done" : "") { AgentFace(agent: a, size: size, behind: Palette.side) } go: { stage.go(.agent(a.slug)) }
                }
                face("New agent", "") { NewFace(size: size) } go: { stage.go(.new) }
            }
            .padding(.horizontal, 14).padding(.top, short ? 0 : 4)
        }
        .scrollIndicators(.hidden)
    }
    private func key(_ icon: String, _ name: String, go: @escaping () -> Void) -> some View {
        Button(action: go) { Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(Palette.ink).frame(width: 44, height: 44).background(Palette.line, in: Circle()).frame(width: 48, height: 48).contentShape(Rectangle()) }.buttonStyle(.plain).accessibilityLabel(name)
    }
    private func face<Face: View>(_ name: String, _ state: String, @ViewBuilder _ mark: () -> Face, go: @escaping () -> Void) -> some View {
        let picture = mark()
        return Button(action: go) {
            VStack(spacing: 4) {
                picture
                if !short { Text(name).font(.footnote.weight(.semibold)).lineLimit(1) }
                if !short, !state.isEmpty { Text(state).font(.caption2.weight(.medium)).foregroundStyle(state == "Asks you" ? Palette.signal : Palette.ink2).lineLimit(1) }
            }
            .frame(width: short ? 46 : 76).frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(state.isEmpty ? name : name + ", " + state)
    }
}

/// On a phone and an upright iPad a corner fills the window. Talking still works there, and what comes of it stands above the button.
struct CornerFoot: View {
    let page: Page
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    private var line: String {
        if voice.mode == .command, stage.hearing == nil { return voice.transcript.isEmpty ? "I’m listening" : voice.transcript }
        guard let r = brain.requests.first else { return "" }
        if r.running { return OwnerStep.shown(r.progress) ?? "Thinking" }
        return (r.ended ?? r.started).timeIntervalSinceNow > -90 ? Speech.plain(r.answer) : ""
    }
    var body: some View {
        VStack(spacing: 0) {
            if let c = brain.pressing.first {
                QuestionBlock(q: Question.confirm(c, brain, feed), limit: 160).padding(.horizontal, page.gutter).padding(.top, 14).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            } else if !line.isEmpty {
                HStack(spacing: 12) {
                    if brain.requests.first?.running == true, voice.mode != .command { Spinner() }
                    Text(line).font(.body.weight(.medium)).lineLimit(4).frame(maxWidth: .infinity, alignment: .leading)
                    if voice.mode != .command { Image(systemName: "chevron.right").font(.footnote.weight(.bold)).foregroundStyle(Palette.ink2) }
                }
                .contentShape(Rectangle()).onTapGesture { stage.show(.day) } // all of it, with its cards
                .accessibilityAddTraits(.isButton).accessibilityHint("Shows the whole answer")
                .padding(.horizontal, page.gutter + 4).padding(.top, 14).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            }
            WingmanDock(page: page)
        }
        .background { Palette.page.ignoresSafeArea(edges: .bottom) }
    }
}

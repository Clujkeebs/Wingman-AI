// The shape of the app. Left: who is there and what each of them is doing right now. Beside it: the talk, which has the page to itself.
// Only when there is something to look at does a room open next to it: your screen while Wingman uses it, an agent's browser, a file, a
// list. When that is over the room is gone again.
import SwiftUI

enum Place: Hashable, Codable { case wingman, agent(String), group(String), new, newGroup, lock, settings }

@MainActor
final class Stage: ObservableObject {
    static let shared = Stage()
    @Published var at: Place = .wingman {
        didSet {
            guard at != oldValue else { return }
            switch oldValue {
            case .agent, .group: previous = oldValue
            default: break
            }
        }
    }
    /// Keep a way back after a question or settings took the foreground. Cleared on account change.
    var previous: Place?
    func resumeChoice(_ feed: HomeFeed) -> QuickItem? {
        guard !Alone.on, previous != at else { return nil }
        switch previous {
        case .agent(let slug):
            guard let agent = feed.agents.first(where: { $0.slug == slug }) else { return nil }
            return QuickItem(.agent(slug), "Return to " + agent.name, "arrow.uturn.left", "⌘[")
        case .group(let slug):
            guard let group = feed.groups.first(where: { $0.slug == slug }) else { return nil }
            return QuickItem(.group(slug), "Return to " + group.name, "arrow.uturn.left", "⌘[")
        default: return nil
        }
    }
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
    /// An agent's details stand beside its talk in a wide window, until you put them away.
    @Published var details = Fixture.on || UserDefaults.standard.object(forKey: "agentDetails") as? Bool ?? true {
        didSet { if !Fixture.on { UserDefaults.standard.set(details, forKey: "agentDetails") } }
    }
    /// The board stands beside the talk with Wingman in a wide window, until you put it away.
    @Published var board = Fixture.on || UserDefaults.standard.object(forKey: "boardBeside") as? Bool ?? true {
        didSet { if !Fixture.on { UserDefaults.standard.set(board, forKey: "boardBeside") } }
    }
    /// The board lies over the talk, where there is no place beside it.
    @Published var skills = false
    @Published var quickActions = false
    @Published var workList = false
    @Published var who = false
    /// Shows who does what: beside the talk when that place is free, else over it.
    func openBoard(beside: Bool) {
        Haptics.tick()
        guard beside, !acting else { who = true; return }
        cornerTyping = false
        withAnimation(Spring.room) { corner = .day; board = true }
    }
    /// Is there something to look at beside the talk, or above it?
    func room(_ agents: [AgentItem]) -> Bool {
        switch at {
        case .wingman: return corner != .day || acting
        case .settings: return true
        case .new, .newGroup, .group, .lock: return false
        case .agent(let slug):
            guard let a = agents.first(where: { $0.slug == slug }) else { return false }
            return a.browserURL != nil && (!a.browserClosed || a.waiting)
        }
    }
    /// The list is folded to faces.
    @Published var folded = false
    /// The helper your spoken words are for, or a group (see `ear`). Nil is Wingman.
    @Published var hearing: String?
    /// A group, as someone who hears you. No agent's short name has a colon in it.
    static func ear(_ group: String) -> String { "group:" + group }
    /// Words to put in the field. Nothing is sent until you send it.
    @Published var draft: String?
    /// What was heard, while you correct it: the difference teaches Wingman your names.
    var correcting: String?
    /// What you typed on each page and have not sent, kept while you look elsewhere or turn the iPad. Not published: only the
    /// field draws it, so a key press redraws nothing else.
    var drafts: [Place: String] {
        get { DraftBook.shared.words }
        set { DraftBook.shared.words = newValue }
    }
    /// The photo that goes with your words to ChatGPT, kept the same way.
    var photo: Data?
    /// The field under the talk is open.
    var typing = false
    /// You are doing something in a helper's room, like signing in on its page.
    var inRoom: Bool {
        if case .agent(let slug) = at { return AgentChat.open(slug).mine }
        return at == .wingman && corner != .day && cornerTyping
    }

    /// Consumed by the incoming transcript, never by the keyboard or inspector.
    var arrival: Place?
    func go(_ to: Place) {
        guard at != to else { return }
        Haptics.tick()
        switch to {
        case .wingman, .agent, .group: arrival = to
        default: arrival = nil
        }
        at = to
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
    func edit(_ text: String, heard: String? = nil) {
        if let current = drafts[.wingman], !current.isEmpty, current != text {
            Brain.shared.notice = "Finish or clear your current draft before editing another message."
            return
        }
        correcting = heard
        go(.wingman)
        draft = text
    }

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
    /// The words you just said, for a helper or a group. False when they are for Wingman.
    func heard(_ text: String, original: String? = nil) -> Bool {
        last = hearing
        guard let slug = hearing else { return false }
        hearing = nil
        let prefix = Self.ear("")
        let group = slug.hasPrefix(prefix) ? String(slug.dropFirst(prefix.count)) : nil
        if group == nil, Hand.shared.give(text, on: .agent(slug), spoken: true, originalSpeech: original ?? text) { return true }
        let book = DraftBook.shared, id = UUID().uuidString
        let place: Place = group.map { .group($0) } ?? .agent(slug)
        let words = original ?? text
        guard !LocalAnswer.on, book.begin(id, place: place, text: words, mode: group == nil ? "Agent" : "Group") else {
            Voice.shared.unsent = Voice.Unsent(owner: book, place: place, text: words)
            Brain.shared.notice = LocalAnswer.on ? "Private chat is on. Nothing sent." : book.problem
            return true
        }
        Task {
            guard book === DraftBook.shared, !LocalAnswer.on else { book.hold(id, rejected: true); return }
            if let group { await GroupChat.open(group).say(text, reference: id) }
            else { await AgentChat.open(slug).say(text, spoken: true, reference: id) }
        }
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

struct ShellView: View {
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var assistant = AssistantState.shared
    @ObservedObject private var links = LinkRouter.shared
    @ObservedObject private var updates = Updates.shared
    @ObservedObject private var looks = LooksDesk.shared
    @ObservedObject private var paper = Paper.shared
    @ObservedObject private var services = Services.shared
    @ObservedObject private var tact = TactDesk.shared
    @ObservedObject private var apps = MiniApps.shared
    @ObservedObject private var pages = Pages.shared
    @ObservedObject private var board = Board.shared
    @Environment(\.scenePhase) private var phase
    /// The window without the keyboard: typing never changes the shape of the app.
    @State private var window = CGSize.zero

    private var busy: Bool { brain.requests.contains(where: \.running) || !feed.work.isEmpty }

    // Five parts, one around the other: in one piece the compiler gives up on it.
    var body: some View {
        grouped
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

    private var grouped: some View {
        asking
        .onChange(of: feed.wantedGroup, initial: true) { _, slug in
            guard let slug else { return }
            feed.wantedGroup = nil
            stage.go(.group(slug))
        }
        .onChange(of: feed.groups.map(\.slug)) { _, now in gone(now) }
    }
    private func gone(_ now: [String]) {
        guard case .group(let slug) = stage.at, !now.contains(slug), !Fixture.on else { return }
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
        if brain.pressing.isEmpty { toTalk() }
        else if brain.pressing.contains(where: { !FoldedQuestions.shared.contains($0.id, Answer.asked($0.plain)) }) { stage.go(.wingman) }
    }
    private func asked() {
        if !Fixture.on { stage.acts(nil, running: false) }
        if !LiveCall.shared.active, stage.at != .lock, stage.at != .wingman, brain.requests.first?.running == true { toTalk() }
    }

    private var offering: Binding<Bool> { Binding(get: { apps.offered != nil }, set: { if !$0 { apps.offered = nil } }) }
    private var coding: Binding<Bool> { Binding(get: { !services.code.isEmpty }, set: { if !$0 { services.code = "" } }) }
    private var sheets: some View {
        layout
        .overlay { LiveCallCorner() }
        .connectPrompt(links) { Wiring.start() }
        .alert("Add \(apps.offered?.title ?? "")?", isPresented: offering, presenting: apps.offered) { o in
            Button("Add it") { apps.add(o) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in Text("A small app somebody made with Wingman. It comes empty and can’t see anything of yours.") }
        .sheet(isPresented: coding) { CodeSheet() }
        .sheet(isPresented: $services.mailForm) { MailForm() }
        .sheet(isPresented: $stage.skills) { SkillMarket() }
        .sheet(isPresented: $stage.quickActions) { QuickActions() }
        .sheet(isPresented: $stage.workList) { WorkList() }
        .sheet(isPresented: $stage.who) { BoardSheet() }
        .sheet(item: $pages.showing) { SignInPage(want: $0).presentationSizing(.page) }
        .fullScreenCover(isPresented: $paper.shown) { PaperScanner().ignoresSafeArea() }
    }

    private var layout: some View {
        GeometryReader { geo in
            let page = Page(width: geo.size.width, height: geo.size.height)
            let form = Page(width: geo.size.width, height: max(geo.size.height, window.height))
            Group {
                if Alone.on, !Alone.has(stage.at) { NeedsServer() }
                else if tact.needed { TactDoor() }
                else if stage.at == .lock { LockRoom(page: page) }
                else if form.three { wide(page) }
                else if form.two { tall(page) }
                else { PhoneShell(page: page) }
            }
            .frame(width: geo.size.width, height: geo.size.height)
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
        let open = beside, folded = stage.folded || page.width < 940
        let side: CGFloat = folded ? 92 : 300
        let rest: CGFloat = page.width - side
        let middle: CGFloat = open ? talkWidth(rest) : rest
        return HStack(spacing: 0) {
            SideList(style: folded ? .faces : .full, canFold: page.width >= 940).frame(width: side).background { Palette.side.ignoresSafeArea() }
            MiddleColumn(page: Page(width: middle, height: page.height), panel: true).frame(width: middle)
            if open { RoomColumn(page: Page(width: rest - middle, height: page.height), shape: .side).frame(maxWidth: .infinity, maxHeight: .infinity).transition(.move(edge: .trailing)) }
        }
        .animation(nil, value: open)
    }

    /// An agent has its details there, whether or not there is a page to look at.
    private var beside: Bool {
        if case .agent = stage.at { return stage.details }
        return stage.room(feed.agents) || boarded
    }
    /// The board is there: nothing else needs its place, and somebody has something to do.
    private var boarded: Bool { stage.at == .wingman && stage.board && !board.live.isEmpty }

    /// How wide the talk is beside something that is open.
    private func talkWidth(_ rest: CGFloat) -> CGFloat {
        if stage.at == .settings { return max(260, rest * 0.33) }
        if boarded, stage.corner == .day, !stage.acting { return max(360, rest - 410) } // a list needs less than a screen does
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
        case .agent(let slug): return AgentChat.open(slug).mine ? page.height * 0.62 : min(page.height / 3, 440)
        default: return min(page.height * 0.46, 540)
        }
    }

    // MARK: Keeping up

    private var atRest: Bool {
        UIApplication.shared.applicationState == .active && services.busy.isEmpty && !busy && voice.mode != .command && !voice.speaking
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
        if Alone.on { await keepUpAlone(); return }
        openLink()
        feed.muted = !(await Notify.shared.allowed())
        await assistant.refresh()
        Task { await loadLinks() }
        Task { await Shelf.shared.load(); await Notes.shared.load() }
        while !Task.isCancelled {
            await Notes.shared.bring() // words of a talk that could not be sent yet
            await updates.check()
            updates.offer { atRest }
            await feed.load()
            await board.load()
            await TodayFeed.shared.load()
            do { try await Task.sleep(for: .seconds(busy ? 4 : 25)) } catch { return }
        }
    }
    /// Without a server there is only your day, read right here, and a new version now and then, unless you turned that off.
    private func keepUpAlone() async {
        while !Task.isCancelled {
            await TodayFeed.shared.load()
            if Updates.automatic {
                await updates.check()
                updates.offer { atRest }
            }
            do { try await Task.sleep(for: .seconds(60)) } catch { return }
        }
    }
}

/// What was said, with whoever you are with.
struct MiddleColumn: View {
    let page: Page
    /// An agent's details have a place beside it.
    var panel = false
    @ObservedObject private var stage = Stage.shared
    var body: some View {
        switch stage.at {
        case .agent(let slug): AgentTalk(slug: slug, page: page, panel: panel).id(slug)
        case .group(let slug): GroupTalk(slug: slug, page: page).id(slug)
        case .new: NewTalk(page: page)
        case .newGroup: NewGroup(page: page)
        case .settings: SettingsIndex()
        default: WingmanTalk(page: page, board: panel ? .beside : .over)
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
            case .agent(let slug):
                if shape == .side { AgentPanel(slug: slug, page: page, close: { withAnimation(Spring.room) { stage.details = false } }).modifier(RoomBack(shape: shape)).id(slug).transition(.opacity) }
                else { AgentScreen(slug: slug, page: page).id(slug).transition(.opacity) }
            case .settings: SettingsRoom().modifier(RoomBack(shape: shape)).transition(.opacity)
            default:
                if shape == .side, stage.corner == .day, !stage.acting { BoardRoom().modifier(RoomBack(shape: shape)).transition(.opacity) }
                else { DayRoom(page: page, shape: shape) }
            }
        }
        // Above the talk it already has the height that is left, and an agent's details have fields low down.
        .ignoresSafeArea(.keyboard, edges: shape == .side && !details ? .bottom : [])
    }
    private var details: Bool { if case .agent = stage.at { return true } else { return false } }
}

/// The quiet grey a room stands on, out to the edges of the window, with a hairline to the talk.
struct RoomBack: ViewModifier {
    let shape: RoomColumn.Side
    func body(content: Content) -> some View {
        content.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background { Palette.room.ignoresSafeArea(edges: shape == .side ? .all : .horizontal) }
            .overlay(alignment: shape == .side ? .leading : .bottom) {
                Palette.line.frame(width: shape == .side ? 1 : nil, height: shape == .side ? nil : 1).ignoresSafeArea(edges: shape == .side ? .vertical : .horizontal)
            }
    }
}

// MARK: - Who is there, and what each one is doing

struct SideList: View {
    enum Style { case full, faces, names }
    @ObservedObject private var work = WorkShelf.shared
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
                if style != .faces {
                    Button { stage.quickActions = true } label: {
                        Image(systemName: "command").frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).hoverEffect(.highlight).help("Quick actions (⌘K)").accessibilityLabel("Quick actions")
                }
                if canFold {
                    Button { withAnimation(Spring.room) { stage.folded.toggle() } } label: {
                        Image(systemName: "sidebar.left").font(.body.weight(.medium)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).accessibilityLabel(stage.folded ? "Show names" : "Show only faces")
                }
                if style == .faces { Spacer(minLength: 0) }
            }
            .frame(height: 44)
            ScrollView {
                VStack(spacing: style == .names ? 8 : 2) {
                    wingman
                    if !Fixture.on && style != .faces {
                        Button { stage.workList = true } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Label("Tasks and chats", systemImage: "list.bullet.rectangle")
                                if style == .full {
                                    if let title = work.focusedTitle { Text(title).font(.caption).foregroundStyle(.secondary) }
                                    let active = brain.requests.filter { !$0.finished }.count
                                    if active > 0 { Text("\(active) in progress").font(.caption) }
                                }
                            }.frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                                .contentShape(Rectangle())
                        }.buttonStyle(.plain).padding(.horizontal, 8)
                    }
                    if !feed.agents.isEmpty { head("Your agents") }
                    ForEach(feed.team + feed.sessions) { a in row(a) }
                    if !feed.groups.isEmpty { head("Groups") }
                    ForEach(feed.groups.filter { !$0.pair }) { g in row(g) }
                    ForEach(feed.groups.filter(\.pair)) { g in if style != .faces { PairLine(group: g, centred: style == .names) } }
                    if !Alone.on { new.padding(.top, style == .full ? 6 : 0) }
                }
                .padding(.top, 4).padding(.bottom, 12)
            }
            .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
            foot
        }
        .padding(.horizontal, style == .full ? 10 : 8).padding(.bottom, 12)
        .ignoresSafeArea(.keyboard, edges: .bottom)
    }
    @ViewBuilder private func head(_ text: String) -> some View {
        if style == .full {
            Text(text).font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2).frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 12).padding(.top, 12).padding(.bottom, 2).accessibilityAddTraits(.isHeader)
        }
    }
    private var wingman: some View {
        let on = stage.at == .wingman, mood = WingmanLine.mood(brain, voice)
        return SideRow(style: style, title: "Wingman", line: WingmanLine.of(brain, voice, feed), tone: mood == .waiting ? .asks : .plain, on: on, takes: Alone.on ? nil : .wingman) {
            Companion(mood: mood, level: voice.level, size: style == .full ? 36 : 44, behind: on ? Palette.you : Palette.side)
        } go: { if on { stage.show(.day) } else { stage.go(.wingman) } }
    }
    private func row(_ a: AgentItem) -> some View {
        let on = stage.at == .agent(a.slug)
        return SideRow(style: style, title: a.name, line: Doing.of(a, brain), since: a.working ? a.since : nil, tone: a.waiting ? .asks : a.working ? .works : a.unseen > 0 ? .new : .rests, on: on, takes: .agent(a.slug)) {
            AgentFace(agent: a, size: style == .full ? 36 : 44, behind: on ? Palette.you : Palette.side)
        } go: { stage.go(.agent(a.slug)) }
    }
    private func row(_ g: GroupItem) -> some View {
        let on = stage.at == .group(g.slug)
        return SideRow(style: style, title: g.name, line: g.line(feed.agents), tone: g.waiting ? .asks : g.working ? .works : g.unseen > 0 ? .new : .rests, on: on) {
            GroupFace(group: g, size: style == .full ? 36 : 44, behind: on ? Palette.you : Palette.side)
        } go: { stage.go(.group(g.slug)) }
    }
    /// With two agents there can be a group too.
    @ViewBuilder private var new: some View {
        let on = stage.at == .new || stage.at == .newGroup, many = feed.agents.count > 1
        let label = SideLabel(style: style, title: many ? "New" : "New agent", line: feed.agents.isEmpty && style == .full ? "Say what it should do" : "", on: on) { NewFace(size: style == .full ? 36 : 44) }
        if many { NewMenu { label } } else { Button { stage.go(.new) } label: { label }.buttonStyle(.plain).accessibilityLabel("New agent") }
    }

    @ViewBuilder private var foot: some View {
        let things = stage.at == .wingman && stage.corner != .day, first = Yours.first
        let mine = Button { if things, stage.corner == first.corner { stage.show(.day) } else { stage.show(first.corner) } } label: {
            HStack(spacing: 10) {
                Image(systemName: first.icon).font(.body.weight(.medium))
                // With large letters the picture says it.
                if style == .full, !type.isAccessibilitySize { Text(first.name).font(.body.weight(.medium)).lineLimit(1).minimumScaleFactor(0.8); Spacer(minLength: 0) }
            }
            .foregroundStyle(things ? Palette.buttonText : Palette.ink).padding(.horizontal, style == .full ? 18 : 0).frame(maxWidth: style == .full ? .infinity : 44, minHeight: 44).background(things ? Palette.button : Palette.line, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(.plain).accessibilityLabel(first.name)
        let gear = Button { stage.go(.settings) } label: {
            Image(systemName: "gearshape.fill").font(.body.weight(.medium)).foregroundStyle(stage.at == .settings ? Palette.buttonText : Palette.ink).frame(width: 44, height: 44)
                .background(stage.at == .settings ? Palette.button : Palette.line, in: Circle()).contentShape(Circle())
        }
        .buttonStyle(.plain).accessibilityLabel("Settings")
        if style == .full { HStack(spacing: 8) { mine; gear } } else { VStack(spacing: 8) { mine; gear } }
    }
}

/// The button beside Settings: everything that is yours, or your day when there is no server and that is all there is.
@MainActor
enum Yours {
    static var first: (name: String, icon: String, corner: Corner) { Alone.on ? ("Today", "calendar", .today) : ("My things", "square.grid.2x2.fill", .things) }
}

/// Two agents sorting something out between themselves: one small line, for whoever wants to read along.
struct PairLine: View {
    let group: GroupItem, centred: Bool
    @ObservedObject private var stage = Stage.shared
    var body: some View {
        let on = stage.at == .group(group.slug), words = group.name + (group.count == 0 ? "" : group.count == 1 ? ", 1 message" : ", \(group.count) messages")
        Button { stage.go(.group(group.slug)) } label: {
            Text(words).font(.footnote).foregroundStyle(on ? Palette.ink : Palette.ink2).lineLimit(centred ? 3 : 1).multilineTextAlignment(centred ? .center : .leading)
                .padding(.horizontal, centred ? 4 : 12).frame(maxWidth: .infinity, minHeight: 40, alignment: centred ? .center : .leading)
                .background(on ? Palette.you : .clear, in: RoundedRectangle(cornerRadius: Radius.small, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// What an agent is doing, in words that need nothing else to be understood.
@MainActor
enum Doing {
    static func of(_ a: AgentItem, _ brain: Brain) -> String {
        if let q = brain.confirms.first(where: { $0.agent == a.slug }) { return "Asks: " + Answer.asked(q.plain) }
        if a.waiting { return a.question.isEmpty ? "Waits for your answer" : "Asks: " + a.question }
        if let step = brain.activity(a) { return flat(Speech.plain(step)) }
        if a.working, a.run != nil { return "Working on server" }
        return a.line
    }
    nonisolated static func flat(_ s: String) -> String { s.replacing("\n", with: " ") }
    /// "for 4 min", from the first minute on.
    static func spell(_ since: Date?, now: Date = Fixture.now ?? Date()) -> String {
        guard let since else { return "" }
        let m = Int(now.timeIntervalSince(since) / 60)
        return m < 1 ? "" : m < 60 ? "\(m) min" : "\(m / 60) h \(m % 60) min"
    }
}

private struct SideRow<Face: View>: View {
    let style: SideList.Style, title: String, line: String
    var since: Date?
    var tone = SideTone.plain
    let on: Bool
    /// Who gets what you drop on it.
    var takes: Place?
    @ViewBuilder let face: () -> Face
    let go: () -> Void
    @State private var over = false

    var body: some View {
        Button(action: go) { SideLabel(style: style, title: title, line: line, since: since, tone: tone, on: on, over: over, face: face) }
            .buttonStyle(.plain).accessibilityLabel(line.isEmpty ? title : title + ", " + line).accessibilityAddTraits(on ? .isSelected : [])
            .modifier(Takes(place: takes, over: $over))
            .hoverEffect(.highlight)
            .help(line.isEmpty ? title : title + " · " + line)
            .contextMenu {
                Button("Open " + title, systemImage: "arrow.right.circle", action: go)
                Button("Quick actions", systemImage: "command") { Stage.shared.quickActions = true }
                if !Alone.on {
                    Button("Team board", systemImage: "rectangle.3.group") { QuickChoice.board.open() }
                }
            }
    }
}

enum SideTone { case plain, works, asks, new, rests }

/// Who it is and what it is doing, as a row, a bird alone, or a bird with its name.
private struct SideLabel<Face: View>: View {
    let style: SideList.Style, title: String, line: String
    var since: Date?
    var tone = SideTone.plain
    let on: Bool
    /// Something is held over it.
    var over = false
    @ViewBuilder let face: () -> Face
    @Environment(\.dynamicTypeSize) private var type

    @Environment(\.accessibilityReduceMotion) private var reduced
    var body: some View {
        Group {
            switch style {
            case .full: full
            case .faces: face().frame(width: 72, height: 64)
            case .names:
                VStack(spacing: 6) { face().frame(width: 52, height: 48); Text(title).font(.footnote.weight(.medium)).lineLimit(1) }
                    .padding(.vertical, 8).frame(maxWidth: .infinity)
            }
        }
        .background(on || over ? Palette.you : .clear, in: RoundedRectangle(cornerRadius: Radius.small, style: .continuous)).contentShape(Rectangle())
        .overlay(alignment: .leading) {
            if on { Capsule().fill(Palette.accent).frame(width: 3, height: 23).transition(.opacity) }
        }
        .animation(reduced ? nil : .easeOut(duration: 0.18), value: on)
        .overlay { if over { RoundedRectangle(cornerRadius: Radius.small, style: .continuous).strokeBorder(Palette.accent, lineWidth: 2) } }
    }
    private var full: some View {
        HStack(alignment: .center, spacing: 10) {
            face().frame(width: 38, height: 38)
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(title).font(.body.weight(.medium)).lineLimit(type.isAccessibilitySize ? 2 : 1)
                    Spacer(minLength: 0)
                    if tone == .works, since != nil, !type.isAccessibilitySize { clock }
                }
                if !line.isEmpty { said }
            }
            .frame(minHeight: 38, alignment: .center)
        }
        .padding(.horizontal, 10).padding(.vertical, 5)
    }
    private var clock: some View {
        TimelineView(.periodic(from: .now, by: 30)) { _ in Text(Doing.spell(since)).font(.footnote.monospacedDigit()).foregroundStyle(Palette.ink2).lineLimit(1).fixedSize() }
    }
    /// A question and news are worth two lines. The rest needs one.
    private var said: some View {
        Text(line).font(.subheadline).foregroundStyle(tone == .asks ? Palette.holdText : tone == .new ? Palette.ink : Palette.ink2)
            .lineLimit(tone == .asks || tone == .new ? 2 : 1).multilineTextAlignment(.leading).contentTransition(.opacity)
    }
}

private struct Takes: ViewModifier {
    let place: Place?
    @Binding var over: Bool
    func body(content: Content) -> some View { if let place { content.takesDrops(place, over: $over) } else { content } }
}

/// A new agent, or a group of those you have.
struct NewMenu<Face: View>: View {
    @ViewBuilder let label: () -> Face
    var body: some View {
        Menu {
            Button("New agent", systemImage: "bird") { Stage.shared.go(.new) }
            Button("New group", systemImage: "person.2") { Stage.shared.go(.newGroup) }
        } label: { label() }
        .buttonStyle(.plain).accessibilityLabel("New agent or group")
    }
}

/// An empty place for someone new.
struct NewFace: View {
    var size: CGFloat = 48
    var body: some View {
        Image(systemName: "plus").font(.system(size: size * 0.36, weight: .medium)).foregroundStyle(Palette.ink2).frame(width: size, height: size).background(Palette.line, in: Circle()).accessibilityHidden(true)
    }
}

/// Wingman's state in a few words, the same everywhere.
@MainActor
enum WingmanLine {
    static func mood(_ brain: Brain, _ voice: Voice) -> Mood {
        if voice.mode == .command, Stage.shared.hearing == nil { return .listening }
        if !brain.pressing.isEmpty { return .waiting }
        if let now = brain.requests.first(where: \.running) { return now.steps.isEmpty && now.reply.isEmpty ? .thinking : .working }
        if !brain.connected, !Alone.on { return brain.offline ? .paused : .connecting }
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
        case .group(let slug): GroupTalk(slug: slug, page: page, alone: true).id(slug)
        case .new: NewTalk(page: page, alone: true)
        case .newGroup: NewGroup(page: page, alone: true)
        default:
            if stage.corner != .day {
                CornerRoom(corner: stage.corner, page: page).background { Palette.room.ignoresSafeArea() }
                    .safeAreaInset(edge: .bottom, spacing: 0) { if !stage.cornerTyping || !brain.pressing.isEmpty { CornerFoot(page: page) } }
            } else {
                PhoneDay(page: page)
            }
        }
    }
}

/// The menu and its card share a single selection for the lifetime of this room.
struct PhoneDay: View {
    let page: Page
    @EnvironmentObject private var brain: Brain
    @Environment(\.dynamicTypeSize) private var type
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var stage = Stage.shared
    @StateObject private var selection = PhoneQuestionSelection()

    init(page: Page, selection: PhoneQuestionSelection? = nil) {
        self.page = page
        if let selection { _selection = StateObject(wrappedValue: selection) }
    }

    var body: some View {
        let items = Question.all(brain, feed)
        let pinned = page.short && type.isAccessibilitySize && items.count > 1
        VStack(spacing: 0) {
            PhoneTop(short: page.short, picker: pinned ? QuestionMenu(questions: items, selected: $selection.selected, pinnedChoice: { selection.choose($0) }) : nil)
                .approvalBounds("header")
            // A question needs the place more than the map does.
            if stage.acting, brain.pressing.isEmpty { DayRoom(page: Page(width: page.width, height: min(340, page.height * 0.42)), shape: .top).frame(height: min(340, page.height * 0.42)) }
            WingmanTalk(page: page, phoneQuestions: items, sharedSelection: $selection.selected, menuInHeader: pinned, revealQuestion: selection.reveal)
        }
        .onChange(of: items.isEmpty) { _, empty in if empty { selection.selected = nil } }
    }
}

/// Everyone's face with a word on what they do, and the way to your things and Settings.
struct PhoneTop: View {
    let short: Bool
    var picker: QuestionMenu? = nil
    @EnvironmentObject private var brain: Brain
    @EnvironmentObject private var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var board = Board.shared

    var body: some View {
        VStack(alignment: .leading, spacing: short ? 4 : 10) {
            HStack(spacing: 4) {
                title
                Spacer(minLength: 8)
                ReplyPicker(compact: true)
                LiveCallButton().labelStyle(.iconOnly)
                Menu {
                    Button(Yours.first.name, systemImage: Yours.first.icon) { stage.show(Yours.first.corner) }
                    Button("Quick actions", systemImage: "command") { stage.quickActions = true }
                } label: { Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle()) }
                .accessibilityLabel("More actions")
                key("gearshape", "Settings") { stage.go(.settings) }
            }
            .padding(.leading, 20).padding(.trailing, 12)
            if let picker {
                // Reserve a fixed control alongside the scrolling faces, outside the transcript.
                HStack(spacing: 0) {
                    picker.fixedSize().padding(.leading, 16)
                    if !Alone.on { faces.approvalBounds("faces") }
                }
            } else if !Alone.on { faces.approvalBounds("faces") }
        }
        .padding(.top, 6).padding(.bottom, short ? 6 : 12)
        .background { UnevenRoundedRectangle(bottomLeadingRadius: Radius.card, bottomTrailingRadius: Radius.card, style: .continuous).fill(Palette.side).ignoresSafeArea(edges: .top) }
    }
    /// Its name and how things stand. With a board behind it, a tap shows who does what.
    @ViewBuilder private var title: some View {
        let sum = BoardRow.sum(board.rows), rest = WingmanLine.mood(brain, voice) == .idle
        let words = VStack(alignment: .leading, spacing: 0) {
            Text("Wingman").headline3().lineLimit(1).minimumScaleFactor(0.75).accessibilityAddTraits(.isHeader)
            HStack(spacing: 5) {
                Text(rest && !sum.isEmpty ? sum : WingmanLine.of(brain, voice, feed)).font(.subheadline).lineLimit(1)
                if !board.rows.isEmpty { Image(systemName: "chevron.down").font(.caption2.weight(.semibold)).accessibilityHidden(true) }
            }
            .foregroundStyle(Palette.ink2)
        }
        if board.rows.isEmpty {
            words
        } else {
            Button { stage.openBoard(beside: false) } label: { words.contentShape(Rectangle()) }.buttonStyle(.plain).accessibilityHint("Shows who does what")
        }
    }
    /// In a low window only the faces, so that the talk keeps its place.
    private var size: CGFloat { short ? 34 : 50 }
    private var faces: some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 10) {
                ForEach(feed.team + feed.sessions) { a in
                    face(a.name, a.waiting ? "Asks you" : a.working ? "Working" : a.failed ? "Stopped" : a.unseen > 0 ? "Done" : "") { AgentFace(agent: a, size: size, behind: Palette.side) } go: { stage.go(.agent(a.slug)) }
                }
                ForEach(feed.groups.filter { !$0.pair }) { g in
                    face(g.name, g.waiting ? "Asks you" : g.working ? "Working" : g.unseen > 0 ? "New" : "") { GroupFace(group: g, size: size, behind: Palette.side) } go: { stage.go(.group(g.slug)) }
                }
                if !short { ForEach(feed.groups.filter(\.pair)) { PairLine(group: $0, centred: true).frame(width: 76, height: 58) } }
                if feed.agents.count > 1 { NewMenu { name("New", "") { NewFace(size: size) } } } else { face("New agent", "") { NewFace(size: size) } go: { stage.go(.new) } }
            }
            .padding(.horizontal, 14).padding(.top, short ? 0 : 4)
        }
        .scrollIndicators(.hidden)
    }
    private func key(_ icon: String, _ name: String, go: @escaping () -> Void) -> some View {
        Button(action: go) { Image(systemName: icon).font(.body.weight(.medium)).foregroundStyle(Palette.ink).frame(width: 44, height: 44).background(Palette.line, in: Circle()).frame(width: 48, height: 48).contentShape(Rectangle()) }.buttonStyle(.plain).accessibilityLabel(name)
    }
    private func face<Face: View>(_ title: String, _ state: String, @ViewBuilder _ mark: () -> Face, go: @escaping () -> Void) -> some View {
        let label = name(title, state, mark)
        return Button(action: go) { label }.buttonStyle(.plain).accessibilityLabel(state.isEmpty ? title : title + ", " + state)
    }
    private func name<Face: View>(_ title: String, _ state: String, @ViewBuilder _ mark: () -> Face) -> some View {
        VStack(spacing: 4) {
            mark()
            if !short { Text(title).font(.footnote.weight(.medium)).lineLimit(1) }
            if !short, !state.isEmpty { Text(state).font(.caption2.weight(.medium)).foregroundStyle(state == "Asks you" ? Palette.holdText : Palette.ink2).lineLimit(1) }
        }
        .frame(width: short ? 46 : 76).frame(minHeight: 44).contentShape(Rectangle())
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
                    if voice.mode != .command { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2) }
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

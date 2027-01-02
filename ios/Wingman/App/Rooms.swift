// The rooms: the screen Wingman is working on, what you opened, an agent's browser on the land, its talk, and the page where a new
// agent begins. An agent's details are in AgentPanel.swift.
import SwiftUI

// MARK: - Beside the talk with Wingman

/// Your screen while Wingman uses it, else what you opened.
struct DayRoom: View {
    @Environment(\.accessibilityReduceMotion) private var reduced
    let page: Page, shape: RoomColumn.Side
    @EnvironmentObject var brain: Brain
    @ObservedObject private var stage = Stage.shared
    private var acting: Brain.Request? { stage.spot == nil ? nil : brain.requests.first(where: \.running) }

    var body: some View {
        ZStack {
            if stage.corner != .day { CornerRoom(corner: stage.corner, page: page).transition(.opacity).modifier(RoomBack(shape: shape)) }
            if let acting, let spot = stage.spot { ActingRoom(request: acting, aim: spot, resting: brain.aim == nil, page: page).modifier(RoomBack(shape: shape)).transition(.opacity) }
        }
        .animation(reduced || Fixture.on ? nil : Spring.room, value: acting?.id)
    }
}

/// Your screen as Wingman sees it: which button it presses, what it does, and Stop.
struct ActingRoom: View {
    let request: Brain.Request, aim: Aim, resting: Bool, page: Page
    @EnvironmentObject var brain: Brain
    var body: some View {
        let device = UIDevice.current.userInterfaceIdiom == .phone ? "iPhone" : "iPad"
        let low = page.height < 460
        VStack(alignment: .leading, spacing: low ? 12 : 24) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("On your \(device) now").font(.subheadline.weight(.medium)).foregroundStyle(Palette.ink2)
                    Text(OwnerStep.shown(request.progress) ?? "Working").headline2().lineLimit(2).contentTransition(.opacity)
                }
                Spacer(minLength: 12)
                Button { Haptics.tick(); brain.stop() } label: {
                    Text("Stop").font(.title3.weight(.medium)).foregroundStyle(Palette.buttonText).padding(.horizontal, 26).frame(minHeight: 46).background(Palette.button, in: Capsule()).contentShape(Capsule())
                }
                .buttonStyle(Pressed())
            }
            Spacer(minLength: 0)
            AimMap(aim: aim, resting: resting, fit: CGSize(width: page.width - 64, height: max(120, page.height - (low ? 150 : 230)))).frame(maxWidth: .infinity)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 28).padding(.top, low ? 16 : 34).padding(.bottom, 20)
    }
}

/// What is happening this minute and would be missed: notes being written, a camera on watch, a session, a timer, work that has no agent of
/// its own. Above the talk, one line each, and only while it lasts.
struct LiveStrip: View {
    @ObservedObject private var notes = Notes.shared
    @ObservedObject private var eyes = Eyes.shared
    @ObservedObject private var feed = HomeFeed.shared
    private var now: Date { Fixture.now ?? Date() }
    private var soon: [ReminderItem] { feed.reminders.filter { $0.kind == "timer" && $0.at.timeIntervalSince(now) < 2 * 3600 } }
    private var any: Bool { notes.live != nil || eyes.watching != nil || feed.lock.on || !soon.isEmpty || !feed.work.isEmpty }
    var body: some View {
        if any {
            VStack(alignment: .leading, spacing: 8) {
                if let l = notes.live { LiveLine(live: l) }
                if let e = eyes.watching { EyeLine(eye: e) }
                if feed.lock.on { LockLine(lock: feed.lock) }
                ForEach(soon) { RemindRow(item: $0) }
                ForEach(feed.work.prefix(3)) { WorkRow(item: $0) }
            }
            .padding(.vertical, 8).frame(maxWidth: Page.column).frame(maxWidth: .infinity).background { Palette.page.ignoresSafeArea(edges: .top) }
        }
    }
}

struct LockLine: View {
    let lock: LockState
    var body: some View {
        Button { Stage.shared.go(.lock) } label: {
            HStack(spacing: 14) {
                LockPie(lock: lock, left: Palette.accent, gone: Palette.accent.opacity(0.2)).frame(width: 26, height: 26)
                Text(lock.goal.isEmpty ? "Locked in" : lock.goal).font(.body.weight(.medium)).lineLimit(1)
                Spacer(minLength: 0)
                HStack(spacing: 4) { LockClock(lock: lock); Text("left") }.font(.subheadline).foregroundStyle(Palette.ink2)
            }
            .padding(.horizontal, 16).frame(minHeight: 44).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Something Wingman rings for.
struct RemindRow: View {
    let item: ReminderItem
    @ObservedObject private var feed = HomeFeed.shared
    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: item.kind == "timer" ? "timer" : item.kind == "alarm" ? "alarm" : "bell").font(.body.weight(.medium)).foregroundStyle(Palette.ink2).frame(width: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(item.text.isEmpty ? item.kind.capitalized : item.text).font(.body.weight(.medium)).lineLimit(2)
                Group { if item.kind == "timer", item.at > Date() { Text(item.at, style: .timer).monospacedDigit() } else { Text(item.at.formatted(date: Calendar.current.isDateInToday(item.at) ? .omitted : .abbreviated, time: .shortened)) } }.font(.subheadline).foregroundStyle(Palette.ink2)
            }
            Spacer(minLength: 0)
            Button { Task { try? await SharedConfig.delete("/v1/reminders/\(item.id)"); await feed.load() } } label: { Image(systemName: "xmark").font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                .buttonStyle(.plain).accessibilityLabel("Cancel \(item.text)")
        }
        .padding(.leading, 16).padding(.trailing, 4).frame(minHeight: 46).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
}

/// Today: what is next in your calendar and your Reminders, once you want it here, and what Wingman rings for.
struct TodayRoom: View {
    let page: Page
    @ObservedObject private var today = TodayFeed.shared
    @ObservedObject private var feed = HomeFeed.shared
    private var now: Date { Fixture.now ?? Date() }
    private var things: [TodayItem] { TodayItem.together(today.items, feed.reminders) }
    /// Timers, alarms and what comes every day: they ring, and there is nothing to tick off.
    private var rings: [ReminderItem] { feed.reminders.filter { $0.kind != "lock" && TodayItem(own: $0) == nil }.sorted { $0.at < $1.at } }
    var body: some View {
        CornerPage(title: now.formatted(.dateTime.weekday(.wide)), page: page, back: Alone.on ? .day : .things) { EmptyView() } content: {
            VStack(alignment: .leading, spacing: 10) {
                if !feed.sky.isEmpty { Text(feed.sky).font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true).padding(.bottom, 8) }
                ForEach(things) { i in DayRow(item: i, open: false) }
                ForEach(rings) { RemindRow(item: $0) }
                if !today.on { ask } else if today.blocked { blocked } else if things.isEmpty, rings.isEmpty { Text("Nothing today. Say “remind me to…” and it stands here.").font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
                if today.on { Button("Don’t show my calendar here") { withAnimation(Spring.answer) { today.leave() } }.font(.callout.weight(.medium)).foregroundStyle(Palette.ink2).buttonStyle(.plain).frame(minHeight: 44).padding(.top, 10) }
            }
        }
        .task { await today.load() }
    }
    private var blocked: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Wingman may not see your calendar or Reminders. You can allow it in the Settings app.").font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            Button { if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) } } label: { QuietLabel(text: "Open Settings", filled: true) }.buttonStyle(Pressed())
        }
        .padding(.top, 4)
    }
    private var ask: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("What’s next in your calendar and Reminders can stand here. It’s read on this device only.").font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            Button { today.connect() } label: { QuietLabel(text: "Show my day", filled: true) }.buttonStyle(Pressed())
        }
        .padding(.top, 4)
    }
}

struct DayRow: View {
    let item: TodayItem, open: Bool
    @ObservedObject private var today = TodayFeed.shared
    @ObservedObject private var feed = HomeFeed.shared // the list of helpers says what was handed over
    private var now: Date { Fixture.now ?? Date() }
    var body: some View {
        let handed = today.handed(item)
        HStack(alignment: .top, spacing: 16) {
            if item.event { Text(item.when(now)).font(.title3.weight(.medium).monospacedDigit()).lineLimit(1).fixedSize().frame(minWidth: 26, minHeight: 30, alignment: .leading) }
            else {
                Button { Haptics.tick(); withAnimation(Spring.answer) { today.finish(item) } } label: {
                    Circle().strokeBorder(Palette.ink2, lineWidth: 2.5).frame(width: 26, height: 26).frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).padding(.leading, -9).padding(.trailing, -9).padding(.top, -7).accessibilityLabel("Done: \(item.title)")
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title).font(.title3.weight(.medium)).fixedSize(horizontal: false, vertical: true).frame(minHeight: 30, alignment: .leading)
                if !item.event, item.at != nil { Text(item.when(now)).font(.subheadline).foregroundStyle(item.late(now) ? Palette.bad : Palette.ink2) }
                if open {
                    HStack(spacing: 8) {
                        Button { LockWork.send("start", minutes: 50, goal: item.title); Stage.shared.go(.lock) } label: { QuietLabel(text: "Lock in", filled: true) }
                        Button { today.hand(item) } label: { QuietLabel(text: handed ? "Handed over" : "Hand it over") }.disabled(handed)
                    }
                    .buttonStyle(Pressed()).padding(.top, 10)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, open ? 16 : 10).padding(.horizontal, open ? 16 : 0)
        .background(open ? Palette.raised : .clear, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).padding(.horizontal, open ? -16 : 0)
        .contextMenu {
            if !Alone.on {
                Button("Lock in on this", systemImage: "timer") { LockWork.send("start", minutes: 50, goal: item.title); Stage.shared.go(.lock) }
                if !item.event, !handed { Button("Hand it over", systemImage: "arrow.right.circle") { today.hand(item) } }
            }
        }
    }
}

struct WorkRow: View {
    let item: WorkItem
    @EnvironmentObject var brain: Brain
    @ObservedObject private var feed = HomeFeed.shared
    private var step: String { brain.currentSteps[item.id].flatMap { OwnerStep.shown($0.text) }.map { Speech.plain($0).replacing("\n", with: " ") } ?? item.step }
    var body: some View {
        HStack(spacing: 16) {
            Spinner(size: 22).frame(width: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(item.title).font(.body.weight(.medium)).lineLimit(2)
                Text(step).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(1)
            }
            Spacer(minLength: 0)
            Button { feed.stop(item) } label: { QuietLabel(text: "Stop") }.buttonStyle(Pressed()).disabled(feed.busy.contains(item.id)).accessibilityLabel("Stop \(item.title)")
        }
        .padding(.leading, 16).padding(.trailing, 8).padding(.vertical, 6).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
}

// MARK: - An agent's browser

/// Above the talk, where there is no column for it: the page an agent is on.
struct AgentScreen: View {
    let slug: String, page: Page
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var chat: AgentChat
    init(slug: String, page: Page) { self.slug = slug; self.page = page; chat = AgentChat.open(slug) }
    var body: some View {
        ZStack {
            Land().ignoresSafeArea(edges: .horizontal)
            if let agent = feed.agents.first(where: { $0.slug == slug }) ?? chat.agent { AgentWindow(agent: agent, width: page.width - 48).padding(.horizontal, 24).padding(.vertical, page.height < 460 ? 14 : 24) }
        }
    }
}

/// Its page, wherever that is open: on the server, or here on the iPad.
struct AgentWindow: View {
    let agent: AgentItem, width: CGFloat
    @ObservedObject private var pages = Pages.shared
    var body: some View {
        if agent.onPad, pages.open["agent-" + agent.slug] != nil { PageRoom(agent: agent) } else if agent.browserURL != nil { BrowserRoom(agent: agent, width: width) }
    }
}

/// A white window, by day and by night: a web page has its own colours.
enum Paperwhite {
    static let ink = Color(hex: 0x131316), quiet = Color(hex: 0x6B6B73), bar = Color(hex: 0xF4F4F2)
}

/// Its browser, live and large. Take over, and you tap, scroll and type in it yourself.
struct BrowserRoom: View {
    let agent: AgentItem, width: CGFloat
    @StateObject private var feed: BrowserFeed
    @ObservedObject private var chat: AgentChat
    @State private var typed = ""
    init(agent: AgentItem, width: CGFloat) { self.agent = agent; self.width = width; chat = AgentChat.open(agent.slug); _feed = StateObject(wrappedValue: BrowserFeed(agent.slug)) }
    private var mine: Bool { chat.mine }
    private var host: String { agent.browserURL.flatMap { URL(string: $0)?.host() } ?? "" }

    var body: some View {
        VStack(spacing: 12) {
            if mine { keys } // above the page, where the keyboard never covers them
            window.layoutPriority(1)
            if !feed.problem.isEmpty { Text(feed.problem).font(.callout).padding(.horizontal, 16).padding(.vertical, 10).background(Palette.raised, in: Capsule()) }
            Spacer(minLength: 0)
        }
        .task { await feed.follow(every: agent.browserClosed ? 6 : 1.6) }
        .onDisappear { chat.mine = false }
    }
    private var window: some View {
        let shape = RoundedRectangle(cornerRadius: Radius.window, style: .continuous)
        return VStack(spacing: 0) { bar; screen }
            .background(Color.white).clipShape(shape)
            .overlay { if mine { shape.strokeBorder(Color(hex: 0x2F5BFF), lineWidth: 3) } }
            .shadow(color: .black.opacity(0.18), radius: 24, y: 10)
    }
    private var bar: some View {
        HStack(spacing: 8) {
            Image(systemName: "lock.fill").font(.caption2).foregroundStyle(Paperwhite.quiet).accessibilityHidden(true)
            Text(host).font(.footnote.weight(.medium)).foregroundStyle(Paperwhite.ink).lineLimit(1)
            Spacer(minLength: 8)
            if !agent.onPad { take } // a page on the iPad is used there
        }
        .padding(.leading, 16).padding(.trailing, 5).frame(maxWidth: .infinity, minHeight: 44).background(Paperwhite.bar)
    }
    private var take: some View {
        Button { Haptics.tick(); withAnimation(Spring.snappy) { chat.mine.toggle() }; if !mine { typed = "" } } label: {
            Text(mine ? "Give it back" : "Take over").font(.subheadline.weight(.medium)).fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.center).foregroundStyle(.white).padding(.horizontal, 16).frame(minHeight: 36).background(Paperwhite.ink, in: Capsule()).frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(Pressed()).layoutPriority(1).accessibilityLabel(mine ? "Give it back" : "Take over").accessibilityHint(mine ? "\(agent.name) goes on by itself" : "You tap and type in its browser yourself")
    }
    @ViewBuilder private var screen: some View {
        if let picture = feed.picture, !mine {
            // Watching: as wide as the window and from the top. What does not fit is cut off below, never shrunk.
            let tall = max(1, width) * picture.size.height / max(1, picture.size.width)
            Color.clear.frame(maxWidth: .infinity, idealHeight: tall, maxHeight: tall)
                .overlay(alignment: .top) {
                    Image(uiImage: picture).resizable().scaledToFill()
                        .overlay { AgentCursor(chat: chat) }
                }.clipped().accessibilityElement().accessibilityLabel("The page it is on")
        } else if let picture = feed.picture {
            Image(uiImage: picture).resizable().scaledToFit()
                .overlay { GeometryReader { geo in Color.clear.contentShape(Rectangle()).onTapGesture { at in if mine { tap(at, geo.size) } } } }
                .accessibilityLabel("The page it is on").frame(maxWidth: .infinity).background(Paperwhite.bar)
        } else {
            VStack(spacing: 12) { Spinner(color: Paperwhite.quiet, size: 26); if agent.browserClosed { Text("Opening its page").font(.callout).foregroundStyle(Paperwhite.quiet) } }
                .frame(maxWidth: .infinity, idealHeight: width / 1.5, maxHeight: width / 1.5)
        }
    }
    private func tap(_ at: CGPoint, _ size: CGSize) {
        guard let place = BrowserFeed.place(at, in: size) else { return }
        Haptics.tick(); feed.send(["tap": place])
    }
    private var keys: some View {
        VStack(alignment: .leading, spacing: 10) {
            SecureField("Tap a field in the page, then type here", text: $typed).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.send).onSubmit(type)
                .padding(.horizontal, 16).frame(minHeight: 44).background(Palette.you, in: Capsule())
            HStack(spacing: 8) {
                key("delete.left", "Delete") { feed.send(["key": "Backspace"]) }
                key("return", "Return") { if typed.isEmpty { feed.send(["key": "Enter"]) } else { type() } }
                key("chevron.up", "Scroll up") { feed.send(["scroll": -0.8]) }
                key("chevron.down", "Scroll down") { feed.send(["scroll": 0.8]) }
            }
            Text("You’re in control. What you type goes straight to the page. \(agent.name) and Wingman’s log never see it.").font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
        }
        .padding(14).foregroundStyle(Palette.ink).background(Palette.raised, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).shadow(color: .black.opacity(0.14), radius: 18, y: 8)
    }
    private func type() { let t = typed; typed = ""; guard !t.isEmpty else { return }; feed.send(["text": t]) }
    private func key(_ icon: String, _ label: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: icon).font(.body.weight(.medium)).frame(maxWidth: .infinity, minHeight: 44).background(Palette.you, in: Capsule()).contentShape(Capsule()) }.buttonStyle(Pressed()).accessibilityLabel(label)
    }
}

// MARK: - The talk with an agent

struct AgentTalk: View {
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var privateAnswers = false
    let slug: String, page: Page
    /// Its details have a place beside the talk. Elsewhere they open over it.
    var panel = false
    /// No room beside it: its browser stands above the talk.
    var alone = false
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var chat: AgentChat
    @ObservedObject private var cards = Cards.shared
    @State private var typed: String
    @State private var typing: Bool
    @State private var place = ScrollPosition(edge: .bottom)
    /// The answer you are making right.
    @State private var teaching: AgentMessage?
    @State private var told: AgentMessage?
    /// The page may be drawn anew at any time, so what you had not sent comes from the stage.
    init(slug: String, page: Page, panel: Bool = false, alone: Bool = false) {
        self.slug = slug; self.page = page; self.panel = panel; self.alone = alone
        let there = AgentChat.open(slug), kept = Stage.shared.drafts[.agent(slug)] ?? ""
        chat = there
        _typed = State(wrappedValue: kept); _typing = State(wrappedValue: !kept.isEmpty && !there.mine)
    }

    private var agent: AgentItem? { feed.agents.first { $0.slug == slug } ?? chat.agent }
    private var questions: [Question] {
        let open = brain.confirms.filter { $0.lasting && $0.agent == slug }.map { Question.confirm($0, brain, feed) }
        guard let agent, agent.waiting, !agent.options.isEmpty else { return Question.unique(open) }
        return Question.unique(open) + [Question.pick("asks" + slug, agent, agent.question, agent.options)]
    }
    private var listening: Bool { voice.mode == .command && stage.hearing == slug }
    private var live: [StepLine] {
        guard let run = agent?.run else { return [] }
        return OwnerStep.shown((brain.jobSteps[run] ?? []).map { StepLine(text: Speech.plain($0.text), at: $0.at) })
    }
    private var over: Binding<Bool> { Binding(get: { chat.details && !panel }, set: { chat.details = $0 }) }

    var body: some View {
        talk
            .safeAreaInset(edge: .top, spacing: 0) {
                if let agent { AgentTop(agent: agent, page: page, alone: alone) { if panel { stage.details.toggle() } else { chat.details = true } } }
                else if alone { BackToWingman().frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, page.gutter).padding(.top, 6) } // not known here, or not yet
            }
            .safeAreaInset(edge: .bottom, spacing: 0) { dock }
            .sheet(isPresented: over) { AgentPanel(slug: slug, page: Page(width: 560, height: 700), sheet: true, close: { chat.details = false }).background { Palette.room.ignoresSafeArea() } }
            .sheet(item: $teaching) { m in TeachView(who: slug, name: agent?.name ?? "it", ask: chat.asked(before: m), answer: m.text, done: { teaching = nil }) }
            .sheet(item: $told) { ToldView(message: $0) { told = nil } }
            .onChange(of: typed) { _, now in stage.drafts[.agent(slug)] = now }
            .onChange(of: chat.unsent, initial: true) { _, lost in
                guard !lost.isEmpty else { return }
                typed = typed.isEmpty ? lost : lost + " " + typed
                typing = true; chat.unsent = ""
            }
            // In its browser now: the field folds, with your words in it, so the keyboard goes where you type next.
            .onChange(of: chat.mine) { _, on in if on { typing = false } }
            .task { await follow() }
            .onChange(of: feed.agents) { _, _ in Task { await chat.load() } }
            .onAppear { feed.reading = slug }
            .onDisappear { if feed.reading == slug { feed.reading = "" } }
    }
    private var talk: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if listening { SpokenWords(text: voice.transcript) } else { said }
                if !questions.isEmpty { QuestionInbox(questions: questions).id(QuestionInbox.Target.heading) }
            }
            .scrollTargetLayout()
            .padding(.horizontal, page.gutter).padding(.top, 20).padding(.bottom, 14).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.bottom).scrollPosition($place).scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        .modifier(RoomArrival(destination: .agent(slug)))
        .modifier(ChatPosition(position: $place, newest: chat.messages.last.map { String($0.id) }, questions: questions.map(\.id)))
    }
    @ViewBuilder private var said: some View {
        if alone, let agent, agent.browserURL != nil, !typing { screen(agent) }
        ForEach(chat.messages) { m in bubble(m); CardStack(cards: beside(m), helper: slug) }
        CardStack(cards: cards.of(helper: slug).filter { c in chat.messages.last.map { c.at > $0.at } ?? true }, helper: slug)
        if let agent, agent.working { working(agent) }
        SignInAsk(slug: slug)
        if !chat.deliveryNote.isEmpty { Text(chat.deliveryNote).font(.callout).foregroundStyle(Palette.holdText) }
        if !chat.problem.isEmpty { Text(chat.problem).font(.callout).foregroundStyle(Palette.bad) }
    }
    private func screen(_ a: AgentItem) -> some View {
        let width = min(page.width, Page.column) - 2 * page.gutter
        return AgentWindow(agent: a, width: width - 32).padding(16).frame(maxHeight: 420, alignment: .top).background { Land() }.clipShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
    /// What it showed on the way to this message stands under it.
    private func beside(_ m: AgentMessage) -> [ShownCard] {
        guard let i = chat.messages.firstIndex(where: { $0.id == m.id }) else { return [] }
        let from = i > 0 ? chat.messages[i - 1].at : Date.distantPast
        return cards.of(helper: slug).filter { $0.at > from && $0.at <= m.at }
    }
    private func working(_ a: AgentItem) -> some View {
        let now = brain.activity(a) ?? (a.run == nil ? "Queued on server" : "Working on server")
        let steps = live.last?.text == now ? Array(live.dropLast()) : live
        return VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(steps.suffix(3).enumerated()), id: \.offset) { _, s in StepRow(text: s.text, state: .done) }
            StepRow(text: now, state: .now)
        }
    }
    @ViewBuilder private func bubble(_ m: AgentMessage) -> some View {
        if m.waits { WaitingWords(message: m, last: m.id == chat.messages.last(where: \.waits)?.id, chat: chat) }
        else if m.mine { YouSaid(text: m.text, told: m.told.isEmpty ? nil : { told = m }) } else {
            VStack(alignment: .leading, spacing: 4) {
                Formatted(source: m.text)
                Text(WingmanTalk.moment(m.at)).font(.footnote).foregroundStyle(Palette.ink2)
            }
            .padding(.trailing, 12).contentShape(Rectangle())
            .contextMenu {
                Button("Teach", systemImage: "graduationcap") { teaching = m }
                Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = m.text }
            }
        }
    }
    private var dock: some View {
        let name = agent?.name ?? "", code = agent?.code == true
        let headerStopsRun = agent?.working == true && agent?.run != nil
        let needsStop = voice.speaking || (!headerStopsRun && (agent?.working == true || agent?.run != nil))
        return Dock(place: .agent(slug), prompt: code ? "Say what to change" : "Talk to \(name)", hint: code ? "Describe a change" : "Message \(name)", listening: listening, running: needsStop, typed: $typed, typing: $typing, level: voice.level, questionPending: !questions.isEmpty || agent?.waiting == true,
                    talk: { typing = false; stage.listen(for: slug) }, cancel: { stage.hearing = nil; voice.cancelCommand() }, stop: {
                        if voice.speaking { voice.stopSpeaking() }
                        else { Task { await chat.say("stop") } }
                    }, send: { send() }) {
                        ShareStatus()
                        if let a = agent, a.waiting, a.options.isEmpty, !a.questionID.isEmpty, !typed.isEmpty,
                           MiniRules.shared.agentIntent(typed) == "work" {
                            Button("Answer this question") { send(answering: a.questionID) }
                                .frame(minHeight: 44).accessibilityHint(Text(a.question))
                        }
                        if chat.pending > 0 { ProgressView("Sending…").font(.footnote) }
                        if privateAnswers && !Alone.on {
                            NoteLine(text: "This agent needs a connected model.", button: "Models") { stage.settings("ais") }
                        }
                        if !chat.screenReply.isEmpty {
                            HStack(alignment: .top) {
                                ScrollView {
                                    Text(chat.screenReply).font(.callout).textSelection(.enabled)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }.frame(maxHeight: 108)
                                Button("Close") { chat.closeGuide(); voice.stopSpeaking() }.buttonStyle(.plain)
                            }.padding(12).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card))
                        }
                    }
            .padding(.horizontal, page.gutter).padding(.vertical, 8).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            .background { Palette.page.ignoresSafeArea(edges: .bottom) }
    }
    private func send(answering questionID: String? = nil) {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        if let held = MiniRules.shared.withdrawn(text) { Brain.shared.notice = held; return }
        let words = typed
        if questionID == nil, Hand.shared.give(words, on: .agent(slug), accepted: {
            if typed == words { typed = "" }
            if stage.drafts[.agent(slug)] == words { stage.drafts[.agent(slug)] = "" }
        }) { Haptics.tick(); return }
        guard !text.isEmpty else { return }
        let id = UUID().uuidString
        let book = DraftBook.shared
        guard !LocalAnswer.on else { Brain.shared.notice = "Private chat is on. This draft is still here."; return }
        guard book.begin(id, place: .agent(slug), text: typed, mode: "Agent") else { return }
        typed = ""
        stage.drafts[.agent(slug)] = "" // here too: the page may be gone before the field says so
        Haptics.tick()
        Task {
            guard book === DraftBook.shared else { book.hold(id, rejected: true); return }
            await chat.say(text, reference: id, questionID: questionID)
        }
    }
    private func follow() async {
        while !Task.isCancelled {
            await chat.load()
            do { try await Task.sleep(for: .seconds(chat.agent?.working == true ? 5 : 20)) } catch { return }
        }
    }
}

/// Your words to an agent that is on something. It reads them after that, unless you say it can't wait.
struct WaitingWords: View {
    let message: AgentMessage
    /// The newest of them carries the line for all.
    let last: Bool
    let chat: AgentChat
    @State private var busy = false
    var body: some View {
        VStack(alignment: .trailing, spacing: 0) {
            YouSaid(text: message.text).opacity(0.6)
            // Side by side, and one above the other when that is too wide.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { line; keys }
                VStack(alignment: .trailing, spacing: 0) { line; HStack(spacing: 16) { keys } }
            }
            .font(.footnote)
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
    }
    @ViewBuilder private var line: some View { if last { Text("Reads this when it’s done with that").foregroundStyle(Palette.ink2) } }
    @ViewBuilder private var keys: some View {
        if last { key("Tell it now") { await chat.tellNow() } }
        key("Take back") { await chat.takeBack(message) }
    }
    private func key(_ text: String, _ act: @escaping () async -> Void) -> some View {
        Button { busy = true; Task { await act(); busy = false } } label: { Text(text).fontWeight(.semibold).foregroundStyle(Palette.signal).frame(minHeight: 44).contentShape(Rectangle()) }
            .buttonStyle(.plain).disabled(busy)
    }
}

/// How your words reached the agent, beside how you wrote them.
struct ToldView: View {
    let message: AgentMessage, done: () -> Void
    var body: some View {
        NavigationStack {
            Listing {
                Section("You wrote") { Text(message.text).textSelection(.enabled) }
                Section { Text(message.told).textSelection(.enabled) } header: { Text("It was told") } footer: { Footnote("Wingman puts your words more clearly before it passes them on. What you want stays the same.") }
            }
            .titled("What it was told")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", action: done) } }
        }
        .tint(Palette.signal).presentationDetents([.medium, .large])
    }
}

/// Who this is and what it is doing now. The same above every agent's talk. The rest is behind the dots.
struct AgentTop: View {
    let agent: AgentItem, page: Page
    var alone = false
    let more: () -> Void
    @EnvironmentObject private var brain: Brain
    @ObservedObject private var feed = HomeFeed.shared
    @State private var stopping = false
    private var line: String {
        if agent.working || agent.waiting { return Doing.of(agent, brain) }
        if agent.paused { return agent.until == nil ? "Paused. It does nothing until you wake it." : agent.pause }
        if feed.paused { return "Everything is paused" }
        if agent.failed { return "It stopped. Tell it to try again, or what to do differently." }
        guard let next = agent.next else { return "Ready for the next thing" }
        return "Works again " + AgentItem.spell(next)
    }
    var body: some View {
        HStack(spacing: 12) {
            if alone { BackKey() }
            Button(action: more) {
                HStack(spacing: 12) {
                    AgentFace(agent: agent, size: 34, behind: Palette.page)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(agent.name).headline3().lineLimit(1).accessibilityAddTraits(.isHeader)
                        Text(line).font(.subheadline).foregroundStyle(agent.waiting ? Palette.holdText : Palette.ink2).lineLimit(1).contentTransition(.opacity)
                    }
                }.frame(minHeight: 44).contentShape(Rectangle())
            }.buttonStyle(.plain).hoverEffect(.highlight).accessibilityHint("Details, routines and AI")
            Spacer(minLength: 8)
            LiveCallButton(target: agent).labelStyle(.iconOnly)
            if agent.working, agent.run != nil { Button(action: stop) { QuietLabel(text: "Stop") }.buttonStyle(Pressed()).disabled(stopping).keyboardShortcut(.escape, modifiers: []).accessibilityLabel("Stop \(agent.name)") }
            Menu {
                Button("Check progress") { Task { await AgentChat.open(agent.slug).inspect() } }
                    .disabled(LocalAnswer.on)
                Button("Details", action: more)
            } label: { RoundKey(icon: "ellipsis", size: 44) }.accessibilityLabel("More about \(agent.name)")
        }
        .modifier(TalkTop(page: page, alone: alone))
    }
    /// Only what it does right now ends. It stays, and keeps its schedule.
    private func stop() {
        guard let run = agent.run, !Fixture.on else { return }
        stopping = true; Haptics.tick()
        Task {
            do { _ = try await SharedConfig.post("/v1/queue/\(run)/cancel") }
            catch { Brain.shared.notice = "Couldn’t confirm the stop. " + error.localizedDescription }
            await HomeFeed.shared.load()
            await AgentChat.open(agent.slug).load()
            stopping = false
        }
    }
}

/// The line above a talk with an agent or a group.
struct TalkTop: ViewModifier {
    let page: Page, alone: Bool
    func body(content: Content) -> some View {
        content.padding(.horizontal, page.gutter).padding(.top, alone ? 6 : 16).padding(.bottom, 12).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            .background { Palette.page.ignoresSafeArea(edges: .top) }
            .overlay(alignment: .bottom) { Palette.line.frame(height: 1) }
    }
}

struct BackKey: View {
    var body: some View {
        Button { Stage.shared.go(.wingman) } label: { Image(systemName: "chevron.left").font(.body.weight(.medium)).frame(width: 32, height: 44).contentShape(Rectangle()) }.buttonStyle(.plain).accessibilityLabel("Back to Wingman")
    }
}

// MARK: - A new agent

/// One sentence is all it takes. The server gives it a name, a job and a time from it, and it starts in the same moment.
@MainActor
final class NewAgent: ObservableObject {
    static let shared = NewAgent()
    /// Marks words that were said on this page, so they reach it and not the talk with Wingman.
    static let mark = "Make an agent for this: "
    @Published var making = ""
    @Published var problem = ""
    /// The same words sent again are the same agent: it may exist although no answer came back.
    private var sent = (text: "", ref: "")
    private weak var owner: DraftBook?
    @discardableResult func make(_ said: String) -> Bool {
        let text = said.trimmingCharacters(in: .whitespacesAndNewlines)
        let book = DraftBook.shared
        if owner !== book {
            owner = book; sent = ("", ""); making = ""; problem = ""
        }
        guard !text.isEmpty, making.isEmpty else { return false }
        problem = ""
        if let held = MiniRules.shared.withdrawn(text) { back(said, held); return false }
        guard !LocalAnswer.on else {
            back(said, "Choose a connected model to create an agent. Your draft is here.")
            return false
        }
        guard !OwnAis.shared.selectionChanged, !AssistantState.shared.selected || AssistantState.shared.active else {
            back(said, "Reconnect your model before creating an agent. Nothing was sent.")
            return false
        }
        guard !Fixture.on else { return false }
        if sent.text != text { sent = (text, UUID().uuidString) }
        let ref = sent.ref
        making = text
        let hold = BackgroundHold("Make an agent")
        Task { @MainActor in
            defer { hold.end(); if owner === book && sent.ref == ref { making = "" } }
            @MainActor func current() -> Bool {
                owner === book && book === DraftBook.shared && sent.ref == ref && !Task.isCancelled
            }
            guard current() else { return }
            guard !LocalAnswer.on, !OwnAis.shared.selectionChanged else {
                back(said, "Your model changed. Check Models before sending.")
                return
            }
            do {
                let row = try await SharedConfig.postFromChat("/v1/agents/make", ["text": text, "ref": ref], timeout: 40)
                guard current() else { return }
                guard let agent = AgentItem(row), !agent.slug.isEmpty else { throw SharedConfig.APIError.invalid }
                sent = ("", ""); making = ""
                if !HomeFeed.shared.has(agent.slug) { HomeFeed.shared.agents.insert(agent, at: 0) }
                Haptics.tick()
                if Stage.shared.at == .new { Stage.shared.go(.agent(agent.slug)) }
                await HomeFeed.shared.load()
            } catch {
                guard current() else { return }
                let note = DraftBook.rejected(error) ? error.localizedDescription :
                    "No confirmation. Check your agents before trying again."
                back(said, note)
            }
        }
        return true
    }
    /// Your words stay, and you are told why where you are.
    private func back(_ text: String, _ why: String) {
        Stage.shared.drafts[.new] = text
        if Stage.shared.at == .new { problem = why } else { Brain.shared.notice = why }
    }
}

struct BackToWingman: View {
    var body: some View {
        Button { Stage.shared.go(.wingman) } label: { Label("Wingman", systemImage: "chevron.left").font(.body.weight(.medium)).frame(minHeight: 44).contentShape(Rectangle()) }.buttonStyle(.plain)
    }
}

struct NewTalk: View {
    let page: Page
    var alone = false
    @EnvironmentObject var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var new = NewAgent.shared
    @State private var typed = Stage.shared.drafts[.new] ?? ""
    @State private var typing = !(Stage.shared.drafts[.new] ?? "").isEmpty
    private var listening: Bool { voice.mode == .command && stage.before == NewAgent.mark }
    static let ideas = ["Compare three laptops under $900 and link the sources", "Draft a weekend itinerary for Chicago"]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if alone { BackToWingman() }
                if listening { SpokenWords(text: voice.transcript) }
                else if !new.making.isEmpty { making }
                else { ask }
            }
            .padding(.horizontal, page.gutter).padding(.top, 34).padding(.bottom, 24).frame(maxWidth: Page.column, alignment: .leading).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(alone || page.short ? .top : .center).scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { dock }
        .onChange(of: typed) { _, now in stage.drafts[.new] = now }
        .onChange(of: new.problem) { _, now in if !now.isEmpty { typed = stage.drafts[.new] ?? typed; typing = !typed.isEmpty } }
    }
    private var ask: some View {
        VStack(alignment: .leading, spacing: 20) {
            VStack(alignment: .leading, spacing: 8) {
                Text("What should your agent do?").headline1().fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                if LocalAnswer.on || OwnAis.shared.selectionChanged || (AssistantState.shared.selected && !AssistantState.shared.active) {
                    Button("Choose a connected model") { Stage.shared.settings("ais") }.frame(minHeight: 44)
                } else {
                    Text("Server tasks can continue after you close Wingman. Device steps wait for you.").font(.subheadline).foregroundStyle(Palette.ink2)
                }
            }
            if !new.problem.isEmpty { Text(new.problem).font(.callout.weight(.medium)).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
            if typed.isEmpty {
                DisclosureGroup("Examples") {
                    ForEach(Self.ideas, id: \.self) { idea in
                        Button { typed = idea; typing = true } label: {
                            HStack(spacing: 12) {
                                Text(idea).font(.body.weight(.medium)).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                                Spacer(minLength: 0)
                            }
                            .padding(.vertical, 14).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain).accessibilityHint("Puts it in the field, to change or send")
                        if idea != Self.ideas.last { Rectangle().fill(Palette.line).frame(height: 1) }
                    }
                }
            }
        }
    }
    private var making: some View {
        VStack(alignment: .leading, spacing: 16) {
            BirdView(bird: Bird(.pip, .cobalt), size: 84, state: .working, behind: Palette.page)
            Text("Creating agent…").headline1().accessibilityAddTraits(.isHeader)
            Text(new.making).font(.title3).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
        }
    }
    private var dock: some View {
        Dock(prompt: "Say what it should do", listening: listening, running: false, typed: $typed, typing: $typing, level: voice.level,
             talk: { typing = false; stage.listen(for: nil, before: NewAgent.mark) }, cancel: { voice.cancelCommand() }, stop: {}, send: send) { EmptyView() }
            .disabled(!new.making.isEmpty).opacity(new.making.isEmpty ? 1 : 0.4)
            .padding(.horizontal, page.gutter).padding(.top, 8).padding(.bottom, 12).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            .background { Palette.page.ignoresSafeArea(edges: .bottom) }
    }
    private func send() {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        if let held = MiniRules.shared.withdrawn(text) { Brain.shared.notice = held; return }
        guard !text.isEmpty, new.make(typed) else { return }
        typed = ""; typing = false; stage.drafts[.new] = ""
    }
}

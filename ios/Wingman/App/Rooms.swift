// The rooms: the screen Wingman is working on, what you opened, an agent with its browser, and the page where a new agent begins.
import SwiftUI

// MARK: - Beside the talk with Wingman

/// Your screen while Wingman uses it, else what you opened.
struct DayRoom: View {
    let page: Page, shape: RoomColumn.Side
    @EnvironmentObject var brain: Brain
    @ObservedObject private var stage = Stage.shared
    private var acting: Brain.Request? { stage.spot == nil ? nil : brain.requests.first(where: \.running) }

    var body: some View {
        ZStack {
            if stage.corner != .day { CornerRoom(corner: stage.corner, page: page).transition(.opacity).modifier(RoomBack(shape: shape, look: nil)) }
            if let acting, let spot = stage.spot { ActingRoom(request: acting, aim: spot, resting: brain.aim == nil, page: page).modifier(RoomBack(shape: shape, look: (.wings, .wing))).transition(.opacity) }
        }
        .animation(Spring.room, value: acting?.id)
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
                    Text("On your \(device) now").font(.subheadline.weight(.semibold)).foregroundStyle(Kin.wing.roomText2)
                    Text(OwnerStep.shown(request.progress) ?? "Working").headline2().lineLimit(2).contentTransition(.opacity)
                }
                Spacer(minLength: 12)
                Button { Haptics.tick(); brain.stop() } label: {
                    Text("Stop").font(.title3.weight(.semibold)).foregroundStyle(Kin.wing.roomButtonText).padding(.horizontal, 26).frame(minHeight: 56).background(Kin.wing.roomButton, in: Capsule()).contentShape(Capsule())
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
                Text(lock.goal.isEmpty ? "Locked in" : lock.goal).font(.body.weight(.semibold)).lineLimit(1)
                Spacer(minLength: 0)
                HStack(spacing: 4) { LockClock(lock: lock); Text("left") }.font(.subheadline).foregroundStyle(Palette.ink2)
            }
            .padding(.horizontal, 16).frame(minHeight: 52).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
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
            Image(systemName: item.kind == "timer" ? "timer" : item.kind == "alarm" ? "alarm" : "bell").font(.body.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(item.text.isEmpty ? item.kind.capitalized : item.text).font(.body.weight(.semibold)).lineLimit(2)
                Group { if item.kind == "timer", item.at > Date() { Text(item.at, style: .timer).monospacedDigit() } else { Text(item.at.formatted(date: Calendar.current.isDateInToday(item.at) ? .omitted : .abbreviated, time: .shortened)) } }.font(.subheadline).foregroundStyle(Palette.ink2)
            }
            Spacer(minLength: 0)
            Button { Task { try? await SharedConfig.delete("/v1/reminders/\(item.id)"); await feed.load() } } label: { Image(systemName: "xmark").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                .buttonStyle(.plain).accessibilityLabel("Cancel \(item.text)")
        }
        .padding(.leading, 16).padding(.trailing, 4).frame(minHeight: 56).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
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
        CornerPage(title: now.formatted(.dateTime.weekday(.wide)), page: page) { EmptyView() } content: {
            VStack(alignment: .leading, spacing: 10) {
                if !feed.sky.isEmpty { Text(feed.sky).font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true).padding(.bottom, 8) }
                ForEach(things) { i in DayRow(item: i, open: false) }
                ForEach(rings) { RemindRow(item: $0) }
                if !today.on { ask } else if today.blocked { blocked } else if things.isEmpty, rings.isEmpty { Text("Nothing today. Say “remind me to…” and it stands here.").font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
                if today.on { Button("Don’t show my calendar here") { withAnimation(Spring.answer) { today.leave() } }.font(.callout.weight(.semibold)).foregroundStyle(Palette.ink2).buttonStyle(.plain).frame(minHeight: 44).padding(.top, 10) }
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
            if item.event { Text(item.when(now)).font(.title3.weight(.semibold).monospacedDigit()).lineLimit(1).fixedSize().frame(minWidth: 26, minHeight: 30, alignment: .leading) }
            else {
                Button { Haptics.tick(); withAnimation(Spring.answer) { today.finish(item) } } label: {
                    Circle().strokeBorder(Palette.ink2, lineWidth: 2.5).frame(width: 26, height: 26).frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).padding(.leading, -9).padding(.trailing, -9).padding(.top, -7).accessibilityLabel("Done: \(item.title)")
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title).font(.title3.weight(.semibold)).fixedSize(horizontal: false, vertical: true).frame(minHeight: 30, alignment: .leading)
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
            Button("Lock in on this", systemImage: "timer") { LockWork.send("start", minutes: 50, goal: item.title); Stage.shared.go(.lock) }
            if !item.event, !handed { Button("Hand it over", systemImage: "arrow.right.circle") { today.hand(item) } }
        }
    }
}

struct WorkRow: View {
    let item: WorkItem
    @EnvironmentObject var brain: Brain
    @ObservedObject private var feed = HomeFeed.shared
    private var step: String { brain.jobSteps[item.id]?.last.flatMap { OwnerStep.shown($0.text) }.map { Speech.plain($0).replacing("\n", with: " ") } ?? item.step }
    var body: some View {
        HStack(spacing: 16) {
            Spinner(size: 22).frame(width: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(item.title).font(.body.weight(.semibold)).lineLimit(2)
                Text(step).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(1)
            }
            Spacer(minLength: 0)
            Button { feed.stop(item) } label: { QuietLabel(text: "Stop") }.buttonStyle(Pressed()).disabled(feed.busy.contains(item.id)).accessibilityLabel("Stop \(item.title)")
        }
        .padding(.leading, 16).padding(.trailing, 8).padding(.vertical, 6).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
}

// MARK: - An agent

/// Its browser, live, or the page on which you change it. Without either there is no room, and the talk says it all.
struct HelperRoom: View {
    let slug: String, page: Page
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var pages = Pages.shared
    @ObservedObject private var chat: AgentChat
    init(slug: String, page: Page) { self.slug = slug; self.page = page; chat = AgentChat.open(slug) }
    private var agent: AgentItem? { feed.agents.first { $0.slug == slug } ?? chat.agent }

    var body: some View {
        if let agent {
            let kin = Faces.of(agent).kin
            Group {
                switch chat.panel {
                case .none: if agent.onPad, pages.open["agent-" + slug] != nil { PageRoom(agent: agent, kin: kin, page: page) } else if agent.browserURL != nil { BrowserRoom(agent: agent, kin: kin, page: page) } else { Color.clear }
                case .edit: AgentEditor(chat: chat)
                case .learned: NavigationStack { LessonsView(who: slug, name: agent.name).toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { chat.panel = .none } } } }
                case .teach(let m): TeachView(who: slug, name: agent.name, ask: chat.asked(before: m), answer: m.text, done: { chat.panel = .none })
                }
            }
            // The coloured words belong to the coloured room. What opens in it has white cards of its own.
            .foregroundStyle(chat.panel == .none ? kin.roomText : Palette.ink)
            .animation(Spring.snappy, value: chat.panel)
        } else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
    }
}

/// Its browser, live and large. Take over, and you tap, scroll and type in it yourself.
struct BrowserRoom: View {
    let agent: AgentItem, kin: Kin, page: Page
    @StateObject private var feed: BrowserFeed
    @ObservedObject private var chat: AgentChat
    @State private var typed = ""
    init(agent: AgentItem, kin: Kin, page: Page) { self.agent = agent; self.kin = kin; self.page = page; chat = AgentChat.open(agent.slug); _feed = StateObject(wrappedValue: BrowserFeed(agent.slug)) }
    private var mine: Bool { chat.mine }
    private var low: Bool { page.height < 460 }
    private var wide: CGFloat { max(1, page.width - 48) }
    private var host: String { agent.browserURL.flatMap { URL(string: $0)?.host() } ?? "" }
    private var state: String { mine ? "You’re in control" : agent.waiting ? "Stopped here, waiting for your yes" : agent.browserTitle.isEmpty ? host : agent.browserTitle }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 1) {
                    Text("\(agent.name)’s browser").headline3().lineLimit(1).accessibilityAddTraits(.isHeader)
                    Text(state).font(.subheadline).foregroundStyle(kin.roomText2).lineLimit(1)
                }
                Spacer(minLength: 8)
                if !agent.onPad { Button { Haptics.tick(); withAnimation(Spring.snappy) { chat.mine.toggle() }; if !mine { typed = "" } } label: {
                    Text(mine ? "Give it back" : "Take over").font(.body.weight(.semibold)).lineLimit(1).foregroundStyle(kin.roomButtonText).padding(.horizontal, 20).frame(minHeight: 48).background(kin.roomButton, in: Capsule()).contentShape(Capsule())
                }
                .buttonStyle(Pressed()) } // a page on the iPad is used there
            }
            if mine { keys } // above the page, where the keyboard never covers them
            window.layoutPriority(1)
            if !feed.problem.isEmpty { Text(feed.problem).font(.callout) }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 24).padding(.top, low ? 14 : Faces.of(agent).art == .awning ? 66 : 30).padding(.bottom, 20)
        .task { await feed.follow(every: agent.browserClosed ? 6 : 1.6) }
        .onDisappear { chat.mine = false }
    }
    private var window: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: "lock.fill").font(.caption2).foregroundStyle(Color(hex: 0x545C84)).accessibilityHidden(true)
                Text(host).font(.footnote.weight(.medium)).foregroundStyle(Color(hex: 0x0F1538)).lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 34).background(Color(hex: 0xEEF1F8))
            if let picture = feed.picture, !mine {
                // Watching: as wide as the room and from the top. What does not fit is cut off below, never shrunk.
                let tall = wide * picture.size.height / max(1, picture.size.width)
                Color.clear.frame(maxWidth: .infinity, idealHeight: tall, maxHeight: tall)
                    .overlay(alignment: .top) { Image(uiImage: picture).resizable().scaledToFill() }.clipped().accessibilityElement().accessibilityLabel("The page it is on")
            } else if let picture = feed.picture {
                Image(uiImage: picture).resizable().scaledToFit()
                    .overlay { GeometryReader { geo in Color.clear.contentShape(Rectangle()).onTapGesture { at in if mine { tap(at, geo.size) } } } }
                    .accessibilityLabel("The page it is on").frame(maxWidth: .infinity).background(Color(hex: 0xEEF1F8))
            } else {
                VStack(spacing: 12) { Spinner(color: Color(hex: 0x545C84), size: 26); if agent.browserClosed { Text("Opening its page").font(.callout).foregroundStyle(Color(hex: 0x545C84)) } }
                    .frame(maxWidth: .infinity, idealHeight: wide / 1.4, maxHeight: wide / 1.4).background(Color.white)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        .overlay { if mine { RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(kin.roomButton, lineWidth: 3) } }
        .shadow(color: .black.opacity(0.14), radius: 18, y: 8)
    }
    private func tap(_ at: CGPoint, _ size: CGSize) {
        guard let place = BrowserFeed.place(at, in: size) else { return }
        Haptics.tick(); feed.send(["tap": place])
    }
    private var keys: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                SecureField("Tap a field in the page, then type here", text: $typed).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.send).onSubmit(type)
                    .foregroundStyle(kin.roomText).padding(.horizontal, 18).frame(minHeight: 48).background(kin.roomText.opacity(0.12), in: Capsule())
                key("delete.left", "Delete") { feed.send(["key": "Backspace"]) }
                key("return", "Return") { if typed.isEmpty { feed.send(["key": "Enter"]) } else { type() } }
                key("chevron.up", "Scroll up") { feed.send(["scroll": -0.8]) }
                key("chevron.down", "Scroll down") { feed.send(["scroll": 0.8]) }
            }
            Text("What you type goes straight to the page. \(agent.name) and Wingman’s log never see it.").font(.footnote).foregroundStyle(kin.roomText2)
        }
    }
    private func type() { let t = typed; typed = ""; guard !t.isEmpty else { return }; feed.send(["text": t]) }
    private func key(_ icon: String, _ label: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: icon).font(.body.weight(.semibold)).frame(width: 48, height: 48).background(kin.roomText.opacity(0.12), in: Circle()).contentShape(Circle()) }.buttonStyle(Pressed()).accessibilityLabel(label)
    }
}

/// Pause, change, what it learned, which AI, remove.
struct AgentMenu: View {
    let slug: String
    var kin: Kin?
    @ObservedObject private var chat: AgentChat
    @ObservedObject private var ais = OwnAis.shared
    @State private var removing = false
    init(slug: String, kin: Kin? = nil) { self.slug = slug; self.kin = kin; chat = AgentChat.open(slug) }
    private var able: [OwnAi] { ais.list.filter(\.agents) }
    private func runOn(_ id: Int?) { Task { _ = await chat.change(["ai": id.map { $0 as Any } ?? NSNull()]) } }

    var body: some View {
        let paused = chat.agent?.paused == true, own = chat.agent?.own == true, name = chat.agent?.name ?? "it"
        Menu {
            Button(paused ? "Wake it up" : "Pause", systemImage: paused ? "play" : "pause") { Task { _ = await chat.change(["paused": !paused]) } }
            if !own { Button("Change its name or job", systemImage: "pencil") { chat.panel = .edit } }
            Button("What it learned", systemImage: "graduationcap") { chat.panel = .learned }
            if chat.agent?.free == true { Button("Ask me before it sends", systemImage: "hand.raised") { Task { _ = await chat.change(["may": [String]()]) } } }
            if let code = chat.agent?.page { Link(destination: code) { Label("Its code on GitHub", systemImage: "chevron.left.forwardslash.chevron.right") } }
            if !own, !able.isEmpty {
                Menu("Thinks with", systemImage: "cpu") {
                    let now = chat.agent?.ai ?? ""
                    Toggle("Wingman’s own", isOn: Binding(get: { now.isEmpty }, set: { _ in runOn(nil) }))
                    ForEach(able) { ai in Toggle(ai.name, isOn: Binding(get: { now == ai.name }, set: { _ in runOn(ai.id) })) }
                }
            }
            Divider()
            Button("Remove", systemImage: "trash", role: .destructive) { removing = true }
        } label: {
            Image(systemName: "ellipsis").font(.body.weight(.semibold)).foregroundStyle(kin?.roomText ?? Palette.ink).frame(width: 48, height: 48).background((kin?.roomText ?? Palette.ink).opacity(0.12), in: Circle()).contentShape(Circle())
        }
        .accessibilityLabel("More about \(name)").disabled(chat.agent == nil)
        .confirmationDialog("Remove \(name)?", isPresented: $removing, titleVisibility: .visible) {
            Button("Remove", role: .destructive) { Task { await chat.remove() } }
        } message: { Text(chat.agent?.code == true ? "It stops working. What it already saved on GitHub stays there." : "It stops working and leaves your list.") }
        .task { if ais.presets.isEmpty { await ais.load() } }
    }
}

// MARK: - The talk with an agent

struct AgentTalk: View {
    let slug: String, page: Page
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
    /// The page may be drawn anew at any time, so what you had not sent comes from the stage.
    init(slug: String, page: Page, alone: Bool = false) {
        self.slug = slug; self.page = page; self.alone = alone
        let there = AgentChat.open(slug), kept = Stage.shared.drafts[.agent(slug)] ?? ""
        chat = there
        _typed = State(wrappedValue: kept); _typing = State(wrappedValue: !kept.isEmpty && !there.inUse)
    }

    private var agent: AgentItem? { feed.agents.first { $0.slug == slug } ?? chat.agent }
    private var kin: Kin { agent.map { Faces.of($0).kin } ?? .wing }
    private var questions: [Question] {
        let open = brain.confirms.filter { $0.lasting && $0.agent == slug }.map { Question.confirm($0, brain, feed) }
        guard open.isEmpty, let agent, agent.waiting, !agent.options.isEmpty else { return open }
        return [Question.pick("asks" + slug, agent, agent.question, agent.options)]
    }
    private var listening: Bool { voice.mode == .command && stage.hearing == slug }
    private var live: [StepLine] {
        guard let run = agent?.run else { return [] }
        return OwnerStep.shown((brain.jobSteps[run] ?? []).map { StepLine(text: Speech.plain($0.text), at: $0.at) })
    }
    private var panel: Bool { alone && chat.panel != .none }

    var body: some View {
        if panel { HelperRoom(slug: slug, page: page).background(Palette.page) } else { talk }
    }
    private var talk: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if listening { SpokenWords(text: voice.transcript) } else {
                    if alone, let agent, agent.browserURL != nil, !typing {
                        BrowserRoom(agent: agent, kin: kin, page: Page(width: min(page.width, Page.column) - 2 * page.gutter, height: 420)).foregroundStyle(kin.roomText).background(kin.room, in: RoundedRectangle(cornerRadius: Radius.block, style: .continuous))
                    }
                    ForEach(chat.messages) { m in bubble(m); CardStack(cards: beside(m), helper: slug) }
                    CardStack(cards: cards.of(helper: slug).filter { c in chat.messages.last.map { c.at > $0.at } ?? true }, helper: slug)
                    if let agent, agent.working { working(agent) }
                    SignInAsk(slug: slug)
                    if !chat.problem.isEmpty { Text(chat.problem).font(.callout).foregroundStyle(Palette.bad) }
                    ForEach(Array(questions.enumerated()), id: \.element.id) { i, q in QuestionBlock(q: q, large: i == 0, limit: page.decision) }
                }
            }
            .padding(.horizontal, page.gutter).padding(.top, 20).padding(.bottom, 14).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.bottom).scrollPosition($place).scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        // Your own words and its questions come into sight. What it writes by itself never pulls you away from what you read.
        .onChange(of: chat.messages.last?.id) { _, _ in if chat.messages.last?.mine == true { withAnimation(Spring.room) { place.scrollTo(edge: .bottom) } } }
        .onChange(of: questions.first?.id) { _, now in if now != nil { withAnimation(Spring.room) { place.scrollTo(edge: .bottom) } } }
        .safeAreaInset(edge: .top, spacing: 0) {
            if let agent { AgentTop(agent: agent, kin: kin, page: page, alone: alone) }
            else if alone { BackToWingman().frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, page.gutter).padding(.top, 6) } // not known here, or not yet
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { dock }
        .onChange(of: typed) { _, now in stage.drafts[.agent(slug)] = now }
        .onChange(of: chat.unsent, initial: true) { _, lost in
            guard !lost.isEmpty else { return }
            typed = typed.isEmpty ? lost : lost + " " + typed
            typing = true; chat.unsent = ""
        }
        // In its room now: the field folds, with your words in it, so the keyboard goes where you type next.
        .onChange(of: chat.inUse) { _, on in if on { typing = false } }
        .task { await follow() }
        .onChange(of: feed.agents) { _, _ in Task { await chat.load() } }
        .onAppear { feed.reading = slug }
        .onDisappear { if feed.reading == slug { feed.reading = "" } }
    }
    /// What it showed on the way to this message stands under it.
    private func beside(_ m: AgentMessage) -> [ShownCard] {
        guard let i = chat.messages.firstIndex(where: { $0.id == m.id }) else { return [] }
        let from = i > 0 ? chat.messages[i - 1].at : Date.distantPast
        return cards.of(helper: slug).filter { $0.at > from && $0.at <= m.at }
    }
    private func working(_ a: AgentItem) -> some View {
        let now = OwnerStep.shown(a.step) ?? "Working", steps = live.last?.text == now ? Array(live.dropLast()) : live
        return VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(steps.suffix(3).enumerated()), id: \.offset) { _, s in StepRow(text: s.text, state: .done) }
            StepRow(text: now, state: .now)
        }
    }
    @ViewBuilder private func bubble(_ m: AgentMessage) -> some View {
        if m.mine { YouSaid(text: m.text) } else {
            VStack(alignment: .leading, spacing: 4) {
                Formatted(source: m.text)
                Text(WingmanTalk.moment(m.at)).font(.footnote).foregroundStyle(Palette.ink2)
            }
            .padding(.trailing, 12).contentShape(Rectangle())
            .contextMenu {
                Button("Teach", systemImage: "graduationcap") { chat.panel = .teach(m) }
                Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = m.text }
            }
        }
    }
    private var dock: some View {
        let name = agent?.name ?? ""
        return Dock(to: name, kin: kin, place: .agent(slug), prompt: agent?.code == true ? "Say what to change" : "Talk to \(name)", listening: listening, running: false, typed: $typed, typing: $typing, level: voice.level,
                    talk: { typing = false; stage.listen(for: slug) }, cancel: { stage.hearing = nil; voice.cancelCommand() }, stop: {}, send: send) { EmptyView() }
            .padding(.horizontal, page.gutter).padding(.top, 8).padding(.bottom, 12).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            .background { Palette.page.ignoresSafeArea(edges: .bottom) }
    }
    private func send() {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !chat.sending else { return }
        if Hand.shared.give(text, on: .agent(slug)) { typed = ""; typing = false; stage.drafts[.agent(slug)] = ""; Haptics.tick(); return }
        guard !text.isEmpty else { return }
        typed = ""; typing = false
        stage.drafts[.agent(slug)] = "" // here too: the page may be gone before the field says so
        Haptics.tick()
        Task { await chat.say(text) } // what does not arrive comes back into the field
    }
    private func follow() async {
        while !Task.isCancelled {
            await chat.load()
            do { try await Task.sleep(for: .seconds(chat.agent?.working == true ? 5 : 20)) } catch { return }
        }
    }
}

/// Who this is, what it is doing now, what it is for and when it works again. The same above every agent's talk.
struct AgentTop: View {
    let agent: AgentItem, kin: Kin, page: Page
    var alone = false
    @EnvironmentObject private var brain: Brain
    @ObservedObject private var feed = HomeFeed.shared
    @State private var whole = false
    @State private var stopping = false
    private var again: String {
        if agent.paused { return agent.until == nil ? "Paused. It does nothing until you wake it." : agent.pause }
        if feed.paused { return "Everything is paused" }
        if agent.failed { return "It stopped. Tell it to try again, or what to do differently." }
        guard let next = agent.next else { return "" }
        let time = next.formatted(date: .omitted, time: .shortened)
        return "Works again " + (Calendar.current.isDateInToday(next) ? "today at " : Calendar.current.isDateInTomorrow(next) ? "tomorrow at " : next.formatted(.dateTime.weekday(.wide)) + " at ") + time
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                if alone { Button { Stage.shared.go(.wingman) } label: { Image(systemName: "chevron.left").font(.body.weight(.semibold)).frame(width: 32, height: 44).contentShape(Rectangle()) }.buttonStyle(.plain).accessibilityLabel("Back to Wingman") }
                AgentFace(agent: agent, size: 44, behind: Palette.page)
                VStack(alignment: .leading, spacing: 1) {
                    Text(agent.name).headline3().lineLimit(1).accessibilityAddTraits(.isHeader)
                    Text(agent.working || agent.waiting ? Doing.of(agent, brain) : again.isEmpty ? "Ready for the next thing" : again).font(.subheadline).foregroundStyle(agent.waiting ? Palette.signal : Palette.ink2).lineLimit(1).contentTransition(.opacity)
                }
                Spacer(minLength: 8)
                if agent.working { Button { stop() } label: { QuietLabel(text: "Stop", filled: true) }.buttonStyle(Pressed()).disabled(stopping).accessibilityLabel("Stop \(agent.name)") }
                AgentMenu(slug: agent.slug)
            }
            if !page.short {
                Text(agent.job).font(.callout).foregroundStyle(Palette.ink2).lineLimit(whole ? 12 : 2).fixedSize(horizontal: false, vertical: true).contentShape(Rectangle())
                    .onTapGesture { withAnimation(Spring.snappy) { whole.toggle() } }.accessibilityHint(whole ? "Shows less" : "Shows its whole job")
            }
        }
        .padding(.horizontal, page.gutter).padding(.top, alone ? 6 : 18).padding(.bottom, 12).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
        .background { Palette.page.ignoresSafeArea(edges: .top) }
        .overlay(alignment: .bottom) { Rectangle().fill(Palette.line).frame(height: 1) }
    }
    /// Only what it does right now ends. It stays, and keeps its schedule.
    private func stop() {
        guard let run = agent.run, !Fixture.on else { return }
        stopping = true; Haptics.tick()
        Task { _ = try? await SharedConfig.post("/v1/queue/\(run)/cancel"); await HomeFeed.shared.load(); await AgentChat.open(agent.slug).load(); stopping = false }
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
    func make(_ said: String) {
        let text = said.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, making.isEmpty else { return }
        problem = ""
        guard !LocalAnswer.on else {
            back(text, "Private is on, so I didn’t send that. Agents work on your server. To make one, turn private off in Settings, Your AIs.")
            return
        }
        if sent.text != text { sent = (text, UUID().uuidString) }
        let ref = sent.ref
        withAnimation(Spring.room) { making = text }
        guard !Fixture.on else { return }
        let hold = BackgroundHold("Make an agent") // you may look at something else while it is made
        Task {
            defer { hold.end() }
            do {
                let row = try await SharedConfig.post("/v1/agents/make", ["text": text, "ref": ref], timeout: 40)
                sent = ("", "")
                if let new = AgentItem(row), !HomeFeed.shared.has(new.slug) { HomeFeed.shared.agents.insert(new, at: 0) }
                making = ""; Haptics.tick()
                if let slug = row["slug"] as? String { if Stage.shared.at == .new { Stage.shared.go(.agent(slug)) } }
                await HomeFeed.shared.load()
            } catch {
                await HomeFeed.shared.load()
                withAnimation(Spring.room) { making = "" }
                back(text, "No answer came back. Send it again: if it is already at work, you won’t get a second one. " + error.localizedDescription)
            }
        }
    }
    /// Your words stay, and you are told why where you are.
    private func back(_ text: String, _ why: String) {
        Stage.shared.drafts[.new] = text
        if Stage.shared.at == .new { problem = why } else { Brain.shared.notice = why }
    }
}

struct BackToWingman: View {
    var body: some View {
        Button { Stage.shared.go(.wingman) } label: { Label("Wingman", systemImage: "chevron.left").font(.body.weight(.semibold)).frame(minHeight: 44).contentShape(Rectangle()) }.buttonStyle(.plain)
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
    static let ideas = ["Answer the messages buyers send me on eBay", "Every morning at 8, tell me what’s new in trading cards", "Find apartments in my city under $2,000 and tell me when a new one shows up", "Build me a page for my shop", "Plan my next trip, day by day"]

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
                Text("One sentence is enough. It gets its own computer and browser, starts right away, and keeps going when your \(UIDevice.current.model) is off.").font(.title3).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            if !new.problem.isEmpty { Text(new.problem).font(.callout.weight(.medium)).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
            if typed.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Self.ideas.prefix(page.short ? 2 : 5), id: \.self) { idea in
                        Button { typed = idea; typing = true } label: {
                            HStack(spacing: 12) {
                                Text(idea).font(.body.weight(.medium)).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                                Spacer(minLength: 0)
                                Image(systemName: "arrow.down.left").font(.footnote.weight(.bold)).foregroundStyle(Palette.ink2)
                            }
                            .padding(.vertical, 14).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain).accessibilityHint("Puts it in the field, to change or send")
                        if idea != Self.ideas.prefix(page.short ? 2 : 5).last { Rectangle().fill(Palette.line).frame(height: 1) }
                    }
                }
            }
        }
    }
    private var making: some View {
        VStack(alignment: .leading, spacing: 16) {
            Mark(art: .eye, kin: .wing, size: 84, state: .working, behind: Palette.page)
            Text("Getting it ready").headline1().accessibilityAddTraits(.isHeader)
            Text(new.making).font(.title3).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
        }
    }
    private var dock: some View {
        Dock(to: "", kin: .wing, prompt: "Say what it should do", listening: listening, running: false, typed: $typed, typing: $typing, level: voice.level,
             talk: { typing = false; stage.listen(for: nil, before: NewAgent.mark) }, cancel: { voice.cancelCommand() }, stop: {}, send: send) { EmptyView() }
            .disabled(!new.making.isEmpty).opacity(new.making.isEmpty ? 1 : 0.4)
            .padding(.horizontal, page.gutter).padding(.top, 8).padding(.bottom, 12).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            .background { Palette.page.ignoresSafeArea(edges: .bottom) }
    }
    private func send() {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        typed = ""; typing = false; stage.drafts[.new] = ""
        new.make(text)
    }
}

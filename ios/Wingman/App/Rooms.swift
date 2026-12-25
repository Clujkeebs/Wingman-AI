// The rooms: your day, the screen Wingman is working on, a helper with its browser, and where new helpers come from.
import SwiftUI

// MARK: - Your day

/// Calm while nothing happens. When Wingman works on this device the room turns blue and shows where it acts.
struct DayRoom: View {
    let page: Page, shape: RoomColumn.Side
    @EnvironmentObject var brain: Brain
    /// Where the pointer was last, so the map stays put between two actions.
    @State private var spot: Aim?
    @ObservedObject private var stage = Stage.shared
    private var acting: Brain.Request? { spot == nil ? nil : brain.requests.first(where: \.running) }

    var body: some View {
        ZStack {
            Group {
                if stage.corner == .day { DayPage(page: page, upright: shape == .top) } else { CornerRoom(corner: stage.corner, page: page).transition(.opacity) }
            }
            .modifier(RoomBack(shape: shape, look: nil))
            if let acting, let spot { ActingRoom(request: acting, aim: spot, resting: brain.aim == nil, page: page).modifier(RoomBack(shape: shape, look: (.wings, .wing))).transition(.spread) }
        }
        .animation(Spring.room, value: acting?.id)
        .onChange(of: acting?.id, initial: true) { _, now in if stage.acting != (now != nil) { withAnimation(Spring.room) { stage.acting = now != nil } } }
        .onChange(of: brain.aim, initial: true) { _, now in if let now { spot = now } }
        .onChange(of: brain.requests.contains(where: \.running)) { _, on in if !on { withAnimation(Spring.room) { spot = nil } } }
        .onChange(of: brain.requests.first?.id) { _, _ in if !Fixture.on { spot = nil } }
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

struct DayPage: View {
    let page: Page
    /// Above the talk, not beside it: there the faces on the left already say who is at work.
    var upright = false
    @ObservedObject private var today = TodayFeed.shared
    @ObservedObject private var feed = HomeFeed.shared
    private var now: Date { Fixture.now ?? Date() }
    private var low: Bool { page.height < 460 }
    /// Whose browser is worth watching: only while it is used. Looking at it keeps it open on the server, so one that is done
    /// with it is left alone and closes by itself.
    private var live: [AgentItem] { feed.agents.filter { $0.browserURL != nil && !$0.browserClosed && ($0.working || $0.waiting) } }

    var body: some View {
        let watch = !live.isEmpty && (!upright || today.items.isEmpty)
        let across = low && page.width > 560 && (watch || !feed.work.isEmpty)
        let layout = across ? AnyLayout(HStackLayout(alignment: .top, spacing: 24)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 26))
        ScrollView {
            VStack(alignment: .leading, spacing: low ? 12 : 22) {
                Text(now.formatted(.dateTime.weekday(.wide))).headline1().accessibilityAddTraits(.isHeader)
                layout {
                    VStack(alignment: .leading, spacing: low ? 14 : 24) { DayList(kin: .wing); NewsCard(); DayCorners() }.frame(maxWidth: .infinity, alignment: .leading)
                    if watch || !feed.work.isEmpty { VStack(alignment: .leading, spacing: 16) { if watch { windows }; background }.frame(maxWidth: across ? 260 : .infinity, alignment: .leading) }
                }
            }
            .padding(.horizontal, 28).padding(.top, low ? 18 : 34).padding(.bottom, 28)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { Stage.shared.day($0) }
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
    }
    @ViewBuilder private var windows: some View {
        if !live.isEmpty {
            let columns = [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)]
            LazyVGrid(columns: low || live.count == 1 ? [GridItem(.flexible())] : columns, spacing: 16) { ForEach(live.prefix(4)) { a in LiveWindow(agent: a) } }
        }
    }
    @ViewBuilder private var background: some View {
        if !feed.work.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(feed.work) { item in WorkRow(item: item) }
            }
        }
    }
}

/// What is next: your calendar, your to-dos, and what Wingman reminds you of. The next to-do is open.
struct DayList: View {
    let kin: Kin
    @ObservedObject private var notes = Notes.shared
    @ObservedObject private var eyes = Eyes.shared
    @ObservedObject private var today = TodayFeed.shared
    @ObservedObject private var feed = HomeFeed.shared
    private var now: Date { Fixture.now ?? Date() }
    private var soon: [ReminderItem] {
        let night = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: now)) ?? now
        return feed.reminders.filter { $0.kind != "lock" && $0.at < night }
    }
    var body: some View {
        let first = today.items.first { !$0.event }
        VStack(alignment: .leading, spacing: 6) {
            if let l = notes.live { LiveLine(live: l).padding(.horizontal, -12) }
            if let e = eyes.watching { EyeLine(eye: e).padding(.horizontal, -12) }
            if feed.lock.on { session }
            ForEach(today.items) { i in DayRow(item: i, open: i.id == first?.id) }
            ForEach(soon) { r in reminder(r) }
            if today.canAsk { ask } else if today.items.isEmpty, soon.isEmpty, !feed.lock.on { empty }
        }
    }
    private var session: some View {
        Button { Stage.shared.go(.lock) } label: {
            HStack(spacing: 16) {
                LockPie(lock: feed.lock, left: Palette.accent, gone: Palette.accent.opacity(0.2)).frame(width: 34, height: 34)
                VStack(alignment: .leading, spacing: 1) {
                    Text(feed.lock.goal.isEmpty ? "Locked in" : feed.lock.goal).font(.title3.weight(.semibold)).lineLimit(2).multilineTextAlignment(.leading)
                    HStack(spacing: 4) { LockClock(lock: feed.lock); Text("left") }.font(.subheadline).foregroundStyle(Palette.ink2)
                }
                Spacer(minLength: 0)
            }
            .padding(16).background(Palette.raised, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain).padding(.horizontal, -12)
    }
    private func reminder(_ r: ReminderItem) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 16) {
            Image(systemName: r.kind == "timer" ? "timer" : r.kind == "alarm" ? "alarm" : "bell").font(.body.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(r.text.isEmpty ? r.kind.capitalized : r.text).font(.title3.weight(.semibold)).lineLimit(2)
                Group { if r.kind == "timer", r.at > Date() { Text(r.at, style: .timer).monospacedDigit() } else { Text(r.at.formatted(date: .omitted, time: .shortened)) } }.font(.subheadline).foregroundStyle(Palette.ink2)
            }
            Spacer(minLength: 0)
            Button { Task { try? await SharedConfig.delete("/v1/reminders/\(r.id)"); await feed.load() } } label: { Image(systemName: "xmark").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                .buttonStyle(.plain).accessibilityLabel("Cancel \(r.text)")
        }
        .frame(minHeight: 56)
    }
    private var ask: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Your day could be here: what’s next in your calendar and Reminders. It’s read on this device only.").font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 10) {
                Button { today.connect() } label: { QuietLabel(text: "Show my day", filled: true) }
                Button { today.later() } label: { QuietLabel(text: "Not now") }
            }
            .buttonStyle(Pressed())
        }
        .padding(.top, 4)
    }
    private var empty: some View {
        Text("Nothing planned. Say “remind me to…” or give something to a helper.").font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true).padding(.top, 2)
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

/// A helper's browser, small and live.
struct LiveWindow: View {
    let agent: AgentItem
    @StateObject private var feed: BrowserFeed
    init(agent: AgentItem) { self.agent = agent; _feed = StateObject(wrappedValue: BrowserFeed(agent.slug)) }
    var body: some View {
        Button { Stage.shared.go(.agent(agent.slug)) } label: {
            VStack(alignment: .leading, spacing: 10) {
                Color.clear.aspectRatio(1.5, contentMode: .fit).overlay(alignment: .top) {
                    // Its upper half at full width: large enough to read.
                    if let picture = feed.picture { Image(uiImage: picture).resizable().scaledToFill() } else { Rectangle().fill(Palette.raised).overlay { Spinner(color: Palette.ink2) } }
                }
                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                HStack(spacing: 12) {
                    AgentFace(agent: agent, size: 36, behind: Palette.room)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(agent.name).font(.callout.weight(.semibold)).lineLimit(1)
                        Text(agent.line).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(1)
                    }
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(agent.name + ", " + agent.line).task { await feed.follow(every: 4) }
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
    }
}

// MARK: - A helper

/// What it is doing, live. Without an open browser: what it is for, when it looks again and what it runs on.
struct HelperRoom: View {
    let slug: String, page: Page
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var chat: AgentChat
    init(slug: String, page: Page) { self.slug = slug; self.page = page; chat = AgentChat.open(slug) }
    private var agent: AgentItem? { feed.agents.first { $0.slug == slug } ?? chat.agent }

    var body: some View {
        if let agent {
            let kin = Faces.of(agent).kin
            Group {
                switch chat.panel {
                case .none: if agent.browserURL != nil { BrowserRoom(agent: agent, kin: kin, page: page) } else { about(agent, kin) }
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

    private func about(_ a: AgentItem, _ kin: Kin) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                HStack(alignment: .top) {
                    Text(a.name).headline1().lineLimit(2).padding(.top, Faces.of(a).art == .awning ? 38 : 0).accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 12)
                    AgentMenu(slug: slug, kin: kin).padding(.top, Faces.of(a).art == .awning ? 38 : 0)
                }
                Text(a.job).font(.title3.weight(.medium)).lineLimit(page.height < 460 ? 3 : 9).fixedSize(horizontal: false, vertical: true)
                VStack(alignment: .leading, spacing: 14) {
                    if a.paused { fact("Paused", "It does nothing until you wake it", kin) }
                    else if feed.paused { fact("On hold", "Everything in the background is paused", kin) }
                    else if let next = a.next { fact("Looks again", next.formatted(.dateTime.weekday(.wide).hour().minute()), kin) }
                    if !a.ai.isEmpty { fact("Thinks with", a.ai, kin) }
                    if let page = a.page { Link(destination: page) { fact("Its code", a.repo, kin) }.buttonStyle(.plain) }
                }
            }
            .padding(.horizontal, 28).padding(.top, page.height < 460 ? 18 : 34).padding(.bottom, 28).frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
    }
    private func fact(_ name: String, _ value: String, _ kin: Kin) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(name).font(.subheadline).foregroundStyle(kin.roomText2)
            Text(value).font(.title3.weight(.semibold)).lineLimit(2)
        }
        .accessibilityElement(children: .combine)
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
                Button { Haptics.tick(); withAnimation(Spring.snappy) { chat.mine.toggle() }; if !mine { typed = "" } } label: {
                    Text(mine ? "Give it back" : "Take over").font(.body.weight(.semibold)).lineLimit(1).foregroundStyle(kin.roomButtonText).padding(.horizontal, 20).frame(minHeight: 48).background(kin.roomButton, in: Capsule()).contentShape(Capsule())
                }
                .buttonStyle(Pressed())
                AgentMenu(slug: agent.slug, kin: kin)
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
            if !own, !able.isEmpty {
                Menu("Thinks with", systemImage: "cpu") {
                    Button("Wingman’s own") { runOn(nil) }
                    ForEach(able) { ai in Button(ai.name) { runOn(ai.id) } }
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

// MARK: - The talk with a helper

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
                    } else if alone, chat.messages.count < 2, let agent { Text(agent.job).font(.title3.weight(.medium)).foregroundStyle(Palette.ink2) }
                    ForEach(chat.messages) { m in bubble(m); CardStack(cards: beside(m), helper: slug) }
                    CardStack(cards: cards.of(helper: slug).filter { c in chat.messages.last.map { c.at > $0.at } ?? true }, helper: slug)
                    if let agent, agent.working { working(agent) }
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

// MARK: - Someone new

/// Ready to go with one tap. Each asks what it needs to know first.
struct Starter: Identifiable {
    let id: String, name: String, line: String, job: String, art: Art, kin: Kin
    var code = false
    static let all = [
        Starter(id: "watch", name: "Scout", line: "Watches prices and pages", job: "Watch prices, pages and stock for me and tell me when something changes that matters. First ask me what to watch and what counts as good news. Then look on a schedule and keep it to one line unless I ask for more.", art: .eye, kin: .marigold),
        Starter(id: "mail", name: "Inbox", line: "Sorts mail, drafts answers", job: "Go through my new mail a few times a day. Tell me only about what needs me, and draft short answers the way I write. Never send without my yes. First check that my mail is connected, and if it isn’t, ask me to connect it.", art: .fold, kin: .rose),
        Starter(id: "trips", name: "Trips", line: "Finds and plans travel", job: "Plan my travel: find good connections and places to stay, compare them, keep an eye on delays. First ask me where I want to go and what matters to me. Ask before anything is booked.", art: .horizon, kin: .sky),
        Starter(id: "build", name: "Builder", line: "Makes pages and apps", job: "", art: .awning, kin: .mint, code: true),
    ]
}

struct PickRoom: View {
    let page: Page
    @State private var starting = ""
    @State private var problem = ""
    var body: some View {
        let low = page.height < 460, size: CGFloat = low ? 76 : min(132, page.width * 0.27)
        ScrollView {
            VStack(alignment: .leading, spacing: low ? 14 : 28) {
                Text("Some things take days. Give them to a helper.").headline1().fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 18), count: low ? 4 : 2), spacing: 26) {
                    ForEach(Starter.all) { s in pick(s, size) }
                }
                if !problem.isEmpty { Text(problem).font(.callout) }
            }
            .padding(.horizontal, 28).padding(.top, low ? 18 : 34).padding(.bottom, 28)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
    }
    private func pick(_ s: Starter, _ size: CGFloat) -> some View {
        Button { start(s) } label: {
            VStack(spacing: 10) {
                Mark(art: s.art, kin: s.kin, square: s.code, size: size, state: starting == s.id ? .working : .still, behind: Kin.wing.room)
                VStack(spacing: 1) {
                    Text(s.name).font(.title3.weight(.semibold))
                    Text(s.line).font(.subheadline).foregroundStyle(Kin.wing.roomText2).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity).contentShape(Rectangle())
        }
        .buttonStyle(Pressed()).disabled(!starting.isEmpty)
    }
    private func start(_ s: Starter) {
        Haptics.tick()
        if s.code { Stage.shared.edit("Build me "); return }
        guard !Fixture.on else { return }
        starting = s.id; problem = ""
        Task {
            defer { starting = "" }
            do {
                let made = try await SharedConfig.post("/v1/agents", ["name": s.name, "role": s.job, "start": true])
                await HomeFeed.shared.load()
                if let slug = made["slug"] as? String { Stage.shared.go(.agent(slug)) }
            } catch { problem = "That didn’t start. " + error.localizedDescription }
        }
    }
}

struct NewTalk: View {
    let page: Page
    var alone = false
    @EnvironmentObject var voice: Voice
    @ObservedObject private var stage = Stage.shared
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if voice.mode == .command, !stage.before.isEmpty { SpokenWords(text: voice.transcript) } else {
                    if alone { PickRoom(page: Page(width: page.width - 2 * page.gutter, height: 700)).frame(height: 660).foregroundStyle(Kin.wing.roomText).background(Kin.wing.room, in: RoundedRectangle(cornerRadius: Radius.block, style: .continuous)) }
                    Text("What should it take care of?").headline1().fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                    Text("Say it in your own words, with how often. It works on its own computer, keeps going when your iPad is off, and asks you before anything big.").font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                    VStack(alignment: .leading, spacing: 10) {
                        example("“Every morning, tell me what’s new in trading cards”")
                        example("“Find ten shops that could sell my pottery”")
                        example("“Keep my homework list up to date”")
                    }
                }
            }
            .padding(.horizontal, page.gutter).padding(.top, 20).padding(.bottom, 24).frame(maxWidth: Page.column, alignment: .leading).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(alone ? .top : .bottom).scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { WingmanDock(page: page, prompt: "Tell me about it", before: "Make an agent for this: ") }
    }
    private func example(_ s: String) -> some View { Text(s).font(.title3.weight(.medium)).fixedSize(horizontal: false, vertical: true) }
}

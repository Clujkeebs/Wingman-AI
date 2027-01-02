// A group on the screen: its two birds in the list, its talk, and the page where you put one together.
import SwiftUI

/// The first two of a group, one half behind the other.
struct GroupFace: View {
    let group: GroupItem
    var size: CGFloat = 48
    var behind: Color = Palette.side
    /// Only the birds, without what they are doing.
    var plain = false
    @ObservedObject private var feed = HomeFeed.shared
    private var two: [AgentItem] { Array(group.members.compactMap { m in feed.agents.first { $0.slug == m } }.prefix(2)) }
    private var state: Standing { plain ? .still : group.waiting ? .asks : group.unseen > 0 && !group.working ? .news : .still }
    var body: some View {
        let one = size * 0.7
        ZStack {
            ForEach(Array(two.enumerated()), id: \.element.id) { i, a in
                BirdView(bird: Faces.of(a), size: one, state: group.working && !plain ? .working : .still)
                    .offset(x: (i == 0 ? -1 : 1) * size * 0.17, y: (i == 0 ? -1 : 1) * size * 0.1)
            }
        }
        .frame(width: size, height: size)
        .overlay(alignment: .bottomTrailing) { StandingDot(state: state, size: size, behind: behind) }
        .accessibilityHidden(true)
    }
}

// MARK: - The talk

struct GroupTalk: View {
    let slug: String, page: Page
    var alone = false
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var chat: GroupChat
    @State private var typed: String
    @State private var typing: Bool
    @State private var place = ScrollPosition(edge: .bottom)
    @State private var changing = Fixture.scene == "groupsheet"
    init(slug: String, page: Page, alone: Bool = false) {
        self.slug = slug; self.page = page; self.alone = alone
        chat = GroupChat.open(slug)
        let kept = Stage.shared.drafts[.group(slug)] ?? ""
        _typed = State(wrappedValue: kept); _typing = State(wrappedValue: !kept.isEmpty)
    }

    private var group: GroupItem? { feed.groups.first { $0.slug == slug } ?? chat.group }
    private var members: [AgentItem] { (group?.members ?? []).compactMap { m in feed.agents.first { $0.slug == m } } }
    private var kins: [String: Kin] { Dictionary(members.map { ($0.name, Faces.kin($0)) }, uniquingKeysWith: { a, _ in a }) }
    private var questions: [Question] { brain.confirms.filter { chat.asks.contains($0.id) }.map { Question.confirm($0, brain, feed) } }
    private var listening: Bool { voice.mode == .command && stage.hearing == Stage.ear(slug) }

    var body: some View {
        talk
            .safeAreaInset(edge: .top, spacing: 0) {
                if let group { GroupTop(group: group, members: members, page: page, alone: alone, stop: { Task { await chat.stop() } }) { changing = true } }
                else if alone { BackToWingman().frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, page.gutter).padding(.top, 6) }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) { dock }
            .sheet(isPresented: $changing) { if let group { GroupSheet(chat: chat, group: group) { changing = false } } }
            .onChange(of: typed) { _, now in stage.drafts[.group(slug)] = now }
            .onChange(of: chat.unsent, initial: true) { _, lost in
                guard !lost.isEmpty else { return }
                typed = typed.isEmpty ? lost : lost + " " + typed
                typing = true; chat.unsent = ""
            }
            .task { await follow() }
            .onChange(of: feed.groups) { _, _ in Task { await chat.load() } }
            .onAppear { feed.reading = Stage.ear(slug) }
            .onDisappear { if feed.reading == Stage.ear(slug) { feed.reading = "" } }
    }
    private var talk: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if listening { SpokenWords(text: voice.transcript) } else { said }
                if !questions.isEmpty { QuestionInbox(questions: Question.unique(questions)).id(QuestionInbox.Target.heading).padding(.top, 16) }
            }
            .scrollTargetLayout()
            .padding(.horizontal, page.gutter).padding(.top, 20).padding(.bottom, 14).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.bottom).scrollPosition($place).scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        .modifier(RoomArrival(destination: .group(slug)))
        .modifier(ChatPosition(position: $place, newest: chat.messages.last.map { String($0.id) }, questions: questions.map(\.id)))
    }
    @ViewBuilder private var said: some View {
        if chat.messages.isEmpty { empty }
        ForEach(Array(chat.messages.enumerated()), id: \.element.id) { i, m in
            line(m, joined: m.follows(i > 0 ? chat.messages[i - 1] : nil))
        }
        if let group, group.working { now(group).padding(.top, 14) }
        if !chat.problem.isEmpty { Text(chat.problem).font(.callout).foregroundStyle(Palette.bad).padding(.top, 14) }
    }
    private var empty: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("What should they do together?").headline2().accessibilityAddTraits(.isHeader)
            Text("Say it once. They hand the work to each other, and you see it here.").font(.body).foregroundStyle(Palette.ink2)
        }
        .fixedSize(horizontal: false, vertical: true).padding(.bottom, 8)
    }
    @ViewBuilder private func line(_ m: GroupMessage, joined: Bool) -> some View {
        switch m.who {
        case .owner: YouSaid(text: m.text, names: kins).padding(.top, 16)
        case .note: Text(m.text).font(.footnote).foregroundStyle(Palette.ink2).multilineTextAlignment(.center).frame(maxWidth: .infinity).padding(.top, 16).padding(.horizontal, 24)
        case .agent: GroupWords(message: m, agent: feed.agents.first { $0.slug == m.agent }, joined: joined, names: kins).padding(.top, joined ? 6 : 16)
        }
    }
    /// Who is at it this minute, with its bird when the line says who.
    private func now(_ g: GroupItem) -> some View {
        let who = members.first { g.step.hasPrefix($0.name + ":") }
        return HStack(spacing: 10) {
            if let who { BirdView(bird: Faces.of(who), size: 30, state: .working, behind: Palette.page) } else { Spinner().frame(width: 30) }
            Text(g.step.isEmpty ? "Working on it" : Doing.flat(Speech.plain(g.step))).font(.callout.weight(.medium)).foregroundStyle(Palette.ink2).lineLimit(2).contentTransition(.opacity)
        }
        .accessibilityElement(children: .combine).accessibilityAddTraits(.updatesFrequently)
    }

    private var dock: some View {
        Dock(prompt: "Talk to the group", hint: "Message the group", listening: listening, running: false, typed: $typed, typing: $typing, level: voice.level, preparing: chat.sending, destination: .group(slug), questionPending: !questions.isEmpty,
             talk: { typing = false; stage.listen(for: Stage.ear(slug)) }, cancel: { stage.hearing = nil; voice.cancelCommand() }, stop: {}, send: send) { offer }
            .padding(.horizontal, page.gutter).padding(.vertical, 8).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            .background { Palette.page.ignoresSafeArea(edges: .bottom) }
    }
    /// After an @: who there is to name.
    @ViewBuilder private var offer: some View {
        if typing, let part = Mentions.open(typed, members.map(\.name)) {
            let some = members.filter { part.isEmpty || $0.name.range(of: part, options: [.caseInsensitive, .anchored]) != nil }
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(some) { a in
                        Button { typed = Mentions.complete(typed, a.name) } label: {
                            HStack(spacing: 8) { BirdView(bird: Faces.of(a), size: 26, behind: Palette.you); Text(a.name).font(.callout.weight(.medium)).lineLimit(1) }
                                .padding(.leading, 10).padding(.trailing, 14).frame(minHeight: 44).background(Palette.you, in: Capsule()).contentShape(Capsule())
                        }
                        .buttonStyle(Pressed()).accessibilityLabel("Name \(a.name)")
                    }
                }
            }
            .scrollIndicators(.hidden)
        }
    }
    private func send() {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        if let held = MiniRules.shared.withdrawn(text) { Brain.shared.notice = held; return }
        guard !text.isEmpty, !chat.sending, chat.current else { return }
        let id = UUID().uuidString
        let book = DraftBook.shared
        guard !LocalAnswer.on else { Brain.shared.notice = "Private chat is on. This draft is still here."; return }
        guard book.begin(id, place: .group(slug), text: typed, mode: "Group") else { return }
        typed = ""; stage.drafts[.group(slug)] = ""
        Haptics.tick()
        Task {
            guard book === DraftBook.shared, chat.current else { book.hold(id, rejected: true); return }
            await chat.say(text, reference: id)
        }
    }
    private func follow() async {
        while !Task.isCancelled {
            await chat.load()
            do { try await Task.sleep(for: .seconds(group?.working == true ? 5 : 20)) } catch { return }
        }
    }
}

/// What one of them said. Its bird and name stand once above what it says in a row.
private struct GroupWords: View {
    let message: GroupMessage, agent: AgentItem?, joined: Bool, names: [String: Kin]
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Group { if !joined, let agent { AgentFace(agent: agent, size: 32, behind: Palette.page, plain: true) } else { Color.clear } }.frame(width: 32, height: joined ? 1 : 32)
            VStack(alignment: .leading, spacing: 2) {
                if !joined { who }
                Formatted(source: message.text, names: names)
            }
        }
        .contentShape(Rectangle())
        .contextMenu {
            Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = message.text }
            if let agent { Button("Open \(agent.name)", systemImage: "arrow.right.circle") { Stage.shared.go(.agent(agent.slug)) } }
        }
    }
    private var who: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(agent?.name ?? "Someone who left").font(.callout.weight(.medium))
            Text(WingmanTalk.moment(message.at)).font(.footnote).foregroundStyle(Palette.ink2)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct GroupTop: View {
    let group: GroupItem, members: [AgentItem], page: Page, alone: Bool
    let stop: () -> Void, more: () -> Void
    var body: some View {
        HStack(spacing: 12) {
            if alone { BackKey() }
            GroupFace(group: group, size: 44, behind: Palette.page)
            VStack(alignment: .leading, spacing: 1) {
                Text(group.name).headline3().lineLimit(1).accessibilityAddTraits(.isHeader)
                Text(group.waiting ? "Waits for your answer" : GroupDraft.called(members.map(\.name)) + " and you").font(.subheadline).foregroundStyle(group.waiting ? Palette.holdText : Palette.ink2).lineLimit(1)
            }
            Spacer(minLength: 8)
            if group.working { Button { Haptics.tick(); stop() } label: { QuietLabel(text: "Stop") }.buttonStyle(Pressed()).accessibilityLabel("Stop what they do here") }
            Button(action: more) { RoundKey(icon: "ellipsis", size: 44) }.buttonStyle(Pressed()).accessibilityLabel("Change \(group.name)")
        }
        .modifier(TalkTop(page: page, alone: alone))
    }
}

// MARK: - Putting one together, and changing it

/// Everyone who could be in it, to tick.
private struct MemberRows: View {
    @Binding var draft: GroupDraft
    @ObservedObject private var feed = HomeFeed.shared
    private var all: [AgentItem] { feed.agents.filter { !$0.own } }
    var body: some View {
        ForEach(all) { a in
            let on = draft.members.contains(a.slug)
            Button { Haptics.tick(); withAnimation(Spring.snappy) { draft.toggle(a.slug) } } label: { row(a, on) }
                .buttonStyle(.plain).disabled(!on && draft.members.count >= GroupDraft.most).accessibilityAddTraits(on ? .isSelected : [])
        }
    }
    private func row(_ a: AgentItem, _ on: Bool) -> some View {
        HStack(spacing: 12) {
            BirdView(bird: Faces.of(a), size: 38, state: a.paused ? .resting : .still, behind: Palette.raised)
            VStack(alignment: .leading, spacing: 1) {
                Text(a.name).font(.body.weight(.medium)).lineLimit(1)
                Text(a.job).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(1)
            }
            Spacer(minLength: 0)
            TickMark(on: on)
        }
        .frame(minHeight: 44).contentShape(Rectangle())
    }
}

/// Everything about a group that can be changed.
struct GroupSheet: View {
    @ObservedObject var chat: GroupChat
    let group: GroupItem, done: () -> Void
    @State private var draft: GroupDraft
    @State private var busy = false
    @State private var why = ""
    @State private var removing = false
    @ObservedObject private var feed = HomeFeed.shared
    init(chat: GroupChat, group: GroupItem, done: @escaping () -> Void) {
        self.chat = chat; self.group = group; self.done = done
        _draft = State(wrappedValue: GroupDraft(members: group.members, name: group.name, about: group.about, answers: group.answers, lead: group.lead))
    }
    var body: some View {
        NavigationStack {
            Listing {
                Section("Name") { TextField("Name", text: $draft.name) }
                Section { TextField("What it is about", text: $draft.about, axis: .vertical).lineLimit(2...8) } header: { Text("What it is about") } footer: { Footnote("Everyone in it knows this.") }
                Section { MemberRows(draft: $draft) } header: { Text("Who is in it") } footer: { if !draft.ready { Footnote("Two to \(GroupDraft.most) agents.") } }
                answers
                Section { Button("Delete this group", role: .destructive) { removing = true } } footer: { Footnote("Your agents stay.") }
                if !why.isEmpty { Text(why).foregroundStyle(Palette.bad) }
            }
            .titled(group.name)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: done) }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(busy || !draft.ready) }
            }
            .confirmationDialog("Delete \(group.name)?", isPresented: $removing, titleVisibility: .visible) {
                Button("Delete", role: .destructive) { Task { if let wrong = await chat.remove() { why = wrong } } }
            } message: { Text("What was said in it goes. Your agents stay.") }
        }
        .tint(Palette.signal)
    }
    private var answers: some View {
        Section("Who answers") {
            ForEach(GroupItem.Answers.allCases) { a in
                Button { Haptics.tick(); draft.answers = a } label: { choice(a) }.buttonStyle(.plain).accessibilityAddTraits(draft.answers == a ? .isSelected : [])
            }
            if draft.answers == .lead {
                Picker("Who leads", selection: Binding(get: { draft.members.contains(draft.lead) ? draft.lead : draft.members.first ?? "" }, set: { draft.lead = $0 })) {
                    ForEach(draft.members, id: \.self) { m in Text(feed.agents.first { $0.slug == m }?.name ?? m).tag(m) }
                }
            }
        }
    }
    private func choice(_ a: GroupItem.Answers) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 1) {
                Text(a.title).font(.body.weight(.medium))
                Text(a.detail).font(.subheadline).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            if draft.answers == a { Image(systemName: "checkmark").font(.body.weight(.medium)).foregroundStyle(Palette.signal).accessibilityHidden(true) }
        }
        .frame(minHeight: 44).contentShape(Rectangle())
    }
    private func save() {
        busy = true; why = ""
        Task { if let wrong = await chat.change(draft.body) { why = wrong } else { done() }; busy = false }
    }
}

/// Tick who works together, and it is there.
struct NewGroup: View {
    let page: Page
    var alone = false
    @State private var draft = GroupDraft()
    @State private var busy = false
    @State private var why = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if alone { BackToWingman() }
                VStack(alignment: .leading, spacing: 8) {
                    Text("Who works together?").headline1().accessibilityAddTraits(.isHeader)
                    Text("Tick two or more. They share one talk with you and hand work to each other.").font(.title3).foregroundStyle(Palette.ink2)
                }
                .fixedSize(horizontal: false, vertical: true)
                VStack(spacing: 4) { MemberRows(draft: $draft) }.padding(.horizontal, 16).padding(.vertical, 8).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
                fields
                if !why.isEmpty { Text(why).font(.callout).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
            }
            .padding(.horizontal, page.gutter).padding(.top, alone ? 12 : 34).padding(.bottom, 24).frame(maxWidth: Page.column, alignment: .leading).frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { make }
        .onAppear { if Fixture.scene == "newgroup" { draft.members = ["scout", "inbox"] } }
    }
    private var fields: some View {
        VStack(alignment: .leading, spacing: 12) {
            field("Name", draft.title.isEmpty ? "Name" : draft.title, $draft.name)
            field("What it is about", "What it is about, if you like", $draft.about, lines: 1...5)
        }
    }
    private func field(_ label: String, _ hint: String, _ text: Binding<String>, lines: ClosedRange<Int> = 1...1) -> some View {
        TextField(label, text: text, prompt: Text(hint).foregroundStyle(Palette.ink2), axis: .vertical).lineLimit(lines)
            .padding(.horizontal, 18).padding(.vertical, 14).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).accessibilityLabel(label)
    }
    private var make: some View {
        Button(action: go) {
            Text(busy ? "Making it" : "Make the group").font(.title3.weight(.medium)).foregroundStyle(Palette.buttonText).frame(maxWidth: .infinity, minHeight: 48).background(Palette.button, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed()).disabled(!draft.ready || busy).opacity(draft.ready ? 1 : 0.35)
        .padding(.horizontal, page.gutter).padding(.top, 8).padding(.bottom, 12).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
        .background { Palette.page.ignoresSafeArea(edges: .bottom) }
    }
    private func go() {
        busy = true; why = ""
        Haptics.tick()
        Task { if let wrong = await GroupChat.make(draft) { why = wrong }; busy = false }
    }
}

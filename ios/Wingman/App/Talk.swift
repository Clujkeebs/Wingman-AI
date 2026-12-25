// What was said. Your words on the right, Wingman's plain on the left, news from your helpers in their colour, and what needs
// you always last, right above the Talk button, with buttons that say what they do.
import SwiftUI
import PhotosUI

// MARK: - Answers in words

/// The buttons under a question say the thing itself: "Send it", never "Approve".
enum Answer {
    private static let verbs: [(String, String)] = [
        ("send", "Send it"), ("reply", "Send it"), ("text", "Send it"), ("email", "Send it"), ("post", "Post it"), ("publish", "Publish it"), ("tweet", "Post it"), ("delete", "Delete it"), ("remove", "Remove it"),
        ("buy", "Buy it"), ("order", "Order it"), ("pay", "Pay it"), ("book", "Book it"), ("move", "Move it"), ("cancel", "Cancel it"), ("share", "Share it"), ("submit", "Submit it"), ("save", "Save it"),
        ("open", "Open it"), ("install", "Install it"), ("merge", "Merge it"), ("sign", "Sign in"), ("tap", "Tap it"), ("click", "Tap it"), ("add", "Add it"), ("invite", "Invite them"), ("call", "Call"),
    ]
    static func yes(_ question: String) -> String {
        let words = question.lowercased().split { !$0.isLetter && $0 != "’" && $0 != "'" }.map(String.init)
        guard let first = words.first else { return "Yes, do it" }
        if first == "put", words.contains("live") || words.contains("online") { return "Put it live" }
        return verbs.first { $0.0 == first }?.1 ?? "Yes, do it"
    }
    /// "Put the new page live" as a question. What already is a sentence of its own stays.
    static func asked(_ text: String) -> String {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let last = t.last, !"?!.:…".contains(last), t.count < 160 else { return t }
        return t + "?"
    }
}

struct Question: Identifiable {
    let id: String, from: String, agent: AgentItem?
    let text: String, detail: String, yes: String, no: String
    var expires: Date?
    let accept: () -> Void, refuse: () -> Void
    /// Answers to pick from, instead of yes and no.
    var options: [String] = []
    var choose: (String) -> Void = { _ in }

    @MainActor static func all(_ brain: Brain, _ feed: HomeFeed) -> [Question] {
        let pressing = brain.pressing.map { c in confirm(c, brain, feed) }
        let rules = brain.rules.map { r in
            Question(id: "rule\(r.id)", from: "Wingman", agent: nil, text: "Keep this as a rule? " + r.text, detail: r.effect == "block" ? "I refuse it from now on." : "I ask first from now on.",
                     yes: "Keep it", no: "No", accept: { brain.answer(r, true) }, refuse: { brain.answer(r, false) })
        }
        let waiting = brain.confirms.filter(\.lasting).map { c in confirm(c, brain, feed) }
        let ideas = feed.ideas.map { n in
            Question(id: "idea\(n.id)", from: "Wingman", agent: nil, text: n.title, detail: Speech.plain(n.body), yes: "Do it", no: "No thanks", accept: { feed.accept(n) }, refuse: { feed.dismiss([n]) })
        }
        let picks = feed.notices.filter { $0.asksToPick }.prefix(3).compactMap { n -> Question? in
            guard let a = feed.agents.first(where: { $0.slug == n.agent }) else { return nil }
            return pick("pick\(n.id)", a, n.body.isEmpty ? n.title : Speech.plain(n.body), n.options, done: { feed.dismiss([n]) })
        }
        return pressing + rules + waiting + picks + ideas
    }
    /// A helper asks which one. Your pick is sent to it as your words.
    @MainActor static func pick(_ id: String, _ a: AgentItem, _ text: String, _ options: [String], done: @escaping () -> Void = {}) -> Question {
        Question(id: id, from: a.name, agent: a, text: text, detail: "", yes: "", no: "", accept: {}, refuse: done, options: options,
                 choose: { said in done(); guard !Fixture.on else { return }; Task { await AgentChat.open(a.slug).say(said) } })
    }
    @MainActor static func confirm(_ c: PendingConfirm, _ brain: Brain, _ feed: HomeFeed) -> Question {
        let agent = feed.agents.first { $0.slug == c.agent && !c.agent.isEmpty }
        return Question(id: c.id, from: agent?.name ?? (c.from.isEmpty ? "Wingman" : c.from), agent: agent, text: Answer.asked(c.plain), detail: c.because.joined(separator: " "),
                        yes: Answer.yes(c.plain), no: "Not yet", expires: c.lasting ? nil : c.expiresAt, accept: { brain.answer(c, true) }, refuse: { brain.answer(c, false) })
    }
}

/// Something that needs you, in the full colour of who asks. The first one is large, the others wait as one line each.
struct QuestionBlock: View {
    let q: Question
    var large = true
    /// How tall its words may grow before they scroll.
    var limit: CGFloat = 220
    @State private var tall: CGFloat = 60
    private var kin: Kin { q.agent.map { Faces.of($0).kin } ?? .wing }

    var body: some View {
        Group { if large { big } else { small } }
            .foregroundStyle(kin.t).background(kin.c, in: RoundedRectangle(cornerRadius: large ? Radius.block : 22, style: .continuous))
            .clipShape(RoundedRectangle(cornerRadius: large ? Radius.block : 22, style: .continuous))
            .transition(.scale(scale: 0.96, anchor: .bottom).combined(with: .opacity))
    }
    private var big: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let a = q.agent, Faces.of(a).art == .awning { Awning(kin: kin, height: 30) }
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 8) {
                    Text(q.from).font(.subheadline.weight(.semibold))
                    Spacer(minLength: 0)
                    if let end = q.expires, end > Date() {
                        Text(timerInterval: Date()...end, countsDown: true).font(.subheadline.monospacedDigit()).foregroundStyle(kin.t2).multilineTextAlignment(.trailing).frame(maxWidth: 60, alignment: .trailing)
                            .accessibilityLabel("Time left to answer")
                    }
                }
                ScrollView { words.onGeometryChange(for: CGFloat.self) { $0.size.height } action: { tall = $0 } }
                    .frame(height: min(tall, limit)).scrollBounceBehavior(.basedOnSize)
                if q.options.isEmpty { HStack(spacing: 10) { yes(52); no(52) } } else { picks }
            }
            .padding(20)
        }
    }
    private var picks: some View {
        VStack(spacing: 8) {
            ForEach(Array(q.options.enumerated()), id: \.offset) { i, o in
                Button { Haptics.tick(); withAnimation(Spring.answer) { q.choose(o) } } label: {
                    Text(o).font(.body.weight(.semibold)).multilineTextAlignment(.leading).foregroundStyle(i == 0 ? kin.buttonText : kin.t).padding(.horizontal, 20).padding(.vertical, 12)
                        .frame(maxWidth: .infinity, minHeight: 50, alignment: .leading).background(i == 0 ? kin.button : kin.t.opacity(0.13), in: RoundedRectangle(cornerRadius: 25, style: .continuous)).contentShape(Rectangle())
                }
                .buttonStyle(Pressed())
            }
        }
    }
    private var words: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(q.text).headline2().accessibilityAddTraits(.isHeader)
            if !q.detail.isEmpty { Text(q.detail).font(.callout).foregroundStyle(kin.t2) }
        }
        .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
    }
    private var small: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 1) {
                Text(q.from).font(.footnote.weight(.semibold)).foregroundStyle(kin.t2)
                Text(q.text).font(.body.weight(.semibold)).lineLimit(2)
            }
            Spacer(minLength: 0)
            if q.options.isEmpty { no(44, short: true); yes(44) } else if let a = q.agent { Button { Stage.shared.go(.agent(a.slug)) } label: { Text("Answer").font(.body.weight(.semibold)).foregroundStyle(kin.buttonText).padding(.horizontal, 18).frame(minHeight: 44).background(kin.button, in: Capsule()) }.buttonStyle(Pressed()) }
        }
        .padding(.leading, 18).padding(.trailing, 10).padding(.vertical, 10)
    }
    private func yes(_ h: CGFloat) -> some View {
        Button { Haptics.tick(); withAnimation(Spring.answer) { q.accept() } } label: {
            Text(q.yes).font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7).foregroundStyle(kin.buttonText).padding(.horizontal, 18)
                .frame(maxWidth: large ? .infinity : nil, minHeight: h).background(kin.button, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed())
    }
    @ViewBuilder private func no(_ h: CGFloat, short: Bool = false) -> some View {
        Button { Haptics.tick(); withAnimation(Spring.answer) { q.refuse() } } label: {
            Group {
                if short { Image(systemName: "xmark").font(.body.weight(.semibold)).frame(width: h) }
                else { Text(q.no).font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 18).frame(maxWidth: .infinity) }
            }
            .frame(minHeight: h).background(kin.t.opacity(0.13), in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed()).accessibilityLabel(q.no)
    }
}

extension Spring { static let answer = Animation.spring(response: 0.35, dampingFraction: 0.7) }

struct Pressed: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label.scaleEffect(configuration.isPressed ? 0.96 : 1).animation(Spring.answer, value: configuration.isPressed) }
}

// MARK: - One turn of the talk

struct YouSaid: View {
    let text: String
    var body: some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: 22, bottomLeadingRadius: 22, bottomTrailingRadius: 7, topTrailingRadius: 22, style: .continuous)
        Text(text).padding(.horizontal, 16).padding(.vertical, 10).background(Palette.you, in: shape).contentShape(shape)
            .contextMenu { Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = text } }
            .frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 44)
    }
}

/// What you asked, how it is going, and the answer.
struct Turn: View {
    let request: Brain.Request
    var newest = false
    /// The words are huge while the room shows the screen in hand.
    @EnvironmentObject private var brain: Brain
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var cards = Cards.shared
    @State private var whole = false

    var body: some View {
        let steps = OwnerStep.shown(request.steps)
        VStack(alignment: .leading, spacing: 12) {
            if !request.showing.isEmpty {
                HStack(spacing: 8) { ForEach(Array(request.showing.enumerated()), id: \.offset) { _, p in Image(uiImage: p).resizable().scaledToFill().frame(width: 108, height: 78).clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous)) } }
                    .frame(maxWidth: .infinity, alignment: .trailing).accessibilityElement(children: .ignore).accessibilityLabel(request.showing.count == 1 ? "The picture you showed" : "The pictures you showed")
            }
            YouSaid(text: request.text)
            if let heard = request.heard { misheard(heard) }
            if request.running || (whole && !steps.isEmpty) {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(Array(steps.suffix(whole ? 40 : 4).enumerated()), id: \.offset) { _, s in StepRow(text: s.text, state: .done) }
                    if request.running { StepRow(text: brain.pressing.isEmpty ? shown(request.progress) : "Waiting for you", state: brain.pressing.isEmpty ? .now : .held) }
                }
            }
            if !request.answer.isEmpty { answer }
            CardStack(cards: cards.of(task: request.task))
            if newest, !request.running { TurnActions(request: request, steps: steps.count, whole: $whole) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    private func shown(_ s: String) -> String { OwnerStep.shown(s) ?? "Thinking" }
    @ViewBuilder private var answer: some View {
        if request.failed || request.uncertain {
            VStack(alignment: .leading, spacing: 8) { Formatted(source: request.answer) }.padding(.horizontal, 16).padding(.vertical, 12)
                .background(Palette.bad.opacity(0.12), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        } else {
            Formatted(source: request.answer).padding(.trailing, 12)
                .contextMenu {
                    Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = request.reply }
                    Button("Ask again", systemImage: "pencil") { stage.edit(request.text) }
                }
        }
    }
    private func misheard(_ heard: String) -> some View {
        HStack(spacing: 8) {
            Text("Heard “\(heard)”").lineLimit(1).foregroundStyle(Palette.ink2)
            Button("Use that") { stage.edit(heard, heard: heard) }.fontWeight(.semibold).foregroundStyle(Palette.signal).buttonStyle(.plain).frame(minHeight: 44).contentShape(Rectangle())
                .accessibilityHint("Puts what was heard in the field. Nothing is sent.")
        }
        .font(.footnote).frame(maxWidth: .infinity, alignment: .trailing).padding(.vertical, -10)
    }
}

struct StepRow: View {
    enum State { case done, now, held }
    let text: String, state: State
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Group {
                switch state {
                case .done: Image(systemName: "checkmark").font(.footnote.weight(.bold)).foregroundStyle(Palette.ink2)
                case .now: Spinner()
                case .held: Image(systemName: "hand.raised.fill").font(.footnote).foregroundStyle(Palette.holdText)
                }
            }
            .frame(width: 22)
            Text(text).font(state == .done ? .callout : .callout.weight(.semibold)).foregroundStyle(state == .done ? Palette.ink2 : Palette.ink).fixedSize(horizontal: false, vertical: true)
                .contentTransition(.opacity)
        }
        .frame(minHeight: 30).accessibilityElement(children: .combine).accessibilityAddTraits(state == .now ? .updatesFrequently : [])
    }
}

/// A faint full ring with a turning part, so it says "working" when it stands still too.
struct Spinner: View {
    var color = Palette.accent
    var size: CGFloat = 18
    @Environment(\.accessibilityReduceMotion) private var still
    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 40, paused: still || Fixture.on)) { context in
            let turn = context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 0.9) / 0.9
            ZStack {
                Circle().stroke(color.opacity(0.24), lineWidth: 3)
                Circle().trim(from: 0, to: 0.3).stroke(color, style: StrokeStyle(lineWidth: 3, lineCap: .round)).rotationEffect(.degrees(Fixture.on ? -60 : turn * 360))
            }
        }
        .frame(width: size, height: size).accessibilityHidden(true)
    }
}

/// Under the newest answer only.
struct TurnActions: View {
    let request: Brain.Request, steps: Int
    @Binding var whole: Bool
    @State private var copied = false
    @ObservedObject private var cards = Cards.shared
    var body: some View {
        HStack(spacing: 0) {
            if let task = request.task, cards.undo[task] != nil {
                Button { Haptics.tick(); cards.takeBack(task: task) } label: { Label("Undo", systemImage: "arrow.uturn.backward").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink).padding(.horizontal, 14).frame(minHeight: 36).background(Palette.line, in: Capsule()).frame(minHeight: 44).contentShape(Rectangle()) }
                    .padding(.leading, 13).padding(.trailing, 4)
            }
            if request.failed || request.uncertain {
                // Never repeats a job by itself: the first one may have run.
                Button { Stage.shared.edit(request.text) } label: { Text("Ask again").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.signal).frame(minHeight: 44).contentShape(Rectangle()) }.padding(.trailing, 12)
            }
            if !request.reply.isEmpty {
                glyph(copied ? "Copied" : "Copy", copied ? "checkmark" : "doc.on.doc") {
                    UIPasteboard.general.string = request.reply; copied = true
                    Task { try? await Task.sleep(for: .seconds(1.5)); copied = false }
                }
                glyph("Read aloud", "speaker.wave.2") { Voice.shared.stopSpeaking(); Voice.shared.say(Speech.plain(request.reply), kept: request.kept) }
                ShareLink(item: request.reply) { icon("square.and.arrow.up") }.accessibilityLabel("Share")
            }
            glyph("Change and ask again", "pencil") { Stage.shared.edit(request.text, heard: request.spoken ? request.heard ?? request.text : nil) }
            if steps > 0 {
                Button { withAnimation(Spring.snappy) { whole.toggle() } } label: { Text(whole ? "Hide steps" : steps == 1 ? "1 step" : "\(steps) steps").font(.subheadline).frame(minHeight: 44).padding(.horizontal, 8).contentShape(Rectangle()) }
            }
        }
        .buttonStyle(.plain).foregroundStyle(Palette.ink2).padding(.leading, -13).padding(.vertical, -6)
    }
    private func icon(_ name: String) -> some View { Image(systemName: name).font(.subheadline).frame(width: 44, height: 44).contentShape(Rectangle()) }
    private func glyph(_ label: String, _ name: String, _ act: @escaping () -> Void) -> some View { Button(action: act) { icon(name) }.accessibilityLabel(label) }
}

/// Something a helper or Wingman wants you to know, in the pale colour of who says it.
struct NewsBlock: View {
    let notice: NoticeItem
    @ObservedObject private var feed = HomeFeed.shared
    private var agent: AgentItem? { feed.agents.first { $0.slug == notice.agent && !notice.agent.isEmpty } }
    var body: some View {
        let kin = agent.map { Faces.of($0).kin } ?? .wing
        let trouble = notice.kind == "problem"
        Button { if let agent { Stage.shared.go(.agent(agent.slug)) } else if !notice.notes.isEmpty { Notes.shared.follow(notice.notes) } } label: {
            HStack(alignment: .top, spacing: 14) {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(agent?.name ?? "Wingman").fontWeight(.semibold)
                        Text(notice.at.formatted(date: .omitted, time: .shortened)).foregroundStyle(Palette.ink2)
                    }
                    .font(.subheadline)
                    Text(notice.title).headline3().multilineTextAlignment(.leading)
                    if !notice.body.isEmpty { Text(Speech.plain(notice.body)).font(.callout).foregroundStyle(Palette.ink2).lineLimit(notice.kind == "needs" ? nil : 5).multilineTextAlignment(.leading) }
                }
                Spacer(minLength: 0)
                if let agent { AgentFace(agent: agent, size: 44, plain: true) }
            }
            .padding(18).frame(maxWidth: .infinity, alignment: .leading)
            .background(trouble ? Palette.bad.opacity(0.12) : kin.tint, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(agent == nil && notice.notes.isEmpty).foregroundStyle(Palette.ink)
        .contextMenu { Button("Clear", systemImage: "xmark") { feed.dismiss([notice]) } }
    }
}

// MARK: - The talk with Wingman

struct WingmanTalk: View {
    let page: Page
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @EnvironmentObject var relay: Relay
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var today = TodayFeed.shared
    @Environment(\.scenePhase) private var phase
    @State private var older = false
    @State private var place = ScrollPosition(edge: .bottom)

    private enum Line: Identifiable {
        case turn(Brain.Request), news(NoticeItem), time(Date)
        var id: String {
            switch self {
            case .turn(let r): return "r" + r.id
            case .news(let n): return "n\(n.id)"
            case .time(let d): return "t\(d.timeIntervalSince1970)"
            }
        }
    }
    /// In the order it happened, with the time where there was a pause.
    private var lines: [Line] {
        let turns = brain.requests.map { (at: $0.started, line: Line.turn($0)) }
        let news = feed.news.map { (at: $0.at, line: Line.news($0)) }
        let all = (turns + news).sorted { $0.at < $1.at }
        var out: [Line] = [], last = Date.distantPast
        for one in all.suffix(older ? 80 : 14) {
            if one.at.timeIntervalSince(last) > 3600 { out.append(.time(one.at)) }
            out.append(one.line); last = one.at
        }
        return out
    }
    private var count: Int { brain.requests.count + feed.news.count }
    private var listening: Bool { voice.mode == .command && stage.hearing == nil }
    private var newest: String? { brain.requests.first?.id }
    /// The news you have in front of you. Behind another app that is none.
    private var fresh: [Int] { phase == .active ? feed.news.filter { !$0.seen }.map(\.id) : [] }

    var body: some View {
        let questions = Question.all(brain, feed)
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                // While you talk your words are the page. Until then the answer stays, and a question always does: the microphone
                // also opens by itself, and you must see what you say yes to.
                if listening, !voice.transcript.isEmpty, questions.isEmpty { SpokenWords(text: voice.transcript) } else {
                    if lines.isEmpty { Hello() }
                    if !older, count > 14 { Button("Earlier") { older = true }.font(.subheadline.weight(.semibold)).buttonStyle(.plain).foregroundStyle(Palette.signal).frame(maxWidth: .infinity, minHeight: 44) }
                    ForEach(lines) { line in
                        switch line {
                        case .turn(let r): Turn(request: r, newest: r.id == newest)
                        case .news(let n): NewsBlock(notice: n)
                        case .time(let d): Text(Self.moment(d)).font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2).frame(maxWidth: .infinity).padding(.top, 6)
                        }
                    }
                    link
                    if questions.isEmpty, !brain.requests.contains(where: \.running) { SetupBlock() }
                    ForEach(Array(questions.enumerated()), id: \.element.id) { i, q in QuestionBlock(q: q, large: i == 0, limit: page.decision) }
                    if listening { SpokenWords(text: voice.transcript) }
                }
            }
            .padding(.horizontal, page.gutter).padding(.top, 20).padding(.bottom, 14)
            .frame(maxWidth: Page.column).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.bottom).scrollPosition($place).scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        // What you just asked, and what Wingman asks you, come into sight also when you had scrolled up to read.
        .onChange(of: newest) { _, _ in withAnimation(Spring.room) { place.scrollTo(edge: .bottom) } }
        .onChange(of: questions.first?.id) { _, now in if now != nil { withAnimation(Spring.room) { place.scrollTo(edge: .bottom) } } }
        .refreshable { await brain.recover(); await feed.load() }
        .safeAreaInset(edge: .bottom, spacing: 0) { WingmanDock(page: page) }
        .animation(Spring.answer, value: questions.map(\.id))
        .task(id: fresh) { await seen(fresh) }
    }
    /// The list that says "Offline" is not there in every window. The talk is.
    @ViewBuilder private var link: some View {
        if !brain.connected, brain.offline {
            NoteLine(text: LocalAnswer.ready ? "I can’t reach your server. Until I can, the model on this device answers." : "I can’t reach your server, so this may be out of date.", button: "Try again") {
                brain.revive()
                Task { await feed.load() }
            }
        } else if brain.connected, !feed.problem.isEmpty {
            NoteLine(text: "This may be out of date.", button: "Try again") { Task { await feed.load() } }
        }
    }
    static func moment(_ d: Date) -> String {
        let time = d.formatted(date: .omitted, time: .shortened)
        if Calendar.current.isDateInToday(d) { return time }
        return (Calendar.current.isDateInYesterday(d) ? "Yesterday" : d.formatted(.dateTime.weekday(.wide).day().month())) + ", " + time
    }
    /// What stood here for a few seconds is no longer new. The rest still has to ring, and what counts as seen never does.
    private func seen(_ ids: [Int]) async {
        guard !ids.isEmpty, !Fixture.on else { return }
        do { try await Task.sleep(for: .seconds(4)) } catch { return }
        guard UIApplication.shared.applicationState == .active else { return }
        _ = try? await SharedConfig.post("/v1/notices/seen", ["ids": ids])
    }
}

/// While you talk, your words are the page.
struct SpokenWords: View {
    let text: String
    var body: some View {
        Text(text.isEmpty ? "I’m listening" : text).headline1().foregroundStyle(text.isEmpty ? Palette.ink2 : Palette.ink)
            .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading).padding(.bottom, 24).contentTransition(.opacity)
            .accessibilityAddTraits(.updatesFrequently)
    }
}

/// Nothing was said yet: three things to say, and what each does.
struct Hello: View {
    @ObservedObject private var stage = Stage.shared
    /// Until the server has said what works for you.
    @State private var ideas = [("Open my texts with Matt and say I’m running late", "I do it on this screen while you watch"),
                         ("Tell me when an iPad Air gets cheaper", "A helper keeps looking, for days"),
                         ("Make me an app for my card sales, with the profit", "It’s on your first screen a moment later")]
    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Hi, I’m Wingman. What should we get done?").headline1().fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                Text("Say it like you’d say it to a friend.").font(.body).foregroundStyle(Palette.ink2)
            }
            VStack(alignment: .trailing, spacing: 14) {
                ForEach(ideas, id: \.0) { idea in
                    Button { stage.edit(idea.0) } label: {
                        VStack(alignment: .trailing, spacing: 5) {
                            Text(idea.0).multilineTextAlignment(.leading).padding(.horizontal, 16).padding(.vertical, 10)
                                .background(Palette.you, in: UnevenRoundedRectangle(topLeadingRadius: 22, bottomLeadingRadius: 22, bottomTrailingRadius: 7, topTrailingRadius: 22, style: .continuous))
                            Text(idea.1).font(.footnote).foregroundStyle(Palette.ink2)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 32)
        }
        .padding(.bottom, 8).task { await fit() }
    }
    /// One of each kind, and only what needs no sign-in first.
    private func fit() async {
        guard !Fixture.on, let rows = try? await SharedConfig.get("/v1/offers") as? [[String: Any]] else { return }
        let parts = TriesPage.sorted(rows).compactMap(\.list.first)
        if parts.count >= 3 { withAnimation(Spring.answer) { ideas = parts.prefix(4).map { ($0.say, $0.what) } } }
    }
}

/// One line on a quiet card, with what you can do about it.
struct NoteLine: View {
    let text: String, button: String
    var later: (() -> Void)?
    let act: () -> Void
    var body: some View {
        HStack(spacing: 12) {
            Text(text).font(.callout).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if let later { Button("Later") { withAnimation(Spring.snappy) { later() } }.font(.callout.weight(.semibold)).foregroundStyle(Palette.ink2).buttonStyle(.plain).frame(minHeight: 44) }
            Button(action: act) { QuietLabel(text: button) }.buttonStyle(Pressed())
        }
        .padding(.leading, 18).padding(.trailing, 10).padding(.vertical, 10).frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
        .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
}

/// What went wrong, and an update that is about to open. It stands above the Talk button on every page that has one, whatever
/// else is going on.
struct TroubleLine: View {
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @ObservedObject private var updates = Updates.shared
    var body: some View {
        if updates.countdown != nil { UpdateBanner() }
        if !brain.notice.isEmpty { NoteLine(text: brain.notice, button: "OK") { brain.notice = "" } }
        else if !voice.problem.isEmpty { NoteLine(text: voice.problem, button: "OK") { voice.problem = "" } }
        else if !voice.speechProblem.isEmpty { NoteLine(text: voice.speechProblem, button: "OK") { voice.speechProblem = "" } }
    }
}

/// What only you can set up, one thing at a time and never in the way of a question. First what nothing works without, last
/// what can wait.
struct SetupBlock: View {
    @EnvironmentObject var relay: Relay
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var services = Services.shared
    @ObservedObject private var control = DeviceControl.shared
    @ObservedObject private var pairing = Pairing.shared
    @ObservedObject private var updates = Updates.shared
    @AppStorage("connectLater") private var connectLater = false
    @AppStorage("controlLater") private var controlLater = false
    @Environment(\.openURL) private var openURL
    private var missing: [Service] { connectLater ? [] : ServiceNeeds.missing(services.list) }
    /// A helper stands still until you sign in to this.
    private var wanted: Service? { services.list.first { $0.id == feed.wants && $0.state != "connected" } }

    var body: some View {
        if feed.needsAi, !LocalAnswer.ready { NoteLine(text: "Wingman needs an AI to think with. Bring one you have, or get one that runs right here for free.", button: "Choose") { Stage.shared.settings("ais") } }
        else if !control.busy.isEmpty { NoteLine(text: control.busy, button: "Details") { Stage.shared.settings("screen") } }
        else if !relay.runnerUp, !control.problem.isEmpty { NoteLine(text: control.problem, button: "Fix") { Stage.shared.settings("screen") } }
        else if feed.paused { NoteLine(text: "Everything in the background is paused, your helpers too.", button: "Resume") { feed.resume() } }
        else if let s = wanted { signIn(s) }
        else if let s = missing.first { signIn(s) }
        else if !relay.runnerUp, !pairing.paired, !control.paired, !controlLater, !Fixture.on {
            NoteLine(text: "I can’t tap in your apps yet. It takes a few minutes to set up.", button: "Set up", later: { controlLater = true }) { Stage.shared.settings("screen") }
        } else if feed.muted {
            NoteLine(text: "Notifications are off, so I can’t reach you from other apps.", button: "Turn on") { if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) } }
        } else if updates.available != nil, updates.countdown == nil { UpdateBanner() }
    }
    private func signIn(_ s: Service) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Connect \(s.name)").headline3()
                Text(s.id == feed.wants ? "A helper waits for it and goes on by itself." : ServiceNeeds.why(s.id)).font(.callout).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            if !services.problem.isEmpty { Text(services.problem).font(.footnote).foregroundStyle(Palette.bad) }
            HStack(spacing: 10) {
                Button { services.connect(s) } label: { QuietLabel(text: services.busy == s.id ? "Opening" : "Connect", filled: true) }.disabled(!services.busy.isEmpty)
                if s.id == "gmail" { Button { Stage.shared.connect("mailbox") } label: { QuietLabel(text: "Not Gmail") } }
                Button { withAnimation(Spring.snappy) { if s.id == feed.wants { feed.wants = "" } else { connectLater = true } } } label: { QuietLabel(text: "Later") }
            }
            .buttonStyle(Pressed())
        }
        .padding(18).frame(maxWidth: .infinity, alignment: .leading).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
}

/// The label of a round button that is not the main thing.
struct QuietLabel: View {
    let text: String
    var filled = false
    var body: some View {
        Text(text).font(.callout.weight(.semibold)).lineLimit(1).foregroundStyle(filled ? Palette.page : Palette.ink).padding(.horizontal, 18).frame(minHeight: 44)
            .background(filled ? Palette.ink : Palette.line, in: Capsule()).contentShape(Capsule())
    }
}

enum ServiceNeeds {
    /// In the order they matter. One that cannot be linked is not asked for.
    static func missing(_ list: [Service]) -> [Service] {
        let mail = list.contains { $0.id == "mailbox" && $0.state == "connected" }
        return ["gmail", "calendar", "github"].filter { !(mail && $0 == "gmail") }.compactMap { id in list.first { $0.id == id && ($0.state == "available" || $0.state == "broken") } }
    }
    static func why(_ id: String) -> String {
        switch id {
        case "gmail": return "I read what comes in and write the answers the way you do. You tap Send."
        case "calendar": return "So I know your day, and can move things when you say so."
        default: return "For building things, and for Wingman improving itself."
        }
    }
}

// MARK: - The dock

/// Talk is the main button, in the colour of whoever hears it. Typing is the small round key beside it, and Stop is there
/// whenever something runs.
struct Dock<Above: View>: View {
    let to: String, kin: Kin
    /// Whose hand your files go to. Nil where there is nobody yet.
    var place: Place?
    var prompt: String
    var listening = false
    var running = false
    @Binding var typed: String
    @Binding var typing: Bool
    var level: Float = 0
    var talk: () -> Void
    var cancel: () -> Void
    var stop: () -> Void
    var send: () -> Void
    @ViewBuilder var above: () -> Above
    @FocusState private var focused: Bool
    @State private var opened = Date.distantPast
    @ObservedObject private var hand = Hand.shared
    private var clean: String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var holds: Bool { place.map { !hand.of($0).isEmpty } ?? false }
    private var ready: Bool { !clean.isEmpty || holds }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            TroubleLine()
            above()
            if let place { HandLine(place: place) }
            HStack(alignment: .bottom, spacing: 10) { if typing { field } else { buttons } }
        }
        .animation(Spring.answer, value: typing).animation(Spring.answer, value: listening).animation(Spring.answer, value: running)
        // The keyboard comes up when you open the field, not when words you left in it come back with the page.
        .onChange(of: typing, initial: true) { was, on in
            Stage.shared.typing = on
            if !on { focused = false } else if !was { opened = Date(); Task { try? await Task.sleep(for: .milliseconds(60)); focused = true } }
        }
        // An empty field folds back into the button, but not while the keyboard is still on its way up. So does one with words in
        // it while you do something in the room beside it: the keyboard belongs there next. Your words stay in the field.
        .onChange(of: focused) { _, on in
            if !on, clean.isEmpty || Stage.shared.inRoom, Date().timeIntervalSince(opened) > 0.7 { typing = false }
        }
    }
    @ViewBuilder private var buttons: some View {
        Button(action: talk) {
            HStack(spacing: 14) {
                Bars(level: level, live: listening, color: kin.t)
                // Beside Stop on a phone there is only place for the word itself.
                ViewThatFits(in: .horizontal) {
                    Text(listening ? "Send" : prompt).lineLimit(1).fixedSize()
                    Text(listening ? "Send" : "Talk").lineLimit(1)
                }
                .font(.title3.weight(.semibold))
            }
            .foregroundStyle(kin.t).padding(.horizontal, 24).frame(maxWidth: .infinity, minHeight: 62, alignment: .leading).background(kin.c, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed()).accessibilityLabel(listening ? "Finish and send" : prompt)
        if listening { key("xmark", "Cancel", act: cancel) }
        if running { // also while it listens: the microphone may have opened by itself
            Button(action: stop) {
                Text("Stop").font(.title3.weight(.semibold)).foregroundStyle(Palette.page).padding(.horizontal, 24).frame(minHeight: 62).background(Palette.ink, in: Capsule()).contentShape(Capsule())
            }
            .buttonStyle(Pressed()).keyboardShortcut(.escape, modifiers: [])
        }
        if !listening { key(clean.isEmpty ? "keyboard" : "pencil.line", clean.isEmpty ? "Type" : "Go on writing") { typing = true } }
    }
    private func key(_ icon: String, _ label: String, act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: icon).font(.title3.weight(.medium)).foregroundStyle(Palette.ink).frame(width: 62, height: 62).background(Palette.you, in: Circle()).contentShape(Circle()) }
            .buttonStyle(Pressed()).accessibilityLabel(label)
    }
    @ViewBuilder private var field: some View {
        HStack(alignment: .bottom, spacing: 4) {
            if let place { GiveKey(place: place).padding(.leading, 8) }
            TextField(prompt, text: $typed, prompt: Text(prompt).foregroundStyle(Palette.ink2), axis: .vertical).lineLimit(1...6).focused($focused).submitLabel(.send)
                .padding(.vertical, 18).padding(.leading, place == nil ? 22 : 2)
                .onChange(of: typed) { _, t in if t.hasSuffix("\n") { typed = String(t.dropLast()); if ready { send() } } } // Return sends
            Button { if ready { send() } else { typing = false; focused = false; talk() } } label: {
                Image(systemName: ready ? "arrow.up" : "mic.fill").font(.title3.weight(.semibold)).foregroundStyle(kin.t).frame(width: 50, height: 50).background(kin.c, in: Circle()).contentShape(Circle())
            }
            .buttonStyle(Pressed()).padding(6).accessibilityLabel(ready ? "Send" : "Talk")
        }
        .background(Palette.card, in: RoundedRectangle(cornerRadius: 31, style: .continuous))
        if running { Button(action: stop) { Image(systemName: "stop.fill").font(.title3).foregroundStyle(Palette.page).frame(width: 62, height: 62).background(Palette.ink, in: Circle()) }.buttonStyle(Pressed()).accessibilityLabel("Stop") }
    }
}

/// Seven bars that follow your voice.
struct Bars: View {
    let level: Float, live: Bool, color: Color
    private let shape: [CGFloat] = [0.42, 0.66, 1, 0.58, 0.86, 0.5, 0.34]
    private func high(_ i: Int) -> CGFloat {
        let loud = CGFloat(min(max(level, 0), 1))
        let part: CGFloat = live ? 0.45 + loud * 0.9 : 0.85
        return max(6, 26 * shape[i] * part)
    }
    var body: some View {
        HStack(spacing: 4) { ForEach(shape.indices, id: \.self) { i in Capsule().fill(color).frame(width: 4, height: high(i)) } }
        .frame(height: 34).animation(Spring.snappy, value: level).accessibilityHidden(true)
    }
}

/// Talking and typing to Wingman, with the modes that change what happens to your words.
struct WingmanDock: View {
    let page: Page, prompt: String
    /// Put in front of what you say or type, so "watch the price of…" makes a helper.
    let before: String
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @ObservedObject private var stage = Stage.shared
    @State private var typed: String
    @State private var typing: Bool
    @State private var picture: PhotosPickerItem?
    @State private var jpeg: Data?
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var codex = false
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var here = false
    @AppStorage("speakWhen") private var speak = Speech.When.spoke
    private var clean: String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var listening: Bool { voice.mode == .command && stage.hearing == nil && (before.isEmpty ? stage.at == .wingman : stage.before == before) }
    private var place: Place { before.isEmpty ? .wingman : .new }
    /// Dictation and ChatGPT are for the talk with Wingman. On the New helper page your words always ask for a helper.
    private var dictates: Bool { flowMode && before.isEmpty }
    private var asksGPT: Bool { codex && before.isEmpty }

    /// The page may be drawn anew at any time, so what you had not sent comes from the stage.
    init(page: Page, prompt: String = "Talk to Wingman", before: String = "") {
        self.page = page; self.prompt = prompt; self.before = before
        let kept = Stage.shared.drafts[before.isEmpty ? .wingman : .new] ?? ""
        _typed = State(wrappedValue: kept); _typing = State(wrappedValue: !kept.isEmpty)
        _jpeg = State(wrappedValue: before.isEmpty ? Stage.shared.photo : nil)
    }

    var body: some View {
        Dock(to: "Wingman", kin: .wing, place: before.isEmpty ? .wingman : nil, prompt: dictates ? "Dictate" : asksGPT ? "Ask ChatGPT" : prompt, listening: listening, running: brain.requests.contains(where: \.running), typed: $typed, typing: $typing, level: voice.level,
             talk: { typing = false; stage.listen(for: nil, before: listening ? stage.before : before) }, cancel: { voice.cancelCommand() }, stop: { Haptics.tick(); voice.stopSpeaking(); brain.stop() }, send: send) { modes }
            .padding(.horizontal, page.gutter).padding(.top, 8).padding(.bottom, 12).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            .background { Palette.page.ignoresSafeArea(edges: .bottom) }
            .contextMenu { if !typing { options } } // while you type, touch and hold belongs to the text
            .onChange(of: stage.draft, initial: true) { _, now in if let now { typed = now; typing = true; stage.draft = nil } }
            .onChange(of: typed) { _, now in stage.drafts[place] = now }
            .onChange(of: jpeg) { _, now in if before.isEmpty { stage.photo = now } }
            .task(id: picture) { await prepare() }
    }
    @ViewBuilder private var options: some View {
        Toggle(isOn: Binding(get: { speak != .never }, set: { speak = $0 ? .spoke : .never; if !$0 { voice.stopSpeaking() } })) { Label("Spoken answers", systemImage: "speaker.wave.2") }
        if LocalAnswer.ready { Toggle(isOn: $here) { Label("Private, on this device", systemImage: "lock") } }
        Toggle(isOn: $flowMode) { Label("Dictation", systemImage: "text.cursor") }
        if brain.requests.contains(where: { !$0.running }) { Button("Clear this talk", systemImage: "eraser") { withAnimation(Spring.snappy) { brain.startOver() } } }
    }
    /// The things people ask most, while the field is still empty. A tap sends it.
    private static let quick = ["What needs me?", "Plan my day", "Catch me up", "Make me an app that "]
    @ViewBuilder private var modes: some View {
        if typing, clean.isEmpty, before.isEmpty, !dictates, !asksGPT, Hand.shared.of(.wingman).isEmpty {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(Self.quick, id: \.self) { q in
                        Button { if q.hasSuffix(" ") { typed = q } else { Haptics.tick(); typing = false; brain.say(q) } } label: { Text(q.trimmingCharacters(in: .whitespaces) + (q.hasSuffix(" ") ? "…" : "")).font(.subheadline.weight(.semibold)).padding(.horizontal, 16).frame(minHeight: 40).background(Palette.you, in: Capsule()).contentShape(Capsule()) }
                    }
                }
                .buttonStyle(Pressed())
            }
            .scrollIndicators(.hidden)
        }
        if asksGPT || dictates || here {
            HStack(spacing: 8) {
                if asksGPT {
                    PhotosPicker(selection: $picture, matching: .images) { Chip(text: jpeg == nil ? "Add a photo" : "Photo added", icon: "photo") }
                    Button { codex = false; picture = nil; jpeg = nil } label: { Chip(text: "ChatGPT", icon: "xmark") }
                }
                if here, !asksGPT { Button { here = false } label: { Chip(text: "Private, on this device", icon: "lock.fill") }.accessibilityHint("Turns it off") }
                if dictates { Button { flowMode = false } label: { Chip(text: "Dictation", icon: "text.cursor") }.accessibilityHint("Turns it off") }
                Spacer(minLength: 0)
                if dictates, !brain.lastFlow.isEmpty { Button("Copy result") { UIPasteboard.general.string = brain.lastFlow }.font(.footnote.weight(.semibold)).foregroundStyle(Palette.signal) }
            }
            .buttonStyle(.plain)
            if dictates, !brain.lastFlowNote.isEmpty { Text(brain.lastFlowNote).font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
        }
    }
    private func send() {
        if before.isEmpty, !dictates, !asksGPT, Hand.shared.give(clean, on: .wingman) { typed = ""; typing = false; stage.drafts[place] = ""; Haptics.tick(); return }
        guard !clean.isEmpty, picture == nil || jpeg != nil else { return }
        if dictates { brain.dictate(clean) } else {
            if let heard = stage.correcting { Vocabulary.shared.learn(heard: heard, edited: clean) }
            brain.say(before + clean, codex: asksGPT, jpeg: asksGPT ? jpeg : nil)
        }
        Haptics.tick()
        typed = ""; stage.correcting = nil; picture = nil; jpeg = nil; typing = false
        stage.drafts[place] = "" // here too: the page may be gone before the field says so
        if before.isEmpty { stage.photo = nil }
        if !before.isEmpty { stage.go(.wingman) }
    }
    private func prepare() async {
        guard let selected = picture else { return }
        jpeg = nil
        let data = try? await selected.loadTransferable(type: Data.self)
        let resized = await Task.detached(priority: .userInitiated) { data.flatMap(WingmanPhoto.jpeg) }.value
        guard !Task.isCancelled, picture == selected else { return }
        jpeg = resized
        if jpeg == nil { picture = nil; brain.notice = "Couldn’t prepare that image. Try another photo." }
    }
}

struct Chip: View {
    let text: String, icon: String
    var body: some View {
        Label(text, systemImage: icon).font(.footnote.weight(.semibold)).padding(.horizontal, 14).frame(minHeight: 34).background(Palette.you, in: Capsule()).frame(minHeight: 44).contentShape(Rectangle())
    }
}

// What was said. Your words on the right, Wingman's plain on the left, news from your agents with their bird, and what needs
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
    /// Yes, and from now on without asking.
    var always: (() -> Void)?, place = ""

    static func unique(_ questions: [Question]) -> [Question] {
        var seen = Set<String>()
        return questions.filter { seen.insert($0.id).inserted }
    }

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
        let picks = feed.notices.filter { $0.asksToPick }.compactMap { n -> Question? in
            guard let a = feed.agents.first(where: { $0.slug == n.agent }) else { return nil }
            guard a.waiting, !a.question.isEmpty, a.options == n.options else { return nil }
            return pick("pick\(n.id)", a, a.question, a.options, done: { feed.dismiss([n]) })
        }
        return unique(pressing + rules + waiting + picks + ideas)
    }
    /// An agent asks which one. Your pick is sent to it as your words.
    @MainActor static func pick(_ id: String, _ a: AgentItem, _ text: String, _ options: [String], done: @escaping () -> Void = {}) -> Question {
        let book = DraftBook.shared
        let key = a.questionID.isEmpty ? id : "choice-" + a.questionID
        return Question(id: key, from: a.name, agent: a, text: text, detail: "", yes: "", no: "", accept: {}, refuse: done, options: options,
                 choose: { said in
                    guard !Fixture.on else { return }
                    guard !LocalAnswer.on, !a.questionID.isEmpty else {
                        Brain.shared.notice = LocalAnswer.on ? "Your answer stays here while chat is local." : "This question needs a refresh. Open the agent to review it."
                        return
                    }
                    ChoiceDelivery.shared.send(key: key, choice: said, isCurrent: {
                        book === DraftBook.shared && !LocalAnswer.on
                    }, deliver: { ref in
                        guard book === DraftBook.shared, !LocalAnswer.on else { return false }
                        let r = try await SharedConfig.postFromChat("/v1/agents/" + a.slug + "/decide", ["text": said, "ref": ref, "question": a.questionID, "direct": true])
                        guard book === DraftBook.shared, !LocalAnswer.on, !Task.isCancelled else { return false }
                        let receipt = DraftBook.Receipt.agent(r, ref: ref)
                        if case .blocked = receipt { ChoiceDelivery.shared.refused(key, message: receipt.message) }
                        return r["ok"] as? Bool == true && r["ref"] as? String == ref && r["kind"] as? String == "answer"
                    }, done: done, refresh: {
                        await HomeFeed.shared.load()
                        guard book === DraftBook.shared, !LocalAnswer.on, !Task.isCancelled else { return }
                        await AgentChat.open(a.slug).load()
                    })
                 })
    }
    @MainActor static func confirm(_ c: PendingConfirm, _ brain: Brain, _ feed: HomeFeed) -> Question {
        let agent = feed.agents.first { $0.slug == c.agent && !c.agent.isEmpty }
        return Question(id: c.id, from: agent?.name ?? (c.from.isEmpty ? "Wingman" : c.from), agent: agent, text: Answer.asked(c.plain), detail: c.because.joined(separator: "\n"),
                        yes: Answer.yes(c.plain), no: "No", expires: c.lasting ? nil : c.expiresAt, accept: { brain.answer(c, true) }, refuse: { brain.answer(c, false) },
                        always: c.always.isEmpty ? nil : { brain.answer(c, true, always: true) }, place: c.always)
    }
}

/// Hiding a question changes only its presentation. No answer or extension of its deadline.
@MainActor
final class FoldedQuestions: ObservableObject {
    static let shared = FoldedQuestions()
    @Published private var hidden: [String: String] = [:]
    func contains(_ id: String, _ text: String) -> Bool { hidden[id] == text }
    func toggle(_ q: Question) {
        if contains(q.id, q.text) { hidden.removeValue(forKey: q.id); return }
        if hidden.count >= 100, let first = hidden.keys.first { hidden.removeValue(forKey: first) }
        hidden[q.id] = q.text
    }
    func clear() { hidden.removeAll() }
}

/// Something that needs you, on a card in the light colour of who asks. Approval details always stay above their buttons.
struct QuestionBlock: View {
    let q: Question
    var large = true
    /// Only standalone cards outside the transcript need an internal scroll limit.
    var limit: CGFloat? = 220
    @State private var tall: CGFloat = 60
    @ObservedObject var folded = FoldedQuestions.shared
    @ObservedObject private var deliveries = ChoiceDelivery.shared
    init(q: Question, large: Bool = true, limit: CGFloat? = 220) {
        self.q = q
        self.large = large
        self.limit = limit
    }
    @Environment(\.accessibilityReduceMotion) private var reduced
    private func toggle() { withAnimation(reduced ? nil : Spring.answer) { folded.toggle(q) } }
    private var countdown: ClosedRange<Date>? {
        let now = Date()
        guard let end = q.expires, now < end else { return nil }
        return now...end
    }
    private var later: some View {
        Button(action: toggle) {
            Image(systemName: "xmark").font(.body.weight(.medium)).frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).hoverEffect(.highlight).accessibilityLabel("Answer later")
        .help("Hide without answering")
    }
    private var summary: some View {
        Button(action: toggle) {
            HStack(spacing: 10) {
                face(24)
                Text("Question from " + q.from).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                if let interval = countdown {
                    Text(timerInterval: interval, countsDown: true).monospacedDigit().frame(maxWidth: 56)
                }
                Image(systemName: "chevron.down")
            }
            .font(.subheadline.weight(.medium)).padding(.horizontal, 14).frame(minHeight: 48).contentShape(Rectangle())
        }
        .buttonStyle(.plain).hoverEffect(.highlight).accessibilityHint("Show the question and answers")
    }
    private var kin: Kin { q.agent.map { Faces.kin($0) } ?? .wing }

    var body: some View {
        Group { if folded.contains(q.id, q.text) { summary } else if large || q.options.isEmpty { big } else { small } }
            .foregroundStyle(Palette.ink).background(kin.tint, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
            .transition(.identity)
    }
    @ViewBuilder private func face(_ size: CGFloat) -> some View {
        if let a = q.agent { AgentFace(agent: a, size: size, behind: kin.tint, plain: true) } else { Mark(size: size) }
    }
    private var big: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                face(26)
                Text(q.from).font(.subheadline.weight(.medium)).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                if let interval = countdown {
                    Text(timerInterval: interval, countsDown: true).font(.subheadline.monospacedDigit()).foregroundStyle(Kin.quiet).multilineTextAlignment(.trailing).frame(maxWidth: 60, alignment: .trailing)
                        .accessibilityLabel("Time left to answer")
                }
                later
            }
            if let limit {
                ScrollView { words.onGeometryChange(for: CGFloat.self) { $0.size.height } action: { tall = $0 } }
                    .frame(height: min(tall, limit)).scrollBounceBehavior(.basedOnSize)
                if tall > limit { Label("Scroll to read the full request", systemImage: "arrow.down").font(.footnote).foregroundStyle(Kin.quiet) }
            } else { words }
            if q.options.isEmpty {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { yes(44); no(44) }
                    VStack(spacing: 8) { yes(44); no(44) }
                }
            } else { picks }
            if let always = q.always {
                Button { Haptics.tick(); withAnimation(reduced ? nil : Spring.answer) { always() } } label: {
                    Text("Yes, and don’t ask again \(q.place)").font(.callout.weight(.medium)).foregroundStyle(Kin.quiet).multilineTextAlignment(.center).frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(Pressed())
            }
        }
        .padding(14)
    }
    private var picks: some View {
        VStack(spacing: 8) {
            if deliveries.busy.contains(q.id) { ProgressView("Sending answer…") }
            if let error = deliveries.errors[q.id] { Text(error).font(.footnote) }
            ForEach(Array(q.options.enumerated()), id: \.offset) { i, o in
                Button { Haptics.tick(); withAnimation(reduced ? nil : Spring.answer) { q.choose(o) } } label: { pick(o, first: i == 0) }.buttonStyle(Pressed()).disabled(deliveries.busy.contains(q.id))
            }
        }
    }
    private func pick(_ text: String, first: Bool) -> some View {
        Text(text).font(.body.weight(.medium)).multilineTextAlignment(.leading).foregroundStyle(first ? Palette.buttonText : Palette.ink).padding(.horizontal, 20).padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).background(first ? Palette.button : Palette.line, in: RoundedRectangle(cornerRadius: 25, style: .continuous)).contentShape(Rectangle())
    }
    private var words: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(q.text).headline3().accessibilityAddTraits(.isHeader)
            if !q.detail.isEmpty { Text(q.detail).font(.callout).foregroundStyle(Kin.quiet).textSelection(.enabled) }
        }
        .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
    }
    private var small: some View {
        HStack(spacing: 12) {
            face(30)
            VStack(alignment: .leading, spacing: 1) {
                Text(q.from).font(.footnote.weight(.medium)).foregroundStyle(Kin.quiet)
                Text(q.text).font(.body.weight(.medium)).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            if let a = q.agent { Button { Stage.shared.go(.agent(a.slug)) } label: { QuietLabel(text: "Answer", filled: true) }.buttonStyle(Pressed()) }
            later
        }
        .padding(.leading, 16).padding(.trailing, 10).padding(.vertical, 10)
    }
    private func yes(_ h: CGFloat) -> some View {
        Button { Haptics.tick(); withAnimation(reduced ? nil : Spring.answer) { q.accept() } } label: {
            Text(q.yes).font(.body.weight(.medium)).fixedSize(horizontal: false, vertical: true).foregroundStyle(Palette.buttonText).padding(.horizontal, 18)
                .frame(maxWidth: .infinity, minHeight: h).background(Palette.button, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed()).approvalBounds("yes")
    }
    private func no(_ h: CGFloat, short: Bool = false) -> some View {
        Button { Haptics.tick(); withAnimation(reduced ? nil : Spring.answer) { q.refuse() } } label: {
            Group {
                if short { Image(systemName: "xmark").font(.body.weight(.medium)).frame(width: h) }
                else { Text(q.no).font(.body.weight(.medium)).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 18).frame(maxWidth: .infinity) }
            }
            .frame(minHeight: h).background(Palette.line, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed()).accessibilityLabel(q.no).approvalBounds("no")
    }
}

extension Spring { static let answer = Animation.spring(response: 0.35, dampingFraction: 0.7) }

struct Pressed: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduced
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.scaleEffect(configuration.isPressed && !reduced ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.78 : 1)
            .animation(reduced ? nil : Spring.answer, value: configuration.isPressed)
    }
}

// MARK: - One turn of the talk

struct YouSaid: View {
    let text: String
    /// Who may be named in it, in a group.
    var names: [String: Kin]?
    /// Shows how it reached the agent, when that was put more clearly than you wrote it.
    var told: (() -> Void)?
    private var words: Text { names.map { Text(Mentions.tinted(AttributedString(text), $0)) } ?? Text(text) }
    var body: some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: 22, bottomLeadingRadius: 22, bottomTrailingRadius: 7, topTrailingRadius: 22, style: .continuous)
        words.padding(.horizontal, 16).padding(.vertical, 10).background(Palette.you, in: shape).contentShape(shape)
            .contextMenu {
                Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = text }
                if let told { Button("What it was told", systemImage: "text.magnifyingglass", action: told) }
            }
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
    @Environment(\.accessibilityReduceMotion) private var reduceTurnMotion
    @State private var presented = false
    @State private var whole = false
    @State private var checkingSources = false

    var body: some View {
        let steps = OwnerStep.shown(request.steps)
        VStack(alignment: .leading, spacing: 12) {
            if !request.showing.isEmpty {
                HStack(spacing: 8) { ForEach(Array(request.showing.enumerated()), id: \.offset) { _, p in Image(uiImage: p).resizable().scaledToFill().frame(width: 108, height: 78).clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous)) } }
                    .frame(maxWidth: .infinity, alignment: .trailing).accessibilityElement(children: .ignore).accessibilityLabel(request.showing.count == 1 ? "The picture you showed" : "The pictures you showed")
            }
            YouSaid(text: request.text)
                .accessibilityIdentifier("chat.owner." + request.id)
                .opacity(!presented && !reduceTurnMotion && !Fixture.on && brain.enteringTurn == request.id ? 0.72 : 1)
                .onAppear {
                    guard brain.enteringTurn == request.id else { return }
                    withAnimation(reduceTurnMotion || Fixture.on ? nil : .easeOut(duration: 0.14)) { presented = true }
                    brain.enteringTurn = nil
                }
            if let heard = request.heard { misheard(heard) }
            if request.waitingLabel != nil || ((request.running || whole) && !steps.isEmpty) {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(Array(steps.suffix(whole ? 40 : 4).enumerated()), id: \.offset) { _, s in StepRow(text: s.text, state: .done) }
                    if let progress = request.waitingLabel {
                        HStack(spacing: 8) {
                            AnswerPulse()
                            Text(verbatim: progress)
                                .font(.subheadline).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                        }
                        .accessibilityElement(children: .combine)
                        .transition(.opacity)
                    }
                }
            }
            if request.draftOnly && !request.failed {
                Label("Draft · on device", systemImage: "pencil.line").font(.caption.bold()).foregroundStyle(Palette.accent)
            }
            if !request.answer.isEmpty {
                answer.accessibilityIdentifier("chat.reply." + request.id).approvalBounds("reply").transition(.opacity)
            }
            if request.needsScreen && newest {
                Button("Share screen", systemImage: "rectangle.on.rectangle") {
                    Task {
                        do { _ = try await ScreenShare.shared.ask() }
                        catch { brain.notice = error.localizedDescription }
                    }
                }.buttonStyle(.bordered)
            }
            if request.canCheckSources && request.finished && !request.uncertain {
                if let sources = request.sources {
                    if let notice = sources.earlierResults {
                        Text(notice).font(.footnote).foregroundStyle(Palette.ink2)
                    }
                    if !sources.reply.isEmpty {
                        Text(verbatim: sources.reply).textSelection(.enabled)
                        Text("From excerpts · " + sources.author).font(.caption).foregroundStyle(Palette.ink2)
                    }
                    if let first = sources.sources.first {
                        Link(destination: first.url) { Text(verbatim: first.title).multilineTextAlignment(.leading) }
                            .frame(minHeight: 44)
                        if sources.index == .news {
                            Text(verbatim: first.detail).font(.footnote).foregroundStyle(Palette.ink2)
                        } else if sources.reply.isEmpty {
                            Text(verbatim: first.detail).font(.subheadline).textSelection(.enabled)
                            Text("Wikipedia excerpt").font(.caption).foregroundStyle(Palette.ink2)
                        }
                    }
                }
                Button(sourceLabel, systemImage: "globe") { checkingSources = true }
                    .frame(minHeight: 44).accessibilityIdentifier("chat.sources")
                    .sheet(isPresented: $checkingSources) {
                        ResearchSheet(question: request.text, active: {
                            brain.requests.contains { $0.id == request.id && $0.canCheckSources && $0.finished && !$0.uncertain }
                        }, result: Binding(get: {
                            brain.requests.first { $0.id == request.id }?.sources
                        }, set: { found in
                            if let i = brain.requests.firstIndex(where: { $0.id == request.id && $0.canCheckSources && $0.finished && !$0.uncertain }) {
                                brain.requests[i].sources = found
                            }
                        }))
                    }
            }
            if newest && request.needsModel {
                Button("Choose a model") { Stage.shared.settings("ais") }
                    .frame(minHeight: 44).accessibilityIdentifier("chat.modelRecovery")
            }
            if request.finished && !request.failed {
                let name = request.here.isEmpty ? request.answeredBy : request.here
                if !name.isEmpty {
                    let cloud = request.here.isEmpty || (request.here.hasPrefix("Screen") && !request.kept)
                    let origin = request.onComputer ? "Your computer" : cloud ? "Server" : "On device"
                    Label(name + (name.localizedCaseInsensitiveContains(origin) ? "" : " · " + origin),
                          systemImage: request.onComputer ? "desktopcomputer" : cloud ? "cloud" : "cpu")
                        .font(.caption).foregroundStyle(Palette.ink2).accessibilityLabel("Answered by " + name + ", " + origin)
                }
            }
            CardStack(cards: cards.of(task: request.task))
            if newest, !request.running { TurnActions(request: request, steps: steps.count, whole: $whole) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(reduceTurnMotion || Fixture.on ? nil : .easeOut(duration: 0.14), value: request.answer.isEmpty)
    }
    private var sourceLabel: String {
        if let sources = request.sources {
            return sources.index.service + " · " + String(sources.sources.count) + (sources.sources.count == 1 ? " source" : " sources")
        }
        return request.needsWeb ? "Search online…" : "Check sources…"
    }
    @ViewBuilder private var answer: some View {
        if request.needsWeb && !request.uncertain {
            if let sources = request.sources {
                Text((sources.index == .news ? "Headlines for “" : "Sources for “") + sources.query + "”").foregroundStyle(Palette.ink2)
            } else {
                Text(request.answer).foregroundStyle(Palette.ink2)
            }
        } else if request.failed || request.uncertain {
            VStack(alignment: .leading, spacing: 8) { Formatted(source: request.answer) }.padding(.horizontal, 16).padding(.vertical, 12)
                .background(Palette.bad.opacity(0.12), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        } else {
            Formatted(source: request.answer).padding(.trailing, 12)
                .contextMenu {
                    Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = request.reply }
                    Button("Read aloud", systemImage: "speaker.wave.2") { Voice.shared.stopSpeaking(); Voice.shared.say(Speech.plain(request.reply), kept: request.kept) }
                    ShareLink(item: request.reply)
                    Button("Change and ask again", systemImage: "pencil") { stage.edit(request.text, heard: request.spoken ? request.heard ?? request.text : nil) }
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
                case .done: Image(systemName: "checkmark").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2)
                case .now: Spinner()
                case .held: Image(systemName: "hand.raised.fill").font(.footnote).foregroundStyle(Palette.holdText)
                }
            }
            .frame(width: 22)
            Text(text).font(state == .done ? .callout : .callout.weight(.medium)).foregroundStyle(state == .done ? Palette.ink2 : Palette.ink).fixedSize(horizontal: false, vertical: true)
                .contentTransition(.opacity)
        }
        .frame(minHeight: 30).accessibilityElement(children: .combine).accessibilityAddTraits(state == .now ? .updatesFrequently : [])
    }
}

/// A faint full ring with a turning part, so it says "working" when it stands still too.
struct Spinner: View {
    var color = Palette.ink2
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

/// Under the newest answer, and only when there is something to do about it. Copy, read aloud, share and ask again are a long press away.
struct TurnActions: View {
    let request: Brain.Request, steps: Int
    @Binding var whole: Bool
    @ObservedObject private var cards = Cards.shared
    private var back: Bool { request.task.map { cards.undo[$0] != nil } ?? false }
    @ObservedObject private var book = DraftBook.shared
    private var wrong: Bool {
        request.failed && !request.uncertain && !request.needsScreen && !book.visible.contains { $0.id == request.id }
    }
    var body: some View {
        if back || wrong || steps > 0 {
            HStack(spacing: 16) {
                if back, let task = request.task {
                    Button { Haptics.tick(); cards.takeBack(task: task) } label: { Label("Undo", systemImage: "arrow.uturn.backward").font(.subheadline.weight(.medium)).foregroundStyle(Palette.ink).padding(.horizontal, 14).frame(minHeight: 36).background(Palette.line, in: Capsule()).frame(minHeight: 44).contentShape(Rectangle()) }
                }
                // Never repeats a job by itself: the first one may have run.
                if wrong { Button { Stage.shared.edit(request.text) } label: { Text("Edit draft").font(.subheadline.weight(.medium)).foregroundStyle(Palette.signal).frame(minHeight: 44).contentShape(Rectangle()) } }
                if steps > 0 { Button { withAnimation(Spring.snappy) { whole.toggle() } } label: { Text(whole ? "Hide steps" : steps == 1 ? "What I did" : "What I did, \(steps) steps").font(.subheadline).frame(minHeight: 44).contentShape(Rectangle()) } }
            }
            .buttonStyle(.plain).foregroundStyle(Palette.ink2).padding(.vertical, -6)
        }
    }
}

/// Something an agent, a group or Wingman wants you to know.
struct NewsBlock: View {
    let notice: NoticeItem
    @ObservedObject private var feed = HomeFeed.shared
    private var agent: AgentItem? { feed.agents.first { $0.slug == notice.agent && !notice.agent.isEmpty } }
    private var group: GroupItem? { feed.groups.first { $0.slug == notice.group && !notice.group.isEmpty } }
    var body: some View {
        Button(action: open) {
            HStack(alignment: .top, spacing: 14) {
                if let group { GroupFace(group: group, size: 40, behind: Palette.card, plain: true) } else if let agent { AgentFace(agent: agent, size: 40, behind: Palette.card, plain: true) } else { Mark(size: 36) }
                words
                Spacer(minLength: 0)
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(notice.kind == "problem" ? Palette.bad.opacity(0.12) : Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(agent == nil && group == nil && notice.notes.isEmpty).foregroundStyle(Palette.ink)
        .contextMenu { Button("Clear", systemImage: "xmark") { feed.dismiss([notice]) } }
    }
    private var words: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                Text(group?.name ?? agent?.name ?? "Wingman").fontWeight(.medium)
                Text(notice.at.formatted(date: .omitted, time: .shortened)).foregroundStyle(Palette.ink2)
            }
            .font(.subheadline)
            Text(notice.title).headline3().multilineTextAlignment(.leading)
            if !notice.body.isEmpty { Text(Speech.plain(notice.body)).font(.callout).foregroundStyle(Palette.ink2).lineLimit(notice.kind == "needs" ? nil : 5).multilineTextAlignment(.leading) }
        }
    }
    private func open() {
        if let group { Stage.shared.go(.group(group.slug)) } else if let agent { Stage.shared.go(.agent(agent.slug)) } else if !notice.notes.isEmpty { Notes.shared.follow(notice.notes) }
    }
}

// MARK: - The talk with Wingman

struct WingmanTalk: View {
    enum BoardPlace { case beside, over }
    let page: Page
    /// Where the board opens. Nil: the line above this talk opens it already.
    var board: BoardPlace?
    var phoneQuestions: [Question]? = nil
    var sharedSelection: Binding<String?>? = nil
    var menuInHeader = false
    var revealQuestion: UUID? = nil
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @EnvironmentObject var relay: Relay
    @ObservedObject private var stage = Stage.shared
    @ObservedObject private var feed = HomeFeed.shared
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
        let questions = phoneQuestions ?? Question.all(brain, feed)
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                // While you talk your words are the page. Until then the answer stays, and a question always does: the microphone
                // also opens by itself, and you must see what you say yes to.
                if listening, !voice.transcript.isEmpty, questions.isEmpty { SpokenWords(text: voice.transcript) } else {
                    if lines.isEmpty && questions.isEmpty { Hello(compact: page.short) }
                    if !older, count > 14 { Button("Earlier") { older = true }.font(.subheadline.weight(.medium)).buttonStyle(.plain).foregroundStyle(Palette.signal).frame(maxWidth: .infinity, minHeight: 44) }
                    ForEach(lines) { line in
                        switch line {
                        case .turn(let r): Turn(request: r, newest: r.id == newest)
                        case .news(let n): NewsBlock(notice: n)
                        case .time(let d): Text(Self.moment(d)).font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2).frame(maxWidth: .infinity).padding(.top, 6)
                        }
                    }
                    link
                    if questions.isEmpty, !brain.requests.contains(where: \.running) { SetupBlock() }
                    if !questions.isEmpty { QuestionInbox(questions: questions, sharedSelection: sharedSelection, menuInHeader: menuInHeader).id(QuestionInbox.Target.heading) }
                    if listening { SpokenWords(text: voice.transcript) }
                }
            }
            .scrollTargetLayout()
            .padding(.horizontal, page.gutter).padding(.top, 14).padding(.bottom, 10)
            .frame(maxWidth: Page.column).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.bottom)
        .defaultScrollAnchor(count == 0 && questions.isEmpty ? .center : .bottom, for: .alignment)
        .scrollPosition($place).scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        .modifier(RoomArrival(destination: .wingman))
        .modifier(ChatPosition(position: $place, newest: newest, questions: questions.map(\.id), menuInHeader: menuInHeader))
        .onChange(of: revealQuestion) { _, _ in
            guard menuInHeader, let id = sharedSelection?.wrappedValue,
                  questions.contains(where: { $0.id == id }) else { return }
            place.scrollTo(id: QuestionInbox.Target.heading, anchor: .top)
        }
        .refreshable { await brain.recover(); await feed.load() }
        .safeAreaInset(edge: .top, spacing: 0) { above }
        .safeAreaInset(edge: .bottom, spacing: 0) { WingmanDock(page: page, questionPending: !questions.isEmpty).approvalBounds("dock") }
        .task(id: fresh) { await seen(fresh) }
    }
    private var above: some View {
        VStack(spacing: 0) {
            if board != nil {
                HStack(spacing: 8) {
                    ReplyPicker()
                    Spacer(minLength: 0)
                    LiveCallButton().labelStyle(.iconOnly)
                }
                .padding(.horizontal, page.gutter).frame(maxWidth: Page.column)
                .background(Palette.page)
            }
            if let board, board == .over || !stage.board || stage.corner != .day || stage.acting { BoardStrip { stage.openBoard(beside: board == .beside) } }
            LiveStrip().padding(.horizontal, page.gutter)
        }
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
    var compact = false
    @Environment(\.dynamicTypeSize) private var type
    private var ideas: [(String, String)] {
        Alone.on ? Self.alone(LocalModels.shared.ready) : [
            ("Help me get set up", "Choose how we’ll work together"),
            ("Here’s what I’m working on: ", "Give me some background")]
    }
    var body: some View {
        VStack(spacing: 20) {
            if !compact && !type.isAccessibilitySize {
                FlightScene().frame(maxWidth: 348)
            }
            VStack(spacing: 7) {
                Text("Hi, I’m Wingman.").headline1().fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                Text(Alone.on ? "What would you like to do?" : "What would you like me to know about you?")
                    .foregroundStyle(Palette.ink2)
            }.multilineTextAlignment(.center)
            VStack(spacing: 10) {
                ForEach(Array(ideas.enumerated()), id: \.offset) { i, idea in
                    Button {
                        let kept = stage.drafts[.wingman] ?? ""
                        stage.edit(kept.isEmpty ? idea.0 : kept + " " + idea.0)
                    } label: {
                        HStack(spacing: 14) {
                            if !type.isAccessibilitySize {
                                Image(systemName: icon(i)).font(.title3.weight(.medium)).foregroundStyle(Palette.signal)
                                    .frame(width: 40, height: 40).background(Palette.raised, in: Circle())
                            }
                            VStack(alignment: .leading, spacing: 3) {
                                Text(idea.0).font(.body.weight(.medium))
                                Text(idea.1).font(.subheadline).foregroundStyle(Palette.ink2)
                            }.fixedSize(horizontal: false, vertical: true)
                            Spacer(minLength: 0)
                            Image(systemName: "arrow.up.left").foregroundStyle(Palette.ink2)
                        }
                        .multilineTextAlignment(.leading).padding(14)
                        .background(Palette.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .contentShape(Rectangle())
                    }.buttonStyle(Pressed()).hoverEffect(.highlight).accessibilityHint("Add to your draft")
                }
            }
        }
        .frame(maxWidth: 440).frame(maxWidth: .infinity).padding(.vertical, 12)
    }
    private func icon(_ i: Int) -> String {
        if !Alone.on { return i == 0 ? "slider.horizontal.3" : "pencil.line" }
        return i == 0 ? "bell" : i == 1 ? "calendar" : LocalModels.shared.ready ? "text.quote" : "percent"
    }

    /// Without a server. The first ones need no model either.
    static func alone(_ model: Bool) -> [(String, String)] {
        [("Remind me to call Mum tomorrow at 9", "It goes into your Reminders and rings on time"),
         ("What’s on my calendar tomorrow?", "Read right here and sent nowhere"),
         model ? ("Make this friendlier: I can’t come on Friday", "\(LocalModels.shared.current?.short ?? "The model") writes it, right here") : ("What’s 18% of 64?", "Sums, times and dates, right every time")]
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
            if let later { Button("Later") { withAnimation(Spring.snappy) { later() } }.font(.callout.weight(.medium)).foregroundStyle(Palette.ink2).buttonStyle(.plain).frame(minHeight: 44) }
            Button(action: act) { QuietLabel(text: button) }.buttonStyle(Pressed())
        }
        .padding(.leading, 18).padding(.trailing, 10).padding(.vertical, 10).frame(maxWidth: .infinity, minHeight: 46, alignment: .leading)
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

/// Only what stands in the way of something you asked for. Everything else that could be set up is in Settings, and nobody asks for it here.
struct SetupBlock: View {
    @EnvironmentObject var relay: Relay
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var services = Services.shared
    @ObservedObject private var updates = Updates.shared
    @ObservedObject private var models = LocalModels.shared
    /// On this device alone you can do without it. Then nobody asks again; it stays in Settings, Your AIs.
    @AppStorage("miniLater", store: SharedConfig.defaults) private var later = false
    /// An agent stands still until you sign in to this.
    private var wanted: Service? { services.list.first { $0.id == feed.wants && $0.state != "connected" } }

    var body: some View {
        let think = ThinkNote.of(bare: feed.needsAi, alone: Alone.on, ready: LocalAnswer.ready, coming: models.coming != nil, fits: models.fits(models.suggested), later: later)
        if think == .bring { NoteLine(text: "Wingman needs an AI to think with. Bring one you have.", button: "Choose") { Stage.shared.settings("ais") } }
        else if think != .none { mini }
        else if feed.paused { NoteLine(text: "Everything is paused, your agents too.", button: "Resume") { feed.resume() } }
        else if let s = wanted { signIn(s) }
        else if updates.available != nil, updates.countdown == nil { UpdateBanner() }
    }
    @ViewBuilder private var mini: some View {
        if Alone.on {
            MiniOffer(title: "For questions there is Winglet", text: "Wingman’s own small model. It runs right here, for free. The everyday things work without it.",
                     other: ("Not now", { withAnimation(Spring.snappy) { later = true } }))
        } else {
            MiniOffer(title: "Wingman needs an AI to think with", text: "Winglet, Wingman’s own small model, runs right here on this \(UIDevice.word), for free.", other: ("Bring your own", { Stage.shared.settings("ais") }))
        }
    }
    private func signIn(_ s: Service) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Connect \(s.name)").headline3()
                Text("An agent waits for it and goes on by itself.").font(.callout).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                JoinLine(service: s)
            }
            if !services.problem.isEmpty { Text(services.problem).font(.footnote).foregroundStyle(Palette.bad) }
            HStack(spacing: 10) {
                Button { services.connect(s) } label: { QuietLabel(text: services.busy == s.id ? "Opening" : "Connect", filled: true) }.disabled(!services.busy.isEmpty)
                if s.id == "gmail" { Button { Stage.shared.connect("mailbox") } label: { QuietLabel(text: "Not Gmail") } }
                Button { withAnimation(Spring.snappy) { feed.wants = "" } } label: { QuietLabel(text: "Later") }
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
        Text(text).font(.callout.weight(.medium)).lineLimit(1).foregroundStyle(filled ? Palette.buttonText : Palette.ink).padding(.horizontal, 18).frame(minHeight: 44)
            .background(filled ? Palette.button : Palette.line, in: Capsule()).contentShape(Capsule())
    }
}

// MARK: - The dock

/// Talk is the main button. Typing is the small round key beside it, and Stop is there whenever something runs.
struct Dock<Above: View>: View {
    /// Whose hand your files go to. Nil where there is nobody yet.
    var place: Place?
    /// What the button says.
    var prompt: String
    /// What the empty field says, when that is something else.
    var hint: String?
    var listening = false
    var running = false
    @Binding var typed: String
    @Binding var typing: Bool
    var level: Float = 0
    var preparing = false
    var destination: Place?
    var questionPending = false
    var talk: () -> Void
    var cancel: () -> Void
    var stop: () -> Void
    var send: () -> Void
    @ViewBuilder var above: () -> Above
    @State private var focused = false
    @State private var composing = false
    @State private var lastSubmit = Date.distantPast
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var opened = Date.distantPast
    @ObservedObject private var hand = Hand.shared
    @ObservedObject private var speech = Voice.shared
    private var clean: String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var holds: Bool { place.map { !hand.of($0).isEmpty } ?? false }
    private var busy: Bool { preparing || (place.map { hand.pending($0) } ?? false) }
    private var ready: Bool { ComposerIntent.ready(typed, files: holds, busy: busy || composing) }

    private func submit() {
        guard ready, Date().timeIntervalSince(lastSubmit) > 0.2 else { return }
        lastSubmit = Date()
        send()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            TroubleLine()
            if let draftPlace = destination ?? place, !Fixture.on {
                DraftRecovery(place: draftPlace, text: $typed, typing: $typing)
            }
            if let draft = speech.unsent, draft.place == (place ?? .wingman), !listening {
                HStack {
                    Button {
                        typed = [typed, draft.text].filter { !$0.isEmpty }.joined(separator: " ")
                        speech.unsent = nil
                        speech.problem = ""
                        typing = true
                        focused = true
                    } label: {
                        Label("Edit unsent speech", systemImage: "pencil")
                    }
                    Spacer()
                    Button("Discard") { speech.unsent = nil; speech.problem = "" }
                }.font(.subheadline).foregroundStyle(Palette.accent)
            }
            above()
            if let place { HandLine(place: place) }
            if busy { ProgressView("Preparing message…").font(.footnote) }
            HStack(alignment: .bottom, spacing: 10) {
                if typing || (!listening && hint != nil) { field } else { buttons }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .focusWingmanMessage)) { _ in
            guard !listening, !Stage.shared.quickActions else { return }
            if let owner = destination ?? place, owner != Stage.shared.at { return }
            typing = true
            focused = true
        }
        // The keyboard comes up when you open the field, not when words you left in it come back with the page.
        .onChange(of: typing, initial: true) { was, on in
            Stage.shared.typing = on
            if !on { focused = false }
            else if !was { opened = Date(); focused = true }
        }
        // An empty field folds back into the button, but not while the keyboard is still on its way up. So does one with words in
        // it while you do something in the room beside it: the keyboard belongs there next. Your words stay in the field.
        .onChange(of: focused) { _, on in
            if on { typing = true }
            if !on, clean.isEmpty || Stage.shared.inRoom, Date().timeIntervalSince(opened) > 0.7 { typing = false }
        }
    }
    @ViewBuilder private var buttons: some View {
        Button(action: talk) {
            HStack(spacing: 14) {
                Bars(level: level, live: listening, color: Palette.buttonText)
                // Beside Stop on a phone there is only place for the word itself.
                ViewThatFits(in: .horizontal) {
                    Text(listening ? "Send" : prompt).lineLimit(1).fixedSize()
                    Text(listening ? "Send" : "Talk").lineLimit(1)
                }
                .font(.body.weight(.medium))
            }
            .foregroundStyle(Palette.buttonText).padding(.horizontal, 20).frame(maxWidth: .infinity, minHeight: 48, alignment: .leading).background(Palette.button, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed()).accessibilityLabel(listening ? "Finish and send" : prompt)
        if listening { key("xmark", "Cancel", act: cancel) }
        if running { // also while it listens: the microphone may have opened by itself
            Button(action: stop) {
                Text("Stop").font(.body.weight(.medium)).foregroundStyle(Palette.ink).padding(.horizontal, 20).frame(minHeight: 48).background(Palette.you, in: Capsule()).contentShape(Capsule())
            }
            .buttonStyle(Pressed()).keyboardShortcut(.escape, modifiers: [])
        }
        if !listening { key(clean.isEmpty ? "keyboard" : "pencil.line", clean.isEmpty ? "Type" : "Go on writing") { typing = true } }
    }
    private func key(_ icon: String, _ label: String, act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: icon).font(.title3.weight(.medium)).foregroundStyle(Palette.ink).frame(width: 48, height: 48).background(Palette.you, in: Circle()).contentShape(Circle()) }
            .buttonStyle(Pressed()).hoverEffect(.highlight).help(label).accessibilityLabel(label)
    }
    @ViewBuilder private var field: some View {
        HStack(alignment: .bottom, spacing: 4) {
            if let place { GiveKey(place: place).padding(.leading, 8) }
            ComposerField(text: $typed, focused: $focused, hint: hint ?? prompt, submit: {
                // A typed “yes” can be routed to a live approval. Require a deliberate tap here.
                if questionPending {
                    if ready { Brain.shared.notice = "Question open. Tap Send to send this draft." }
                    return
                }
                submit()
                if !listening { typing = true; focused = true }
            }, composing: $composing, place: destination ?? place, questionPending: questionPending)
                .overlay(alignment: .leading) {
                    if typed.isEmpty {
                        ViewThatFits(in: .horizontal) {
                            Text(hint ?? prompt).fixedSize()
                            Text("Message").lineLimit(1)
                        }.foregroundStyle(Palette.ink2)
                            .allowsHitTesting(false).accessibilityHidden(true)
                    }
                }
                .frame(minHeight: 54)
                .padding(.leading, place == nil ? 18 : 2)
                .frame(maxWidth: .infinity)
            Button {
                guard !busy, !composing, Date().timeIntervalSince(lastSubmit) > 0.2 else { return }
                if ready { submit() } else { typing = false; focused = false; talk() }
            } label: {
                Image(systemName: busy ? "hourglass" : composing ? "keyboard" : ready ? "arrow.up" : "mic.fill")
                    .font(.title3.weight(.semibold)).foregroundStyle(.white).frame(width: 44, height: 44)
                    .background(LinearGradient(colors: ready ? [Color(hex: 0x4766FF), Color(hex: 0x273DCC)] : [Color(hex: 0x405075), Color(hex: 0x283659)], startPoint: .topLeading, endPoint: .bottomTrailing), in: Circle())
                    .contentShape(Circle())
                    .contentTransition(reduced ? .identity : .symbolEffect(.replace))
                    .animation(reduced ? nil : .easeOut(duration: 0.12), value: ready)
            }
            .disabled(busy || composing)
            .buttonStyle(Pressed()).hoverEffect(.highlight).help(busy ? "Preparing message" : ready ? "Send • Return. Shift-Return for a new line" : "Talk")
                .padding(5).accessibilityLabel(busy ? "Preparing message" : composing ? "Finish typing" : ready ? "Send" : "Talk")
        }
        .background(focused ? Palette.raised : Palette.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 26, style: .continuous)
            .strokeBorder(focused ? Palette.accent : Palette.line, lineWidth: focused ? 1.6 : 1).allowsHitTesting(false) }
        .shadow(color: Palette.accent.opacity(focused ? 0.12 : 0), radius: 10, y: 3)
        .animation(reduced ? nil : .easeOut(duration: 0.12), value: focused)
        .accessibilityIdentifier("chat.composer")
        if running { Button(action: stop) { Image(systemName: "stop.fill").font(.title3).foregroundStyle(Palette.ink).frame(width: 48, height: 48).background(Palette.you, in: Circle()) }.buttonStyle(Pressed()).keyboardShortcut(.escape, modifiers: []).accessibilityLabel("Stop") }
    }
}

/// Seven bars that follow your voice.
struct Bars: View {
    let level: Float, live: Bool, color: Color
    private let shape: [CGFloat] = [0.42, 0.66, 1, 0.58, 0.86, 0.5, 0.34]
    private func high(_ i: Int) -> CGFloat {
        let loud = CGFloat(min(max(level, 0), 1))
        let part: CGFloat = live ? 0.45 + loud * 0.9 : 0.85
        return max(5, 20 * shape[i] * part)
    }
    var body: some View {
        HStack(spacing: 4) { ForEach(shape.indices, id: \.self) { i in Capsule().fill(color).frame(width: 3, height: high(i)) } }
        .frame(height: 27).animation(Spring.snappy, value: level).accessibilityHidden(true)
    }
}

/// Talking and typing to Wingman, with the modes that change what happens to your words.
struct WingmanDock: View {
    let questionPending: Bool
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
    /// Dictation and ChatGPT are for the talk with Wingman. 
    private var dictates: Bool { flowMode && before.isEmpty }
    private var asksGPT: Bool { codex && before.isEmpty }
    /// Worth saying only where there is a server that would hear it otherwise.
    private var kept: Bool { here && !Alone.on }

    /// The page may be drawn anew at any time, so what you had not sent comes from the stage.
    init(page: Page, prompt: String = "Talk to Wingman", before: String = "", questionPending: Bool = false) {
        self.questionPending = questionPending
        self.page = page; self.prompt = prompt; self.before = before
        let kept = Stage.shared.drafts[before.isEmpty ? .wingman : .new] ?? ""
        _typed = State(wrappedValue: kept); _typing = State(wrappedValue: !kept.isEmpty)
        _jpeg = State(wrappedValue: before.isEmpty ? Stage.shared.photo : nil)
    }

    var body: some View {
        Dock(place: before.isEmpty && !Alone.on ? .wingman : nil, prompt: dictates ? "Dictate" : asksGPT ? "Ask ChatGPT" : prompt, hint: dictates || asksGPT || !before.isEmpty ? nil : "Message Wingman", listening: listening, running: voice.speaking || brain.requests.contains(where: \.running), typed: $typed, typing: $typing, level: voice.level, preparing: picture != nil && jpeg == nil, destination: place,
             questionPending: before.isEmpty && !dictates && !asksGPT && !here && (questionPending || !brain.pressing.isEmpty),
             talk: { typing = false; stage.listen(for: nil, before: listening ? stage.before : before) }, cancel: { voice.cancelCommand() }, stop: { Haptics.tick(); voice.stopSpeaking(); brain.stop() }, send: send) { modes }
            .padding(.horizontal, page.gutter).padding(.vertical, 8).frame(maxWidth: Page.column).frame(maxWidth: .infinity)
            .background { Palette.page.ignoresSafeArea(edges: .bottom) }
            .contextMenu { if !typing { options } } // while you type, touch and hold belongs to the text
            .onChange(of: stage.draft, initial: true) { _, now in if let now { typed = now; typing = true; stage.draft = nil } }
            .onChange(of: typed) { _, now in stage.drafts[place] = now }
            .onChange(of: jpeg) { _, now in if before.isEmpty { stage.photo = now } }
            .task(id: picture) { await prepare() }
    }
    @ViewBuilder private var options: some View {
        Toggle(isOn: Binding(get: { speak != .never }, set: { speak = $0 ? .spoke : .never; if !$0 { voice.stopSpeaking() } })) { Label("Spoken answers", systemImage: "speaker.wave.2") }
        if !Alone.on {
            if LocalAnswer.ready { Toggle(isOn: Binding(get: { here }, set: { enabled in
                if enabled { SharedConfig.defaults.set(false, forKey: LocalAnswer.computerKey); codex = false }
                here = enabled
            })) { Label("Private, on this device", systemImage: "lock") } }
            Toggle(isOn: $flowMode) { Label("Dictation", systemImage: "text.cursor") }
        }
        if brain.requests.contains(where: { !$0.running }) { Button("Clear this talk", systemImage: "eraser") { withAnimation(Spring.snappy) { brain.startOver() } } }
    }
    @ViewBuilder private var modes: some View {
        if before.isEmpty { ShareStatus() }
        if before.isEmpty && !asksGPT && (picture != nil || jpeg != nil) {
            Button("Remove ChatGPT photo", systemImage: "xmark.circle") { picture = nil; jpeg = nil }
                .frame(minHeight: 44)
        }
        if asksGPT || dictates || kept {
            HStack(spacing: 8) {
                if asksGPT {
                    PhotosPicker(selection: $picture, matching: .images) { Chip(text: jpeg == nil ? "Add a photo" : "Photo added", icon: "photo") }
                    Button { codex = false; picture = nil; jpeg = nil } label: { Chip(text: "ChatGPT", icon: "xmark") }
                }
                if kept, !asksGPT { Button { here = false } label: { Chip(text: LocalAnswer.selection.source == .computer ? "My computer" : "Private, on this device", icon: "lock.fill") }.accessibilityHint("Turns it off") }
                if dictates { Button { flowMode = false } label: { Chip(text: "Dictation", icon: "text.cursor") }.accessibilityHint("Turns it off") }
                Spacer(minLength: 0)
                if dictates, !brain.lastFlow.isEmpty { Button("Copy result") { UIPasteboard.general.string = brain.lastFlow }.font(.footnote.weight(.medium)).foregroundStyle(Palette.signal) }
            }
            .buttonStyle(.plain)
            if dictates, !brain.lastFlowNote.isEmpty { Text(brain.lastFlowNote).font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
        }
    }
    private func send() {
        guard (picture == nil && jpeg == nil) || (asksGPT && !dictates && !here) else {
            brain.notice = "Choose ChatGPT or remove the photo before sending."
            return
        }
        if before.isEmpty, !Hand.shared.of(.wingman).isEmpty {
            guard !dictates, !asksGPT else { brain.notice = "Switch to regular chat or remove the attached files first."; return }
            let words = typed
            if Hand.shared.give(words, on: .wingman, accepted: {
                if typed == words { typed = "" }
                if stage.drafts[.wingman] == words { stage.drafts[.wingman] = "" }
            }) { Haptics.tick(); return }
        }
        guard !clean.isEmpty, picture == nil || jpeg != nil else { return }
        if dictates { brain.dictate(clean) } else {
            if let heard = stage.correcting { Vocabulary.shared.learn(heard: heard, edited: clean) }
            if before.isEmpty {
                guard brain.submitEditor(clean, original: typed, codex: asksGPT, jpeg: jpeg) else { return }
            } else {
                guard brain.submitDraft(before + clean, original: typed, place: place) != nil else { return }
            }
        }
        Haptics.tick()
        typed = ""; stage.correcting = nil; picture = nil; jpeg = nil
        stage.drafts[place] = "" // here too: the page may be gone before the field says so
        if before.isEmpty { stage.photo = nil }
        if !before.isEmpty { stage.go(.wingman) }
    }
    private func prepare() async {
        guard let selected = picture else { return }
        let book = DraftBook.shared
        jpeg = nil
        let data = try? await selected.loadTransferable(type: Data.self)
        guard !Task.isCancelled, picture == selected, book === DraftBook.shared else { return }
        let resized = await Task.detached(priority: .userInitiated) { data.flatMap(WingmanPhoto.jpeg) }.value
        guard !Task.isCancelled, picture == selected, book === DraftBook.shared else { return }
        jpeg = resized
        if jpeg == nil { picture = nil; brain.notice = "Couldn’t prepare that image. Try another photo." }
    }
}

struct Chip: View {
    let text: String, icon: String
    var body: some View {
        Label(text, systemImage: icon).font(.footnote.weight(.medium)).padding(.horizontal, 14).frame(minHeight: 34).background(Palette.you, in: Capsule()).frame(minHeight: 44).contentShape(Rectangle())
    }
}

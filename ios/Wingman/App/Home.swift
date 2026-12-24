// Home: one panel. Ask at the top, watch it work underneath, stop it any time. Wingman decides what to do
// now and what to run in the background.
import SwiftUI
import PhotosUI

// MARK: - Feed

struct NeedItem: Identifiable, Equatable { let id: Int; let ids: [Int]; let text: String }
struct DoneItem: Identifiable, Equatable { let id: Int; let text: String }
struct WorkItem: Identifiable, Equatable { let id: Int; let title: String; let status: String; let step: String; var started = Date(); var steps: [StepLine] = [] }

/// What the brain is doing and what it needs from you: open asks, finished work and active runs.
@MainActor
final class HomeFeed: ObservableObject {
    static let shared = HomeFeed()
    @Published var needs: [NeedItem] = []
    @Published var done: [DoneItem] = []
    @Published var work: [WorkItem] = []
    @Published var problem = ""
    @Published var busy: Set<Int> = []
    var frozen = false

    func load() async {
        guard !frozen, SharedConfig.configured else { return }
        do {
            let reports = try await SharedConfig.get("/v1/reports") as? [String: Any] ?? [:]
            let queue = try await SharedConfig.get("/v1/queue?n=12&active=1") as? [[String: Any]] ?? []
            var seen: [String: Int] = [:]
            var asks: [NeedItem] = []
            for row in reports["needs"] as? [[String: Any]] ?? [] {
                guard let id = row["id"] as? Int, let text = row["text"] as? String else { continue }
                let key = text.lowercased()
                if let at = seen[key] { asks[at] = NeedItem(id: asks[at].id, ids: asks[at].ids + [id], text: asks[at].text) }
                else { seen[key] = asks.count; asks.append(NeedItem(id: id, ids: [id], text: text)) }
            }
            needs = asks
            done = (reports["done"] as? [[String: Any]] ?? []).compactMap { row in
                guard let id = row["id"] as? Int, let text = row["text"] as? String else { return nil }
                return DoneItem(id: id, text: text)
            }
            work = queue.compactMap { row in
                guard let id = row["id"] as? Int, let status = row["status"] as? String, status == "running" || status == "queued" else { return nil }
                let waiting = row["waiting"] as? String == "device" ? "Waiting for your device" : status == "queued" ? "Queued" : "Working"
                return WorkItem(id: id, title: row["title"] as? String ?? "Background job", status: status,
                                step: row["last_step"] as? String ?? waiting, started: Date(timeIntervalSince1970: (row["ts"] as? Double ?? 0) / 1000))
            }
            for i in work.indices.prefix(3) where work[i].status == "running" {
                guard let log = (try? await SharedConfig.get("/v1/queue/\(work[i].id)") as? [String: Any])?["log"] as? [[String: Any]], work.indices.contains(i) else { continue }
                work[i].steps = log.suffix(5).compactMap { row in
                    guard let text = row["text"] as? String, let ts = row["ts"] as? Double else { return nil }
                    return StepLine(text: text, at: Date(timeIntervalSince1970: ts / 1000))
                }
            }
            problem = ""
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }

    func dismiss(_ need: NeedItem) {
        needs.removeAll { $0.id == need.id }
        guard !frozen else { return }
        Task {
            for id in need.ids { _ = try? await SharedConfig.post("/v1/reports/\(id)") }
        }
    }

    func stop(_ item: WorkItem) {
        busy.insert(item.id)
        Task {
            defer { busy.remove(item.id) }
            if !frozen { _ = try? await SharedConfig.post("/v1/queue/\(item.id)/cancel") }
            work.removeAll { $0.id == item.id }
            await load()
        }
    }
}

// MARK: - Updates

/// Checks the published SideStore source for a newer build than this one.
@MainActor
final class Updates: ObservableObject {
    static let shared = Updates()
    static let source = "https://github.com/Clujkeebs/Wingman-AI/releases/download/ios-latest/source.json"
    @Published var available: String?
    private var checked = Date.distantPast

    func check() async {
        guard !Fixture.on, Date().timeIntervalSince(checked) > 600, let url = URL(string: Self.source) else { return }
        checked = Date()
        guard let (data, _) = try? await URLSession.shared.data(from: url),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let app = (root["apps"] as? [[String: Any]])?.first(where: { $0["name"] as? String == "Wingman" }),
              let latest = (app["versions"] as? [[String: Any]])?.first,
              let build = Int(latest["buildVersion"] as? String ?? "") else { return }
        let mine = Int(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "") ?? 0
        available = build > mine ? (latest["version"] as? String ?? "A new version") : nil
    }
}

// MARK: - Rich text

enum Rich {
    /// Markdown links and bare URLs become tappable.
    static func text(_ s: String) -> AttributedString {
        var out = (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
        let plain = String(out.characters)
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return out }
        for match in detector.matches(in: plain, range: NSRange(plain.startIndex..., in: plain)) {
            guard let url = match.url, let range = Range(match.range, in: plain) else { continue }
            let start = plain.distance(from: plain.startIndex, to: range.lowerBound)
            let length = plain.distance(from: range.lowerBound, to: range.upperBound)
            let lower = out.characters.index(out.startIndex, offsetBy: start)
            let upper = out.characters.index(lower, offsetBy: length)
            if out[lower..<upper].link == nil { out[lower..<upper].link = url }
        }
        return out
    }
}

// MARK: - Home

struct HomeView: View {
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @EnvironmentObject var bubble: Bubble
    @EnvironmentObject var relay: Relay
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var assistant = AssistantState.shared
    @ObservedObject private var links = LinkRouter.shared
    @ObservedObject private var updates = Updates.shared
    @ObservedObject private var control = DeviceControl.shared
    @ObservedObject private var pairing = Pairing.shared
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var typed = ""
    @State private var showSettings = false
    @State private var showActivity = false
    @State private var showReview = false
    @State private var showTalk = false
    @State private var showDevice = false
    @State private var earlier = false
    @State private var picture: PhotosPickerItem?
    @State private var jpeg: Data?
    @State private var preparing = false
    @State private var resuming = false
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var codex = false
    @AppStorage("speakWhen") private var speak = Speech.When.spoke
    @FocusState private var editing: Bool

    private var listening: Bool { voice.mode == .command }
    private var running: [Brain.Request] { brain.requests.filter { !$0.finished && !$0.uncertain } }
    private var busy: Bool { !running.isEmpty || !feed.work.isEmpty }
    /// Only what is truly waiting on you. Wingman's own reminders are listed, not announced.
    private var asks: Int { brain.confirms.count + brain.rules.count }
    private var clean: String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var mood: Mood {
        if listening { return .listening }
        if !brain.confirms.isEmpty { return .waiting }
        if let now = running.first { return now.steps.count > (now.spoken ? 1 : 0) ? .working : .thinking }
        if !brain.connected { return .paused }
        if feed.work.contains(where: { $0.status == "running" }) { return .working }
        if let last = brain.requests.first, let ended = last.ended, Date().timeIntervalSince(ended) < 60 { return last.failed ? .error : .done }
        return .idle
    }

    /// Never "Ready" while something is held back or out of date.
    private var word: String {
        guard mood == .idle || mood == .done else { return mood.word }
        return assistant.paused ? "Paused" : feed.problem.isEmpty ? mood.word : "Out of date"
    }

    var body: some View {
        NavigationStack {
            GeometryReader { geo in
                let roomy = geo.size.width >= 700
                VStack(spacing: 0) {
                    HStack(spacing: roomy ? 28 : 18) {
                        Button { startTalking() } label: { Companion(mood: mood, level: voice.level, size: roomy ? 84 : 54).contentShape(Rectangle()) }
                            .buttonStyle(.plain).accessibilityLabel("Talk to Wingman")
                        // The floating bubble grows out of this tile. iOS only starts it from something you can really see.
                        BubbleLayerView().frame(width: 240, height: 68).clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous)).accessibilityHidden(true)
                    }
                    .padding(.vertical, roomy ? 34 : 18).frame(maxWidth: .infinity)
                    panel
                        .frame(maxWidth: roomy ? 680 : .infinity, maxHeight: .infinity, alignment: .top)
                        .background(Palette.page)
                        .clipShape(UnevenRoundedRectangle(topLeadingRadius: 24, bottomLeadingRadius: roomy ? 24 : 0, bottomTrailingRadius: roomy ? 24 : 0, topTrailingRadius: 24, style: .continuous))
                        .shadow(color: .black.opacity(roomy ? 0.18 : 0.08), radius: 18, y: 10)
                        .padding(.bottom, roomy ? 28 : 0)
                        .ignoresSafeArea(.container, edges: roomy ? [] : .bottom)
                }
                .frame(maxWidth: .infinity)
            }
            .background { Sky() }
            .toolbar(.hidden, for: .navigationBar)
            .sheet(isPresented: $showSettings) { SetupView(close: { showSettings = false }, onDone: { Wiring.start() }) }
            .fullScreenCover(isPresented: $showTalk) { TalkView() }
            .sheet(isPresented: $showDevice) { sheet($showDevice) { DeviceControlView() } }
            .sheet(isPresented: $showReview) { sheet($showReview) { ReviewView(groups: Fixture.review) } }
            .onAppear {
                switch Fixture.scene {
                case "talk", "listen": showTalk = true
                case "device", "pair": showDevice = true
                case "settings", "connections": showSettings = true
                case "review": showReview = true
                default: break
                }
            }
            .sheet(isPresented: $showActivity) { NavigationStack { RunsView(close: { showActivity = false }) } }
            .task(id: picture) { await prepareImage() }
            .task(id: phase) {
                guard phase == .active else { return }
                await assistant.refresh()
                await updates.check()
                while !Task.isCancelled {
                    await feed.load()
                    do { try await Task.sleep(for: .seconds(busy ? 4 : 25)) } catch { return }
                }
            }
            .onChange(of: brain.requests.filter(\.finished).count) { _, _ in Task { await feed.load() } }
            .tint(Palette.signal)
        }
        .connectPrompt(links) { Wiring.start() }
    }

    private func sheet<Content: View>(_ open: Binding<Bool>, @ViewBuilder _ content: () -> Content) -> some View {
        NavigationStack { content().toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { open.wrappedValue = false } } } }
    }

    // MARK: The panel

    private var panel: some View {
        VStack(spacing: 0) {
            header.padding(.horizontal, 18).padding(.top, 14)
            composer.padding(.horizontal, 18).padding(.top, 12).padding(.bottom, 16)
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    notices
                    held
                    now
                    background
                    if !quiet { reminders; finished }
                    earlierSection
                    if quiet { hint; reminders; finished }
                    setup
                }
                .padding(18).padding(.bottom, 24).frame(maxWidth: 680).frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await brain.recover(); await feed.load() }
        }
        .foregroundStyle(Palette.ink)
    }

    private var quiet: Bool { brain.requests.isEmpty && feed.work.isEmpty && asks == 0 }

    private var header: some View {
        HStack(spacing: 4) {
            Text("Wingman").font(.title3.weight(.semibold))
            Spacer(minLength: 8)
            HStack(spacing: 7) {
                Circle().fill(word == mood.word ? mood.dot : Palette.hold).frame(width: 9, height: 9)
                Text(word).font(.subheadline.weight(.medium)).foregroundStyle(Palette.ink2).lineLimit(1)
            }
            .padding(.trailing, 6).accessibilityElement(children: .combine)
            if !brain.requests.isEmpty { icon("square.and.pencil", "Start over") { withAnimation(Spring.snappy) { brain.startOver() } } }
            icon("clock", "Activity") { showActivity = true }
            icon(speak == .never ? "speaker.slash" : "speaker.wave.2", speak == .never ? "Turn spoken answers on" : "Mute spoken answers") {
                speak = speak == .never ? .spoke : .never
                if speak == .never { voice.stopSpeaking() }
            }
            icon("gearshape", "Settings") { showSettings = true }
        }
    }
    private func icon(_ name: String, _ label: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: name).font(.body).foregroundStyle(Palette.ink2).frame(width: 40, height: 44).contentShape(Rectangle()) }
            .buttonStyle(.plain).accessibilityLabel(label)
    }

    @ViewBuilder private var held: some View {
        if assistant.paused {
            strip("Agents are paused", "Background work waits. What you ask here still gets done.", resuming ? "Resuming…" : "Resume") {
                resuming = true
                Task {
                    defer { resuming = false }
                    do { _ = try await SharedConfig.post("/v1/say?json=1", ["text": "resume autopilot"]); await assistant.refresh(); await feed.load() }
                    catch { brain.notice = "Couldn’t resume. " + error.localizedDescription }
                }
            }
        }
        if !feed.problem.isEmpty { strip("Couldn’t refresh", feed.problem, "Retry") { Task { await feed.load(); await assistant.refresh() } } }
    }
    private func strip(_ title: String, _ detail: String, _ button: String, _ act: @escaping () -> Void) -> some View {
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.body.weight(.semibold))
                Text(detail).font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            Button(button, action: act).buttonStyle(.bordered).buttonBorderShape(.capsule).font(.subheadline.weight(.semibold)).disabled(resuming)
        }
        .padding(16).plate()
    }

    /// The task in hand, with whatever needs your OK inside it.
    @ViewBuilder private var now: some View {
        if !running.isEmpty || asks > 0 {
            VStack(alignment: .leading, spacing: 10) {
                SectionTitle("Now", count: nil)
                ForEach(running) { r in
                    RunCard(title: r.text, started: r.started, steps: r.steps.isEmpty ? [StepLine(text: "Thinking", at: r.started)] : r.steps, waiting: !brain.confirms.isEmpty, stop: { brain.stop() }) {
                        if !r.reply.isEmpty { Formatted(source: r.reply) }
                    }
                }
                decisions
            }
        }
    }

    /// One true line about what works right now.
    private var hint: some View {
        Text(relay.runnerUp ? "Try “Open Notes”, or ask for something bigger. Long jobs carry on in the background."
             : "Ask for an answer, a page, a fix or some research. Long jobs carry on in the background.")
            .font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private var earlierSection: some View {
        let past = brain.requests.filter { $0.finished || $0.uncertain }
        if !past.isEmpty {
            let shown = earlier ? past : Array(past.prefix(3))
            VStack(alignment: .leading, spacing: 10) {
                SectionTitle(running.isEmpty ? "Latest" : "Earlier", count: nil)
                ForEach(shown) { request in
                    Exchange(request: request, open: request.id == past.first?.id && running.isEmpty) {
                        codex = request.codex
                        flowMode = false
                        typed = request.text
                        editing = true
                    }
                }
                if past.count > shown.count {
                    Button("Show \(past.count - shown.count) more") { withAnimation(Spring.snappy) { earlier = true } }.font(.subheadline.weight(.semibold)).padding(.vertical, 6)
                }
            }
        }
    }

    @ViewBuilder private var setup: some View {
        if !relay.runnerUp {
            Button { showDevice = true } label: {
                Group {
                    if control.busy.isEmpty {
                        HStack(spacing: 14) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(pairing.paired || control.mounted ? "Open iCTRL Runner" : "Let Wingman use your apps").font(.body.weight(.semibold))
                                Text(pairing.paired || control.mounted ? "It has stopped, so Wingman can’t use other apps." : "Set it up once").font(.footnote).foregroundStyle(Palette.ink2)
                            }
                            Spacer(minLength: 8)
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2)
                        }
                    } else { ControlProgress() }
                }
                .multilineTextAlignment(.leading).padding(16).contentShape(Rectangle()).plate()
            }
            .buttonStyle(.plain)
            .task { await pairing.check() }
        }
    }

    private func updateBanner(_ version: String) -> some View {
        HStack(spacing: 14) {
            Image(systemName: "arrow.down.circle.fill").font(.title2)
            VStack(alignment: .leading, spacing: 2) {
                Text("Wingman \(version) is ready").font(.subheadline.weight(.semibold))
                Text("Open SideStore and tap Update. Your setup stays.").font(.footnote).foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            Button("Open") { if let url = URL(string: "sidestore://") { openURL(url) } }
                .buttonStyle(.borderedProminent).controlSize(.small)
        }
        .padding(14).plate()
    }

    @ViewBuilder private var notices: some View {
        if let version = updates.available { updateBanner(version) }
        if !brain.notice.isEmpty || !voice.problem.isEmpty || !voice.speechProblem.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                if !brain.notice.isEmpty { Button { brain.notice = "" } label: { Label(brain.notice, systemImage: "xmark.circle.fill") } }
                if !voice.problem.isEmpty { Label(voice.problem, systemImage: "mic.slash") }
                if !voice.speechProblem.isEmpty { Button { voice.speechProblem = "" } label: { Label(voice.speechProblem, systemImage: "speaker.slash") } }
            }
            .font(.callout.weight(.medium)).foregroundStyle(.orange).multilineTextAlignment(.leading)
        }
    }

    // MARK: Needs you

    @ViewBuilder private var decisions: some View {
        ForEach(brain.confirms) { c in
            Decision(kind: "Approve this?", text: c.text, detail: c.because.joined(separator: " "),
                     yes: "Approve", no: "Decline") { brain.answer(c, true) } decline: { brain.answer(c, false) }
        }
        ForEach(brain.rules) { r in
            Decision(kind: "Keep this rule?", text: r.text, detail: r.effect == "block" ? "Wingman will refuse this from now on." : "Wingman will ask first from now on.",
                     yes: "Keep rule", no: "Discard") { brain.answer(r, true) } decline: { brain.answer(r, false) }
        }
    }

    /// Wingman's own notes to you. A long pile goes to one screen where it can be cleared at once.
    @ViewBuilder private var reminders: some View {
        if !feed.needs.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                SectionTitle("Notes from Wingman", count: feed.needs.count)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(feed.needs.prefix(2).enumerated()), id: \.element.id) { index, need in
                        if index > 0 { Divider().padding(.leading, 14) }
                        NeedRow(need: need) { withAnimation(.snappy) { feed.dismiss(need) } }
                    }
                    Divider().padding(.leading, 14)
                    Button { showReview = true } label: {
                        Text(feed.needs.count > 2 ? "See all \(feed.needs.count) and clear" : "Review what Wingman started").font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity, alignment: .leading).padding(14).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
                .plate()
            }
        }
    }

    // MARK: Working on

    @ViewBuilder private var background: some View {
        if !feed.work.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                SectionTitle("In the background", count: nil)
                ForEach(feed.work) { item in
                    RunCard(title: item.title, started: item.started, steps: item.steps.isEmpty ? [StepLine(text: item.step, at: item.started)] : item.steps,
                            stop: feed.busy.contains(item.id) ? nil : { feed.stop(item) })
                }
            }
        }
    }

    @ViewBuilder private var finished: some View {
        if !feed.done.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                SectionTitle("Done today", count: nil)
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(feed.done.prefix(4)) { item in
                        Label { Text(item.text).font(.subheadline).lineLimit(3) } icon: { Image(systemName: "checkmark").font(.footnote.weight(.bold)).foregroundStyle(.green) }
                    }
                }
                .padding(14).frame(maxWidth: .infinity, alignment: .leading).plate()
            }
        }
    }

    // MARK: Composer

    private var composer: some View {
        VStack(spacing: 10) {
            if codex || flowMode {
                HStack(spacing: 8) {
                    if codex {
                        Menu {
                            Button("New ChatGPT conversation", systemImage: "plus.bubble") { picture = nil; jpeg = nil; brain.newChat() }
                            Button("Turn off ChatGPT answers", systemImage: "xmark") { codex = false; picture = nil; jpeg = nil }
                        } label: { ModeChip(title: "ChatGPT answers", icon: "sparkles") }
                    }
                    if flowMode {
                        Button { flowMode = false } label: { ModeChip(title: "Dictation", icon: "text.cursor") }
                    }
                    Spacer()
                }
            }
            if flowMode, !brain.lastFlow.isEmpty {
                HStack {
                    Text(brain.lastFlowNote.isEmpty ? brain.lastFlow : brain.lastFlowNote).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                    Spacer()
                    Button("Copy") { UIPasteboard.general.string = brain.lastFlow }.font(.footnote.weight(.semibold))
                }
            }
            if codex, picture != nil {
                HStack(spacing: 12) {
                    if let jpeg, let preview = UIImage(data: jpeg) {
                        Image(uiImage: preview).resizable().scaledToFill().frame(width: 44, height: 44).clipShape(RoundedRectangle(cornerRadius: 10))
                        Text("Sent with your next question").font(.footnote).foregroundStyle(.secondary)
                    } else { ProgressView().controlSize(.small); Text("Preparing image…").font(.footnote) }
                    Spacer()
                    Button("Remove") { picture = nil; jpeg = nil }.font(.footnote)
                }
            }
            HStack(alignment: .center, spacing: 12) {
                Button { listening ? voice.talk() : startTalking() } label: {
                    Image(systemName: listening ? "stop.fill" : "mic.fill").font(.title3.weight(.semibold)).foregroundStyle(Palette.accent)
                        .frame(width: 46, height: 46).background(Palette.raised, in: Circle())
                        .overlay(Circle().strokeBorder(Palette.accent, lineWidth: 2 + CGFloat(listening ? voice.level * 4 : 0)))
                }
                .buttonStyle(.plain).accessibilityLabel(listening ? "Finish and send" : "Talk")
                if listening {
                    Text(voice.transcript.isEmpty ? "Listening" : voice.transcript).foregroundStyle(voice.transcript.isEmpty ? Palette.ink2 : Palette.ink)
                        .lineLimit(5).frame(maxWidth: .infinity, alignment: .leading)
                    Button { voice.cancelCommand() } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(Palette.ink2).frame(width: 40, height: 44) }
                        .buttonStyle(.plain).accessibilityLabel("Cancel")
                } else {
                    TextField(flowMode ? "Dictate or paste text to clean up" : codex ? "Ask ChatGPT" : "Ask Wingman to do something", text: $typed, axis: .vertical)
                        .font(.body).lineLimit(1...6).focused($editing).submitLabel(.send)
                        .onChange(of: typed) { _, t in if t.hasSuffix("\n") { typed = String(t.dropLast()); send() } } // Return sends
                    if codex {
                        PhotosPicker(selection: $picture, matching: .images) { Image(systemName: "photo").foregroundStyle(Palette.ink2).frame(width: 36, height: 44) }
                            .accessibilityLabel("Attach a screenshot or photo")
                    }
                    if !clean.isEmpty {
                        Button(action: send) {
                            Image(systemName: "arrow.up").font(.body.weight(.bold)).foregroundStyle(.white).frame(width: 40, height: 40).background(Palette.accentDeep, in: Circle())
                        }
                        .buttonStyle(.plain).disabled(preparing || (picture != nil && jpeg == nil)).accessibilityLabel("Send")
                    }
                }
            }
            .padding(8).plate().overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Palette.line))
        }
    }

    private func startTalking() {
        editing = false
        if flowMode { voice.talk() } else { showTalk = true }
    }

    private func send() {
        guard !clean.isEmpty, !preparing, picture == nil || jpeg != nil else { return }
        if flowMode { brain.dictate(clean) } else { brain.say(clean, codex: codex, jpeg: codex ? jpeg : nil) }
        Haptics.tick()
        typed = ""; editing = false; picture = nil; jpeg = nil
    }

    private func prepareImage() async {
        jpeg = nil
        guard let selected = picture else { preparing = false; return }
        preparing = true
        let data = try? await selected.loadTransferable(type: Data.self)
        let resized = await Task.detached(priority: .userInitiated) { data.flatMap(WingmanPhoto.jpeg) }.value
        guard !Task.isCancelled, picture == selected else { return }
        preparing = false
        jpeg = resized
        if jpeg == nil { picture = nil; brain.notice = "Couldn’t prepare that image. Try another photo." }
    }
}

// MARK: - Pieces

struct SectionTitle: View {
    let title: String
    let count: Int?
    init(_ title: String, count: Int?) { self.title = title; self.count = count }
    var body: some View {
        HStack(spacing: 8) {
            Text(title).font(.subheadline.weight(.medium)).foregroundStyle(Palette.ink2)
            if let count, count > 0 {
                Text("\(count)").font(.footnote.weight(.semibold)).monospacedDigit()
                    .padding(.horizontal, 7).padding(.vertical, 2)
                    .background(.secondary.opacity(0.25), in: Capsule())
            }
        }
        .accessibilityAddTraits(.isHeader)
    }
}

struct Decision: View {
    let kind: String, text: String, detail: String, yes: String, no: String
    let approve: () -> Void, decline: () -> Void
    init(kind: String, text: String, detail: String, yes: String, no: String, approve: @escaping () -> Void, decline: @escaping () -> Void) {
        self.kind = kind; self.text = text; self.detail = detail; self.yes = yes; self.no = no; self.approve = approve; self.decline = decline
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) { Companion(mood: .waiting, size: 24); Text(kind).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.holdText) }
            Text(text).font(.headline).fixedSize(horizontal: false, vertical: true)
            if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(.secondary) }
            HStack(spacing: 10) {
                Button(action: approve) { Text(yes).frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).tint(Palette.accentDeep)
                Button(action: decline) { Text(no).frame(maxWidth: .infinity) }.buttonStyle(.bordered).tint(.primary)
            }
            .controlSize(.large).padding(.top, 2)
        }
        .padding(16).frame(maxWidth: 620).plate()
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Palette.hold, lineWidth: 1.5))
    }
}

struct NeedRow: View {
    let need: NeedItem
    let dismiss: () -> Void
    /// An approval nobody answered in time. Nothing was done, and dismissing it approves nothing.
    private var expired: Bool { need.text.hasPrefix("Approve: ") }
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                if expired { Text("Not done: needed your OK").font(.subheadline.weight(.semibold)) }
                Text(Rich.text(expired ? String(need.text.dropFirst(9)) : need.text)).font(.subheadline)
            }.frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            Button("Dismiss", action: dismiss).font(.footnote.weight(.semibold))
                .buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.small)
        }
        .padding(14)
    }
}

struct ModeChip: View {
    let title: String
    let icon: String
    var body: some View {
        Label { Text(title) } icon: { Image(systemName: icon) }
            .font(.footnote.weight(.semibold))
            .padding(.horizontal, 12).padding(.vertical, 6)
            .background(.secondary.opacity(0.25), in: Capsule())
            .foregroundStyle(.primary)
    }
}

// MARK: - Links: wingman://connect?url=…&token=… sets the app up in one tap

struct ConnectLink: Identifiable, Equatable {
    let url: String
    let token: String
    var id: String { url + "#" + String(token.suffix(6)) }
    var host: String { URL(string: url)?.host ?? url }

    init?(_ link: URL) {
        guard link.scheme == "wingman", link.host == "connect",
              let items = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems,
              let url = items.first(where: { $0.name == "url" })?.value, !url.isEmpty,
              let token = items.first(where: { $0.name == "token" })?.value, !token.isEmpty else { return nil }
        self.url = url
        self.token = token
    }
}

@MainActor
final class LinkRouter: ObservableObject {
    static let shared = LinkRouter()
    @Published var pending: ConnectLink?
    @Published var note = ""

    func open(_ url: URL) -> Bool {
        guard let link = ConnectLink(url) else { return false }
        pending = link
        return true
    }

    /// Verifies the brain answers with this key before replacing the working connection.
    func connect(_ link: ConnectLink) async -> Bool {
        do {
            let base = try await SharedConfig.verify(link.url, key: link.token)
            Brain.shared.disconnect()
            Relay.shared.stop()
            SharedConfig.brainURL = base
            SharedConfig.token = link.token
            note = ""
            return true
        } catch {
            note = error.localizedDescription
            return false
        }
    }
}

private struct ConnectPrompt: ViewModifier {
    @ObservedObject var links: LinkRouter
    var connected: () -> Void = {}
    func body(content: Content) -> some View {
        content.alert("Connect to \(links.pending?.host ?? "this brain")?", isPresented: Binding(
            get: { links.pending != nil }, set: { if !$0 { links.pending = nil } })) {
            Button("Connect") {
                guard let link = links.pending else { return }
                Task { if await links.connect(link) { connected() } }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Only connect to a Wingman server you run. It will see what you ask and can control paired devices.")
        }
    }
}

extension View {
    func connectPrompt(_ links: LinkRouter, connected: @escaping () -> Void = {}) -> some View {
        modifier(ConnectPrompt(links: links, connected: connected))
    }
}

// MARK: - First run

struct WelcomeView: View {
    var onDone: () -> Void
    @ObservedObject private var links = LinkRouter.shared
    @State private var url = "https://wingman-brain-production.up.railway.app"
    @State private var token = ""
    @State private var checking = false
    @State private var note = ""
    @FocusState private var focused: Bool

    var body: some View {
        GeometryReader { geo in
            let roomy = geo.size.width >= 700
            ScrollView {
                VStack(spacing: 0) {
                    Companion(mood: checking ? .thinking : .idle, size: 104).padding(.vertical, roomy ? 70 : 44)
                    VStack(alignment: .leading, spacing: 20) {
                        Text("Connect Wingman").font(.system(size: 34, weight: .semibold))
                        Text("Open the Wingman page you were sent and tap Connect Wingman, or copy its link and paste it here.")
                            .foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                        Button(action: paste) { Text("Paste my Wingman link").font(.headline).padding(.horizontal, 8) }
                            .buttonStyle(.borderedProminent).tint(Palette.accentDeep).controlSize(.large)
                        if !note.isEmpty || !links.note.isEmpty { Text(note.isEmpty ? links.note : note).font(.callout).foregroundStyle(Palette.holdText) }
                        DisclosureGroup("Enter it by hand") {
                            VStack(alignment: .leading, spacing: 10) {
                                TextField("Brain address", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).padding(14).plate()
                                SecureField("Owner key", text: $token).focused($focused).padding(14).plate()
                                Button { connect(ConnectLink(url: url, token: token)) } label: { Text(checking ? "Checking…" : "Connect") }
                                    .buttonStyle(.bordered).controlSize(.large)
                                    .disabled(checking || token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                            }
                            .padding(.top, 12)
                        }
                    }
                    .padding(28).frame(maxWidth: roomy ? 620 : .infinity, minHeight: roomy ? 0 : geo.size.height - 192, alignment: .topLeading)
                    .background(Palette.page).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                }
                .frame(maxWidth: .infinity)
            }
        }
        .foregroundStyle(Palette.ink).background { Sky() }.tint(Palette.signal)
        .connectPrompt(links, connected: onDone)
    }

    private func paste() {
        let text = (UIPasteboard.general.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if let link = URL(string: text).flatMap { ConnectLink($0) } { connect(link); return }
        if !text.isEmpty, !text.contains(" "), !text.contains("://") { token = text; focused = false; note = "Key pasted. Check the address, then tap Connect."; return }
        note = "The clipboard doesn’t hold a Wingman link. Copy it from your Wingman page first."
    }

    private func connect(_ link: ConnectLink?) {
        guard let link else { return }
        checking = true
        note = ""
        Task {
            defer { checking = false }
            if await links.connect(link) { onDone() }
        }
    }
}

extension ConnectLink {
    init?(url: String, token: String) {
        let u = url.trimmingCharacters(in: .whitespacesAndNewlines), t = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !u.isEmpty, !t.isEmpty else { return nil }
        self.url = u
        self.token = t
    }
}

// MARK: - Screenshot fixtures (Debug builds only, launched with -WingmanScreens <scene>)
// Add -WingmanWindow 560x700 to see it in a small Stage Manager window.

enum Fixture {
    static var scene: String? {
        #if DEBUG
        return UserDefaults.standard.string(forKey: "WingmanScreens")
        #else
        return nil
        #endif
    }
    static var on: Bool { scene != nil }
    static var now: Date? { on ? Calendar.current.date(bySettingHour: 9, minute: 41, second: 0, of: Date()) : nil }

    static var window: CGSize? {
        #if DEBUG
        let p = (UserDefaults.standard.string(forKey: "WingmanWindow") ?? "").split(separator: "x").compactMap { Double($0) }
        return p.count == 2 ? CGSize(width: p[0], height: p[1]) : nil
        #else
        return nil
        #endif
    }
    static var review: [ReviewGroup] {
        guard on else { return [] }
        func item(_ k: String, _ n: Int, _ t: String, _ d: String, _ s: Bool) -> ReviewItem { ReviewItem(kind: k, key: String(n), title: t, detail: d, suggested: s) }
        return [
            ReviewGroup(kind: "project", title: "Projects", note: "Clearing one also ends its daily run.", items: [item("project", 1, "TCG seller growth", "Wingman set this up (daily 07:30). No command from you started it.", true)]),
            ReviewGroup(kind: "request", title: "Past requests", note: "", items: [
                item("request", 1, "What’s the weather in Lisbon right now?", "Sent by our test run, not by you", true),
                item("request", 2, "Make a one-page site for a dog walking service called Good Boy Walks and put it online", "Sent by our test run, not by you", true),
                item("request", 3, "What’s on my calendar?", "Not sent from this app. It may be from the web page or a test.", false)]),
            ReviewGroup(kind: "site", title: "Web pages", note: "Clearing a page takes it offline.", items: [item("site", 1, "good-boy-walks", "Published by a test run. It is public.", true)]),
        ]
    }

    @MainActor static func seed() {
        #if DEBUG
        let feed = HomeFeed.shared
        feed.frozen = true
        let brain = Brain.shared
        brain.connected = true
        Services.shared.list = [
            Service(id: "tact", name: "Tact", what: "", state: "connected", detail: "61 tools ready"),
            Service(id: "railway", name: "Railway", what: "", state: "broken", detail: "Not answering. Sign in again."),
            Service(id: "composio", name: "Gmail, Slack and more", what: "Through Composio. Sign in once, then say which app to add", state: "available"),
            Service(id: "github", name: "GitHub", what: "Repos, issues and pull requests", state: "available", how: "code"),
            Service(id: "notion", name: "Notion", what: "Docs and notes", state: "available"),
            Service(id: "stripe", name: "Stripe", what: "Payments", state: "available"),
            Service(id: "vercel", name: "Vercel", what: "", state: "blocked", how: "none", detail: "Vercel only lets apps it has approved sign in, and Wingman isn’t one."),
        ]
        if scene == "pair" { Relay.shared.connected = true; Relay.shared.runnerUp = true; Pairing.shared.until = Date().addingTimeInterval(47) }
        if scene == "device" || scene == "busy" {
            DeviceControl.shared.paired = true
            DeviceControl.shared.busy = "Downloading Apple’s files"
            DeviceControl.shared.progress = 0.42
        }
        if scene == "busy" {
            feed.work = [WorkItem(id: 7, title: "Research the ten best-selling trading card sets of 2026", status: "running", step: "Reading sales rankings from 4 sources", started: (Fixture.now ?? Date()).addingTimeInterval(-7), steps: [StepLine(text: "Searched for sales rankings", at: (Fixture.now ?? Date()).addingTimeInterval(-7)), StepLine(text: "Reading 4 sources", at: (Fixture.now ?? Date()).addingTimeInterval(-4))])]
            feed.done = [DoneItem(id: 1, text: "Moved Thursday’s dentist appointment to 3 PM"), DoneItem(id: 2, text: "Paid-order emails now include the tracking link")]
            feed.needs = (1...17).map { NeedItem(id: $0, ids: [$0], text: $0 == 1 ? "Pick a photo for the shop page." : "Autopilot couldn’t finish “TCG seller growth”: no metric recorded.") }
            return
        }
        if scene == "listen" { Voice.shared.mode = .command; Voice.shared.transcript = "Move my dentist appointment to Thursday and tell them why"; Voice.shared.level = 0.7; return }
        guard scene == "full" || scene == "talk" || scene == "answer" else { return }
        let t = Fixture.now ?? Date()
        func at(_ s: Double, _ text: String) -> StepLine { StepLine(text: text, at: t.addingTimeInterval(s)) }
        brain.requests = [
            Brain.Request(id: "a", text: "Put up a one-page site for my dog walking business", codex: false, spoken: true, task: 1, progress: "Publishing",
                          started: t.addingTimeInterval(-7), steps: [at(-7, "Heard “put up a one-page site for my dog walking business”"), at(-6.1, "Wrote the page"), at(-3, "Checked it on a phone size"), at(-1.2, "Putting it online")]),
            Brain.Request(id: "z", text: "Which plan should I ship first, and why?", codex: false, task: 3, progress: "Done",
                          reply: "## Ship the label preview first\nIt fixes the step where most people stop.\n\n1. **Label preview**: one day, touches one screen\n2. **Bulk import**: four days, needs new storage\n\n> Bulk import can follow next week.",
                          finished: true, started: t.addingTimeInterval(-90), ended: t.addingTimeInterval(-81), steps: [at(-90, "Read your project notes"), at(-85, "Compared the three plans")]),
            Brain.Request(id: "b", text: "Open Notes", codex: false, task: 2, progress: "Done", reply: "Opening Notes.", finished: true, started: t.addingTimeInterval(-200), ended: t.addingTimeInterval(-199.4)),
        ]
        if scene == "answer" { brain.requests.removeFirst(); return }
        brain.confirms = [PendingConfirm(id: "c1", text: "Post the TCG Speed Shipper launch thread on X", because: ["Posting as you needs your OK."])]
        feed.needs = [
            NeedItem(id: 1, ids: [1], text: "Link Tact in Settings so Wingman can use your rules, skills and lessons."),
            NeedItem(id: 2, ids: [2], text: "Add a GitHub token so nightly self-fixes can open pull requests."),
        ]
        feed.work = [WorkItem(id: 7, title: "Research the ten best-selling trading card sets of 2026", status: "running", step: "Reading sales rankings from 4 sources", started: (Fixture.now ?? Date()).addingTimeInterval(-7), steps: [StepLine(text: "Searched for sales rankings", at: (Fixture.now ?? Date()).addingTimeInterval(-7)), StepLine(text: "Reading 4 sources", at: (Fixture.now ?? Date()).addingTimeInterval(-4))])]
        #endif
    }
}

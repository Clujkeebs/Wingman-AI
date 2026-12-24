// Home: the job in hand is the page. Its request, live steps, where Wingman is acting, then the answer. You ask
// at the bottom; one strip above the input holds whatever needs you.
import SwiftUI
import PhotosUI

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
    @EnvironmentObject var relay: Relay
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var today = TodayFeed.shared
    @ObservedObject private var assistant = AssistantState.shared
    @ObservedObject private var links = LinkRouter.shared
    @ObservedObject private var updates = Updates.shared
    @ObservedObject private var control = DeviceControl.shared
    @ObservedObject private var services = Services.shared
    @AppStorage("connectLater") private var connectLater = false
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var typed = ""
    /// What was heard, while you correct it: the difference teaches Wingman your names.
    @State private var correcting: String?
    @State private var sheet: Panel?
    @State private var showTalk = false
    @State private var picture: PhotosPickerItem?
    @State private var jpeg: Data?
    @State private var preparing = false
    @State private var resuming = false
    @State private var muted = false
    /// Older jobs you opened, and whether to list them all.
    @State private var opened: Set<String> = []
    @State private var all = false
    /// The newest job, once it is long over: Home is calm again and it moves down to the others.
    @State private var settled: String?
    /// Where the pointer was last, so the map stays put between two actions.
    @State private var spot: Aim?
    @State private var place = ScrollPosition(edge: .top)
    @State private var dockHeight: CGFloat = 72
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var codex = false
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var here = false
    @AppStorage("speakWhen") private var speak = Speech.When.spoke
    @FocusState private var editing: Bool

    enum Panel: Hashable, Identifiable {
        case settings, connections, device, review, activity, notices, lock
        case agent(String)
        var id: Self { self }
    }

    private var listening: Bool { voice.mode == .command }
    private var running: [Brain.Request] { brain.requests.filter(\.running) }
    private var busy: Bool { !running.isEmpty || !feed.work.isEmpty }
    private var clean: String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var hero: Brain.Request? { brain.requests.first.flatMap { $0.id == settled ? nil : $0 } }
    private var older: [Brain.Request] { brain.requests.filter { !$0.running && $0.id != hero?.id } }

    private var mood: Mood {
        if listening { return .listening }
        if !brain.pressing.isEmpty { return .waiting }
        if let now = running.first { return now.steps.isEmpty && now.reply.isEmpty ? .thinking : .working }
        if !brain.connected { return brain.offline ? .paused : .connecting }
        if let last = hero, let ended = last.ended, Date().timeIntervalSince(ended) < 60 { return last.failed ? .error : .done }
        return .idle
    }
    /// The header speaks only when something is wrong. What is happening now is on the page.
    private var title: String {
        if !brain.connected { return brain.offline ? "Offline" : "Connecting" }
        if !feed.problem.isEmpty { return "Out of date" }
        return assistant.paused ? "Background work paused" : "Wingman"
    }

    var body: some View {
        NavigationStack {
            GeometryReader { geo in
                let page = Page(width: geo.size.width, height: geo.size.height)
                work(page)
                    .safeAreaInset(edge: .top, spacing: 0) { header.modifier(Column(page: page)).background(Palette.page) }
                    .safeAreaInset(edge: .bottom, spacing: 0) { dock(page) }
            }
            .background { Palette.page.ignoresSafeArea() }
            .toolbar(.hidden, for: .navigationBar)
            .sheet(item: Fixture.window == nil ? $sheet : .constant(nil)) { panel($0) }
            .fullScreenCover(isPresented: Fixture.window == nil ? $showTalk : .constant(false)) { TalkView { showTalk = false } }
            // Screenshots of a small window: iOS would open these over the whole screen instead.
            .overlay {
                if Fixture.window != nil {
                    if let sheet { panel(sheet).background(Palette.page) } else if showTalk { TalkView { showTalk = false } }
                }
            }
        }
        .foregroundStyle(Palette.ink).tint(Palette.signal)
        .connectPrompt(links) { Wiring.start() }
        .onAppear(perform: openFixture)
        .task(id: picture) { await prepareImage() }
        .task(id: phase) { await poll() }
        .onChange(of: brain.requests.filter(\.finished).count) { _, _ in Task { await feed.load() } }
        .onChange(of: brain.requests.first?.id) { _, _ in
            settle()
            spot = nil
            withAnimation(Spring.snappy) { place.scrollTo(edge: .top) }
        }
        .onChange(of: brain.aim, initial: true) { _, now in if let now { spot = now } }
        .onChange(of: running.isEmpty) { _, over in if over { spot = nil } }
        .onChange(of: brain.showApproval, initial: true) { _, on in
            guard on else { return }
            brain.showApproval = false
            sheet = nil; showTalk = false; editing = false
        }
        .onChange(of: feed.wanted, initial: true) { _, slug in
            guard let slug else { return }
            feed.wanted = nil
            showTalk = false; editing = false; sheet = slug.isEmpty ? nil : .agent(slug)
        }
        .onChange(of: feed.linking, initial: true) { _, _ in openLink() }
        .onChange(of: brain.connected) { _, on in if on { Task { await loadLinks(refresh: false) } } }
    }

    // MARK: Header, 44 points

    private var header: some View {
        HStack(spacing: 12) {
            Companion(mood: mood, level: voice.level, size: 24).accessibilityHidden(true)
            Text(title).font(.headline).lineLimit(1).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            if brain.connected, assistant.paused || !feed.problem.isEmpty {
                let resume = feed.problem.isEmpty
                Button(resume ? (resuming ? "Resuming" : "Resume") : "Retry") { resume ? resumeWork() : retry() }
                    .font(.subheadline.weight(.semibold)).foregroundStyle(Palette.signal).buttonStyle(.plain)
                    .frame(minHeight: 44).contentShape(Rectangle()).disabled(resuming)
            }
            Menu {
                if brain.requests.contains(where: { !$0.running }) { Button("Start over", systemImage: "square.and.pencil") { withAnimation(Spring.snappy) { brain.startOver() } } }
                Button("Activity", systemImage: "clock") { sheet = .activity }
                Button(feed.unseen > 0 ? "Notifications (\(feed.unseen))" : "Notifications", systemImage: "bell") { sheet = .notices }
                Button("Hands-free talk", systemImage: "waveform") { editing = false; showTalk = true }
                Toggle(isOn: Binding(get: { speak != .never }, set: { speak = $0 ? .spoke : .never; if !$0 { voice.stopSpeaking() } })) { Label("Spoken answers", systemImage: "speaker.wave.2") }
                Divider()
                Button("Settings", systemImage: "gearshape") { sheet = .settings }
            } label: {
                Image(systemName: "ellipsis").font(.body.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel("Menu").padding(.trailing, -12) // the dots line up with the text edge
        }
        .frame(minHeight: Page.header)
    }

    // MARK: The work

    private func work(_ page: Page) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 32) {
                if feed.lock.on { LockCard(lock: feed.lock) { editing = false; sheet = .lock } }
                if let hero {
                    JobView(request: hero, page: page, aim: hero.id == running.first?.id ? spot : nil, resting: brain.aim == nil, waiting: !brain.pressing.isEmpty) { edit(hero, $0) }
                        .id(hero.id).transition(.opacity)
                } else {
                    let rest = older.isEmpty && running.isEmpty && feed.work.isEmpty && feed.agents.isEmpty && feed.open.isEmpty && missing.isEmpty && today.items.isEmpty
                    welcome(page, calm: rest).frame(minHeight: rest ? max(0, page.height - Page.header - dockHeight - 48) : 0)
                }
                ForEach(running.filter { $0.id != hero?.id }) { r in JobView(request: r, page: page, waiting: false) { edit(r, $0) } }
                if feed.needsAi, !LocalModels.shared.ready { FirstAiCard { editing = false; feed.opening = ["ais"]; sheet = .settings } }
                TodayRows(today: today) { i in LockWork.send("start", minutes: 50, goal: i.title); editing = false; sheet = .lock }
                offers
                if !missing.isEmpty { ConnectCard(services: services, missing: missing, connect: connect) { withAnimation(Spring.snappy) { connectLater = true } } }
                agents("Agents", feed.team)
                agents("Coding", feed.sessions)
                if !feed.work.isEmpty {
                    Rows(title: "In the background", items: feed.work) { item in
                        BackgroundRow(item: item, latest: latest(item), stop: feed.busy.contains(item.id) ? nil : { feed.stop(item) })
                    }
                }
                if !older.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        Rows(title: "Earlier", items: all ? older : Array(older.prefix(4))) { r in
                            PastRow(request: r, open: opened.contains(r.id)) {
                                withAnimation(Spring.snappy) { if opened.remove(r.id) == nil { opened.insert(r.id) } }
                            } edit: { edit(r, r.text) }
                        }
                        if !all, older.count > 4 {
                            Button("Show \(older.count - 4) more") { withAnimation(Spring.snappy) { all = true } }.font(.subheadline.weight(.semibold))
                                .foregroundStyle(Palette.signal).buttonStyle(.plain).frame(minHeight: 44).contentShape(Rectangle())
                        }
                    }
                }
            }
            .padding(.vertical, 24).modifier(Column(page: page))
        }
        .scrollPosition($place)
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await brain.recover(); await feed.load() }
    }

    /// The newest plain step of a background job.
    private func latest(_ item: WorkItem) -> String {
        brain.jobSteps[item.id]?.last.flatMap { OwnerStep.shown($0.text) }.map { Speech.plain($0).replacing("\n", with: " ") } ?? item.step
    }

    /// What Wingman offers or has to tell you, until you answer or clear it.
    @ViewBuilder private var offers: some View {
        if !feed.open.isEmpty {
            Rows(title: "For you", items: feed.open) { n in
                NoticeRow(notice: n, yes: { Haptics.tick(); withAnimation(Spring.snappy) { feed.accept(n) } },
                          open: feed.has(n.agent) ? { sheet = .agent(n.agent) } : nil, clear: { withAnimation(Spring.snappy) { feed.dismiss([n]) } })
            }
        }
    }
    @ViewBuilder private func agents(_ title: String, _ list: [AgentItem]) -> some View {
        if !list.isEmpty {
            Rows(title: title, items: list) { a in AgentRow(agent: a, step: step(a)) { editing = false; sheet = .agent(a.slug) } }
        }
    }
    private func step(_ a: AgentItem) -> String? {
        a.run.flatMap { brain.jobSteps[$0]?.last }.flatMap { OwnerStep.shown($0.text) }.map { Speech.plain($0).replacing("\n", with: " ") }
    }

    /// The accounts still to be linked. Nothing until the server has said which work.
    private var missing: [Service] { connectLater ? [] : ConnectCard.missing(services.list) }
    private func connect(_ s: Service) {
        if s.how == "code" { sheet = .connections } // the code to type shows there
        services.connect(s)
    }
    private func loadLinks(refresh: Bool) async {
        guard !Fixture.on, refresh || services.list.isEmpty, !services.loading else { return }
        await services.load()
    }

    private struct Starter: Hashable { let text: String; var fill = ""; var panel: Panel? }
    /// One of each kind: right now, an agent that keeps going, a coding session, and making Wingman better.
    private var starters: [Starter] {
        [Starter(text: relay.connected && relay.runnerUp ? "What’s on my screen?" : "What can you do?"),
         Starter(text: "Lock in…", panel: .lock),
         Starter(text: "Make an agent that…", fill: "Make an agent that "),
         Starter(text: "Start a coding session to…", fill: "Start a coding session to "),
         Starter(text: "Improve Wingman…", fill: "Improve yourself: ")]
    }
    private func start(_ s: Starter) {
        Haptics.tick()
        if let panel = s.panel { editing = false; sheet = panel } else if s.fill.isEmpty { brain.say(s.text) } else { flowMode = false; typed = s.fill; editing = true }
    }

    private func welcome(_ page: Page, calm: Bool) -> some View {
        VStack(spacing: calm ? 24 : 16) {
            if !page.short { Companion(mood: mood, level: voice.level, size: calm ? 72 : 56).accessibilityHidden(true) }
            Text("What do you need?").font(.title2.weight(.semibold)).multilineTextAlignment(.center)
            if calm || (feed.team.isEmpty && feed.sessions.isEmpty) {
                VStack(spacing: 8) { ForEach(starters, id: \.self) { starter($0) } }
            }
        }
        .frame(maxWidth: .infinity)
    }
    private func starter(_ s: Starter) -> some View {
        Button { start(s) } label: {
            Text(s.text).font(.subheadline.weight(.medium)).padding(.horizontal, 16).frame(minHeight: 44)
                .background(Palette.card, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    // MARK: Dock. One strip at most, then the input.

    private func dock(_ page: Page) -> some View {
        VStack(spacing: 8) {
            // An update that opens by itself is always announced where you can stop it.
            if updates.countdown != nil { UpdateBanner() }
            if AttentionStrip.needed(brain) { AttentionStrip(brain: brain, page: page) } else if updates.countdown == nil { quietStrip(page) }
            // No room for both, also with very large text: your OK comes first.
            if brain.pressing.isEmpty || !(page.tight || page.short && textSize.isAccessibilitySize) { composer(page) }
        }
        .padding(.top, 8).padding(.bottom, 12).modifier(Column(page: page))
        .background { Palette.page.ignoresSafeArea(edges: .bottom) }
        .overlay(alignment: .top) {
            LinearGradient(colors: [Palette.page.opacity(0), Palette.page], startPoint: .top, endPoint: .bottom).frame(height: 16).offset(y: -16).allowsHitTesting(false)
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { dockHeight = $0 }
        .animation(Spring.snappy, value: brain.confirms.count + brain.rules.count)
        .animation(Spring.snappy, value: running.isEmpty)
    }

    /// Nothing is running and nothing is held up: a problem, then an update, an agent's question, then app control.
    @ViewBuilder private func quietStrip(_ page: Page) -> some View {
        if !brain.notice.isEmpty { NoteStrip(text: brain.notice, button: "OK") { brain.notice = "" } }
        else if !voice.problem.isEmpty { NoteStrip(text: voice.problem) }
        else if !voice.speechProblem.isEmpty { NoteStrip(text: voice.speechProblem, button: "OK") { voice.speechProblem = "" } }
        else if updates.available != nil { UpdateBanner() }
        else if !brain.confirms.isEmpty { AttentionStrip(brain: brain, page: page) }
        else if !control.busy.isEmpty { NoteStrip(text: control.busy, detail: control.progress.map { "\(Int(($0 * 100).rounded())) percent" } ?? "", button: "Details") { sheet = .device } }
        else if !relay.runnerUp, !control.problem.isEmpty { NoteStrip(text: control.problem, button: "Fix") { sheet = .device } }
        else if !relay.runnerUp, control.paired || control.mounted || control.wantsOn { NoteStrip(text: "Wingman can’t use your apps yet", button: "Turn on") { control.startHelper() } }
        else if !relay.runnerUp, hero == nil { NoteStrip(text: "Let Wingman use your apps", button: "Set up") { sheet = .device } }
        else if muted, hero == nil {
            NoteStrip(text: "Notifications are off, so Wingman can’t reach you from other apps.", button: "Turn on") {
                if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
            }
        }
    }

    // MARK: Input

    private func composer(_ page: Page) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if codex || flowMode || here { modes }
            HStack(alignment: .bottom, spacing: 4) {
                if listening {
                    disc("xmark", "Cancel") { voice.cancelCommand() }
                    Text(voice.transcript.isEmpty ? "Listening" : voice.transcript).foregroundStyle(voice.transcript.isEmpty ? Palette.ink2 : Palette.ink)
                        .lineLimit(page.short ? 2 : 6).truncationMode(.head).padding(.vertical, 11).frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    if codex {
                        PhotosPicker(selection: $picture, matching: .images) { Image(systemName: "photo").foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                            .accessibilityLabel("Attach a photo")
                    }
                    TextField("Ask Wingman", text: $typed, prompt: Text(flowMode ? "Dictate or paste text to clean up" : codex ? "Ask ChatGPT" : "Ask Wingman").foregroundStyle(Palette.ink2), axis: .vertical)
                        .lineLimit(1...(page.short ? 3 : 6)).focused($editing).submitLabel(.send).padding(.vertical, 11).padding(.leading, codex ? 0 : 12)
                        .onChange(of: typed) { _, t in if t.hasSuffix("\n") { typed = String(t.dropLast()); send() } } // Return sends
                }
                if listening { disc("arrow.up", "Finish and send", filled: true) { voice.talk() } }
                else if clean.isEmpty { disc("mic.fill", "Talk") { editing = false; voice.talk() } }
                else { disc("arrow.up", "Send", filled: true, act: send).disabled(preparing || (picture != nil && jpeg == nil)) }
            }
            .font(.body).padding(4)
            .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.field, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radius.field, style: .continuous).strokeBorder(listening ? Palette.accent : Palette.line, lineWidth: listening ? 1.5 + CGFloat(voice.level) * 2 : 1))
        }
    }
    private func disc(_ icon: String, _ label: String, filled: Bool = false, act: @escaping () -> Void) -> some View {
        Button(action: act) {
            Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(filled ? Color.white : Palette.ink2)
                .frame(width: 44, height: 44).background(filled ? Palette.button : Color.clear, in: Circle()).contentShape(Circle())
        }
        .buttonStyle(.plain).accessibilityLabel(label)
    }

    /// Only while a mode is on or a photo waits.
    @ViewBuilder private var modes: some View {
        HStack(spacing: 8) {
            if codex {
                Menu {
                    Button("New ChatGPT conversation", systemImage: "plus.bubble") { picture = nil; jpeg = nil; brain.newChat() }
                    Button("Turn off ChatGPT answers", systemImage: "xmark") { codex = false; picture = nil; jpeg = nil }
                } label: { ModeChip(title: "ChatGPT answers", icon: "sparkles") }
            }
            if here, !codex { Button { here = false } label: { ModeChip(title: "Private, on this device", icon: "lock.fill") }.buttonStyle(.plain).accessibilityHint("Turns it off") }
            if flowMode { Button { flowMode = false } label: { ModeChip(title: "Dictation", icon: "text.cursor") }.buttonStyle(.plain).accessibilityHint("Turns it off") }
            if codex, let jpeg, let preview = UIImage(data: jpeg) {
                Button { picture = nil; self.jpeg = nil } label: {
                    Image(uiImage: preview).resizable().scaledToFill().frame(width: 32, height: 32).clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous)).frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityLabel("Remove photo")
            } else if codex, picture != nil { ProgressView().controlSize(.small) }
            Spacer(minLength: 0)
            if flowMode, !brain.lastFlow.isEmpty {
                Button("Copy result") { UIPasteboard.general.string = brain.lastFlow }.font(.footnote.weight(.semibold)).foregroundStyle(Palette.signal).buttonStyle(.plain)
                    .frame(minHeight: 44).contentShape(Rectangle())
            }
        }
        if flowMode, !brain.lastFlow.isEmpty {
            Text(brain.lastFlowNote.isEmpty ? brain.lastFlow : brain.lastFlowNote).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(2)
        }
    }

    // MARK: Sheets

    @ViewBuilder private func panel(_ p: Panel) -> some View {
        Group {
            switch p {
            case .settings: SetupView(close: { sheet = nil }, onDone: { Wiring.start() })
            case .connections: closable { ServicesView() }
            case .lock: LockView { sheet = nil }
            case .notices: closable { NoticesView { sheet = .agent($0) } }
            case .agent(let slug): NavigationStack { AgentView(slug: slug) { sheet = nil } }.id(slug)
            case .activity: NavigationStack { RunsView(close: { sheet = nil }) }
            case .device: closable { DeviceControlView() }
            case .review: closable { ReviewView(groups: Fixture.review) }
            }
        }
        .presentationSizing(.form).tint(Palette.signal)
    }
    private func closable<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        NavigationStack { content().toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { sheet = nil } } } }
    }

    // MARK: Doing things

    /// Puts a request back in the field. Nothing is sent until you send it.
    private func edit(_ r: Brain.Request, _ text: String) {
        codex = r.codex; flowMode = false
        correcting = r.spoken ? r.heard ?? r.text : nil
        typed = text; editing = true
    }
    private func send() {
        guard !clean.isEmpty, !preparing, picture == nil || jpeg != nil else { return }
        if flowMode { brain.dictate(clean) } else {
            if let heard = correcting { Vocabulary.shared.learn(heard: heard, edited: clean) }
            brain.say(clean, codex: codex, jpeg: codex ? jpeg : nil)
        }
        Haptics.tick()
        typed = ""; correcting = nil; picture = nil; jpeg = nil; editing = false
    }
    private func retry() { Task { await feed.load(); await assistant.refresh() } }
    private func resumeWork() {
        resuming = true
        Task {
            defer { resuming = false }
            do { _ = try await SharedConfig.post("/v1/say?json=1", ["text": "resume autopilot"]); await assistant.refresh(); await feed.load() }
            catch { brain.notice = "Couldn’t resume. " + error.localizedDescription }
        }
    }
    private func settle() {
        guard !Fixture.on, let last = brain.requests.first, !last.running, Date().timeIntervalSince(last.ended ?? last.started) > 900 else { return }
        settled = last.id
    }
    private var atRest: Bool {
        UIApplication.shared.applicationState == .active && control.busy.isEmpty && services.busy.isEmpty && !busy && !listening && !voice.speaking && brain.pressing.isEmpty
            && clean.isEmpty && jpeg == nil && !editing && sheet == nil && !showTalk
    }
    /// A sign-in you asked for by voice. iOS shows its page only with Wingman in front, so it waits for that.
    private func openLink() {
        guard phase == .active, let id = feed.linking else { return }
        feed.linking = nil
        showTalk = false; editing = false; sheet = .connections
        Task { await services.link(id) }
    }
    private func poll() async {
        guard phase == .active, !Fixture.on else { return }
        openLink()
        settle()
        muted = !(await Notify.shared.allowed())
        await Pairing.shared.check()
        await assistant.refresh()
        Task { await loadLinks(refresh: true) }
        while !Task.isCancelled {
            await updates.check()
            updates.offer { atRest }
            await feed.load()
            await today.load()
            do { try await Task.sleep(for: .seconds(busy ? 4 : 25)) } catch { return }
        }
    }
    private func openFixture() {
        switch Fixture.scene {
        case "talk": showTalk = true
        case "device", "pair": sheet = .device
        case "settings", "connections", "ais": sheet = .settings
        case "review": sheet = .review
        case "agent": sheet = .agent("scout")
        case "code": sheet = .agent("shop-page")
        case "notices": sheet = .notices
        case "locked": sheet = .lock
        default: break
        }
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

struct ModeChip: View {
    let title: String
    let icon: String
    var body: some View {
        Label(title, systemImage: icon).font(.footnote.weight(.semibold)).padding(.horizontal, 12).frame(minHeight: 32)
            .background(Palette.card, in: Capsule()).frame(minHeight: 44).contentShape(Rectangle())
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
                    Companion(mood: checking ? .thinking : .idle, size: 104).padding(.vertical, roomy ? 64 : 40)
                    VStack(alignment: .leading, spacing: 24) {
                        Text("Connect Wingman").font(.largeTitle.weight(.semibold))
                        Text("Open the Wingman page you were sent and tap Connect Wingman, or copy its link and paste it here.")
                            .foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                        Button(action: paste) { Text("Paste my Wingman link").font(.headline).foregroundStyle(.white).padding(.horizontal, 8) }
                            .buttonStyle(.borderedProminent).tint(Palette.button).foregroundStyle(.white).controlSize(.large)
                        if !note.isEmpty || !links.note.isEmpty { Text(note.isEmpty ? links.note : note).font(.callout).foregroundStyle(Palette.holdText) }
                        DisclosureGroup("Enter it by hand") {
                            VStack(alignment: .leading, spacing: 12) {
                                TextField("Server address", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).padding(12).plate()
                                SecureField("Owner key", text: $token).focused($focused).padding(12).plate()
                                Button { connect(ConnectLink(url: url, token: token)) } label: { Text(checking ? "Checking" : "Connect") }
                                    .buttonStyle(.bordered).tint(Palette.ink).controlSize(.large)
                                    .disabled(checking || token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                            }
                            .padding(.top, 12)
                        }
                    }
                    .padding(24).frame(maxWidth: roomy ? 620 : .infinity, minHeight: roomy ? 0 : max(0, geo.size.height - 184), alignment: .topLeading)
                    // On a phone the page runs past the bottom edge, so no sky shows under it.
                    .background { RoundedRectangle(cornerRadius: 24, style: .continuous).fill(Palette.page).padding(.bottom, roomy ? 0 : -600) }
                }
                .frame(maxWidth: .infinity)
            }
        }
        .foregroundStyle(Palette.ink).background { Sky() }.tint(Palette.signal)
        .connectPrompt(links, connected: onDone)
    }

    private func paste() {
        let text = (UIPasteboard.general.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if let link = URL(string: text).flatMap({ ConnectLink($0) }) { connect(link); return }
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
            ReviewGroup(kind: "needs", title: "Reminders", note: "Clearing a reminder never approves anything.", items: [item("needs", 1, "Pick a photo for the shop page.", "From your shop project", false)]
                + (2...6).map { item("needs", $0, "Autopilot couldn't finish \"Seller growth\": no result recorded.", "From background work", true) }),
            ReviewGroup(kind: "project", title: "Projects", note: "Clearing one also ends its daily run.", items: [item("project", 1, "Seller growth", "Wingman set this up (daily 07:30). No command from you started it.", true)]),
            ReviewGroup(kind: "request", title: "Past requests", note: "", items: [
                item("request", 1, "What’s the weather in Lisbon right now?", "Sent by our test run, not by you", true),
                item("request", 2, "Make a one-page site for a dog walking service called Good Boy Walks and put it online", "Sent by our test run, not by you", true),
                item("request", 3, "What’s on my calendar?", "Not sent from this app. It may be from the web page or a test.", false)]),
            ReviewGroup(kind: "site", title: "Web pages", note: "Clearing a page takes it offline.", items: [item("site", 1, "good-boy-walks", "Published by a test run. It is public.", true)]),
        ]
    }

    private static let longAnswer = """
        ## Buy the 18-inch model from the second row
        It is the quietest one that fits a small kitchen, and it dries plastic better than the other two. It costs **$749** this week, down from $829.

        ### How they compare
        1. **Slim 45**: 44 dB, 9 place settings, $689. The cheapest, but reviewers mention wet plastic after every cycle.
        2. **Quiet 45 Plus**: 42 dB, 10 place settings, $749. A third rack for cutlery, and the door opens by itself to dry.
        3. **Compact Pro**: 46 dB, 8 place settings, $879. The best build, but the loudest and the smallest.

        ### Before you order
        - Measure the opening. All three need 17.7 inches of width and 32 inches of height.
        - Ask for removal of the old machine. Two of the three stores do it for free.
        - Check the plug: the Compact Pro is hard-wired and needs an electrician.

        > Prices were checked this morning and can change.

        The full measurements and the installation guide are at [example.com/dishwashers](https://example.com/dishwashers).
        """

    /// Tells the screenshot job that this scene is in front and drawn.
    @MainActor static func ready() async {
        #if DEBUG
        while UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(200)) }
        try? await Task.sleep(for: .seconds(3))
        try? (scene ?? "").write(to: URL.documentsDirectory.appending(path: "scene-ready"), atomically: true, encoding: .utf8)
        #endif
    }

    /// The outline of a conversation in Messages, as the server sends it.
    private static var messages: [Aim.Box] {
        func box(_ x: Double, _ y: Double, _ w: Double, _ h: Double, _ kind: Int) -> Aim.Box { Aim.Box(frame: CGRect(x: x, y: y, width: w, height: h), kind: kind) }
        var all = [box(0.03, 0.09, 0.2, 0.05, 0), box(0.02, 0.16, 0.29, 0.05, 1), box(0.61, 0.03, 0.05, 0.07, 2), box(0.59, 0.11, 0.09, 0.03, 0), box(0.4, 0.89, 0.5, 0.06, 1), box(0.35, 0.895, 0.035, 0.05, 1), box(0.91, 0.895, 0.035, 0.05, 1)]
        for i in 0..<7 {
            let y = 0.24 + Double(i) * 0.105
            all += [box(0.015, y, 0.3, 0.095, 1), box(0.025, y + 0.02, 0.035, 0.055, 2), box(0.07, y + 0.015, 0.1, 0.03, 0), box(0.07, y + 0.05, 0.22 - Double(i % 3) * 0.04, 0.025, 0)]
        }
        for (y, w, mine) in [(0.2, 0.26, false), (0.3, 0.2, true), (0.39, 0.33, false), (0.52, 0.17, true), (0.62, 0.28, true), (0.74, 0.22, false)] {
            all.append(box(mine ? 0.97 - w : 0.35, y, w, 0.07, 1)); all.append(box((mine ? 0.97 - w : 0.35) + 0.015, y + 0.02, w - 0.03, 0.03, 0))
        }
        return all
    }

    @MainActor static func seed() {
        #if DEBUG
        let feed = HomeFeed.shared
        feed.frozen = true
        let brain = Brain.shared
        brain.connected = true
        if scene != "device" { Relay.shared.connected = true; Relay.shared.runnerUp = true }
        // The sign-in card belongs to the first picture; the other scenes show a set-up Wingman.
        let linked = scene == "empty" || scene == "connections" ? "available" : "connected"
        Services.shared.list = [
            Service(id: "tact", name: "Tact", what: "Your memory: who you are, your goals and projects", state: linked),
            Service(id: "railway", name: "Railway", what: "", state: "broken", detail: "Not answering. Sign in again."),
            Service(id: "calendar", name: "Google Calendar", what: "Events and reminders", state: "connected"),
            Service(id: "composio", name: "Gmail, Slack and more", what: "Through Composio. Sign in once, then say which app to add", state: linked),
            Service(id: "github", name: "GitHub", what: "Coding sessions, and Wingman improving itself", state: linked, how: "code"),
            Service(id: "notion", name: "Notion", what: "Docs and notes", state: "available"),
            Service(id: "stripe", name: "Stripe", what: "Payments", state: "available"),
            Service(id: "vercel", name: "Vercel", what: "", state: "blocked", how: "none", detail: "Vercel only lets apps it has approved sign in, and Wingman isn’t one."),
        ]
        if scene == "pair" { Pairing.shared.until = Date().addingTimeInterval(47) }
        if scene == "device" {
            DeviceControl.shared.paired = true
            DeviceControl.shared.busy = "Downloading Apple’s files"
            DeviceControl.shared.progress = 0.42
        }
        if scene == "busy" {
            feed.work = [WorkItem(id: 7, title: "Research the ten best-selling trading card sets of 2026", status: "running", step: "Reading sales rankings from 4 sources"),
                         WorkItem(id: 8, title: "Write the product page for the walnut desk shelf", status: "queued", step: "Queued")]
            return
        }
        if scene == "ais" { seedAis() }
        if ["team", "agent", "code", "notices", "hud", "lock", "locked"].contains(scene) {
            seedTeam(feed, brain)
            if ["lock", "locked"].contains(scene) {
                let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, minute = 60_000.0
                feed.lock = LockState(["on": true, "goal": "Finish my essay", "started": now - 18 * minute, "until": now + 32 * minute, "rest": 0, "slips": 1, "today": 75 * minute, "streak": 4, "watching": true]) ?? LockState()
                brain.confirms = []
            }
            return
        }
        guard ["full", "talk", "answer", "long", "listen"].contains(scene) else { return }
        let t = Fixture.now ?? Date()
        func at(_ s: Double, _ text: String) -> StepLine { StepLine(text: text, at: t.addingTimeInterval(s)) }
        func done(_ id: String, _ text: String, _ reply: String, _ ago: Double, steps: [StepLine] = [], failed: Bool = false) -> Brain.Request {
            Brain.Request(id: id, text: text, codex: false, progress: "Done", reply: reply, finished: true, failed: failed, started: t.addingTimeInterval(-ago), ended: t.addingTimeInterval(8 - ago), steps: steps)
        }
        let earlier = [
            done("b", "Open Notes", "Opened Notes.", 900),
            done("c", "Move my dentist appointment to Thursday at 3 PM", "Done. It’s on Thursday at 3 PM, and the clinic confirmed.", 4200),
            done("d", "Order more printer paper", "The store asked for a password, so I stopped. Nothing was ordered.", 9000, failed: true),
        ]
        switch scene {
        case "full", "talk":
            brain.requests = [Brain.Request(id: "a", text: "Go to my texts with Matt and tell him I’m running ten minutes late", codex: false, spoken: true, task: 1, progress: "Tapping Send",
                                            heard: "Go to my texts with math and tell him I’m running ten minutes late", started: t.addingTimeInterval(-9),
                                            steps: [at(-7, "Opened Messages"), at(-5, "Opened Matt’s texts"), at(-2, "Typed it in")])] + earlier
            brain.aim = Aim(x: 0.93, y: 0.92, aspect: 1180.0 / 820, pressed: true, boxes: messages)
            if scene == "full" { brain.confirms = [PendingConfirm(id: "c1", text: "Send “Running ten minutes late, sorry” to Matt", because: ["Sending a message needs your OK."])] }
        case "answer":
            brain.requests = [done("z", "Which plan should I ship first, and why?", "Ship the label preview first. It takes one day and fixes the step where most people stop. Bulk import can follow next week.", 90,
                                   steps: [at(-90, "Read your project notes"), at(-85, "Compared the three plans")])] + earlier
        case "long":
            brain.requests = [done("z", "Compare the three quietest dishwashers under $900 for a small kitchen and tell me which one to buy", longAnswer, 300,
                                   steps: [at(-300, "Searched the web"), at(-290, "Read 6 reviews"), at(-270, "Checked prices in 3 stores"), at(-260, "Compared the measurements")])] + earlier
        default:
            brain.requests = earlier
            Voice.shared.mode = .command; Voice.shared.transcript = "Move my dentist appointment to Thursday and tell them why"; Voice.shared.level = 0.7
        }
        #endif
    }

    /// Two agents, a coding session, an offer and a reminder.
    @MainActor private static func seedTeam(_ feed: HomeFeed, _ brain: Brain) {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, minute = 60_000.0
        func last(_ text: String, _ ago: Double) -> [String: Any] { ["who": "agent", "text": text, "ts": now - ago * minute] }
        let rows: [[String: Any]] = [
            ["slug": "scout", "name": "Scout", "status": "working", "kind": "agent", "run": 41, "step": "Comparing prices in 3 stores", "unseen": 0, "at": now - 2 * minute, "next": now + 1340 * minute,
             "role": "Watch the price of the 11-inch iPad Air at the big stores every morning and tell me when it drops below $500.", "last": last("On it.", 2)],
            ["slug": "inbox", "name": "Inbox", "status": "idle", "kind": "agent", "unseen": 1, "at": now - 34 * minute, "next": now + 60 * minute,
             "role": "Sort new mail every hour and draft answers.", "last": last("Two answers are drafted: the invoice question from Lena and the pickup time for Saturday.", 34)],
            ["slug": "shop-page", "name": "Shop page", "status": "waiting", "kind": "code", "unseen": 0, "at": now - 6 * minute, "repo": "example/shop", "branch": "wingman/shop-page",
             "role": "Make the product page load faster and add a size guide.", "last": last("The page now loads in 0.9 seconds instead of 3.4. The size guide is in, and all 48 tests pass.", 6)],
        ]
        feed.agents = rows.compactMap(AgentItem.init)
        let news: [[String: Any]] = [
            ["id": 9, "kind": "idea", "title": "Your train on Friday is 40 minutes late", "body": "There is an earlier one at 14:05 with seats. Say yes and I move your booking and tell Matt.", "ts": now - 12 * minute],
            ["id": 8, "kind": "done", "title": "Scout found a lower price", "body": "$479 at one store, down from $549.", "agent": "scout", "ts": now - 90 * minute, "seen": 1],
            ["id": 7, "kind": "problem", "title": "The shop page was down for 4 minutes", "body": "It is back since 08:52.", "ts": now - 49 * minute, "seen": 1],
        ]
        feed.notices = news.compactMap(NoticeItem.init)
        let t = Fixture.now ?? Date()
        TodayFeed.shared.items = [TodayItem(id: "e", title: "Dentist", at: t.addingTimeInterval(95 * 60), event: true), TodayItem(id: "r", title: "Send the invoice to Lena", at: t.addingTimeInterval(4 * 3600), event: false)]
        let soon: [String: Any] = ["id": 3, "at": now + 200 * minute, "text": "Call the dentist", "kind": "reminder"]
        feed.reminders = [ReminderItem(soon)].compactMap { $0 }
        if scene == "team" || scene == "code" { brain.confirms = [PendingConfirm(["id": "a5", "text": "Shop page: Put the new product page live", "agent": "shop-page", "from": "Shop page"])].compactMap { $0 } }
        brain.jobSteps[41] = ["Read the last prices", "Opened the first store", "Comparing prices in 3 stores"].compactMap { Brain.JobStep(["qid": 41, "text": $0]) }
    }

    /// Two services of your own.
    @MainActor private static func seedAis() {
        let names = [["id": "openrouter", "name": "OpenRouter", "agents": true], ["id": "groq", "name": "Groq", "agents": false]]
        let list: [[String: Any]] = [
            ["id": 1, "preset": "openrouter", "name": "OpenRouter", "model": "a-large-model", "key": "…4f2c", "ok": true, "agents": true],
            ["id": 2, "preset": "groq", "name": "Groq", "model": "a-quick-model", "key": "…91aa", "ok": true, "agents": false],
        ]
        OwnAis.shared.take(["presets": names, "list": list, "roles": ["answers": 1, "screen": 2]])
    }

    /// The conversation of a sample agent.
    static func talk(_ slug: String) -> [AgentMessage] {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, minute = 60_000.0
        func m(_ id: Int, _ who: String, _ ago: Double, _ text: String) -> [String: Any] { ["id": id, "who": who, "ts": now - ago * minute, "text": text] }
        let rows: [[String: Any]] = slug == "shop-page" ? [
            m(1, "owner", 95, "Make the product page load faster and add a size guide."),
            m(2, "agent", 94, "I’m on it. I start with what makes it slow."),
            m(3, "agent", 6, "The page now loads in **0.9 seconds** instead of 3.4.\n\n- The pictures are sent in the right size.\n- The size guide opens next to the price.\n- All 48 tests pass."),
        ] : [
            m(1, "owner", 1500, "Watch the price of the 11-inch iPad Air every morning and tell me when it drops below $500."),
            m(2, "agent", 1499, "Will do. I check five stores every day at 8:00."),
            m(3, "agent", 90, "It dropped to **$479** at one store this morning, down from $549. The others are still at $529 or more."),
            m(4, "owner", 3, "Is that the 128 GB one? Check two more stores."),
        ]
        return rows.compactMap(AgentMessage.init)
    }
}

// Home: the horizon says how things are, the earth below holds what Wingman is doing and what needs you.
// You talk; it decides what to do now and what to run in the background.
import SwiftUI
import PhotosUI

// MARK: - Feed

struct NeedItem: Identifiable, Equatable { let id: Int; let ids: [Int]; let text: String }
struct DoneItem: Identifiable, Equatable { let id: Int; let text: String }
struct WorkItem: Identifiable, Equatable { let id: Int; let title: String; let status: String; let step: String }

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
                                step: row["last_step"] as? String ?? waiting)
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
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var typed = ""
    @State private var showSettings = false
    @State private var showActivity = false
    @State private var showReview = false
    @State private var showTalk = false
    @State private var showDevice = false
    @State private var earlier = false
    @State private var space: CGSize = .zero
    @State private var picture: PhotosPickerItem?
    @State private var jpeg: Data?
    @State private var preparing = false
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
    private var wide: Bool { space.width >= 900 }

    private var mood: Mood {
        if listening { return .listening }
        if !running.isEmpty { return .working }
        return brain.confirms.isEmpty ? .idle : .attention
    }

    var body: some View {
        NavigationStack {
            layout
            .background { VStack(spacing: 0) { Palette.zenith; Palette.soil }.ignoresSafeArea() }
            .onGeometryChange(for: CGSize.self) { $0.size } action: { space = $0 }
            .background { BubbleLayerView().frame(width: 240, height: 68).opacity(0.01) }
            .toolbar { toolbar }
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(Palette.zenith, for: .navigationBar).toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
            .sheet(isPresented: $showSettings) { SetupView(close: { showSettings = false }, onDone: { Wiring.start() }) }
            .fullScreenCover(isPresented: $showTalk) { TalkView() }
            .sheet(isPresented: $showDevice) { sheet($showDevice) { DeviceControlView() } }
            .sheet(isPresented: $showReview) { sheet($showReview) { ReviewView(groups: Fixture.review) } }
            .onAppear {
                switch Fixture.scene {
                case "talk", "listen": showTalk = true
                case "device": showDevice = true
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

    // MARK: Layout

    /// Nothing said yet: the whole window is the instrument. In conversation it shrinks to a band on top,
    /// or to a panel beside the talk when there is room.
    @ViewBuilder private var layout: some View {
        if brain.requests.isEmpty {
            ScrollView {
                VStack(spacing: 0) {
                    sky(height: max(250, min(space.height * 0.5, 560)))
                    earth.padding(.horizontal, 20).padding(.vertical, 22).frame(maxWidth: wide ? 1160 : 720).frame(maxWidth: .infinity)
                }
            }
            .refreshable { await brain.recover(); await feed.load() }
            .safeAreaInset(edge: .bottom, spacing: 0) { composer }
        } else if wide {
            HStack(spacing: 0) {
                ScrollView {
                    VStack(spacing: 0) {
                        sky(height: 300)
                        VStack(alignment: .leading, spacing: 26) { notices; decisions; background; reminders; finished; setup }
                            .padding(.horizontal, 18).padding(.vertical, 22).ground()
                    }
                }
                .frame(width: 370)
                .refreshable { await brain.recover(); await feed.load() }
                talk { conversation }
            }
        } else {
            VStack(spacing: 0) {
                Button { startTalking() } label: {
                    HStack(spacing: 12) {
                        Dial(mood: mood, size: 40)
                        Text(state).font(.subheadline.weight(.semibold)).foregroundStyle(.white).lineLimit(2).multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 20).padding(.bottom, 12).padding(.top, 2).frame(maxWidth: .infinity).background(Palette.zenith).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityHint("Starts talk mode")
                talk { notices; background; conversation; decisions }
            }
        }
    }

    /// Sky with the state of things written in it. Tap it to talk.
    private func sky(height: CGFloat) -> some View {
        let small = height < 340 || space.width < 420
        return Button { startTalking() } label: {
            Horizon(mood: mood, level: voice.level, line: 0.72, symbol: small ? 0.9 : 1.25)
                .overlay(alignment: .topLeading) {
                    Text(state).font(.system(size: small ? 30 : 46, weight: .bold)).fontWidth(.expanded)
                        .foregroundStyle(.white).multilineTextAlignment(.leading).minimumScaleFactor(0.6)
                        .frame(maxWidth: 760, alignment: .leading).frame(maxHeight: height * 0.5, alignment: .topLeading)
                        .padding(.horizontal, 20).padding(.top, 8)
                }
                .overlay(alignment: .bottom) {
                    Text(listening ? "Listening" : "Tap to talk").font(.callout.weight(.semibold)).foregroundStyle(.white.opacity(0.9)).padding(.bottom, small ? 10 : 22)
                }
                .frame(height: height).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(state + " Talk to Wingman")
    }

    /// What Wingman is up to. Side by side when there is room.
    @ViewBuilder private var earth: some View {
        VStack(alignment: .leading, spacing: 26) {
            notices
            decisions
            if wide {
                HStack(alignment: .top, spacing: 28) {
                    column { if feed.work.isEmpty { quiet("Working on", "Nothing right now. Big jobs move here by themselves and keep going without you.") } else { background } }
                    column { if feed.done.isEmpty { quiet("Done today", "Nothing yet.") } else { finished } }
                    column { reminders; setup }
                }
            } else {
                if feed.work.isEmpty && feed.done.isEmpty && feed.needs.isEmpty && asks == 0 {
                    Text("Say what you need. Quick things happen now, long ones run in the background, and Wingman asks before anything risky.")
                        .font(.body).foregroundStyle(.white.opacity(0.85)).fixedSize(horizontal: false, vertical: true)
                }
                background; finished; reminders; setup
            }
        }
        .ground()
    }

    private func column<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 26) { content() }.frame(maxWidth: .infinity, alignment: .leading)
    }
    private func quiet(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(title, count: nil)
            Text(text).font(.subheadline).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }

    /// The conversation on an ordinary page, following the newest answer, with the composer under it.
    private func talk<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        let inner = content()
        return ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    inner
                    Color.clear.frame(height: 1).id("end")
                }
                .padding(.horizontal, 20).padding(.top, 20).padding(.bottom, 16)
                .frame(maxWidth: 720).frame(maxWidth: .infinity)
            }
            .background(Palette.page)
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await brain.recover(); await feed.load() }
            .safeAreaInset(edge: .bottom, spacing: 0) { composer }
            .onChange(of: running.first?.id) { _, id in
                if id != nil { withAnimation(.smooth) { proxy.scrollTo("end", anchor: .bottom) } }
            }
            .onChange(of: running.first?.reply.count) { _, _ in proxy.scrollTo("end", anchor: .bottom) }
        }
    }

    // MARK: State in words

    private var state: String {
        if !brain.connected { return "Reconnecting to your brain." }
        if asks > 0 { return asks == 1 ? "One thing needs your OK." : "\(asks) things need your OK." }
        if let now = running.first { return now.progress.hasSuffix("…") || now.progress.hasSuffix(".") ? now.progress : now.progress + "." }
        if let job = feed.work.first(where: { $0.status == "running" }) { return "Working on “\(job.title.prefix(60))”." }
        let hour = Calendar.current.component(.hour, from: Fixture.now ?? Date())
        let hello = hour < 5 || hour >= 23 ? "Still up." : hour < 12 ? "Good morning." : hour < 17 ? "Good afternoon." : "Good evening."
        return hello + " All clear."
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Button { showActivity = true } label: { Image(systemName: "square.stack.3d.up") }.tint(.white).accessibilityLabel("Activity")
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            if !brain.requests.isEmpty {
                Button { withAnimation(.snappy) { brain.startOver() } } label: { Image(systemName: "square.and.pencil") }.tint(.white)
                    .accessibilityLabel("New conversation")
            }
            if busy || listening {
                Button { brain.kill() } label: { Label("Stop", systemImage: "stop.fill").labelStyle(.titleAndIcon).font(.subheadline.weight(.semibold)) }
                    .buttonStyle(.borderedProminent).tint(.red).controlSize(.small)
                    .accessibilityLabel("Stop everything and pause Autopilot")
            }
            Button {
                speak = speak == .never ? .spoke : .never
                if speak == .never { voice.stopSpeaking() }
            } label: { Image(systemName: speak == .never ? "speaker.slash" : "speaker.wave.2") }.tint(.white)
                .accessibilityLabel(speak == .never ? "Spoken answers are off" : "Mute spoken answers")
            Button { showSettings = true } label: { Image(systemName: "gearshape") }.tint(.white).accessibilityLabel("Settings")
        }
    }

    @ViewBuilder private var setup: some View {
        if !relay.runnerUp {
            Button { showDevice = true } label: {
                Group {
                    if control.busy.isEmpty {
                        HStack(spacing: 14) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(control.mounted ? "Open iCTRL Runner to finish" : "Let Wingman use your apps").font(.body.weight(.semibold))
                                Text(control.mounted ? "Control is on." : control.paired ? "Turn on control" : "Set it up once").font(.footnote).foregroundStyle(.secondary)
                            }
                            Spacer(minLength: 8)
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
                        }
                    } else { ControlProgress() }
                }
                .multilineTextAlignment(.leading).padding(16).contentShape(Rectangle()).plate()
            }
            .buttonStyle(.plain)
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
            VStack(alignment: .leading, spacing: 12) {
                SectionTitle("Working on", count: nil)
                VStack(spacing: 0) {
                    ForEach(Array(feed.work.enumerated()), id: \.element.id) { index, item in
                        if index > 0 { Divider().padding(.leading, 54) }
                        HStack(alignment: .top, spacing: 12) {
                            Dial(mood: item.status == "running" ? .working : .idle, size: 28)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(item.title).font(.body.weight(.medium)).lineLimit(2)
                                Text(item.step).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                            }
                            Spacer(minLength: 8)
                            Button(feed.busy.contains(item.id) ? "Stopping" : "Stop") { feed.stop(item) }
                                .font(.footnote.weight(.semibold)).buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.small)
                                .disabled(feed.busy.contains(item.id))
                        }
                        .padding(14)
                    }
                }
                .plate()
            }
        }
    }

    // MARK: Conversation

    private var conversation: some View {
        // Newest at the bottom, like any conversation. The last few show first; the rest are one tap away.
        let shown = earlier ? brain.requests : Array(brain.requests.prefix(4))
        return VStack(alignment: .leading, spacing: 30) {
            if brain.requests.count > shown.count {
                Button("Show \(brain.requests.count - shown.count) earlier") { earlier = true }
                    .font(.subheadline.weight(.medium)).frame(maxWidth: .infinity)
            }
            ForEach(shown.reversed()) { request in
                Exchange(request: request) {
                    codex = request.codex
                    flowMode = false
                    typed = request.text
                    editing = true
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
            HStack(alignment: .bottom, spacing: 10) {
                HStack(alignment: .bottom, spacing: 10) {
                    if codex && !listening {
                        PhotosPicker(selection: $picture, matching: .images) {
                            Image(systemName: "photo").font(.body).foregroundStyle(.secondary).frame(height: 22)
                        }.accessibilityLabel("Attach a screenshot or photo")
                    }
                    if listening {
                        Text(voice.transcript.isEmpty ? "Listening…" : voice.transcript)
                            .foregroundStyle(voice.transcript.isEmpty ? .secondary : .primary)
                            .lineLimit(5).frame(maxWidth: .infinity, alignment: .leading)
                        Button { voice.cancelCommand() } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                            .accessibilityLabel("Cancel")
                    } else {
                        TextField(flowMode ? "Dictate or paste text to clean up" : codex ? "Ask ChatGPT" : "Or type it",
                                  text: $typed, axis: .vertical)
                            .lineLimit(1...6).focused($editing)
                    }
                }
                .padding(.horizontal, 16).padding(.vertical, 14)
                .background(.white.opacity(0.14), in: RoundedRectangle(cornerRadius: 14, style: .continuous))

                Button(action: primary) {
                    Image(systemName: listening ? "stop.fill" : clean.isEmpty ? "mic.fill" : "arrow.up")
                        .font(.title2.weight(.bold)).foregroundStyle(.black)
                        .frame(width: 64, height: 50).background(Palette.symbol, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
                .buttonStyle(.plain)
                .disabled(!clean.isEmpty && (preparing || (picture != nil && jpeg == nil)))
                .accessibilityLabel(listening ? "Finish and send" : clean.isEmpty ? "Talk" : "Send")
            }
        }
        .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 8)
        .frame(maxWidth: 720).frame(maxWidth: .infinity)
        .ground().tint(.white)
        .background(Palette.soil)
    }

    private func startTalking() {
        editing = false
        if flowMode { voice.talk() } else { showTalk = true }
    }

    private func primary() {
        if listening { voice.talk(); return }
        guard !clean.isEmpty else { startTalking(); return }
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
            Text(title).font(.headline).fontWidth(.expanded)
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
            Text(kind).font(.headline).fontWidth(.expanded)
            Text(text).font(.body).fixedSize(horizontal: false, vertical: true)
            if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(.secondary) }
            HStack(spacing: 10) {
                Button(action: approve) { Text(yes).foregroundStyle(.black).frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).tint(Palette.symbol)
                Button(action: decline) { Text(no).frame(maxWidth: .infinity) }.buttonStyle(.bordered).tint(.primary)
            }
            .controlSize(.large).padding(.top, 2)
        }
        .padding(16).frame(maxWidth: 620).plate()
        .overlay(alignment: .leading) { Palette.symbol.frame(width: 5).clipShape(UnevenRoundedRectangle(topLeadingRadius: 14, bottomLeadingRadius: 14, style: .continuous)) }
    }
}

struct NeedRow: View {
    let need: NeedItem
    let dismiss: () -> Void
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Text(Rich.text(need.text)).font(.subheadline).frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            Button(action: dismiss) { Image(systemName: "checkmark").font(.footnote.weight(.bold)) }
                .buttonStyle(.bordered).buttonBorderShape(.circle).controlSize(.small)
                .accessibilityLabel("Mark done")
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
        ScrollView {
            VStack(spacing: 28) {
                Dial(mood: .idle, size: 190).padding(.top, 40)
                VStack(spacing: 10) {
                    Text("Wingman").font(.system(size: 42, weight: .bold)).fontWidth(.expanded)
                    Text("Talk to it like a person. It does the work, shows you proof and asks before anything risky.")
                        .font(.body).foregroundStyle(.secondary).multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                VStack(spacing: 12) {
                    Button(action: paste) {
                        Label("Paste my Wingman link", systemImage: "doc.on.clipboard").foregroundStyle(.black).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent).tint(Palette.symbol).controlSize(.large)
                    Text("Open the Wingman page you were sent and tap Connect Wingman, or copy its link and paste it here.")
                        .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
                VStack(alignment: .leading, spacing: 10) {
                    Text("Or enter it yourself").font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
                    TextField("Brain address", text: $url)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                        .padding(14).plate()
                    SecureField("Owner key", text: $token)
                        .focused($focused)
                        .padding(14).plate()
                    Button { connect(ConnectLink(url: url, token: token)) } label: {
                        Text(checking ? "Checking…" : "Connect").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered).controlSize(.large)
                    .disabled(checking || token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                if !note.isEmpty || !links.note.isEmpty {
                    Text(note.isEmpty ? links.note : note).font(.callout).foregroundStyle(.orange).multilineTextAlignment(.center)
                }
            }
            .padding(.horizontal, 24).padding(.bottom, 40)
            .frame(maxWidth: 520).frame(maxWidth: .infinity)
        }
        .background(LinearGradient(colors: [Palette.zenith, Palette.sky], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
        .ground().tint(.white)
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
        if scene == "device" || scene == "busy" {
            DeviceControl.shared.paired = true
            DeviceControl.shared.busy = "Downloading Apple’s files"
            DeviceControl.shared.progress = 0.42
        }
        if scene == "busy" {
            feed.work = [WorkItem(id: 7, title: "Research the ten best-selling trading card sets of 2026", status: "running", step: "Reading sales rankings from 4 sources")]
            feed.done = [DoneItem(id: 1, text: "Moved Thursday’s dentist appointment to 3 PM"), DoneItem(id: 2, text: "Paid-order emails now include the tracking link")]
            feed.needs = (1...17).map { NeedItem(id: $0, ids: [$0], text: $0 == 1 ? "Pick a photo for the shop page." : "Autopilot couldn’t finish “TCG seller growth”: no metric recorded.") }
            return
        }
        if scene == "listen" { Voice.shared.mode = .command; Voice.shared.transcript = "Move my dentist appointment to Thursday and tell them why"; Voice.shared.level = 0.7; return }
        guard scene == "full" || scene == "talk" else { return }
        brain.requests = [
            Brain.Request(id: "a", text: "Put up a one-page site for Good Boy Walks, my dog walking business", codex: false, task: 1,
                          progress: "Publishing", reply: "Building the page and putting it online…", finished: false),
            Brain.Request(id: "z", text: "Which plan should I ship first, and why?", codex: false, task: 3, progress: "Done",
                          reply: "## Ship the label preview first\nIt fixes the step where most people stop.\n\n1. **Label preview**: one day, touches one screen\n2. **Bulk import**: four days, needs new storage\n3. **Dark mode**: nice, but nobody asked\n\n> Bulk import can follow next week.\n\n```\nnpm run deploy -- --project speed-shipper\n```",
                          finished: true),
            Brain.Request(id: "b", text: "What did Autopilot get done on TCG Speed Shipper today?", codex: false, task: 2, progress: "Done",
                          reply: "Two things: the onboarding email now leads with the label preview, and the pricing page loads in 0.9s instead of 2.4s. Proof is in [Reports](https://example.com/reports).",
                          finished: true),
        ]
        brain.confirms = [PendingConfirm(id: "c1", text: "Post the TCG Speed Shipper launch thread on X", because: ["Posting as you needs your OK."])]
        feed.needs = [
            NeedItem(id: 1, ids: [1], text: "Link Tact in Settings so Wingman can use your rules, skills and lessons."),
            NeedItem(id: 2, ids: [2], text: "Add a GitHub token so nightly self-fixes can open pull requests."),
        ]
        feed.work = [WorkItem(id: 7, title: "Research the ten best-selling trading card sets of 2026", status: "running", step: "Reading sales rankings from 4 sources")]
        #endif
    }
}

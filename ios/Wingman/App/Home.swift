// The home screen: one place to talk to Wingman, see what it is doing and answer what it needs.
// Mode switches, device setup and history live in Settings and Activity, out of the way.
import SwiftUI
import PhotosUI

enum Palette {
    static let amber = Color(red: 1.0, green: 0.70, blue: 0.28)
    static let ember = Color(red: 0.97, green: 0.42, blue: 0.22)
    static let page = Color(uiColor: .systemGroupedBackground)
    static let card = Color(uiColor: .secondarySystemGroupedBackground)
}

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

// MARK: - Orb

/// Wingman's presence: warm and breathing when idle, swirling while it works, reacting to your voice.
struct Orb: View {
    enum Mood { case idle, listening, working, attention }
    var mood: Mood
    var level: Float = 0
    var size: CGFloat = 56
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var colors: [Color] {
        switch mood {
        case .idle: return [Palette.amber, Palette.ember, Color(red: 1, green: 0.55, blue: 0.40)]
        case .listening: return [Color(red: 1, green: 0.38, blue: 0.36), Color(red: 0.85, green: 0.12, blue: 0.36), Color(red: 1, green: 0.55, blue: 0.30)]
        case .working: return [Palette.amber, Color(red: 0.56, green: 0.42, blue: 1), Palette.ember]
        case .attention: return [Color(red: 1, green: 0.86, blue: 0.32), Palette.amber, Color(red: 1, green: 0.62, blue: 0.16)]
        }
    }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: reduceMotion)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            let voice = CGFloat(min(max(level, 0), 1))
            let pulse: CGFloat = reduceMotion ? 0 : mood == .listening ? voice * 0.16 : CGFloat(sin(t * (mood == .working ? 3.2 : 1.3))) * 0.025
            let turn: Double = reduceMotion ? 40 : t * (mood == .working ? 140 : 18)
            ZStack {
                if mood == .listening && !reduceMotion {
                    Circle().stroke(colors[0].opacity(0.35), lineWidth: 2).scaleEffect(1.12 + voice * 0.45)
                }
                Circle().fill(AngularGradient(colors: colors + [colors[0]], center: .center, angle: .degrees(turn)))
                    .blur(radius: size * 0.14).clipShape(Circle())
                Circle().fill(RadialGradient(colors: [.white.opacity(0.6), .white.opacity(0)], center: UnitPoint(x: 0.34, y: 0.28),
                                             startRadius: 0, endRadius: size * 0.6))
                    .blendMode(.screen)
            }
            .frame(width: size, height: size)
            .scaleEffect(1 + pulse)
            .shadow(color: colors[1].opacity(0.4), radius: size * 0.2, y: size * 0.08)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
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
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var typed = ""
    @State private var showSettings = false
    @State private var showActivity = false
    @State private var showAllNeeds = false
    @State private var showTalk = false
    @State private var showDevice = false
    @State private var earlier = false
    @State private var width: CGFloat = 0
    @State private var picture: PhotosPickerItem?
    @State private var jpeg: Data?
    @State private var preparing = false
    @AppStorage("flowMode", store: SharedConfig.defaults) private var flowMode = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var codex = false
    @FocusState private var editing: Bool

    private var listening: Bool { voice.mode == .command }
    private var running: [Brain.Request] { brain.requests.filter { !$0.finished && !$0.uncertain } }
    private var busy: Bool { !running.isEmpty || !feed.work.isEmpty }
    private var asks: Int { brain.confirms.count + brain.rules.count + feed.needs.count }
    private var clean: String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var mood: Orb.Mood {
        if listening { return .listening }
        if !running.isEmpty { return .working }
        if !brain.confirms.isEmpty { return .attention }
        return .idle
    }

    var body: some View {
        NavigationStack {
            layout
            .background(Palette.page)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .background { BubbleLayerView().frame(width: 240, height: 68).opacity(0.01) }
            .toolbar { toolbar }
            .navigationBarTitleDisplayMode(.inline)
            .sheet(isPresented: $showSettings) { SetupView(close: { showSettings = false }, onDone: { Wiring.start() }) }
            .fullScreenCover(isPresented: $showTalk) { TalkView() }
            .sheet(isPresented: $showDevice) {
                NavigationStack {
                    DeviceControlView().toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { showDevice = false } } }
                }
            }
            .onAppear {
                if Fixture.scene == "talk" { showTalk = true }
                if Fixture.scene == "device" { showDevice = true }
                if Fixture.scene == "settings" { showSettings = true }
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
            .tint(Palette.ember)
        }
        .connectPrompt(links) { Wiring.start() }
    }

    // MARK: Layout

    /// Wide iPads get two panes: what is going on, and the conversation. Everything else gets one column.
    @ViewBuilder private var layout: some View {
        if width >= 1000 {
            HStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 26) {
                        header
                        status
                        if !feed.done.isEmpty { doneSection }
                        if !relay.runnerUp { deviceCard }
                    }
                    .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 24)
                }
                .frame(width: 390)
                .refreshable { await brain.recover(); await feed.load() }
                Divider().ignoresSafeArea(edges: .bottom)
                stream { if brain.requests.isEmpty { startSection } else { conversation } }
            }
        } else {
            stream {
                header
                status
                if brain.requests.isEmpty {
                    startSection
                    if !feed.done.isEmpty { doneSection }
                    if !relay.runnerUp { deviceCard }
                } else { conversation }
            }
        }
    }

    @ViewBuilder private var status: some View {
        if let version = updates.available { updateBanner(version) }
        if !brain.notice.isEmpty || !voice.problem.isEmpty { notices }
        if asks > 0 { needsSection }
        if !feed.work.isEmpty { workSection }
    }

    /// A scrolling column that follows the newest answer, with the composer pinned under it.
    private func stream<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        let inner = content()
        return ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    inner
                    Color.clear.frame(height: 1).id("end")
                }
                .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 16)
                .frame(maxWidth: 720).frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await brain.recover(); await feed.load() }
            .safeAreaInset(edge: .bottom) { composer }
            .onChange(of: running.first?.id) { _, id in
                if id != nil { withAnimation(.smooth) { proxy.scrollTo("end", anchor: .bottom) } }
            }
            .onChange(of: running.first?.reply.count) { _, _ in proxy.scrollTo("end", anchor: .bottom) }
        }
    }

    private var deviceCard: some View {
        Button { showDevice = true } label: {
            HStack(spacing: 14) {
                Image(systemName: "hand.tap.fill").font(.title3).foregroundStyle(Palette.ember).frame(width: 28)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Let Wingman use your apps").font(.body.weight(.medium)).foregroundStyle(.primary)
                    Text("Set it up once, right here. No computer.").font(.footnote).foregroundStyle(.secondary)
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
            }
            .padding(16).contentShape(Rectangle())
            .background(Palette.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    // MARK: Header

    private var greeting: String {
        let hour = Calendar.current.component(.hour, from: Fixture.now ?? Date())
        switch hour {
        case 5..<12: return "Good morning"
        case 12..<17: return "Good afternoon"
        case 17..<23: return "Good evening"
        default: return "Still up"
        }
    }

    private var summary: String {
        if !brain.connected { return "Reconnecting to your brain…" }
        var parts: [String] = []
        if asks > 0 { parts.append(asks == 1 ? "1 thing needs you" : "\(asks) things need you") }
        let working = running.count + feed.work.filter { $0.status == "running" }.count
        if working > 0 { parts.append("working on \(working)") }
        if parts.isEmpty { return assistant.paused ? "All clear. Autopilot is paused." : "All clear. Ask for anything." }
        let line = parts.joined(separator: ", ")
        return line.prefix(1).uppercased() + String(line.dropFirst()) + "."
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(greeting).font(.system(.largeTitle, design: .rounded, weight: .bold))
            HStack(spacing: 8) {
                Circle().fill(brain.connected ? Color.green : Color.orange).frame(width: 7, height: 7)
                Text(summary).font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Button { showActivity = true } label: { Image(systemName: "square.stack.3d.up") }
                .accessibilityLabel("Activity")
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            if !brain.requests.isEmpty {
                Button { withAnimation(.snappy) { brain.startOver() } } label: { Image(systemName: "square.and.pencil") }
                    .accessibilityLabel("New conversation")
            }
            if busy || listening {
                Button(role: .destructive) { brain.kill() } label: {
                    Label("Stop", systemImage: "stop.fill").labelStyle(.titleAndIcon).font(.subheadline.weight(.semibold))
                }
                .buttonStyle(.bordered).tint(.red).controlSize(.small)
                .accessibilityLabel("Stop everything and pause Autopilot")
            }
            Button { showSettings = true } label: { Image(systemName: "gearshape") }
                .accessibilityLabel("Settings")
        }
    }

    private func updateBanner(_ version: String) -> some View {
        HStack(spacing: 14) {
            Image(systemName: "arrow.down.circle.fill").font(.title2).foregroundStyle(Palette.ember)
            VStack(alignment: .leading, spacing: 2) {
                Text("Wingman \(version) is ready").font(.subheadline.weight(.semibold))
                Text("Open SideStore and tap Update. Your setup stays.").font(.footnote).foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            Button("Open") { if let url = URL(string: "sidestore://") { openURL(url) } }
                .buttonStyle(.borderedProminent).controlSize(.small)
        }
        .padding(14)
        .background(Palette.card, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    private var notices: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !brain.notice.isEmpty {
                Button { brain.notice = "" } label: { Label(brain.notice, systemImage: "xmark.circle.fill") }
                    .font(.callout).foregroundStyle(.orange)
            }
            if !voice.problem.isEmpty { Label(voice.problem, systemImage: "mic.slash").font(.callout).foregroundStyle(.orange) }
        }
    }

    // MARK: Needs you

    private var needsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle("Needs you", count: asks)
            ForEach(brain.confirms) { c in
                Decision(kind: "Approve this?", text: c.text, detail: c.because.joined(separator: " "),
                         yes: "Approve", no: "Decline") { brain.answer(c, true) } decline: { brain.answer(c, false) }
            }
            ForEach(brain.rules) { r in
                Decision(kind: "New rule", text: r.text, detail: r.effect == "block" ? "Wingman will refuse this from now on." : "Wingman will ask first from now on.",
                         yes: "Keep rule", no: "Discard") { brain.answer(r, true) } decline: { brain.answer(r, false) }
            }
            let shown = showAllNeeds ? feed.needs : Array(feed.needs.prefix(3))
            if !shown.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(shown.enumerated()), id: \.element.id) { index, need in
                        if index > 0 { Divider().padding(.leading, 44) }
                        NeedRow(need: need) { withAnimation(.snappy) { feed.dismiss(need) } }
                    }
                    if feed.needs.count > 3 {
                        Divider().padding(.leading, 16)
                        Button(showAllNeeds ? "Show fewer" : "Show all \(feed.needs.count)") { withAnimation(.snappy) { showAllNeeds.toggle() } }
                            .font(.subheadline.weight(.medium)).frame(maxWidth: .infinity, alignment: .leading).padding(14)
                    }
                }
                .background(Palette.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            }
        }
    }

    // MARK: Working on

    private var workSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle("In the background", count: feed.work.count)
            VStack(spacing: 0) {
                ForEach(Array(feed.work.enumerated()), id: \.element.id) { index, item in
                    if index > 0 { Divider().padding(.leading, 50) }
                    HStack(alignment: .top, spacing: 14) {
                        Orb(mood: item.status == "running" ? .working : .idle, size: 22).padding(.top, 2)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(item.title).font(.body.weight(.medium)).lineLimit(2)
                            Text(item.step).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                        }
                        Spacer(minLength: 8)
                        Button(feed.busy.contains(item.id) ? "Stopping" : "Stop") { feed.stop(item) }
                            .font(.footnote.weight(.semibold)).buttonStyle(.bordered).controlSize(.small)
                            .disabled(feed.busy.contains(item.id))
                    }
                    .padding(14)
                }
            }
            .background(Palette.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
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

    private var startSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(spacing: 14) {
                Button { startTalking() } label: { Orb(mood: mood, level: voice.level, size: 128).padding(20).contentShape(Circle()) }
                    .buttonStyle(.plain).accessibilityLabel("Talk to Wingman")
                Text("Tap to talk").font(.callout.weight(.medium)).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity).padding(.vertical, 18)
            SectionTitle("Or start with", count: nil)
            VStack(spacing: 0) {
                let ideas: [(String, String)] = [
                    ("sparkle.magnifyingglass", "What needs my attention today?"),
                    ("globe", "Put up a one-page site for "),
                    ("doc.text.magnifyingglass", "Research this and give me the short version on "),
                    ("brain.head.profile", "Remember that I prefer "),
                ]
                ForEach(Array(ideas.enumerated()), id: \.offset) { index, idea in
                    if index > 0 { Divider().padding(.leading, 52) }
                    Button {
                        typed = idea.1
                        editing = true
                    } label: {
                        HStack(spacing: 14) {
                            Image(systemName: idea.0).font(.body).foregroundStyle(Palette.ember).frame(width: 24)
                            Text(idea.1.trimmingCharacters(in: .whitespaces) + (idea.1.hasSuffix(" ") ? "…" : ""))
                                .foregroundStyle(.primary).multilineTextAlignment(.leading)
                            Spacer()
                        }
                        .padding(14).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .background(Palette.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        }
    }

    private var doneSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle("Done for you today", count: feed.done.count)
            VStack(alignment: .leading, spacing: 12) {
                ForEach(feed.done.prefix(4)) { item in
                    Label { Text(item.text).font(.subheadline).lineLimit(3) } icon: {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                    }
                }
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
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
                        TextField(flowMode ? "Dictate or paste text to clean up" : codex ? "Ask ChatGPT" : "Ask Wingman anything",
                                  text: $typed, axis: .vertical)
                            .lineLimit(1...6).focused($editing)
                    }
                }
                .padding(.horizontal, 16).padding(.vertical, 14)
                .background(Palette.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))

                Button(action: primary) {
                    ZStack {
                        Orb(mood: mood, level: voice.level, size: 52)
                        Image(systemName: listening ? "stop.fill" : clean.isEmpty ? "mic.fill" : "arrow.up")
                            .font(.title3.weight(.bold)).foregroundStyle(.white)
                            .shadow(color: .black.opacity(0.25), radius: 2, y: 1)
                    }
                }
                .buttonStyle(.plain)
                .disabled(!clean.isEmpty && (preparing || (picture != nil && jpeg == nil)))
                .accessibilityLabel(listening ? "Finish and send" : clean.isEmpty ? "Talk" : "Send")
            }
        }
        .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 8)
        .frame(maxWidth: 720).frame(maxWidth: .infinity)
        .background(.bar)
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
            Text(title).font(.title3.weight(.semibold))
            if let count, count > 0 {
                Text("\(count)").font(.footnote.weight(.semibold)).monospacedDigit()
                    .padding(.horizontal, 7).padding(.vertical, 2)
                    .background(Palette.amber.opacity(0.22), in: Capsule())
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
            Label(kind, systemImage: "hand.raised.fill").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ember)
            Text(text).font(.body.weight(.medium)).fixedSize(horizontal: false, vertical: true)
            if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(.secondary) }
            HStack(spacing: 10) {
                Button(action: approve) { Text(yes).frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent)
                Button(role: .destructive, action: decline) { Text(no).frame(maxWidth: .infinity) }.buttonStyle(.bordered)
            }
            .controlSize(.large).padding(.top, 2)
        }
        .padding(16)
        .background(Palette.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Palette.amber.opacity(0.55), lineWidth: 1))
    }
}

struct NeedRow: View {
    let need: NeedItem
    let dismiss: () -> Void
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: "circle").font(.body).foregroundStyle(Palette.amber).frame(width: 18).padding(.top, 1)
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
            .background(Palette.amber.opacity(0.2), in: Capsule())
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
                Orb(mood: .idle, size: 120).padding(.top, 56)
                VStack(spacing: 10) {
                    Text("Wingman").font(.system(size: 40, weight: .bold, design: .rounded))
                    Text("Talk to it like a person. It does the work, shows you proof and asks before anything risky.")
                        .font(.body).foregroundStyle(.secondary).multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                VStack(spacing: 12) {
                    Button(action: paste) {
                        Label("Paste my Wingman link", systemImage: "doc.on.clipboard").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent).controlSize(.large)
                    Text("Open the Wingman page you were sent and tap Connect Wingman, or copy its link and paste it here.")
                        .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
                VStack(alignment: .leading, spacing: 10) {
                    Text("Or enter it yourself").font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
                    TextField("Brain address", text: $url)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                        .padding(14).background(Palette.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    SecureField("Owner key", text: $token)
                        .focused($focused)
                        .padding(14).background(Palette.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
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
        .background(Palette.page)
        .tint(Palette.ember)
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

// MARK: - Screenshot fixtures (Debug builds only, launched with -WingmanScreens full|empty|setup|talk|device|settings)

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

    @MainActor static func seed() {
        #if DEBUG
        let feed = HomeFeed.shared
        feed.frozen = true
        let brain = Brain.shared
        brain.connected = true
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

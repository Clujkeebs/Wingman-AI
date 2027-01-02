// The dot's link to the brain: one WebSocket (/v1/dot) for commands, partial transcripts (speculative
// prefetch), confirmations and the live event stream. REST for the setup/memory/rules/history screens.
import Foundation
import SwiftUI
import UIKit

struct PendingConfirm: Identifiable, Equatable {
    let id: String; let text: String; let because: [String]
    var expiresAt: Date?
    /// The agent that asks, and its name.
    var agent = "", from = ""
    /// Your yes can hold for good, at one place: "on ebay.com". This agent then sends or posts there without asking.
    var always = ""
    /// The question without the name in front, for the agent's own page.
    var plain: String {
        guard !from.isEmpty, text.hasPrefix(from + ":") else { return text }
        return String(text.dropFirst(from.count + 1)).trimmingCharacters(in: .whitespaces)
    }
    /// An agent asks and goes on with other work: this waits for days and holds nothing up.
    var lasting: Bool { id.wholeMatch(of: /a\d+/) != nil }
    init(id: String, text: String, because: [String], expiresAt: Date? = nil) { self.id = id; self.text = text; self.because = because; self.expiresAt = expiresAt }
    init?(_ e: [String: Any]) {
        guard let id = e["id"] as? String, let text = e["text"] as? String else { return nil }
        self.init(id: id, text: text, because: e["because"] as? [String] ?? [], expiresAt: (e["expiresAt"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) })
        agent = e["agent"] as? String ?? ""; from = e["from"] as? String ?? ""; always = e["always"] as? String ?? ""
    }
    /// What waits on the server for days joins what is here, and what was answered elsewhere goes. The rest lives in the socket alone.
    static func merged(_ now: [PendingConfirm], server: [PendingConfirm]) -> [PendingConfirm] {
        let there = server.filter(\.lasting)
        let kept = now.filter { c in !c.lasting || there.contains { $0.id == c.id } }
        return kept + there.filter { c in !now.contains { $0.id == c.id } }
    }
}
struct ProposedRule: Identifiable, Equatable { let id: Int; let text: String; let effect: String }

/// Where Wingman is acting: 0 to 1 across and down the screen, and the screen's width over its height.
struct Aim: Equatable {
    /// Something on that screen: its place and what sort of thing it is. The words on it are never sent.
    struct Box: Equatable { var frame: CGRect; var kind: Int }
    var x: Double; var y: Double; var aspect: Double; var pressed: Bool
    var boxes: [Box] = []
    init(x: Double, y: Double, aspect: Double, pressed: Bool, boxes: [Box] = []) { self.x = x; self.y = y; self.aspect = aspect; self.pressed = pressed; self.boxes = boxes }
    static func boxes(_ raw: Any?) -> [Box] {
        let whole = CGRect(x: 0, y: 0, width: 1, height: 1)
        return (raw as? [[Double]] ?? []).prefix(60).compactMap { b in
            guard b.count == 5, b.allSatisfy(\.isFinite) else { return nil }
            let r = CGRect(x: b[0], y: b[1], width: b[2], height: b[3]).intersection(whole)
            return r.isNull || r.isEmpty ? nil : Box(frame: r, kind: b[4] == 0 ? 0 : b[4] == 2 ? 2 : 1)
        }
    }
    init?(_ e: [String: Any]) {
        guard let x = e["x"] as? Double, let y = e["y"] as? Double, let aspect = e["aspect"] as? Double,
              x.isFinite, y.isFinite, aspect.isFinite, aspect > 0 else { return nil }
        self.init(x: min(max(x, 0), 1), y: min(max(y, 0), 1), aspect: aspect, pressed: e["phase"] as? String == "press", boxes: Aim.boxes(e["boxes"]))
    }
}

// Ask iOS for time to finish one command when Wingman opens another app.
// End on completion or system expiry. Background time is never guaranteed.
@MainActor
private final class CommandWindow {
    private var identifier = UIBackgroundTaskIdentifier.invalid
    init() {
        identifier = UIApplication.shared.beginBackgroundTask(withName: "Finish Wingman command") { [weak self] in
            Task { @MainActor in self?.finish() }
        }
    }
    func finish() {
        guard identifier != .invalid else { return }
        UIApplication.shared.endBackgroundTask(identifier)
        identifier = .invalid
    }
}

@MainActor
final class Brain: ObservableObject {
    static let shared = Brain()
    @Published var connected = false { didSet { if connected != oldValue { connected ? reached() : opening() } } }
    /// Trying for a while with no answer. Until then the app says "Connecting", not "Offline".
    @Published private(set) var offline = false
    private var late: Task<Void, Never>?
    @Published var state = "idle"           // listening | working | done | needs-you | idle
    @Published var statusText = "Idle"
    @Published var lastSay = ""
    @Published var lastAckMs: Double?
    @Published var lastDoneMs: Double?
    @Published var confirms: [PendingConfirm] = []
    /// What holds up the job in hand. The rest can wait.
    var pressing: [PendingConfirm] { confirms.filter { !$0.lasting } }
    @Published var rules: [ProposedRule] = []
    /// Where it acted in the last moment. Empty again 1.5 s after the last action.
    @Published var aim: Aim?
    private var aimOver: Task<Void, Never>?
    /// When it last pressed, and for which request of yours. Noted as the word comes in: the bubble draws a moment later, and by then a short job is over.
    private(set) var pressedAt = Date.distantPast
    private(set) var aimedFor: String?
    /// You came back while something waits for your OK: Home puts away what covers it.
    @Published var showApproval = false
    private var frontAt = Date.distantPast
    @Published var lastFlow = ""             // last Flow dictation, cleaned
    @Published var lastFlowNote = ""         // "Typed on ipad" / "Copied"
    /// The line, and whether it answers something you said out loud.
    var onSpeak: ((String, Bool) -> Void)?
    var onState: ((String, String) -> Void)?

    private var ws: URLSessionWebSocketTask?
    private var backoff: Double = 0.5
    private var retry: Task<Void, Never>?
    private var openedAt = Date.distantPast
    /// The ping we are waiting to hear back from. A newer one takes its place.
    private var asked: UUID?
    private var activeWatch: NSObjectProtocol?
    @Published var requests: [Request] = [] { didSet { holdAwake() } }
    /// Live steps of background jobs by job number, newest last.
    @Published var jobSteps: [Int: [JobStep]] = [:]
    // Running steps are not completed steps. Keep at most one live event per run.
    @Published private(set) var currentSteps: [Int: JobStep] = [:]
    private var progressAt: [Int: Date] = [:]
    func activity(_ agent: AgentItem) -> String? {
        guard agent.working, let id = agent.run else { return nil }
        if offline { return "Reconnecting to check progress…" }
        if let live = currentSteps[id] { return live.text }
        // A pre-event poll may still say "Searching" after the search has ended.
        guard progressAt[id] == nil else { return nil }
        return OwnerStep.shown(agent.step)
    }
    @Published var notice = ""
    private var session = UUID()
    struct Request: Identifiable {
        let id: String
        let text: String
        let codex: Bool
        var spoken = false
        var task: Int?
        var progress = "Sending"
        /// What was recognised, when a name in it was put right.
        var heard: String?
        /// What you showed with it.
        var showing: [UIImage] = []
        /// The model at home that answers this one. Empty when your server does.
        var here = ""
        var answeredBy = ""
        var onComputer = false
        var computerSession: UUID?
        var needsModel = false
        var needsWeb = false
        // Ephemeral. This is never part of answer history or a tool replay.
        var canCheckSources = false
        var sources: Research.Result?
        var capturing = false
        var owner: DraftBook?
        var sight: UUID?
        var needsScreen = false
        var draftOnly = false
        var codeOnly = false
        /// Asked while private mode was on: nothing about it goes out later either.
        var kept = false
        var screenReceipt: String?
        var reply = ""
        var finished = false
        var failed = false
        var uncertain = false
        var started = Date()
        var ended: Date?
        var steps: [StepLine] = []
        /// What was already read out, and whether to stay quiet about the rest.
        var speech = AnswerSpeech()
        var quiet = false
        var hush: Int?
        mutating func step(_ text: String) {
            let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !t.isEmpty, steps.last?.text != t { steps.append(StepLine(text: t, at: Date())) }
        }
    }

    struct JobStep: Identifiable, Equatable {
        let id: UUID
        let qid: Int
        let kind: String
        let text: String
        let at: Date

        /// Reads {qid, kind, text, ts}. Older brains send only qid and text.
        init?(_ e: [String: Any], now: Date = Date()) {
            guard let qid = e["qid"] as? Int, let raw = e["text"] as? String else { return nil }
            let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { return nil }
            id = UUID()
            self.qid = qid
            kind = e["kind"] as? String ?? "step"
            self.text = text
            at = (e["ts"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } ?? now
        }
    }

    init() {
        activeWatch = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                self.frontAt = Date()
                if !self.pressing.isEmpty { self.showApproval = true }
                if self.ws != nil { self.revive() }
            }
        }
    }

    private func reached() { late?.cancel(); late = nil; offline = false }

    private func opening() {
        currentSteps = [:]; progressAt = [:]
        late?.cancel()
        offline = false
        late = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(4)) } catch { return }
            if let self, !self.connected { self.offline = true }
        }
    }

    func connect() {
        guard SharedConfig.configured, ws == nil else { return }
        if late == nil { opening() }
        retry?.cancel(); retry = nil
        openedAt = Date()
        let wsURL = SharedConfig.wsBase + "/v1/dot?device=" + SharedConfig.deviceName
        guard let url = URL(string: wsURL) else { return }
        var req = URLRequest(url: url)
        req.setValue("Bearer \(SharedConfig.token)", forHTTPHeaderField: "Authorization")
        let task = URLSession.shared.webSocketTask(with: req)
        ws = task
        task.resume()
        receive(task)
        ping(task)
    }

    func disconnect() {
        for r in requests where !r.finished { r.owner?.hold(r.id, rejected: r.capturing) }
        for capture in captures.values { capture.cancel() }
        captures.removeAll()
        for work in localJobs.values { work.cancel() }
        WorkShelf.shared.clear()
        screenTask?.cancel()
        session = UUID()
        retry?.cancel(); retry = nil
        asked = nil
        ws?.cancel(with: .goingAway, reason: nil)
        ws = nil; connected = false
        requests = []; confirms = []; rules = []; jobSteps = [:]; currentSteps = [:]; progressAt = [:]
        lastSay = ""; lastFlow = ""; lastFlowNote = ""; notice = ""
        aimOver?.cancel(); aim = nil; showApproval = false
        Wallet.shared.lost()
        setState("idle", "Connecting")
    }

    private func ping(_ task: URLSessionWebSocketTask) {
        Task { [weak self] in
            while let self, self.ws === task {
                try? await Task.sleep(for: .seconds(20))
                guard self.ws === task else { return }
                self.check(task, within: 8)
                self.holdAwake()
            }
        }
    }

    /// Call when Wingman comes back to the front: a socket that died while it was away is replaced at once.
    func revive() {
        guard !Fixture.on, SharedConfig.configured else { return }
        if !connected { opening() } // time spent in the background does not count
        guard let task = ws else { backoff = 0.5; connect(); return }
        // One that is still opening gets a fair chance first.
        if !connected && Date().timeIntervalSince(openedAt) < 5 { return }
        check(task, within: 0.7)
    }

    private func check(_ task: URLSessionWebSocketTask, within limit: Double) {
        let ask = UUID()
        asked = ask
        task.sendPing { [weak self] error in
            let answered = error == nil
            Task { @MainActor in
                guard let self, self.asked == ask else { return }
                self.asked = nil
                if !answered { self.replace(task) }
            }
        }
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(limit))
            guard let self, self.asked == ask else { return }
            self.replace(task)
        }
    }

    private func replace(_ task: URLSessionWebSocketTask) {
        guard ws === task else { return }
        asked = nil
        ws = nil
        connected = false
        backoff = 0.5
        task.cancel(with: .goingAway, reason: nil)
        connect()
        Wallet.shared.lost()
    }

    private func receive(_ task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            Task { @MainActor in
                guard let self, self.ws === task else { return }
                switch result {
                case .failure:
                    self.connected = false; self.ws = nil
                    self.holdAwake() // a request that may be lost must not keep Wingman awake for good
                    Wallet.shared.lost()
                    let delay = self.backoff; self.backoff = min(self.backoff * 2, 15)
                    self.retry?.cancel()
                    self.retry = Task { [weak self] in
                        do { try await Task.sleep(for: .seconds(delay)) } catch { return }
                        self?.connect()
                    }
                case .success(let msg):
                    if !self.connected {
                        Task { await self.recover(); await self.restore(); await HomeFeed.shared.load(); LooksDesk.shared.reload() }
                        Task { await Prefs.shared.load() }
                        // Notifications are this app's job while it is connected, if iOS lets it.
                        Task { await self.hello(); self.tellSites(); self.tellSharing() }
                    }
                    self.connected = true; self.backoff = 0.5
                    if case .string(let s) = msg, let d = s.data(using: .utf8), let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { self.handle(obj) }
                    self.receive(task)
                }
            }
        }
    }

    /// You are in a spoken exchange right now.
    private var talking: Bool { requests.first { !$0.finished }?.spoken ?? false }

    /// While a job this device started is running, Wingman has to stay awake to carry it out.
    /// One whose delivery is unconfirmed may be running too, so it counts for ten minutes.
    private func holdAwake() {
        guard !Fixture.on else { return }
        #if DEBUG
        if testBook != nil { return }
        #endif
        Voice.shared.keepAlive(requests.contains { !$0.finished && (!$0.uncertain || Date().timeIntervalSince($0.started) < 600) })
    }

    /// Reads out part of an answer, unless you stopped it or moved on.
    private func readOut(_ lines: [String], _ i: Int) {
        for line in lines where !requests[i].quiet {
            if let mark = requests[i].hush, mark != Voice.shared.hushes { requests[i].quiet = true; return }
            requests[i].hush = Voice.shared.hushes
            if let receipt = requests[i].screenReceipt, ServerVoice.chosen, !LocalAnswer.on {
                requests[i].screenReceipt = nil
                onSpeak?(receipt, requests[i].spoken)
                return
            }
            if requests[i].kept {
                if Speech.When.current.allows(spoken: requests[i].spoken) { Voice.shared.say(line, kept: true) }
            } else { onSpeak?(line, requests[i].spoken) }
        }
    }

    func ownerSpeaking() {
        quieten(all: true)
    }

    /// Stop talking. An answer that was partly read out does not start again; `all` silences every one still coming.
    private func quieten(all: Bool) {
        for i in requests.indices where !requests[i].finished && (all || requests[i].hush != nil) { requests[i].quiet = true }
        #if DEBUG
        if testBook != nil { return }
        #endif
        Voice.shared.stopSpeaking()
    }

    private func setState(_ s: String, _ text: String) {
        state = s; statusText = text
        #if DEBUG
        if testBook != nil { return }
        #endif
        SharedConfig.lastStatus = text
        onState?(s, text)
    }

    /// What it is doing this second, in plain words. Empty when nothing you asked for is running.
    var liveLine: String { requests.first(where: \.running)?.progress ?? "" }

    private func point(_ to: Aim) {
        if to.pressed { pressedAt = .now }
        aimedFor = requests.first(where: \.running)?.id
        var to = to
        // The press follows a move and leaves the outline out.
        if to.pressed, to.boxes.isEmpty, let aim, aim.aspect == to.aspect { to.boxes = aim.boxes }
        aim = to
        aimOver?.cancel()
        aimOver = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(1.5)) } catch { return }
            self?.aim = nil
        }
    }

    func handle(_ e: [String: Any]) {
        let type = e["type"] as? String ?? ""
        switch type {
        case "ack":
            guard let ref = e["ref"] as? String, let i = requests.firstIndex(where: { $0.id == ref && !$0.finished }) else { return }
            guard !requests[i].capturing, !retireRevoked(i), requests[i].owner == nil || requests[i].owner === currentBook,
                  let task = e["task"] as? Int, requests[i].task == nil || requests[i].task == task else { return }
            requests[i].task = task
            lastAckMs = e["ms"] as? Double
            requests[i].progress = requests[i].codex ? "Asking ChatGPT" : "Working"
        case "step" where e["qid"] is Int:
            guard let step = JobStep(e) else { return }
            if let newer = progressAt[step.qid], step.at < newer { return }
            if step.kind == "tool" || step.kind == "step" {
                if progressAt[step.qid] == nil, progressAt.count >= 60, let oldest = progressAt.keys.min() {
                    progressAt[oldest] = nil
                }
                progressAt[step.qid] = step.at
                currentSteps[step.qid] = nil
            }
            // Legacy tool messages are progress, never proof of completion.
            let phase = e["phase"] as? String
            if phase == "doing" || (phase == nil && (step.kind == "tool" || step.kind == "step")) {
                guard step.kind != "text", OwnerStep.shown(step.text) != nil else {
                    currentSteps[step.qid] = nil
                    return
                }
                if currentSteps[step.qid] == nil, currentSteps.count >= 20, let oldest = currentSteps.keys.min() {
                    currentSteps[oldest] = nil
                }
                currentSteps[step.qid] = step
                return
            }
            guard phase == "done", step.kind == "tool" || step.kind == "step",
                  OwnerStep.shown(step.text) != nil else { return }
            var list = jobSteps[step.qid] ?? []
            if list.last?.text == step.text, list.last?.kind == step.kind { return }
            list.append(step)
            if jobSteps[step.qid] == nil, jobSteps.count >= 20, let oldest = jobSteps.keys.min() { jobSteps[oldest] = nil }
            jobSteps[step.qid] = Array(list.suffix(60))
        case "delta", "step", "status", "done":
            guard let task = e["task"] as? Int else {
                if type == "status", let text = e["text"] as? String, !requests.contains(where: { !$0.finished }) {
                    setState(e["state"] as? String ?? "idle", text)
                }
                return
            }
            guard let i = requests.firstIndex(where: { $0.task == task && !$0.finished }) else { return }
            guard !retireRevoked(i), requests[i].owner == nil || requests[i].owner === currentBook else { return }
            if type == "done" { complete(requests[i].id, e); return }
            if let text = e["text"] as? String {
                if type == "delta" {
                    requests[i].reply += text
                    // Text can turn out to be a note before a tool runs. Read it out early only when it is sure to be the
                    // answer: ChatGPT mode has no tools, and the brain may mark a piece with answer: true.
                    if requests[i].codex || e["answer"] as? Bool == true { readOut(requests[i].speech.stream(text), i) }
                } else {
                    let plain = OwnerStep.shown(text)
                    if type == "step" {
                        requests[i].speech.workStarted() // hidden work too: text before it was a note, not the answer
                        switch e["phase"] as? String {
                        case "quiet", "doing": break
                        default: if let plain { requests[i].step(plain) } // done, or an older server
                        }
                    }
                    // A finished step is not what it is doing now.
                    let now = type == "status" || e["phase"] as? String == "doing" ? plain ?? "Working" : "Working"
                    requests[i].progress = now
                    setState("working", now)
                }
            }
        case "speak":
            if let t = e["text"] as? String {
                if e["always"] as? Bool != true, requests.first(where: { !$0.finished })?.quiet == true { return }
                if let i = requests.firstIndex(where: { !$0.finished }) { requests[i].speech.alreadySaid(t) }
                let mine = talking
                onSpeak?(t, mine || e["always"] as? Bool == true) // a timer you set is said out loud
                // Yes or no, from wherever you are: to what holds the job up, or to a question just read out.
                if mine, !pressing.isEmpty || t.hasSuffix("Yes or no?") || t.hasSuffix("Yes?") { Voice.shared.invite(10) }
            }
        case "approvals":
            let items = e["items"] as? [[String: Any]] ?? []
            confirms = items.compactMap(PendingConfirm.init)
            if !pressing.isEmpty, Date().timeIntervalSince(frontAt) < 5 { showApproval = true } // the bubble was tapped and the link had to reopen
        case "confirm-closed":
            if let id = e["id"] as? String { confirms.removeAll { $0.id == id }; Notify.shared.closed(id) }
        case "confirm":
            guard let c = PendingConfirm(e) else { return }
            let known = confirms.contains { $0.id == c.id }
            if !known { confirms.append(c) }
            // Home may have shown it already. It still has to ring, once.
            Notify.shared.approval(c.id, c.text, quiet: e["quiet"] as? Bool ?? false)
            if known { return }
            // The question itself is read out by the server's "speak" that follows.
            if !c.lasting { setState("needs-you", c.text) }
        case "notice":
            HomeFeed.shared.soon()
            if let n = NoticeItem(e) { Notify.shared.notice(n, job: e["job"] as? Int, several: (e["more"] as? Int ?? 0) > 0, ids: e["ids"] as? [Int] ?? [n.id]) }
        case "agents", "groups": HomeFeed.shared.soon(); Board.shared.soon()
        case "reminders": HomeFeed.shared.soon()
        case "vault": Task { await Logins.shared.load() }
        case "hosted": Task { await Online.shared.load() }
        case "ask": // the server wants something from this device's own calendar, reminders or contacts
            guard let id = e["id"] as? String, let what = e["do"] as? String else { return }
            let args = e["args"] as? [String: Any] ?? [:], window = CommandWindow()
            Task {
                defer { window.finish() }
                do { send(["type": "answer", "id": id, "ok": true, "value": try await DeviceTools.run(what, args)]) }
                catch { send(["type": "answer", "id": id, "ok": false, "error": error.localizedDescription]) }
            }
        case "lock": if let now = LockState(e["lock"] as? [String: Any]) { withAnimation(Spring.soft) { HomeFeed.shared.lock = now } }
        case "ais": Task { await OwnAis.shared.load() }
        case "connect": // you asked for it out loud. Tact has its own page
            if let id = e["service"] as? String { if id == "tact" { HomeFeed.shared.soon() } else { HomeFeed.shared.linking = id } }
            Notify.shared.finished("Sign in to go on", "Tap to open Wingman. The sign-in comes up there.") // only shown behind another app
        case "hire": HomeFeed.shared.hiring = true
        case "linked":
            if let id = e["service"] as? String { Services.shared.finish(id) }
            HomeFeed.shared.wants = ""; HomeFeed.shared.soon()
            Task { await Services.shared.load() }
        case "card":
            Cards.shared.take(e)
            if let card = e["card"] as? [String: Any], card["kind"] as? String == "looks", let id = card["id"] as? String { LooksDesk.shared.newest = id }
        case "back": if let task = e["task"] as? Int { Cards.shared.undo(task: task, e["id"] as? Int) }
        case "mail": HomeFeed.shared.soon(); Task { await Post.shared.load() }
        case "looks": if let id = e["id"] as? String { LooksDesk.shared.changed(id) }
        case "notes": if let id = e["id"] as? String { Notes.shared.changed(id) }
        case "eyes": Eyes.shared.take(e["list"] as? [String: Any], ended: e["ended"] as? String)
        case "whens": Task { await WhenList.shared.load() }
        case "minis": HomeFeed.shared.soon(); Task { await MiniApps.shared.refresh() }
        case "tact": HomeFeed.shared.soon(); if Stage.shared.corner == .tact { Task { await TactDesk.shared.load() } }
        case "rule-proposed":
            rules.append(ProposedRule(id: e["id"] as? Int ?? 0, text: e["text"] as? String ?? "", effect: e["effect"] as? String ?? "confirm"))
        case "agent-pointer":
            if let slug = e["slug"] as? String, let target = AgentTarget(e) { AgentChat.open(slug).point(target) }
        case "pointer":
            if let to = Aim(e) { point(to) }
        case "leaving":
            if e["device"] as? String == SharedConfig.deviceName { Bubble.shared.leaving() }
        case "bubble":
            if e["device"] as? String == SharedConfig.deviceName, let on = e["show"] as? Bool { Bubble.shared.show(on) }
        case "flow":
            onFlow(e)
        case "brief":
            if let s = e["spoken"] as? String { onSpeak?(s, false) }
        default: break
        }
    }

    /// Who is here and what this device can do. Said again when that changes.
    func hello() async {
        let notifies = await Notify.shared.allowed()
        guard connected else { return } // it is said when the link is there
        send(["type": "hello", "notifies": notifies, "can": DeviceTools.can, "pages": Array(Pages.shared.open.keys)])
    }
    /// Where you signed in on this device, so that Wingman and your agents know what they can look at. Only the names of the sites.
    func tellSites() { send(["type": "sites", "hosts": Pages.shared.sites]) }
    /// Whether you share your screen. Only that, never what is on it.
    func tellSharing() { send(["type": "sharing", "on": ScreenShare.shared.on]) }
    private func send(_ obj: [String: Any]) {
        guard let ws, let d = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: d, encoding: .utf8) else { return }
        ws.send(.string(s)) { _ in }
    }

    func newChat() {
        requests.removeAll { $0.codex && $0.finished }
        lastSay = ""
        setState("idle", "New ChatGPT conversation")
    }

    enum Disposition: Equatable {
        case consumed, rejected, pending, dispatched

        /// Only commands and pre-admission refusals leave ownership with the composer.
        @MainActor func settle(_ id: String, in book: DraftBook) {
            switch self {
            case .consumed: book.finish(id)
            case .rejected: book.hold(id, rejected: true)
            case .pending, .dispatched: break
            }
        }
    }

    var enteringTurn: String?
    private var captures: [String: Task<Void, Never>] = [:]
    #if DEBUG
    var testBook: DraftBook?
    var testQuestion: (@MainActor ([LocalTurn], LocalModel) async throws -> String)?
    var testCamera: (@MainActor () async -> Data?)?
    var testPost: (@MainActor (String, [String: Any]) async throws -> [String: Any])?
    #endif
    private var currentBook: DraftBook {
        #if DEBUG
        if let testBook { return testBook }
        #endif
        return DraftBook.shared
    }

    /// A saved draft is owned either by this synchronous decision or by its live request.
    func submitDraft(_ text: String, original: String, place: Place, codex: Bool = false,
                     jpeg: Data? = nil, spoken: Bool = false, pictures: [Data] = []) -> Disposition? {
        let book = currentBook, id = UUID().uuidString
        let guide = pictures.isEmpty && jpeg == nil && !Fixture.on &&
            ScreenGuide.requested(WakeWords.strip(text), sharing: ScreenShare.shared.available)
        let mode = guide ? "Screen guidance" : codex ? "ChatGPT advice" : (pictures.isEmpty ? (LocalAnswer.on ? "On-device request" : "Wingman") : "Photos")
        guard book.begin(id, place: place, text: original, mode: mode,
                         photos: codex ? (jpeg.map { [$0] } ?? []) : pictures) else { return nil }
        let outcome = say(text, codex: codex, jpeg: jpeg, spoken: spoken, pictures: pictures, reference: id)
        outcome.settle(id, in: book)
        return outcome
    }

    /// The caller keeps a refused draft, including the original words of a voice request.
    /// Reserve recovery synchronously before the first task, capture or delivery.
    func submitEditor(_ text: String, original: String, codex: Bool, jpeg: Data?,
                      spoken: Bool = false, heard: String? = nil, others: [String] = []) -> Bool {
        let book = currentBook, epoch = session, id = UUID().uuidString
        guard jpeg == nil || codex else { return false }
        let outcome = say(text, codex: codex, jpeg: jpeg, spoken: spoken, heard: heard, others: others,
                          reference: id, admit: { guidance in
            guard epoch == self.session, book === self.currentBook else { return false }
            let mode = guidance ? "Screen guidance" : codex ? "ChatGPT advice" : (LocalAnswer.on ? "On-device request" : "Wingman")
            return book.begin(id, place: .wingman, text: original, mode: mode, photos: jpeg.map { [$0] } ?? [])
        })
        guard epoch == session, book === currentBook else { return false }
        switch outcome {
        case .rejected: return false
        case .consumed, .pending, .dispatched: return true
        }
    }

    @discardableResult
    func say(_ text: String, codex: Bool = false, jpeg: Data? = nil, spoken: Bool = false, heard: String? = nil, others: [String] = [], pictures: [Data] = [], reference: String? = nil,
             admit: @MainActor (Bool) -> Bool = { _ in true }) -> Disposition {
        if let ref = reference, requests.contains(where: { $0.id == ref }) { return .pending }
        let book = currentBook, epoch = session
        var camera = Eyes.shared.open
        #if DEBUG
        camera = camera || testCamera != nil
        #endif
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return .rejected }
        let t = WakeWords.strip(text)
        guard !t.isEmpty else { // only the name was said
            if spoken { onSpeak?("What do you need?", true) } else { notice = "What do you need?" }
            return .rejected
        }
        if let held = MiniRules.shared.withdrawn(t) {
            notice = held
            if spoken { onSpeak?(held, true) }
            return .rejected
        }
        if VisualPrivacy.shared.handle(t) { return .consumed }
        if ["stop", "cancel", "stop talking", "stop now"].contains(t.lowercased().trimmingCharacters(in: .punctuationCharacters)), requests.contains(where: { !$0.finished }) || Voice.shared.speaking {
            stop()
            return .consumed
        }
        if ScreenLink.covered && (LiveCall.wantsScreen(t) || ScreenGuide.requested(t, sharing: true)) {
            notice = "Eyes closed. Tap Open eyes to allow screen access."
            return .rejected
        }
        if !Fixture.on, pictures.isEmpty, jpeg == nil, !camera,
           !ScreenShare.shared.available, ScreenGuide.requiresFrame(t) {
            requests.insert(Request(id: reference ?? UUID().uuidString, text: t, codex: false, spoken: spoken,
                                    progress: "No frame", here: "Screen", needsScreen: true, kept: true,
                                    reply: ScreenGuide.missing, finished: true, failed: true, ended: Date()), at: 0)
            if spoken { onSpeak?(ScreenGuide.missing, true) }
            return .rejected
        }
        if !Fixture.on, pictures.isEmpty, jpeg == nil, LiveCall.wantsScreen(t) {
            Task {
                guard epoch == session, book === currentBook else { return }
                do { _ = try await ScreenShare.shared.ask() }
                catch { guard epoch == session, book === currentBook else { return }; notice = error.localizedDescription; if spoken { onSpeak?(notice, true) } }
            }
            return .consumed
        }
        if ScreenShare.shared.available, ScreenGuide.stops(t) {
            ScreenShare.shared.disconnect()
            notice = "Screen access is off. Tap the red indicator to stop the iPadOS broadcast."
            return .consumed
        }
        if !spoken, Notes.shared.takes(t) { return .consumed } // spoken ones were looked at before
        let was = heard.map(WakeWords.strip).flatMap { $0 == t || $0.isEmpty ? nil : $0 }, rest = others.map(WakeWords.strip).filter { !$0.isEmpty && $0 != t }
        if pictures.isEmpty, jpeg == nil, !Fixture.on, ScreenGuide.requested(t, sharing: ScreenShare.shared.available) {
            guard admit(true) else { return .rejected }
            guide(t, spoken: spoken, advice: codex, reference: reference)
            return .pending
        }
        if (codex && LocalAnswer.on) || (!pictures.isEmpty && staysHere) {
            notice = "This request needs a server. Choose a compatible model before sending."
            return .rejected
        }
        if !Fixture.on, !staysHere, !Self.stops(t), offline && !connected {
            notice = "Server offline. Your message wasn’t sent. Reconnect or choose a model on this device."
            return .rejected
        }
        let binding = OwnAis.shared.sendingRoute
        if !Fixture.on, !staysHere, !codex, !Self.stops(t), book === DraftBook.shared {
            if OwnAis.shared.selectionChanged {
                notice = "Your selected model changed or disconnected. Open Models to choose again. Nothing was sent."
                return .rejected
            }
            guard binding != nil else {
                notice = "Couldn’t confirm the model. Your draft is here. Open Models to reconnect."
                Task { await OwnAis.shared.load(); await AssistantState.shared.refresh() }
                return .rejected
            }
            if AssistantState.shared.selected && !AssistantState.shared.active {
                notice = "Reconnect ChatGPT or choose an on-device model. Your draft is still here."
                return .rejected
            }
        }
        if !codex, pictures.isEmpty, jpeg == nil, camera, !Fixture.on, !Self.stops(t) {
            guard !staysHere, !ScreenLink.covered else {
                notice = "Camera message wasn’t sent. Close the camera to send text only."
                return .rejected
            }
            guard admit(false) else { return .rejected }
            let id = reference ?? UUID().uuidString
            let generation = VisualPrivacy.shared.generation, round = Eyes.shared.round
            let front = Eyes.shared.front, call = LiveCall.shared.active, target = LiveCall.shared.agent
            let destination = Stage.shared.at, corner = Stage.shared.corner
            let advice = SharedConfig.useChatGPT
            quieten(all: true)
            enteringTurn = id
            requests.insert(Request(id: id, text: t, codex: false, spoken: spoken,
                                    progress: "Getting camera picture…", heard: was,
                                    capturing: true, owner: book, sight: generation), at: 0)
            trimHistory()
            setState("working", "Getting camera picture…")
            let valid: @MainActor () -> Bool = { [weak self] in
                guard let self, self.session == epoch, self.currentBook === book,
                      generation == VisualPrivacy.shared.generation, !ScreenLink.covered,
                      round == Eyes.shared.round, front == Eyes.shared.front,
                      call == LiveCall.shared.active, target == LiveCall.shared.agent,
                      destination == Stage.shared.at,
                      corner == Stage.shared.corner, advice == SharedConfig.useChatGPT,
                      binding == OwnAis.shared.sendingRoute,
                      !self.staysHere else { return false }
                #if DEBUG
                if self.testCamera != nil { return true }
                #endif
                return Eyes.shared.open && Eyes.shared.list == nil
            }
            captures[id] = Task { @MainActor in
                defer { captures[id] = nil }
                var image: Data?
                if valid(), !Task.isCancelled { image = await cameraFrame() }
                guard epoch == session, currentBook === book else { book.hold(id, rejected: true); return }
                guard let i = requests.firstIndex(where: { $0.id == id && $0.capturing && !$0.finished }) else { return }
                guard let image, !image.isEmpty, valid(), !Task.isCancelled else {
                    captureFailed(i)
                    return
                }
                deliver(t, spoken: spoken, heard: was, others: rest, pictures: [image],
                        reference: id, captureValid: valid)
            }
            return .pending
        }
        guard admit(false) else { return .rejected }
        deliver(t, codex: codex, jpeg: jpeg, spoken: spoken, heard: was, others: rest, pictures: pictures, reference: reference)
        return .dispatched
    }

    private func cameraFrame() async -> Data? {
        #if DEBUG
        if let testCamera { return await testCamera() }
        #endif
        return await Eyes.shared.glance()
    }

    private func captureFailed(_ i: Int) {
        let id = requests[i].id
        requests[i].capturing = false
        requests[i].owner?.hold(id, rejected: true)
        complete(id, ["ok": false, "say": "Camera picture unavailable. Nothing sent. Check the camera and try again."], speak: false)
    }

    private func stopCaptures() {
        for id in requests.filter({ $0.capturing }).map(\.id) { cancelCurrent(only: id) }
    }

    // A frame already posted cannot be recalled. Suppress late output and retain its recovery.
    private func retireRevoked(_ i: Int, closing: Bool = false) -> Bool {
        guard let generation = requests[i].sight, !requests[i].finished,
              closing || generation != VisualPrivacy.shared.generation else { return false }
        requests[i].owner?.hold(requests[i].id, rejected: requests[i].capturing)
        requests[i].owner = nil
        requests[i].capturing = false
        requests[i].quiet = true
        requests[i].showing = []
        requests[i].reply = "Visual access changed. Check delivery before trying again."
        requests[i].failed = true
        requests[i].finished = true
        requests[i].ended = Date()
        if !requests.contains(where: \.running) { setState("idle", "") }
        return true
    }

    func closeSight() {
        stopCaptures()
        ownerSpeaking()
        screenTask?.cancel()
        for i in requests.indices { _ = retireRevoked(i, closing: true) }
        if !requests.contains(where: \.running) { setState("idle", "") }
    }

    func endCall() {
        stopCaptures()
        ownerSpeaking()
        screenTask?.cancel()
    }

    private var screenTask: Task<Void, Never>?
    private func guide(_ text: String, spoken: Bool, advice: Bool, reference: String?) {
        quieten(all: true)
        screenTask?.cancel()
        let id = reference ?? UUID().uuidString, local = staysHere, epoch = session, book = currentBook
        let generation = VisualPrivacy.shared.generation, sharing = ScreenLink.session
        enteringTurn = id
        requests.insert(Request(id: id, text: text, codex: false, spoken: spoken, progress: "Checking the shared screen…", here: "Screen", owner: book, sight: VisualPrivacy.shared.generation, kept: true), at: 0)
        if requests.count > 40, let old = requests.lastIndex(where: { $0.finished }) { requests.remove(at: old) }
        setState("working", "Checking the shared screen…")
        screenTask = Task {
            guard epoch == session, book === currentBook else { return }
            do {
                try Task.checkCancellation()
                guard generation == VisualPrivacy.shared.generation, sharing == ScreenLink.session else { throw CancellationError() }
                let answer = try await ScreenShare.shared.guide(text, privateOnly: local, advice: advice)
                try Task.checkCancellation()
                guard epoch == session, book === currentBook else { return }
                guard let i = requests.firstIndex(where: { $0.id == id && !$0.finished }) else { return }
                guard generation == VisualPrivacy.shared.generation, sharing == ScreenLink.session else { throw CancellationError() }
                requests[i].here = answer.source
                // Do not read recognized labels out through an external voice service.
                requests[i].kept = answer.local || local
                if !local { requests[i].screenReceipt = answer.receipt }
                complete(id, ["say": answer.text, "ok": true])
            } catch {
                guard epoch == session, book === currentBook else { return }
                complete(id, ["say": Task.isCancelled ? "Stopped." : error.localizedDescription, "ok": false], speak: !Task.isCancelled)
            }
        }
    }

    /// Stopping everything always goes to the server: that is where the work is.
    private static func stops(_ t: String) -> Bool { t.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters)) == "stop everything" }
    // Availability changes never authorize a different model.
    private var staysHere: Bool { LocalAnswer.on }

    @discardableResult
    func sendWork(_ message: String, intent: WorkIntent) -> Bool {
        let text = message.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !staysHere, !Self.stops(text), WorkShelf.shared.available, OwnAis.shared.sendingRoute != nil,
              !SharedConfig.useChatGPT, !Eyes.shared.open, MiniRules.shared.withdrawn(text) == nil,
              !AssistantState.shared.selected || AssistantState.shared.active else { return false }
        let id = UUID().uuidString
        guard currentBook.begin(id, place: .wingman, text: message, mode: "Server task") else { return false }
        deliver(text, reference: id, intent: intent)
        return true
    }

    private func deliver(_ t: String, codex wanted: Bool = false, jpeg: Data? = nil, spoken: Bool = false, heard: String? = nil, others: [String] = [], pictures: [Data] = [], reference: String? = nil,
                         captureValid: (@MainActor () -> Bool)? = nil, intent: WorkIntent? = nil) {
        let book = currentBook, epoch = session
        let visual = VisualPrivacy.shared.generation
        let privateRoute = LocalAnswer.on, advice = SharedConfig.useChatGPT
        if captureValid == nil { quieten(all: true) }
        let codex = wanted && !LocalAnswer.on
        let id = reference ?? UUID().uuidString
        let stopAll = !codex && Self.stops(t)
        var payload: [String: Any] = ["text": stopAll ? "stop everything" : t, "ref": id, "originDevice": SharedConfig.deviceName]
        let binding = !codex && !staysHere && !Self.stops(t) ? OwnAis.shared.sendingRoute : nil
        if let binding { payload["replyBinding"] = binding }
        let grouped = binding != nil && pictures.isEmpty && jpeg == nil && captureValid == nil &&
            WorkShelf.shared.available && book === DraftBook.shared
        if grouped {
            let active = requests.contains { !$0.finished && $0.id != id }
            if let thread = WorkShelf.shared.sending(id, active: active, intent: intent) { payload["thread"] = thread }
            if let after = intent?.after { payload["after"] = after }
            if let replace = intent?.replace { payload["replace"] = replace }
        }
        if !codex && AssistantState.shared.selected && !Self.stops(t) {
            payload["requireCodex"] = true
        }
        if let heard { payload["heard"] = heard }
        if !codex, !pictures.isEmpty { payload["pictures"] = pictures.prefix(4).map { $0.base64EncodedString() } }
        if spoken, !codex {
            payload["source"] = "voice"
            payload["listen"] = Voice.shared.lastHeard
            if !stopAll, !others.isEmpty { payload["others"] = Array(others.prefix(3)) }
        }
        if codex {
            if let jpeg { payload["jpeg"] = jpeg.base64EncodedString() }
            if let previous = requests.first(where: { $0.codex && $0.finished && !$0.failed })?.task {
                payload["previous"] = previous
            }
        }
        let previews = pictures.prefix(4).compactMap { UIImage(data: $0)?.preparingThumbnail(of: CGSize(width: 220, height: 220)) }
        if captureValid != nil {
            guard let i = requests.firstIndex(where: { $0.id == id && $0.capturing && !$0.finished }) else { return }
            requests[i].showing = previews
        } else {
            guard !requests.contains(where: { $0.id == id }) else { return }
            enteringTurn = id
            requests.insert(Request(id: id, text: t, codex: codex, spoken: spoken, heard: heard,
                                    showing: previews, owner: book, sight: pictures.isEmpty ? nil : visual), at: 0)
            trimHistory()
        }
        setState("working", codex ? "Asking ChatGPT" : "Working")
        if Alone.on, Self.stops(t) { for job in localJobs.values { job.cancel() }; complete(id, ["ok": true, "say": "Stopped."]); return }
        if intent == nil, pictures.isEmpty, captureValid == nil, !codex, !Self.stops(t), staysHere { answerHere(id, t); return }
        // One POST owns delivery. The socket supplies progress, never a second attempt.
        let window = codex ? nil : CommandWindow()
        Task {
            defer { window?.finish() }
            guard epoch == session, book === currentBook,
                  let row = requests.firstIndex(where: { $0.id == id && !$0.finished }) else { return }
            if payload["requireCodex"] as? Bool == true && !AssistantState.shared.guardedCodex {
                requests[row].capturing = false
                book.hold(id, rejected: true)
                complete(id, ["ok": false, "say": "Update your server or choose ChatGPT answers only. Nothing sent."], speak: false)
                return
            }
            guard intent == nil || grouped,
                  !grouped || WorkShelf.shared.available,
                  privateRoute == LocalAnswer.on, advice == SharedConfig.useChatGPT,
                  binding == nil || binding == OwnAis.shared.sendingRoute,
                  (pictures.isEmpty || visual == VisualPrivacy.shared.generation) else {
                requests[row].capturing = false
                book.hold(id, rejected: true)
                complete(id, ["ok": false, "say": "Access or model changed. Nothing sent."], speak: false)
                return
            }
            if let captureValid {
                guard requests[row].capturing, captureValid() else { captureFailed(row); return }
                requests[row].capturing = false
                requests[row].progress = "Sending"
            }
            do {
                let path: String
                if codex { path = "/v1/codex/ask-once" }
                else if stopAll { path = "/v1/work/stop-all?json=1" }
                else if grouped { path = "/v1/work/say?json=1" }
                else { path = "/v1/say-bound?json=1" }
                let receipt = try await postTurn(path, payload)
                guard epoch == session, book === currentBook else { return }
                guard receipt["ok"] is Bool else { throw SharedConfig.APIError.invalid }
                if let returned = receipt["ref"] as? String, returned != id { throw SharedConfig.APIError.invalid }
                if let assigned = requests.first(where: { $0.id == id })?.task,
                   let returned = receipt["task"] as? Int, assigned != returned { throw SharedConfig.APIError.invalid }
                if grouped { WorkShelf.shared.accepted(id, thread: receipt["thread"] as? String) }
                complete(id, receipt)
            }
            catch {
                guard let i = requests.firstIndex(where: { $0.id == id && !$0.finished }) else { return }
                guard epoch == session, book === currentBook else { return }
                guard !retireRevoked(i) else { return }
                book.hold(id, rejected: DraftBook.rejected(error))
                if let error = error as? SharedConfig.APIError, DraftBook.rejected(error) {
                    complete(id, ["ok": false, "say": error.localizedDescription])
                    return
                }
                if DraftBook.rejected(error) {
                    complete(id, ["ok": false, "say": "Offline. Your message wasn’t sent. Open the unsent draft to try again."], speak: false)
                    return
                }
                requests[i].uncertain = true
                requests[i].progress = "Delivery unconfirmed. Check for a receipt before sending again."
                setState("needs-you", error.localizedDescription)
                await recover()
            }
        }
    }

    private func postTurn(_ path: String, _ payload: [String: Any], timeout: TimeInterval = 330) async throws -> [String: Any] {
        #if DEBUG
        if let testPost { return try await testPost(path, payload) }
        if testBook != nil { throw SharedConfig.APIError.serverless }
        #endif
        return try await SharedConfig.postFromChat(path, payload, timeout: timeout)
    }

    private func trimHistory() {
        if requests.count > 40, let old = requests.lastIndex(where: { $0.finished }) { requests.remove(at: old) }
    }

    private func complete(_ id: String, _ e: [String: Any], speak: Bool = true) {
        guard let i = requests.firstIndex(where: { $0.id == id && !$0.finished }), let ok = e["ok"] as? Bool else { return }
        guard !retireRevoked(i) else { return }
        if let assigned = requests[i].task, let received = e["task"] as? Int, assigned != received { return }
        if let book = requests[i].owner {
            guard book === currentBook else { return }
            if ok { book.finish(id) }
            else { book.hold(id, rejected: !requests[i].here.isEmpty && requests[i].sight == nil) }
            requests[i].owner = nil
        }
        let say = e["say"] as? String ?? ""
        requests[i].task = e["task"] as? Int ?? requests[i].task
        requests[i].answeredBy = ReplyName.label(e["model"] as? String ?? "")
        requests[i].finished = true
        requests[i].ended = Date()
        let waiting = e["workState"] as? String == "waiting"
        requests[i].failed = !ok && !waiting
        requests[i].uncertain = waiting
        requests[i].reply = say.isEmpty ? (ok ? "Done." : "You moved on before this was finished.") : say
        requests[i].progress = waiting ? "Check Tasks" : ok ? "Done" : requests[i].needsWeb ? "Choose a source" : "Needs attention"
        lastDoneMs = e["ms"] as? Double ?? e["doneMs"] as? Double
        // Keep recognized labels out of Lock Screen updates and shared widget defaults.
        if !requests[i].quiet || i == 0 {
            lastSay = requests[i].here.hasPrefix("Screen") ? (ok ? "Screen guidance ready." : "Check screen sharing.") : requests[i].reply
        }
        #if DEBUG
        if testBook != nil { return }
        #endif
        if speak { readOut(requests[i].speech.finish(say), i) }
        // Go on talking without the wake phrase, unless something newer is still running.
        if speak, !requests[i].quiet, requests[i].spoken, !say.isEmpty, !requests.contains(where: \.running) { Voice.shared.invite() }
        if speak, !requests[i].quiet, !requests[i].here.hasPrefix("Screen") { Notify.shared.finished(requests[i].text, Speech.plain(requests[i].reply)) }
        if let next = requests.first(where: { !$0.finished && !$0.uncertain }) { setState("working", next.progress) }
        else if !requests[i].quiet || i == 0 { setState(ok ? "done" : "needs-you", lastSay) }
        else { setState(requests.first?.failed == true ? "needs-you" : "done", lastSay) }
        if Alone.on { SaidHere.keep(requests.filter { !$0.here.hasPrefix("Screen") }.compactMap(\.line)) }
    }

    /// What was said on this device alone, after a restart and after a server was connected.
    func bringBack() {
        var known = Set(requests.map(\.id))
        let mine = SaidHere.read().filter { known.insert($0.id).inserted }
        guard !mine.isEmpty else { return }
        requests = (requests + mine.map(Request.init)).sorted { $0.started > $1.started }
    }

    static func matchedReceipt(_ envelope: [String: Any], ref: String, expected: Int?, after: Double) -> [String: Any]? {
        guard envelope["received"] as? Bool == true, let row = envelope["row"] as? [String: Any],
              let id = row["id"] as? Int, id > 0, envelope["task"] as? Int == id,
              expected == nil || expected == id, row["client_ref"] as? String == ref,
              let ok = row["ok"] as? Int, ok == 0 || ok == 1, envelope["ok"] as? Int == ok,
              (row["ts"] as? Double ?? 0) > after, row["reply"] is String else { return nil }
        return row
    }

    // Read-only. A lookup never replays a turn or speaks a second time.
    @discardableResult
    func recoverReceipt(_ ref: String) async -> Bool {
        let epoch = session, book = currentBook, cutoff = clearedAt
        guard !Fixture.on, !LocalAnswer.on, UUID(uuidString: ref) != nil,
              let receipt = await get("/v1/deliveries/" + ref) as? [String: Any],
              epoch == session, book === currentBook, !LocalAnswer.on, cutoff == clearedAt, !Task.isCancelled else { return false }
        let old = requests.first { $0.id == ref }
        guard let row = Self.matchedReceipt(receipt, ref: ref, expected: old?.task, after: cutoff),
              let id = row["id"] as? Int, let ok = row["ok"] as? Int, let reply = row["reply"] as? String,
              !requests.contains(where: { $0.id != ref && $0.task == id }) else { return false }
        if let old {
            guard !old.finished, !old.capturing, old.here.isEmpty, old.owner == nil || old.owner === book else { return false }
            complete(ref, ["ok": ok == 1, "task": id, "model": row["model"] as? String ?? "", "say": reply], speak: false)
        } else {
            guard let pending = book.visible.first(where: { $0.id == ref && $0.place == .wingman && !$0.rejected }),
                  let lane = row["lane"] as? String, !reply.isEmpty, (pending.mode == "ChatGPT advice") == (lane == "codex"),
                  let stamp = row["ts"] as? Double else { return false }
            let turn = Request(id: ref, text: pending.text, codex: lane == "codex", task: id,
                               progress: ok == 1 ? "Done" : "Needs attention", answeredBy: ReplyName.label(row["model"] as? String ?? ""),
                               reply: reply, finished: true, failed: ok != 1, started: Date(timeIntervalSince1970: stamp / 1000))
            requests.insert(turn, at: requests.firstIndex(where: { $0.started < turn.started }) ?? requests.count)
            if ok == 1 { book.finish(ref) }
        }
        Cards.shared.put(row["cards"], task: id)
        Cards.shared.undo(task: id, row["back"] as? Int)
        return true
    }

    func recover() async {
        let epoch = session, book = currentBook
        guard !LocalAnswer.on, !Fixture.on else { return }
        for r in requests where !r.finished && !r.capturing && r.here.isEmpty {
            guard epoch == session, book === currentBook, !Task.isCancelled else { return }
            await recoverReceipt(r.id)
        }
        guard epoch == session, book === currentBook, !Task.isCancelled, !LocalAnswer.on,
              requests.contains(where: { !$0.finished && !$0.capturing && $0.here.isEmpty }),
              let items = await get("/v1/tasks?n=100") as? [[String: Any]],
              session == epoch, book === currentBook, !LocalAnswer.on else { return }
        // Legacy fallback. Numeric task IDs alone can be reused on a different server.
        for r in requests where !r.finished && !r.capturing && r.here.isEmpty {
            guard let row = items.first(where: { ($0["client_ref"] as? String) == r.id }),
                  let id = row["id"] as? Int, r.task == nil || r.task == id, (row["ts"] as? Double ?? 0) > clearedAt,
                  let ok = row["ok"] as? Int, let reply = row["reply"] as? String else { continue }
            Cards.shared.put(row["cards"], task: id); Cards.shared.undo(task: id, row["back"] as? Int)
            complete(r.id, ["ok": ok == 1, "task": id, "model": row["model"] as? String ?? "", "say": reply], speak: false)
        }
    }

    private var clearedAt: Double {
        get { SharedConfig.defaults.double(forKey: "conversationClearedAt") }
        set { SharedConfig.defaults.set(newValue, forKey: "conversationClearedAt") }
    }

    /// Brings back what you asked before the app closed, from any of your devices.
    func restore() async {
        let current = session, book = currentBook
        guard !Fixture.on, !LocalAnswer.on, let rows = await get("/v1/tasks?n=60") as? [[String: Any]], session == current, book === currentBook, !LocalAnswer.on else { return }
        for item in book.visible.filter({ $0.place == .wingman && !$0.rejected && ["Wingman","ChatGPT advice","Photos"].contains($0.mode) }).prefix(4) {
            guard session == current, book === currentBook, !LocalAnswer.on, !Task.isCancelled else { return }
            if !rows.contains(where: { $0["client_ref"] as? String == item.id }) { await recoverReceipt(item.id) }
        }
        guard session == current, book === currentBook, !LocalAnswer.on, !Task.isCancelled else { return }
        var known = Set(requests.map(\.id))
        var tasks = Set(requests.compactMap(\.task))
        var older: [Request] = []
        for row in rows {
            guard older.count < 20, let ref = row["client_ref"] as? String, !ref.isEmpty, !known.contains(ref),
                  let text = row["text"] as? String, let reply = row["reply"] as? String, !reply.isEmpty,
                  let ok = row["ok"] as? Int, let lane = row["lane"] as? String, lane != "control",
                  (row["ts"] as? Double ?? 0) > clearedAt else { continue }
            if let id = row["id"] as? Int, !tasks.insert(id).inserted { continue }
            known.insert(ref)
            if ok == 1 { book.finish(ref) }
            if let id = row["id"] as? Int { Cards.shared.put(row["cards"], task: id); Cards.shared.undo(task: id, row["back"] as? Int) }
            older.append(Request(id: ref, text: text, codex: lane == "codex", task: row["id"] as? Int, progress: ok == 1 ? "Done" : "Needs attention", answeredBy: ReplyName.label(row["model"] as? String ?? ""),
                                 reply: reply, finished: true, failed: ok != 1, started: Date(timeIntervalSince1970: (row["ts"] as? Double ?? 0) / 1000)))
        }
        requests += older
        bringBack()
    }

    /// The server started over with nothing: what this device still shows from before goes too.
    func forgetAll() {
        requests.removeAll(where: \.finished)
        jobSteps = [:]; currentSteps = [:]; progressAt = [:]
        Cards.shared.forget()
        confirms.removeAll(where: \.lasting)
        lastSay = ""; lastFlow = ""; lastFlowNote = ""; notice = ""
        SaidHere.forget()
        Notify.shared.forget()
        clearedAt = Date().timeIntervalSince1970 * 1000
        if !requests.contains(where: \.running) { setState("idle", "Ready") }
    }

    /// Clears the conversation here and the brain's recent context. Memory, rules and History stay.
    func startOver() {
        WorkShelf.shared.startNew()
        if requests.contains(where: { !$0.finished }) {
            requests.removeAll(where: { $0.finished })
            lastSay = ""
            SaidHere.forget()
            notice = "New conversation. Your earlier requests are still in Tasks."
            return
        }
        clearedAt = Date().timeIntervalSince1970 * 1000
        requests.removeAll(where: \.finished)
        lastSay = ""
        SaidHere.forget()
        setState("idle", "New conversation")
        guard !Alone.on else { return }
        Task {
            do { _ = try await SharedConfig.post("/v1/context/reset") }
            catch { if !LocalAnswer.on { notice = "Cleared here. Your server couldn’t be reached, so it still has the last few minutes in mind." } }
        }
    }

    func dictate(_ text: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        if LocalAnswer.on { // cleaning up happens on the server
            lastFlow = t; UIPasteboard.general.string = t
            lastFlowNote = Alone.on ? "Copied as you said it." : "Copied as you said it. Private is on, so nothing was sent to be cleaned up."
            setState("done", "Copied")
            return
        }
        let current = session
        setState("working", "Cleaning up")
        Task {
            do {
                let result = try await SharedConfig.post("/v1/flow", ["text": t, "device": SharedConfig.deviceName, "polish": SharedConfig.defaults.bool(forKey: "flowPolish")])
                if session == current { onFlow(result) }
            } catch {
                guard session == current else { return }
                lastFlow = t
                lastFlowNote = "I can’t tell if it was typed. You can copy it here."
                setState("needs-you", error.localizedDescription)
            }
        }
    }
    private func onFlow(_ e: [String: Any]) {
        let text = e["text"] as? String ?? ""
        let inserted = e["inserted"] as? Bool ?? false
        guard !text.isEmpty else {
            lastFlowNote = "Nothing was typed or copied."
            setState("needs-you", lastFlowNote)
            return
        }
        lastFlow = text
        if !inserted, !text.isEmpty { UIPasteboard.general.string = text }
        lastFlowNote = inserted ? "Typed on \(e["device"] as? String ?? "device")" : "Copied. Paste it, or tap it in the Wingman keyboard."
        lastDoneMs = e["ms"] as? Double
        setState("done", inserted ? "Typed" : "Copied")
    }
    private var answeringIDs = Set<String>()
    func answer(_ c: PendingConfirm, _ ok: Bool, always: Bool = false) {
        guard confirms.contains(c), answeringIDs.insert(c.id).inserted else { return }
        if let expires = c.expiresAt, expires <= Date() {
            answeringIDs.remove(c.id)
            notice = "That approval expired. Checking for a new request."
            confirms.removeAll { $0.id == c.id }
            Task { await HomeFeed.shared.load() }
            return
        }
        Task {
            defer { answeringIDs.remove(c.id) }
            do {
                let response = try await SharedConfig.post("/v1/confirm", ["id": c.id, "ok": ok, "always": always])
                confirms.removeAll { $0.id == c.id }
                if response["ok"] as? Bool != true { notice = "That approval already expired or was answered."; await HomeFeed.shared.load() }
            } catch { notice = "Approval not confirmed. " + error.localizedDescription }
        }
    }
    func answer(_ r: ProposedRule, _ ok: Bool) {
        Task {
            do {
                _ = try await SharedConfig.post("/v1/rules/\(r.id)", ["active": ok])
                rules.removeAll { $0.id == r.id }
            } catch { notice = error.localizedDescription }
        }
    }
    private var localJobs: [String: Task<Void, Never>] = [:]
    private var localTail: String?

    /// Local inference is foreground work. These rows retain their draft and are never auto-resumed.
    func pauseLocalWork() {
        for (id, job) in localJobs {
            guard let row = requests.first(where: { $0.id == id && !$0.finished }),
                  !row.onComputer, row.kept else { continue }
            job.cancel()
            complete(id, ["ok": false, "say": "Local work was interrupted. Review your saved draft before trying again."], speak: false)
        }
    }
    private func answerHere(_ id: String, _ text: String) {
        let recent = requests.filter { !$0.here.hasPrefix("Screen") && $0.finished && !$0.failed && $0.id != id && Date().timeIntervalSince($0.ended ?? $0.started) < 1800 }
        if let i = requests.firstIndex(where: { $0.id == id }) { requests[i].here = LocalAnswer.ready ? LocalAnswer.name : UIDevice.current.model; requests[i].kept = LocalAnswer.on; requests[i].progress = "Checking your request" }
        let route = LocalAnswer.selection, book = currentBook, epoch = session
        @MainActor func current() -> Bool {
            epoch == session && currentBook === book && route == LocalAnswer.selection &&
            requests.contains { $0.id == id && !$0.finished }
        }
        let report: LocalProgress = { [weak self] detail in
            guard let self, !Task.isCancelled, current(),
                  let i = self.requests.firstIndex(where: { $0.id == id && $0.running && $0.reply.isEmpty }) else { return }
            self.requests[i].progress = detail
        }
        let previous = localTail.flatMap { localJobs[$0] }
        localTail = id
        if previous != nil, let i = requests.firstIndex(where: { $0.id == id }) {
            requests[i].progress = "Queued on this device"
        }
        localJobs[id] = Task { @MainActor in
            defer {
                localJobs[id] = nil
                if localTail == id { localTail = nil }
            }
            do {
                await previous?.value
                try Task.checkCancellation()
                guard current() else { throw CancellationError() }
                let coding = MiniRules.shared.codeRequest(text)
                if coding == .execution {
                    complete(id, ["ok": false, "say": "This model can draft code here. To run or publish it, open a coding agent with a connected workspace. Nothing ran."])
                    return
                }
                if coding == nil, let out = await MiniAnswer.known(text) {
                    try Task.checkCancellation()
                    guard current() else { throw CancellationError() }
                    if let i = requests.firstIndex(where: { $0.id == id }) { requests[i].here = "Device tools" }
                    settle(id, out); return
                }
                guard current() else { throw CancellationError() }
                let intent: MiniRules.Conversation = coding == nil ? MiniRules.shared.conversation(text) : .other
                if intent != .other, let i = requests.firstIndex(where: { $0.id == id }) {
                    requests[i].canCheckSources = true
                }
                if intent == .access {
                    // Explain the actual user-operated path without probing the network,
                    // invoking a model, or storing an unfulfilled search as a blocked draft.
                    if let i = requests.firstIndex(where: { $0.id == id }) { requests[i].here = "Wingman" }
                    complete(id, ["ok": true, "say": "Tap Check sources to search the web, news or Wikipedia. I’ll show the terms before you send them. I haven’t tested your connection."])
                    return
                }
                if intent == .lookup {
                    settle(id, .beyond("web"))
                    return
                }
                guard LocalAnswer.ready else {
                    let models = LocalModels.shared
                    if let i = requests.firstIndex(where: { $0.id == id }) { requests[i].needsModel = true }
                    let reason = route.source == .computer ? "Check your computer in Models or choose an installed model."
                        : route.deviceID == BuiltInAnswer.id ? (BuiltInAnswer.unavailable ?? "Select an available model.")
                        : route.deviceID.isEmpty ? ModelWords.missing(coming: models.coming?.short, fits: models.fits(models.suggested), device: UIDevice.word)
                        : "The selected device model is unavailable. Check its download or choose another installed model."
                    complete(id, ["ok": false, "say": reason])
                    return
                }
                let source = route.source
                try Task.checkCancellation()
                // Switching to a computer never forwards the earlier on-device conversation.
                let history = recent.prefix { route.acceptsContext($0.computerSession) }
                let before = LocalAnswer.related(history.map { (asked: $0.text, answer: $0.reply) }, to: text)

                if let i = requests.firstIndex(where: { $0.id == id }) {
                    requests[i].here = LocalAnswer.name(source)
                    requests[i].onComputer = source == .computer
                    requests[i].computerSession = route.computerSession
                    if source == .computer { requests[i].progress = "Waiting for your computer" }
                }
                if coding == .draft {
                    // A code example is data. Never send it through MiniAnswer.plan
                    // or expose partial code as an action or test result.
                    if let i = requests.firstIndex(where: { $0.id == id }) {
                        requests[i].codeOnly = true
                        requests[i].draftOnly = true
                        requests[i].progress = "Drafting code"
                    }
                    let raw: String
                    if LocalAnswer.usesSystem {
                        raw = try await BuiltInAnswer.answer(text, context: before, writing: true, instructions: LocalAnswer.codeRules)
                    } else {
                        let input = LocalAnswer.turns(rules: LocalAnswer.codeRules, before: before, now: text)
                        if source == .device {
                            guard let model = LocalModels.shared.resolve(text, followUp: !before.isEmpty, question: true),
                                  route.deviceID.isEmpty || route.deviceID == model.id else { throw LocalModels.Problem.nothing }
                            if let i = requests.firstIndex(where: { $0.id == id }) { requests[i].here = model.short }
                            raw = try await explain(input, model: model, progress: report)
                        } else {
                            raw = try await LocalAnswer.ask(input, .computer, writing: true, question: true) { _ in }
                        }
                    }
                    try Task.checkCancellation()
                    guard current() else { throw CancellationError() }
                    complete(id, ["ok": true, "say": try LocalAnswer.codeDraft(raw)])
                    return
                }
                let question = intent == .question
                let writing = !question && LocalAnswer.writing(text, previous: before.first?.asked)
                if LocalAnswer.usesSystem {
                    if let i = requests.firstIndex(where: { $0.id == id }) {
                        requests[i].here = BuiltInAnswer.name
                        requests[i].progress = "Answering on this device"
                        requests[i].draftOnly = writing
                    }
                    let answer = try await BuiltInAnswer.answer(text, context: before, writing: writing)
                    try Task.checkCancellation()
                    guard current() else { throw CancellationError() }
                    complete(id, ["ok": true, "say": answer])
                    return
                }
                let selected = source == .device ? LocalModels.shared.resolve(text, followUp: !before.isEmpty, question: question) : nil
                if source == .device && (selected == nil || (!route.deviceID.isEmpty && selected?.id != route.deviceID)) {
                    throw LocalModels.Problem.nothing
                }
                if let selected, let i = requests.firstIndex(where: { $0.id == id }) {
                    requests[i].here = selected.short
                }
                if source == .device, MiniRules.supports(selected?.id), let model = selected {
                    if let last = before.first, let value = MiniRules.shared.followUp(text, asked: last.asked, answer: last.answer) {
                        if let i = requests.firstIndex(where: { $0.id == id }) { requests[i].here = "Device tools" }
                        settle(id, .said(value))
                        return
                    }
                    if question {
                        let input = LocalAnswer.turns(rules: LocalAnswer.questionRules + MiniRules.shared.planning(text), before: before, now: text)
                        let answer = try await explain(input, model: model, progress: report)
                        try Task.checkCancellation()
                        guard current() else { throw CancellationError() }
                        complete(id, ["ok": true, "say": answer])
                        return
                    }
                    if writing {
                        if let i = requests.firstIndex(where: { $0.id == id }) {
                            requests[i].draftOnly = true
                            requests[i].progress = "Writing on this device"
                        }
                        let input = LocalAnswer.turns(rules: LocalAnswer.writingRules, before: before, now: text)
                        let draft = try await LocalAnswer.ask(input, .device, writing: true, model: model, progress: report) { [weak self] piece in
                            guard let self, current(), let i = self.requests.firstIndex(where: { $0.id == id && !$0.finished }) else { return }
                            self.requests[i].reply += piece
                        }
                        try Task.checkCancellation()
                        guard current() else { throw CancellationError() }
                        complete(id, ["ok": true, "say": draft])
                        return
                    }
                    let out = try await MiniAnswer.ask(text, model: model, before: before, progress: report) { [weak self] words in
                        guard let self, current(), let i = self.requests.firstIndex(where: { $0.id == id && !$0.finished }) else { return }
                        self.requests[i].reply = words
                    }
                    guard current() else { throw CancellationError() }
                    settle(id, out)
                    return
                }
                // Imported models and computers must finish and pass the same
                // prose checks as Winglet before displaying an answer.
                let general = LocalAnswer.rules(device: UIDevice.current.userInterfaceIdiom == .phone ? "iPhone" : "iPad")
                let turns = LocalAnswer.turns(rules: (question ? LocalAnswer.questionRules : general) + MiniRules.shared.planning(text), before: before, now: text)
                let said = try await LocalAnswer.ask(turns, source, writing: question, question: question, model: selected, progress: report) { [weak self] piece in
                    guard let self, current(), let i = self.requests.firstIndex(where: { $0.id == id && !$0.finished }) else { return }
                    self.requests[i].reply += piece
                }
                try Task.checkCancellation()
                guard current() else { throw CancellationError() }
                complete(id, ["ok": true, "say": said])
            } catch {
                guard epoch == session, book === currentBook else { return }
                let stopped = error is CancellationError || Task.isCancelled || route != LocalAnswer.selection
                if !stopped, let i = requests.firstIndex(where: { $0.id == id && !$0.finished }) {
                    requests[i].needsModel = true
                }
                complete(id, ["ok": false, "say": stopped ? "Stopped." : error.localizedDescription], speak: !stopped)
            }
        }
    }

    /// Questions use the selected weights in text mode. Generated text cannot trigger a tool.
    private func explain(_ turns: [LocalTurn], model: LocalModel, progress: @escaping LocalProgress) async throws -> String {
        #if DEBUG
        if let testQuestion { return try LocalAnswer.checkedText(try await testQuestion(turns, model)) }
        if testBook != nil { throw LocalModels.Problem.nothing }
        #endif
        return try await LocalAnswer.ask(turns, .device, writing: true, question: true, model: model, progress: progress) { _ in }
    }

    private func settle(_ id: String, _ out: MiniAnswer.Outcome) {
        switch out {
        case .said(let say): complete(id, ["ok": true, "say": say])
        case .failed(let say): complete(id, ["ok": false, "say": say])
        case .beyond(let why):
            guard let i = requests.firstIndex(where: { $0.id == id && !$0.finished }) else { return }
            requests[i].needsWeb = why == "web"
            if why == "web" { requests[i].canCheckSources = true }
            requests[i].needsModel = why != "web"
            complete(id, ["ok": false, "say": LocalAnswer.nextStep(why, request: requests[i].text)])
        }
    }

    /// Stop the task in hand. Other work and Autopilot are left alone.
    func stop() {
        guard let turn = requests.first(where: \.running) ?? requests.first(where: { !$0.finished }) else { return }
        cancelCurrent(only: turn.id)
    }

    /// Retire the local rows synchronously. Late HTTP replies, deltas and reconnects cannot restart them.
    func cancelCurrent(only id: String? = nil) {
        quieten(all: true)
        let turns = requests.filter { !$0.finished && (id == nil || $0.id == id) }
        if id == nil || turns.contains(where: { $0.here.hasPrefix("Screen") }) { screenTask?.cancel() }
        for turn in turns { localJobs[turn.id]?.cancel() }
        let epoch = session, book = currentBook
        let remote = turns.filter { !$0.capturing && $0.here.isEmpty && ($0.owner == nil || $0.owner === book) }.map(\.id)
        for i in requests.indices where !requests[i].finished && (id == nil || requests[i].id == id) {
            requests[i].finished = true
            requests[i].ended = Date()
            requests[i].uncertain = false
            requests[i].failed = true
            let pending = requests[i].capturing
            captures[requests[i].id]?.cancel()
            requests[i].owner?.hold(requests[i].id, rejected: pending || (!requests[i].here.isEmpty && requests[i].sight == nil))
            requests[i].owner = nil
            requests[i].capturing = false
            requests[i].progress = "Stopped"
            requests[i].reply = pending ? "Camera stopped. Nothing sent." : (requests[i].here.isEmpty ? "Stopped waiting." : "Stopped.")
        }
        if let next = requests.first(where: \.running) { setState("working", next.progress) }
        else { setState("idle", "") }
        guard !remote.isEmpty, !Alone.on else { return }
        Task {
            do {
                for start in stride(from: 0, to: remote.count, by: 40) {
                    guard session == epoch, book === currentBook else { return }
                    let batch = Array(remote.dropFirst(start).prefix(40))
                    let result = try await postTurn("/v1/work/interrupt", ["refs": batch], timeout: 6)
                    guard session == epoch, book === currentBook else { return }
                    let stopped = result["stopped"] as? [String] ?? []
                    for i in requests.indices where stopped.contains(requests[i].id) { requests[i].reply = "Stop requested." }
                    if stopped.count != batch.count { notice = "Stopped waiting. Check Activity before repeating an action that may already have finished." }
                }
            } catch { guard session == epoch, book === currentBook else { return }; notice = "Stopped here. I couldn’t confirm the stop on your server." }
        }
    }

    /// Stop everything: every task, waiting approvals and Autopilot.
    func kill() {
        LiveCall.shared.end()
        Voice.shared.cancelCommand()
        _ = Notes.shared.takes("stop") // what was written so far stays
        cancelCurrent()
        deliver("stop everything") // not through say(): stopping must never start the helper
    }

    // REST for the full app
    func get(_ path: String) async -> Any? {
        #if DEBUG
        if testBook != nil { return nil }
        #endif
        return try? await SharedConfig.readChatValue(path)
    }
}

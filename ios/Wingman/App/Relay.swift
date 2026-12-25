// The secure tunnel. The iPad connects OUT to the brain (wss) and forwards each request to the iCTRL
// runner on 127.0.0.1:8200, so the runner never listens on the network and no VPN slot is used
// (the WireGuard loopback tunnel needs the only one). Requests are iCTRL v1 envelopes sealed end to end by the brain;
// this relay only ever sees ciphertext. It works in the background only while iOS keeps the app running
// (Voice's audio does that), so every way back into the app calls revive() and trusts no old socket.
import AVFoundation
import Foundation
import Network
import UIKit

@MainActor
final class Relay: ObservableObject {
    static let shared = Relay()
    @Published var connected = false
    @Published var runnerUp = false
    @Published var forwarded = 0
    private var ws: URLSessionWebSocketTask?
    private var backoff: Double = 0.5
    private var retry: Task<Void, Never>?
    private var openedAt = Date()
    /// Last sign of life from the server, and last turn of the heartbeat. A long gap means iOS suspended us.
    private var heard = Date()
    private var tickAt = Date()
    private var probing = false
    private var inFlight = 0
    /// What the server was last told about the runner on this socket.
    private var reported: Bool?
    private var misses = 0
    private var diarySent = 0
    private var poller: Task<Void, Never>?
    private var hurryUntil = Date.distantPast
    private var monitor: NWPathMonitor?
    private var route: String?
    private let runner = "http://127.0.0.1:8200"
    private let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 60
        return URLSession(configuration: c)
    }()

    func start() {
        guard SharedConfig.configured, ws == nil else { return }
        let wsURL = SharedConfig.wsBase + "/v1/relay?device=" + SharedConfig.deviceName
        guard let url = URL(string: wsURL) else { return }
        retry?.cancel(); retry = nil
        var req = URLRequest(url: url)
        req.setValue("Bearer \(SharedConfig.token)", forHTTPHeaderField: "Authorization")
        let task = URLSession.shared.webSocketTask(with: req)
        task.maximumMessageSize = 32 * 1024 * 1024 // screenshots
        ws = task
        reported = nil
        openedAt = Date(); heard = Date(); tickAt = Date()
        task.resume()
        receive(task)
        // Installing through SideStore can change the bundle id, so the server learns the real one from here.
        send(["type": "hello", "bundle": Bundle.main.bundleIdentifier ?? "", "starts": true, "front": UIApplication.shared.applicationState == .active], on: task)
        send(["type": "ping"], on: task)
        sendDisplay(on: task)
        watchDisplays()
        beat(task)
        watchNetwork()
        poll()
    }

    func stop() {
        retry?.cancel(); retry = nil
        poller?.cancel(); poller = nil
        ws?.cancel(with: .goingAway, reason: nil); ws = nil
        connected = false; runnerUp = false; reported = nil
    }

    /// While Wingman itself is what you look at, nothing needs your screen, and the label can go.
    func front(_ on: Bool) { if let ws { send(["type": "front", "on": on], on: ws) } }

    /// Call on every way back in: the app opens, an intent runs, the network changes. A socket that does
    /// not answer within 700 ms is replaced at once.
    func revive() {
        guard SharedConfig.configured, !Fixture.on else { return }
        hurry()
        guard let task = ws else { backoff = 0.5; start(); return }
        let asked = Date()
        if asked.timeIntervalSince(tickAt) > 20 { reconnect(); return }
        if !connected { // still opening: give it a fair chance
            if asked.timeIntervalSince(openedAt) > 8 { reconnect() }
            return
        }
        guard !probing else { return }
        probing = true
        task.sendPing { [weak self] error in
            let ok = error == nil
            Task { @MainActor in if ok { self?.heard = Date() } }
        }
        // A large screenshot on its way out can delay the answer. Cutting it off would leave a step unknown.
        let limit = inFlight > 0 ? 5000 : 700
        Task {
            try? await Task.sleep(for: .milliseconds(limit))
            probing = false
            if ws === task, heard < asked { reconnect() }
        }
    }

    private func reconnect() {
        ws?.cancel(with: .goingAway, reason: nil)
        ws = nil; connected = false; backoff = 0.5
        start()
    }

    private func beat(_ task: URLSessionWebSocketTask) {
        Task { [weak self] in
            while let self, self.ws === task {
                try? await Task.sleep(for: .seconds(10))
                guard self.ws === task else { return }
                let now = Date()
                let slept = now.timeIntervalSince(self.tickAt) > 20
                self.tickAt = now
                if slept || (self.inFlight == 0 && now.timeIntervalSince(self.heard) > 45) { self.reconnect(); return }
                self.send(["type": "ping"], on: task)
                Diary.beat()
            }
        }
    }

    private func watchNetwork() {
        guard monitor == nil else { return }
        let m = NWPathMonitor()
        m.pathUpdateHandler = { [weak self] path in
            let now = path.status == .satisfied ? path.availableInterfaces.map { $0.name }.joined(separator: " ") : ""
            Task { @MainActor in self?.routeChanged(now) }
        }
        m.start(queue: DispatchQueue(label: "wingman.path"))
        monitor = m
    }

    private func routeChanged(_ now: String) {
        let before = route
        route = now
        guard let before, before != now, !now.isEmpty else { return }
        revive()
        Brain.shared.revive()
    }

    private func send(_ message: [String: Any], on task: URLSessionWebSocketTask) {
        guard let d = try? JSONSerialization.data(withJSONObject: message), let s = String(data: d, encoding: .utf8) else { return }
        task.send(.string(s)) { _ in }
    }

    // MARK: A second display

    private var displays: [NSObjectProtocol] = []
    private func watchDisplays() {
        guard displays.isEmpty else { return }
        displays = [UIScreen.didConnectNotification, UIScreen.didDisconnectNotification, UIScreen.modeDidChangeNotification].map { name in
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(500)) // its size settles a moment later
                    guard let self, let ws = self.ws else { return }
                    self.sendDisplay(on: ws)
                }
            }
        }
    }
    /// Is there a monitor, how big is it, and does it mirror the iPad or show more windows? Only this, never what is on it.
    private func sendDisplay(on task: URLSessionWebSocketTask) {
        var message: [String: Any] = ["type": "display", "external": false]
        if let screen = UIScreen.screens.first(where: { $0 !== UIScreen.main }) {
            let mirrored = screen.mirrored != nil || UIApplication.shared.openSessions.contains { $0.role == .windowExternalDisplayNonInteractive }
            message = ["type": "display", "external": true, "w": Double(screen.bounds.width), "h": Double(screen.bounds.height), "role": mirrored ? "mirrored" : "extended"]
        }
        send(message, on: task)
    }

    private func sendDiary(on task: URLSessionWebSocketTask) {
        let items = Diary.page()
        diarySent = items.last?["at"] as? Int ?? 0
        if !items.isEmpty { send(["type": "diary", "items": items], on: task) }
    }

    // MARK: Is the runner there?

    /// Look every 2 seconds for the next half minute: after a start, an outage or coming back.
    func hurry() {
        guard SharedConfig.configured, !Fixture.on else { return }
        hurryUntil = Date().addingTimeInterval(30)
        poller?.cancel(); poller = nil
        poll()
    }

    private func poll() {
        guard poller == nil else { return }
        poller = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                await self.checkRunner()
                let usual = self.runnerUp ? 10 : DeviceControl.shared.taps ? 6 : 60 // nobody waits for it while tapping is off
                let wait = self.hurryUntil > Date() ? 2 : usual
                try? await Task.sleep(for: .seconds(wait))
            }
        }
    }

    func checkRunner() async {
        guard let url = URL(string: runner + "/whoami") else { return }
        let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 3)
        do {
            let (_, response) = try await session.data(for: request)
            saw((response as? HTTPURLResponse)?.statusCode == 200)
        } catch {
            let code = (error as NSError).code
            if Task.isCancelled || code == NSURLErrorCancelled { return }
            misses += 1
            // A runner in the middle of a step answers late. Only a refusal means it is gone at once.
            if code == NSURLErrorTimedOut, runnerUp, inFlight > 0 || misses < 3 { report(); return }
            saw(false)
        }
    }

    private func saw(_ up: Bool) {
        if up { misses = 0 }
        let changed = runnerUp != up
        if changed {
            runnerUp = up
            if !up { hurryUntil = Date().addingTimeInterval(30) }
        }
        report()
        if changed { DeviceControl.shared.runnerChanged(up) }
    }

    /// Tells the server on every connect and every change. Older servers only know "runner-ready", so it goes
    /// first: a newer one then settles on the exact state that follows.
    private func report() {
        guard let ws, reported != runnerUp else { return }
        reported = runnerUp
        if runnerUp { send(["type": "runner-ready"], on: ws) }
        send(["type": "runner", "up": runnerUp], on: ws)
    }

    // MARK: Traffic

    private func receive(_ task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            Task { @MainActor in
                guard let self, self.ws === task else { return }
                switch result {
                case .failure:
                    self.connected = false; self.ws = nil
                    let delay = self.backoff; self.backoff = min(self.backoff * 2, 15)
                    self.retry?.cancel()
                    self.retry = Task { [weak self] in
                        try? await Task.sleep(for: .seconds(delay))
                        if !Task.isCancelled { self?.start() }
                    }
                case .success(let msg):
                    self.heard = Date()
                    if !self.connected { self.connected = true; self.sendDiary(on: task) }
                    self.backoff = 0.5
                    if case .string(let s) = msg { Task { await self.forward(s, on: task) } }
                    self.receive(task)
                }
            }
        }
    }

    private func forward(_ s: String, on task: URLSessionWebSocketTask) async {
        guard let d = s.data(using: .utf8), let m = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
        switch m["type"] as? String {
        case "diary-ok": Diary.clear(upTo: diarySent); return
        case "resting": DeviceControl.shared.resting = true; return
        case "start":
            let why = await DeviceControl.shared.needed(m["why"] as? String ?? "")
            send(why.map { ["type": "starting", "ok": false, "why": $0] } ?? ["type": "starting", "ok": true], on: task)
            return
        default: break
        }
        guard let id = m["id"] as? String, let path = m["path"] as? String, let method = m["method"] as? String, let url = URL(string: runner + path) else { return }
        // Tapping is off: nothing gets through, whatever the server believes. The number is iOS's own for "nobody there".
        guard DeviceControl.shared.lets else { send(["id": id, "error": "runner unreachable: switched off (-1004)", "code": -1004, "sent": false], on: task); return }
        var req = URLRequest(url: url)
        req.httpMethod = method
        if path == "/pair" { req.timeoutInterval = 95 }
        if let body = m["body"], !(body is NSNull) {
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        var reply: [String: Any] = ["id": id]
        inFlight += 1
        defer { inFlight -= 1 }
        do {
            let (data, resp) = try await session.data(for: req)
            let http = resp as? HTTPURLResponse
            reply["status"] = http?.statusCode ?? 0
            reply["body"] = (try? JSONSerialization.jsonObject(with: data)) ?? (String(data: data, encoding: .utf8) ?? "")
            if let dev = http?.value(forHTTPHeaderField: "X-ICTRL-Device") { reply["device"] = dev }
            saw(true)
        } catch {
            // -1004 is refused: nothing reached the runner. Anything else may have, so it must not be repeated.
            let code = (error as NSError).code
            let refused = code == NSURLErrorCannotConnectToHost
            reply["error"] = "runner unreachable: \(error.localizedDescription) (\(code))"
            reply["code"] = code
            reply["sent"] = !refused
            if refused { saw(false); DeviceControl.shared.commandMissed() } else { Task { await checkRunner() } }
        }
        forwarded += 1
        send(reply, on: task)
    }
}

/// A few short notes about what iOS did to Wingman, so an outage can be explained afterwards. Never what you
/// said and never what was on the screen. Sent once, then cleared.
@MainActor
enum Diary {
    private static let store = UserDefaults.standard
    private static var watches: [NSObjectProtocol] = []
    private static var now: Int { Int(Date().timeIntervalSince1970 * 1000) }
    private static var items: [[String: Any]] {
        get { store.array(forKey: "diary") as? [[String: Any]] ?? [] }
        set { store.set(newValue, forKey: "diary") }
    }

    /// At launch. If the last run never said goodbye, note when it was last alive.
    static func open() {
        guard watches.isEmpty, !Fixture.on else { return }
        if store.bool(forKey: "diaryRunning") {
            let last = max(store.integer(forKey: "diaryBeat"), items.last?["at"] as? Int ?? 0)
            if last > 0 { items = Array((items + [["at": last, "phase": "gone"]]).suffix(40)) }
        }
        store.set(true, forKey: "diaryRunning")
        watches = [
            NotificationCenter.default.addObserver(forName: UIApplication.willTerminateNotification, object: nil, queue: nil) { _ in
                UserDefaults.standard.set(false, forKey: "diaryRunning") // iOS does not always say this
            },
            NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { note in
                let began = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue
                Task { @MainActor in Diary.note("sound", began ? "interrupted" : "back") }
            },
        ]
        note("launch")
    }

    static func note(_ phase: String, _ note: String = "") {
        guard !watches.isEmpty else { return } // open() comes first
        let voice = Voice.shared, bubble = Bubble.shared
        let scenes = UIApplication.shared.connectedScenes.filter { $0.session.role == .windowApplication }.map { scene -> String in
            switch scene.activationState {
            case .foregroundActive: return "active"
            case .foregroundInactive: return "inactive"
            case .background: return "background"
            default: return "none"
            }
        }
        let item: [String: Any] = [
            "at": now, "phase": phase, "scene": scenes.joined(separator: ","), "engine": voice.canTalkFromBackground,
            "mode": voice.mode == .command ? "command" : voice.mode == .wake ? "wake" : "off",
            "bubble": bubble.active, "possible": bubble.possible, "note": note,
        ]
        items = Array((items + [item]).suffix(40))
    }

    static func beat() { store.set(now, forKey: "diaryBeat") }

    /// The newest notes that fit in what the server takes.
    static func page() -> [[String: Any]] {
        var page = items
        while !page.isEmpty, (try? JSONSerialization.data(withJSONObject: page).count) ?? 0 > 3800 { page.removeFirst() }
        return page
    }
    static func clear(upTo at: Int) { items = items.filter { ($0["at"] as? Int ?? 0) > at } }
}

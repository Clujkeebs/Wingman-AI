import AVFoundation
import Foundation
import Network
import UIKit

@MainActor
final class Relay: ObservableObject {
    static let shared = Relay()
    @Published var connected = false
    private var ws: URLSessionWebSocketTask?
    private var backoff: Double = 0.5
    private var retry: Task<Void, Never>?
    private var openedAt = Date()
    /// Last sign of life from the server, and last turn of the heartbeat. A long gap means iOS suspended us.
    private var heard = Date()
    private var tickAt = Date()
    private var probing = false
    private var diarySent = 0
    private var monitor: NWPathMonitor?
    private var route: String?

    func start() {
        guard SharedConfig.configured, ws == nil else { return }
        let wsURL = SharedConfig.wsBase + "/v1/relay?device=" + SharedConfig.deviceName
        guard let url = URL(string: wsURL) else { return }
        retry?.cancel(); retry = nil
        var req = URLRequest(url: url)
        req.setValue("Bearer \(SharedConfig.token)", forHTTPHeaderField: "Authorization")
        let task = URLSession.shared.webSocketTask(with: req)
        ws = task
        openedAt = Date(); heard = Date(); tickAt = Date()
        task.resume()
        receive(task)
        // Installing through SideStore can change the bundle id, so the server learns the real one from here.
        send(["type": "hello", "bundle": Bundle.main.bundleIdentifier ?? "", "nativeOnly": true, "front": UIApplication.shared.applicationState == .active], on: task)
        send(["type": "ping"], on: task)
        sendDisplay(on: task)
        watchDisplays()
        beat(task)
        watchNetwork()
    }

    func stop() {
        retry?.cancel(); retry = nil
        ws?.cancel(with: .goingAway, reason: nil); ws = nil
        connected = false
    }

    /// While Wingman itself is what you look at, nothing needs your screen, and the label can go.
    func front(_ on: Bool) { if let ws { send(["type": "front", "on": on], on: ws) } }

    /// Call on every way back in: the app opens, an intent runs, the network changes. A socket that does
    /// not answer within 700 ms is replaced at once.
    func revive() {
        guard SharedConfig.configured, !Fixture.on else { return }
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
        Task {
            try? await Task.sleep(for: .milliseconds(700))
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
                if slept || (now.timeIntervalSince(self.heard) > 45) { self.reconnect(); return }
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
        if m["type"] as? String == "diary-ok" { Diary.clear(upTo: diarySent) }
        else if let id = m["id"] as? String { send(["id": id, "error": "Native actions only"], on: task) }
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

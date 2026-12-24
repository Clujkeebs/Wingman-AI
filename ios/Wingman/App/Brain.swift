// The dot's link to the brain: one WebSocket (/v1/dot) for commands, partial transcripts (speculative
// prefetch), confirmations and the live event stream. REST for the setup/memory/rules/history screens.
import Foundation
import SwiftUI
import UIKit

struct PendingConfirm: Identifiable, Equatable { let id: String; let text: String; let because: [String] }
struct ProposedRule: Identifiable, Equatable { let id: Int; let text: String; let effect: String }

// Ask iOS for time to finish one command if the runner opens another app.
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
    @Published var connected = false
    @Published var state = "idle"           // listening | working | done | needs-you | idle
    @Published var statusText = "Idle"
    @Published var lastSay = ""
    @Published var lastAckMs: Double?
    @Published var lastDoneMs: Double?
    @Published var confirms: [PendingConfirm] = []
    @Published var rules: [ProposedRule] = []
    @Published var lastFlow = ""             // last Flow dictation, cleaned
    @Published var lastFlowNote = ""         // "Typed on ipad" / "Copied"
    /// The line, and whether it answers something you said out loud.
    var onSpeak: ((String, Bool) -> Void)?
    var onState: ((String, String) -> Void)?

    private var ws: URLSessionWebSocketTask?
    private var backoff: Double = 0.5
    @Published var requests: [Request] = []
    @Published var notice = ""
    private var session = UUID()
    struct Request: Identifiable {
        let id: String
        let text: String
        let codex: Bool
        var spoken = false
        var task: Int?
        var progress = "Sending…"
        var reply = ""
        var finished = false
        var failed = false
        var uncertain = false
        var started = Date()
        var ended: Date?
        var steps: [StepLine] = []
        mutating func step(_ text: String) {
            let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !t.isEmpty, steps.last?.text != t { steps.append(StepLine(text: t, at: Date())) }
        }
    }

    func connect() {
        guard SharedConfig.configured, ws == nil else { return }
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
        session = UUID()
        ws?.cancel(with: .goingAway, reason: nil)
        ws = nil; connected = false
        requests = []; confirms = []; rules = []
        lastSay = ""; lastFlow = ""; lastFlowNote = ""; notice = ""
        setState("idle", "Connecting…")
    }

    private func ping(_ task: URLSessionWebSocketTask) {
        Task { [weak self] in
            while let self, self.ws === task {
                try? await Task.sleep(for: .seconds(20))
                guard self.ws === task else { return }
                task.sendPing { error in
                    if error != nil { task.cancel(with: .goingAway, reason: nil) }
                }
            }
        }
    }

    private func receive(_ task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            Task { @MainActor in
                guard let self, self.ws === task else { return }
                switch result {
                case .failure:
                    self.connected = false; self.ws = nil
                    let delay = self.backoff; self.backoff = min(self.backoff * 2, 15)
                    try? await Task.sleep(for: .seconds(delay))
                    self.connect()
                case .success(let msg):
                    if !self.connected { Task { await self.recover(); await self.restore() } }
                    self.connected = true; self.backoff = 0.5
                    if case .string(let s) = msg, let d = s.data(using: .utf8), let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { self.handle(obj) }
                    self.receive(task)
                }
            }
        }
    }

    /// You are in a spoken exchange right now.
    private var talking: Bool { requests.first { !$0.finished }?.spoken ?? false }

    private func setState(_ s: String, _ text: String) {
        state = s; statusText = text; SharedConfig.lastStatus = text
        onState?(s, text)
    }

    private func handle(_ e: [String: Any]) {
        let type = e["type"] as? String ?? ""
        switch type {
        case "ack":
            guard let ref = e["ref"] as? String, let i = requests.firstIndex(where: { $0.id == ref && !$0.finished }) else { return }
            requests[i].task = e["task"] as? Int
            lastAckMs = e["ms"] as? Double
            requests[i].progress = requests[i].codex ? "Asking ChatGPT…" : "Working…"
        case "delta", "step", "status", "done":
            guard let task = e["task"] as? Int else {
                if type == "status", let text = e["text"] as? String, !requests.contains(where: { !$0.finished }) {
                    setState(e["state"] as? String ?? "idle", text)
                }
                return
            }
            guard let i = requests.firstIndex(where: { $0.task == task && !$0.finished }) else { return }
            if type == "done" { complete(requests[i].id, e); return }
            if let text = e["text"] as? String {
                if type == "delta" { requests[i].reply += text }
                else { requests[i].progress = text; requests[i].step(text); setState("working", text) }
            }
        case "speak":
            if let t = e["text"] as? String { onSpeak?(t, talking) }
        case "approvals":
            let items = e["items"] as? [[String: Any]] ?? []
            confirms = items.compactMap { item in
                guard let id = item["id"] as? String, let text = item["text"] as? String else { return nil }
                return PendingConfirm(id: id, text: text, because: item["because"] as? [String] ?? [])
            }
        case "confirm-closed":
            if let id = e["id"] as? String { confirms.removeAll { $0.id == id }; Notify.shared.closed(id) }
        case "confirm":
            confirms.append(PendingConfirm(id: e["id"] as? String ?? "", text: e["text"] as? String ?? "", because: e["because"] as? [String] ?? []))
            Notify.shared.approval(e["id"] as? String ?? "", e["text"] as? String ?? "")
            onSpeak?("Needs your OK.", talking)
            setState("needs-you", e["text"] as? String ?? "")
        case "rule-proposed":
            rules.append(ProposedRule(id: e["id"] as? Int ?? 0, text: e["text"] as? String ?? "", effect: e["effect"] as? String ?? "confirm"))
        case "flow":
            onFlow(e)
        case "brief":
            if let s = e["spoken"] as? String { onSpeak?(s, false) }
        default: break
        }
    }

    private func send(_ obj: [String: Any]) {
        guard let ws, let d = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: d, encoding: .utf8) else { return }
        ws.send(.string(s)) { _ in }
    }

    func newChat() {
        requests.removeAll { $0.codex && $0.finished }
        lastSay = ""
        setState("idle", "New ChatGPT conversation")
    }

    func say(_ text: String, codex: Bool = false, jpeg: Data? = nil, spoken: Bool = false) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        let id = UUID().uuidString
        var payload: [String: Any] = ["text": t, "ref": id, "originDevice": SharedConfig.deviceName]
        if codex {
            if let jpeg { payload["jpeg"] = jpeg.base64EncodedString() }
            if let previous = requests.first(where: { $0.codex && $0.finished && !$0.failed })?.task {
                payload["previous"] = previous
            }
        }
        var request = Request(id: id, text: t, codex: codex, spoken: spoken)
        if spoken { request.step("Heard “\(t.prefix(80))”") }
        requests.insert(request, at: 0)
        if requests.count > 40, let old = requests.lastIndex(where: { $0.finished }) { requests.remove(at: old) }
        setState("working", codex ? "Asking ChatGPT…" : "Working…")
        // One POST owns delivery. The socket supplies progress, never a second attempt.
        let window = codex ? nil : CommandWindow()
        Task {
            defer { window?.finish() }
            do { complete(id, try await SharedConfig.post(codex ? "/v1/codex/ask" : "/v1/say?json=1", payload)) }
            catch {
                guard let i = requests.firstIndex(where: { $0.id == id && !$0.finished }) else { return }
                if let error = error as? SharedConfig.APIError {
                    complete(id, ["ok": false, "say": error.localizedDescription])
                    return
                }
                requests[i].uncertain = true
                requests[i].progress = "Delivery unconfirmed. Check History before repeating this command."
                setState("needs-you", error.localizedDescription)
                await recover()
            }
        }
    }

    private func complete(_ id: String, _ e: [String: Any], speak: Bool = true) {
        guard let i = requests.firstIndex(where: { $0.id == id && !$0.finished }), let ok = e["ok"] as? Bool else { return }
        let say = e["say"] as? String ?? ""
        requests[i].task = e["task"] as? Int ?? requests[i].task
        requests[i].finished = true
        requests[i].ended = Date()
        requests[i].failed = !ok
        requests[i].uncertain = false
        requests[i].reply = say.isEmpty ? (ok ? "Done." : "Couldn’t complete this request.") : say
        requests[i].progress = ok ? "Done" : "Needs attention"
        lastDoneMs = e["ms"] as? Double ?? e["doneMs"] as? Double
        lastSay = requests[i].reply
        if speak, let line = Speech.reply(say) { onSpeak?(line, requests[i].spoken) }
        if speak { Notify.shared.finished(requests[i].text, Speech.plain(requests[i].reply)) }
        if let next = requests.first(where: { !$0.finished && !$0.uncertain }) { setState("working", next.progress) }
        else { setState(ok ? "done" : "needs-you", lastSay) }
    }

    func recover() async {
        guard requests.contains(where: { !$0.finished }), let items = await get("/v1/tasks?n=100") as? [[String: Any]] else { return }
        for r in requests where !r.finished {
            guard let row = items.first(where: { ($0["client_ref"] as? String) == r.id || (r.task != nil && $0["id"] as? Int == r.task) }),
                  let ok = row["ok"] as? Int else { continue }
            complete(r.id, ["ok": ok == 1, "task": row["id"] as Any, "say": row["reply"] as? String ?? "See History."], speak: false)
        }
    }

    private var clearedAt: Double {
        get { SharedConfig.defaults.double(forKey: "conversationClearedAt") }
        set { SharedConfig.defaults.set(newValue, forKey: "conversationClearedAt") }
    }

    /// Brings back what you asked before the app closed, from any of your devices.
    func restore() async {
        let current = session
        guard !Fixture.on, let rows = await get("/v1/tasks?n=60") as? [[String: Any]], session == current else { return }
        var known = Set(requests.map(\.id))
        let tasks = Set(requests.compactMap(\.task))
        var older: [Request] = []
        for row in rows {
            guard older.count < 20, let ref = row["client_ref"] as? String, !ref.isEmpty, !known.contains(ref),
                  let text = row["text"] as? String, let reply = row["reply"] as? String, !reply.isEmpty,
                  let ok = row["ok"] as? Int, let lane = row["lane"] as? String, lane != "control",
                  (row["ts"] as? Double ?? 0) > clearedAt else { continue }
            if let id = row["id"] as? Int, tasks.contains(id) { continue }
            known.insert(ref)
            older.append(Request(id: ref, text: text, codex: lane == "codex", task: row["id"] as? Int, progress: "Done",
                                 reply: reply, finished: true, failed: ok != 1))
        }
        requests += older
    }

    /// Clears the conversation here and the brain's recent context. Memory, rules and History stay.
    func startOver() {
        Task {
            do {
                _ = try await SharedConfig.post("/v1/context/reset")
                clearedAt = Date().timeIntervalSince1970 * 1000
                requests.removeAll(where: \.finished)
                lastSay = ""
                setState("idle", "New conversation")
            } catch { notice = "Couldn’t start a new conversation. " + error.localizedDescription }
        }
    }

    func dictate(_ text: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        let current = session
        setState("working", "Cleaning up")
        Task {
            do {
                let result = try await SharedConfig.post("/v1/flow", ["text": t, "device": SharedConfig.deviceName, "polish": SharedConfig.defaults.bool(forKey: "flowPolish")])
                if session == current { onFlow(result) }
            } catch {
                guard session == current else { return }
                lastFlow = t
                lastFlowNote = "Could not confirm insertion. Your dictation is here to copy."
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
    func partial(_ text: String) { send(["type": "partial", "text": text]) }
    func answer(_ c: PendingConfirm, _ ok: Bool) {
        Task {
            do {
                let response = try await SharedConfig.post("/v1/confirm", ["id": c.id, "ok": ok])
                confirms.removeAll { $0.id == c.id }
                if response["ok"] as? Bool != true { notice = "That approval already expired or was answered." }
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
    /// Stop the task in hand. Other work and Autopilot are left alone.
    func stop() {
        Voice.shared.stopSpeaking()
        Task { do { _ = try await SharedConfig.post("/v1/say?json=1", ["text": "stop"]) } catch { notice = "Stop didn’t reach your brain. " + error.localizedDescription } }
    }
    func kill() {
        Voice.shared.cancelCommand()
        Voice.shared.stopSpeaking()
        say("stop everything")
    }

    // REST for the full app
    func get(_ path: String) async -> Any? {
        try? await SharedConfig.get(path)
    }
}

// The dot's link to the brain: one WebSocket (/v1/dot) for commands, partial transcripts (speculative
// prefetch), confirmations and the live event stream. REST for the setup/memory/rules/history screens.
import Foundation
import SwiftUI
import UIKit

struct PendingConfirm: Identifiable, Equatable { let id: String; let text: String; let because: [String] }
struct ProposedRule: Identifiable, Equatable { let id: Int; let text: String; let effect: String }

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
    var onSpeak: ((String) -> Void)?
    var onState: ((String, String) -> Void)?

    private var ws: URLSessionWebSocketTask?
    private var backoff: Double = 0.5
    private var sentAt: [Int: Date] = [:]
    private var ref = 0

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

    func disconnect() { ws?.cancel(with: .goingAway, reason: nil); ws = nil; connected = false }

    private func ping(_ task: URLSessionWebSocketTask) {
        Task { [weak self] in
            while let self, self.ws === task {
                try? await Task.sleep(for: .seconds(20))
                task.sendPing { _ in }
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
                    self.connected = true; self.backoff = 0.5
                    if case .string(let s) = msg, let d = s.data(using: .utf8), let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { self.handle(obj) }
                    self.receive(task)
                }
            }
        }
    }

    private func setState(_ s: String, _ text: String) {
        state = s; statusText = text; SharedConfig.lastStatus = text
        onState?(s, text)
    }

    private func handle(_ e: [String: Any]) {
        let type = e["type"] as? String ?? ""
        switch type {
        case "ack":
            lastAckMs = e["ms"] as? Double
            if let say = e["say"] as? String, !say.isEmpty { onSpeak?(say); setState("working", say) }
        case "status":
            setState(e["state"] as? String ?? "idle", e["text"] as? String ?? "")
        case "done":
            lastDoneMs = e["ms"] as? Double
            let say = e["say"] as? String ?? ""
            lastSay = say
            // Only speak the result if it says more than the ack did.
            if !say.isEmpty, say != "On it.", (e["lane"] as? String) != "direct" { onSpeak?(say) }
            setState("done", say)
        case "speak":
            if let t = e["text"] as? String { onSpeak?(t) }
        case "confirm":
            confirms.append(PendingConfirm(id: e["id"] as? String ?? "", text: e["text"] as? String ?? "", because: e["because"] as? [String] ?? []))
            onSpeak?("Needs your OK.")
            setState("needs-you", e["text"] as? String ?? "")
        case "rule-proposed":
            rules.append(ProposedRule(id: e["id"] as? Int ?? 0, text: e["text"] as? String ?? "", effect: e["effect"] as? String ?? "confirm"))
        case "flow":
            onFlow(e)
        case "brief":
            if let s = e["spoken"] as? String { onSpeak?(s) }
        default: break
        }
    }

    private func send(_ obj: [String: Any]) {
        guard let ws, let d = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: d, encoding: .utf8) else { return }
        ws.send(.string(s)) { _ in }
    }

    func say(_ text: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        ref += 1
        sentAt[ref] = Date()
        setState("working", t)
        if connected { send(["type": "say", "text": t, "ref": ref]) }
        else { Task { let r = try? await SharedConfig.post("/v1/say?json=1", ["text": t]); if let say = r?["say"] as? String { onSpeak?(say); setState("done", say) } } }
    }
    /// Flow: send dictation to be cleaned and typed where the cursor is. If nothing typed it (no runner),
    /// it lands on the clipboard and in the Wingman keyboard.
    func dictate(_ text: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        ref += 1
        setState("working", "Cleaning up")
        if connected { send(["type": "dictate", "text": t, "ref": ref]) }
        else { Task { if let r = try? await SharedConfig.post("/v1/flow", ["text": t, "device": SharedConfig.deviceName]) { var e = r; e["type"] = "flow"; onFlow(e) } } }
    }
    private func onFlow(_ e: [String: Any]) {
        let text = e["text"] as? String ?? ""
        let inserted = e["inserted"] as? Bool ?? false
        lastFlow = text
        if !inserted, !text.isEmpty { UIPasteboard.general.string = text }
        lastFlowNote = inserted ? "Typed on \(e["device"] as? String ?? "device")" : "Copied. Paste it, or tap it in the Wingman keyboard."
        lastDoneMs = e["ms"] as? Double
        setState("done", inserted ? "Typed" : "Copied")
    }
    func partial(_ text: String) { send(["type": "partial", "text": text]) }
    func answer(_ c: PendingConfirm, _ ok: Bool) { send(["type": "confirm", "id": c.id, "ok": ok]); confirms.removeAll { $0.id == c.id } }
    func answer(_ r: ProposedRule, _ ok: Bool) { send(["type": "rule", "id": r.id, "ok": ok]); rules.removeAll { $0.id == r.id } }
    func kill() { say("stop everything") }

    // REST for the full app
    func get(_ path: String) async -> Any? {
        guard let url = URL(string: SharedConfig.brainURL + path) else { return nil }
        var req = URLRequest(url: url); req.setValue("Bearer \(SharedConfig.token)", forHTTPHeaderField: "Authorization")
        guard let (d, _) = try? await URLSession.shared.data(for: req) else { return nil }
        return try? JSONSerialization.jsonObject(with: d)
    }
}

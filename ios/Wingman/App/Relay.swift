// The secure tunnel. The iPad connects OUT to the brain (wss) and forwards each request to the iCTRL
// runner on 127.0.0.1:8200, so the runner never listens on the network and no VPN slot is used
// (the WireGuard loopback tunnel needs the only one). Requests are iCTRL v1 envelopes sealed end to end by the brain;
// this relay only ever sees ciphertext. It stays alive in the background because the always-listening
// dot holds an active audio session.
import Foundation

@MainActor
final class Relay: ObservableObject {
    static let shared = Relay()
    @Published var connected = false
    @Published var runnerUp = false
    @Published var forwarded = 0
    private var ws: URLSessionWebSocketTask?
    private var backoff: Double = 0.5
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
        var req = URLRequest(url: url)
        req.setValue("Bearer \(SharedConfig.token)", forHTTPHeaderField: "Authorization")
        let task = URLSession.shared.webSocketTask(with: req)
        task.maximumMessageSize = 32 * 1024 * 1024 // screenshots
        ws = task
        task.resume()
        receive(task)
        task.send(.string(#"{"type":"ping"}"#)) { _ in }
        Task { await checkRunner() }
        Task { [weak self] in
            while let self, self.ws === task {
                try? await Task.sleep(for: .seconds(self.runnerUp ? 20 : 6))
                guard self.ws === task else { return }
                if let d = try? JSONSerialization.data(withJSONObject: ["type": "ping"]), let s = String(data: d, encoding: .utf8) { task.send(.string(s)) { _ in } }
                await self.checkRunner()
            }
        }
    }

    func stop() { ws?.cancel(with: .goingAway, reason: nil); ws = nil; connected = false; runnerUp = false }

    func checkRunner() async {
        guard let url = URL(string: runner + "/whoami") else { return }
        let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 3)
        let ok = (try? await session.data(for: request)).map { ($0.1 as? HTTPURLResponse)?.statusCode == 200 } ?? false
        if ok && !runnerUp { ws?.send(.string(#"{"type":"runner-ready"}"#)) { _ in } }
        runnerUp = ok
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
                    self.start()
                case .success(let msg):
                    self.connected = true; self.backoff = 0.5
                    if case .string(let s) = msg { Task { await self.forward(s, on: task) } }
                    self.receive(task)
                }
            }
        }
    }

    private func forward(_ s: String, on task: URLSessionWebSocketTask) async {
        guard let d = s.data(using: .utf8), let m = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let id = m["id"] as? String,
              let path = m["path"] as? String, let method = m["method"] as? String, let url = URL(string: runner + path) else { return }
        var req = URLRequest(url: url)
        req.httpMethod = method
        if path == "/pair" { req.timeoutInterval = 95 }
        if let body = m["body"], !(body is NSNull) {
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        var reply: [String: Any] = ["id": id]
        do {
            let (data, resp) = try await session.data(for: req)
            let http = resp as? HTTPURLResponse
            reply["status"] = http?.statusCode ?? 0
            reply["body"] = (try? JSONSerialization.jsonObject(with: data)) ?? (String(data: data, encoding: .utf8) ?? "")
            if let dev = http?.value(forHTTPHeaderField: "X-ICTRL-Device") { reply["device"] = dev }
            runnerUp = true
        } catch {
            reply["error"] = "runner unreachable: \(error.localizedDescription)"
            runnerUp = false
        }
        forwarded += 1
        if let out = try? JSONSerialization.data(withJSONObject: reply), let str = String(data: out, encoding: .utf8) { task.send(.string(str)) { _ in } }
    }
}

import SwiftUI

/// Only OpenAI handles sign-in. The short-lived code stays in this view.
struct ChatGPTSection: View {
    @State private var plan = ""
    @State private var code = ""
    @State private var note = ""
    @State private var busy = false
    @State private var connected = false
    @State private var confirming = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Section {
            if connected {
                Label(plan.isEmpty ? "ChatGPT connected" : "ChatGPT · " + plan.capitalized, systemImage: "checkmark.circle.fill")
                    .foregroundStyle(.green)
                Button("Disconnect ChatGPT", role: .destructive) { confirming = true }
                    .confirmationDialog("Sign out of Codex on your Wingman server?", isPresented: $confirming) {
                        Button("Disconnect", role: .destructive) { run("logout") }
                    }
            } else if !code.isEmpty {
                Text("Enter this code only on OpenAI’s sign-in page. Never share it.")
                Text(code).font(.title.monospaced().bold()).textSelection(.enabled).privacySensitive()
                Link("Open OpenAI sign-in", destination: URL(string: "https://auth.openai.com/codex/device")!)
                Button("Cancel sign-in", role: .cancel) { run("cancel") }
            } else {
                Button("Connect ChatGPT") { run("login") }
            }
            if busy { ProgressView() }
            if !note.isEmpty { Text(note).font(.callout) }
        } header: {
            Text("ChatGPT via Codex")
        } footer: {
            Text(connected ? "Command can use your plan for device work, answers and Autopilot. Ask is read-only. Both use your Codex allowance." :
                 "For plans with Codex. Enable device code login in ChatGPT → Settings → Security. Your private Wingman server keeps the Codex sign-in until you disconnect.")
        }
        .disabled(busy)
        .task(id: phase) {
            guard phase == .active else { return }
            if !busy { await update("status") }
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(3)) } catch { return }
                if !code.isEmpty && !busy { await update("status") }
            }
        }
    }

    private func run(_ action: String) { Task { await update(action) } }
    private func update(_ action: String) async {
        guard !busy else { return }
        if action != "status" { busy = true }
        defer { if action != "status" { busy = false } }
        do {
            let result: [String: Any]
            if action == "status" {
                guard let value = try await SharedConfig.get("/v1/codex/status") as? [String: Any] else { throw SharedConfig.APIError.invalid }
                result = value
            } else { result = try await SharedConfig.post("/v1/codex/" + action) }
            guard !Task.isCancelled, action != "status" || !busy else { return }
            connected = result["connected"] as? Bool == true
            plan = result["plan"] as? String ?? ""
            code = result["userCode"] as? String ?? ""
            note = result["message"] as? String ?? ""
            await AssistantState.shared.refresh()

        } catch {
            if !Task.isCancelled { note = error.localizedDescription }
        }
    }
}

struct DeviceSection: View {
    @ObservedObject private var relay = Relay.shared
    @ObservedObject private var brain = Brain.shared
    @State private var pairing = false
    @State private var note = ""
    @State private var paired = false
    private let name = SharedConfig.deviceName

    var body: some View {
        Section("Device control") {
            LabeledContent(name == "iphone" ? "iPhone" : "iPad", value: paired ? "Paired" : "Not paired")
            LabeledContent("Runner", value: relay.runnerUp ? "Ready" : "Offline")
            Button(pairing ? "Waiting for Allow…" : paired ? "Pair again" : "Pair this device") {
                pairing = true
                note = "Tap Allow when the runner asks."
                Task {
                    defer { pairing = false }
                    do {
                        let result = try await SharedConfig.post("/v1/devices/" + name + "/pair")
                        guard result["fingerprint"] is String else { throw SharedConfig.APIError.invalid }
                        paired = true
                        note = "Ready for device commands."
                    } catch { note = error.localizedDescription }
                }
            }.disabled(pairing || !relay.runnerUp || !brain.connected)
            if pairing { Text(brain.statusText) }
            if !note.isEmpty { Text(note) }
            NavigationLink { DeviceControlView() } label: { Label(relay.runnerUp ? "Use my apps" : "Set up Use my apps", systemImage: "hand.tap") }
        }.task {
            await relay.checkRunner()
            let list = await brain.get("/v1/devices") as? [[String: Any]]
            paired = list?.first(where: { $0["name"] as? String == name })?["paired"] as? Bool == true
        }
    }
}

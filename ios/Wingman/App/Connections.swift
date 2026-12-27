import SwiftUI
import UIKit

/// Only OpenAI handles sign-in. The short-lived code stays in this view.
struct ChatGPTSection: View {
    @ObservedObject private var assistant = AssistantState.shared
    @Environment(\.openURL) private var openURL
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var local = false
    @State private var generation = 0
    @State private var checked = false
    @State private var choosing = false
    @ObservedObject private var ais = OwnAis.shared
    @Environment(\.accessibilityReduceMotion) private var reduced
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
                Label(plan.isEmpty ? "Connected" : "Connected · " + plan.capitalized, systemImage: "checkmark.circle.fill")
                    .foregroundStyle(Palette.good)
                if assistant.active && !local && !SharedConfig.useChatGPT {
                    Button("Use the server default instead") { select("server") }
                } else {
                    Button(local ? "Switch from local answers to ChatGPT" : "Use ChatGPT for my chats") { select("chatgpt") }
                        .buttonStyle(.borderedProminent)
                    if local { Text("Switching sends new questions to ChatGPT. Earlier local chats stay private.").font(.footnote) }
                }
                if !assistant.error.isEmpty { Text(assistant.error).foregroundStyle(Palette.bad) }
                Button("Disconnect ChatGPT", role: .destructive) { confirming = true }
                    .confirmationDialog("Sign out of Codex on your Wingman server?", isPresented: $confirming) {
                        Button("Disconnect", role: .destructive) { run("logout") }
                    }
            } else if !code.isEmpty {
                Text("Enter this code only on OpenAI’s sign-in page. Never share it.")
                Text(code).font(.title.monospaced().bold()).textSelection(.enabled).privacySensitive()
                Button("Copy code and open OpenAI") { openSignIn() }
                Text("Paste the code, approve access, then come back here.").font(.callout)
                Button("Check sign-in") { run("status") }
                Button("Cancel sign-in", role: .cancel) { run("cancel") }
            } else {
                Button { run("login") } label: {
                    Label("Sign in with ChatGPT", systemImage: "arrow.up.right.square").font(.body.weight(.semibold))
                }
                if !checked && !Fixture.on && note.isEmpty { ProgressView("Checking connection…") }
                else { Text("We’ll copy a code and open OpenAI. Approve there, then return here to choose ChatGPT.").font(.footnote) }
            }
            if busy || choosing { ProgressView() }
            if !note.isEmpty {
                Text(note).font(.callout).foregroundStyle(Palette.holdText)
                Button("Refresh connection") { run("status") }
            }
        } header: {
            Text("ChatGPT subscription")
        } footer: {
            Footnote(connected ? "Signed in through Codex, on your plan." : "Use a plan that includes Codex. Enable device code login in ChatGPT → Settings → Security. Your sign-in stays on your Wingman server. No API key needed.")
        }
        .disabled(busy || choosing)
        .animation(reduced ? nil : Spring.snappy, value: connected)
        .task(id: phase) {
            guard !Fixture.on, phase == .active else { return }
            if !busy { await update("status") }
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(3)) } catch { return }
                if !code.isEmpty && !busy { await update("status") }
            }
        }
    }

    private func select(_ target: String) {
        guard !choosing else { return }
        choosing = true
        Task { @MainActor in
            defer { choosing = false }
            guard await ais.selectReply(target) else { note = ais.problem; return }
            local = false
            SharedConfig.useChatGPT = false
            await assistant.refresh()
            note = assistant.error
        }
    }

    private func openSignIn() {
        guard !code.isEmpty, phase == .active else { return }
        UIPasteboard.general.setItems([["public.utf8-plain-text": code]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(600)])
        openURL(URL(string: "https://auth.openai.com/codex/device")!) { opened in
            if !opened { note = "Open auth.openai.com/codex/device in Safari and enter this code." }
        }
    }

    private func run(_ action: String) { Task { await update(action) } }
    private func update(_ action: String) async {
        guard !busy else { return }
        generation += 1
        let mine = generation
        if action != "status" { busy = true }
        defer { if action != "status" { busy = false } }
        do {
            let result: [String: Any]
            if action == "status" {
                guard let value = try await SharedConfig.get("/v1/codex/status") as? [String: Any] else { throw SharedConfig.APIError.invalid }
                result = value
            } else { result = try await SharedConfig.post("/v1/codex/" + action, timeout: 30) }
            guard !Task.isCancelled, generation == mine else { return }
            checked = true
            connected = result["connected"] as? Bool == true
            plan = result["plan"] as? String ?? ""
            code = result["userCode"] as? String ?? ""
            note = result["message"] as? String ?? ""
            if action == "login" && !connected { openSignIn() }
            if code.isEmpty {
                if action == "logout" { SharedConfig.useChatGPT = false }
                await assistant.refresh()
                await ais.load()
            }

        } catch {
            if !Task.isCancelled, generation == mine { note = error.localizedDescription }
        }
    }
}

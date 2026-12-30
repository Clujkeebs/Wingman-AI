import SwiftUI
import UIKit

struct DeviceAccount {
    let connected: Bool
    let verifying: Bool
    let code: String
    let plan: String
    init(_ response: [String: Any]) throws {
        guard let known = response["connected"] as? Bool else { throw SharedConfig.APIError.invalid }
        connected = known
        let waiting = response["verifying"] as? Bool == true
        verifying = waiting
        let raw = response["userCode"] as? String ?? ""
        guard raw.isEmpty || (raw.range(of: #"^[A-Za-z0-9-]{6,20}$"#, options: .regularExpression) != nil &&
                             raw.utf8.allSatisfy({ $0 > 32 && $0 < 127 })) else { throw SharedConfig.APIError.invalid }
        guard (!known || (!waiting && raw.isEmpty)), (!waiting || raw.isEmpty) else { throw SharedConfig.APIError.invalid }
        code = raw
        plan = response["plan"] as? String ?? ""
    }
}

/// Only OpenAI handles sign-in. The short-lived code stays in this view.
struct ChatGPTSection: View {
    @ObservedObject private var assistant = AssistantState.shared
    @Environment(\.openURL) private var openURL
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var local = false
    @State private var generation = 0
    @State private var scope: DraftBook?
    @State private var verifyUntil: Date?
    @State private var polling = false
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var advice = false
    private var allowed: Bool { SharedConfig.configured && !Alone.on && !HomeFeed.shared.guest }
    private var verifying: Bool { (verifyUntil ?? .distantPast) > Date() }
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
            if !allowed {
                Text(HomeFeed.shared.guest ? "Only the server owner can connect ChatGPT." : "Pair your Wingman server first.")
            } else if connected && scope === DraftBook.shared {
                if advice && !local {
                    Label("ChatGPT advice selected", systemImage: "checkmark")
                } else {
                    Button("Use ChatGPT for answers only") { select("advice") }
                        .buttonStyle(.borderedProminent)
                    Text("New questions go to Codex through this server. Advice cannot run tools or agents.").font(.footnote)
                }
                Label(plan.isEmpty ? "Signed in to Codex" : "Signed in to Codex · " + plan.capitalized, systemImage: "checkmark.circle.fill")
                    .foregroundStyle(Palette.good)
                Button("Recheck account access") { run("verify") }
                if assistant.active && !local && !SharedConfig.useChatGPT {
                    Button("Use the server default instead") { select("server") }
                } else {
                    Button("Make ChatGPT the server default") { select("chatgpt") }
                    if local { Text("Switching sends new questions to ChatGPT. Earlier local chats stay private.").font(.footnote) }
                }
                if !assistant.error.isEmpty { Text(assistant.error).foregroundStyle(Palette.bad) }
                Button("Disconnect ChatGPT", role: .destructive) { confirming = true }
                    .confirmationDialog("Sign out of Codex on your Wingman server?", isPresented: $confirming) {
                        Button("Disconnect", role: .destructive) { run("logout") }
                    }
            } else if verifying && scope === DraftBook.shared && code.isEmpty {
                ProgressView("Waiting for the server to verify the account…")
                Button("Check again") { run("status") }
                Button("Cancel sign-in", role: .cancel) { run("cancel") }
            } else if !code.isEmpty && scope === DraftBook.shared {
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
                .disabled(!checked && note.isEmpty)
                if !checked && !Fixture.on && note.isEmpty { ProgressView("Checking connection…") }
                else { Text("We’ll copy a code and open OpenAI. Approve there, then return here to choose ChatGPT.").font(.footnote) }
            }
            if busy || choosing { ProgressView() }
            if !note.isEmpty {
                Text(note).font(.callout).foregroundStyle(Palette.holdText)
                Button("Refresh connection") { run("status") }
            }
        } header: {
            Text("ChatGPT through Codex")
            if allowed, let host = URL(string: SharedConfig.brainURL)?.host { Text("Codex on " + host) }
        } footer: {
            Footnote(connected ? "Confirm the account in Safari before choosing it. Codex usage limits apply. Signing in alone does not test a response." : "Use a ChatGPT plan with Codex access. In ChatGPT, open Settings → Security and enable device code login. A workspace admin may need to allow it. Codex keeps the sign-in on your server. API billing is separate.")
        }
        .disabled(busy || choosing || Fixture.on)
        .animation(reduced ? nil : Spring.snappy, value: connected)
        .task(id: phase) {
            guard !Fixture.on, allowed, phase == .active else { return }
            while busy || choosing || polling {
                do { try await Task.sleep(for: .milliseconds(150)) } catch { return }
            }
            await update("status")
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(3)) } catch { return }
                if !busy && !choosing && (!code.isEmpty || verifyUntil != nil) { await update("status") }
            }
        }
        .onDisappear { generation += 1; code = ""; connected = false; verifyUntil = nil }
    }

    private func select(_ target: String) {
        guard !choosing, !busy, !polling, allowed, scope === DraftBook.shared else { return }
        let book = DraftBook.shared, mine = generation, previous = LocalAnswer.selection
        choosing = true
        Task { @MainActor in
            defer { choosing = false }
            @MainActor func valid() -> Bool {
                generation == mine && allowed && book === DraftBook.shared &&
                previous == LocalAnswer.selection && !Task.isCancelled
            }
            do {
                guard valid() else { return }
                let read: [String: Any]
                if target == "advice" { read = try await SharedConfig.postFromChat("/v1/codex/verify", [:], timeout: 30) }
                else { read = try await SharedConfig.readFromChat("/v1/codex/status") }
                guard valid() else { return }
                guard try DeviceAccount(read).connected else {
                    connected = false
                    note = "The account is no longer connected. Sign in again."
                    return
                }
                if target != "advice" {
                    if target == "chatgpt" {
                        let capability = try await SharedConfig.readFromChat("/v1/assistant")
                        guard valid() else { return }
                        guard capability["codexGuard"] as? Bool == true else {
                            note = "Update the server to set ChatGPT as the default. You can still choose answers only."
                            return
                        }
                    }
                    let result = try await SharedConfig.postFromChat("/v1/ais/reply", ["choice": target])
                    guard valid() else { return }
                    let saved = try await SharedConfig.readFromChat("/v1/assistant")
                    guard valid() else { return }
                    guard saved["use"] as? Bool == (target == "chatgpt"),
                          target != "chatgpt" || saved["active"] as? Bool == true else {
                        note = "Couldn’t confirm the server default. Check Your AIs before sending."
                        return
                    }
                    ais.take(result)
                }
                advice = target == "advice"
                SharedConfig.flowMode = false
                local = false
                note = target == "advice" ? "Advice selected. Return to the chat to send your draft." : "Server default saved."
                await assistant.refresh()
            } catch { if valid() { note = error.localizedDescription } }
        }
    }

    private func openSignIn() {
        guard !code.isEmpty, phase == .active, allowed, scope === DraftBook.shared else { return }
        UIPasteboard.general.setItems([["public.utf8-plain-text": code]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(600)])
        let mine = generation
        openURL(URL(string: "https://auth.openai.com/codex/device")!) { opened in
            guard generation == mine, scope === DraftBook.shared else { return }
            if !opened { note = "Open auth.openai.com/codex/device in Safari and enter this code." }
        }
    }

    private func run(_ action: String) {
        let book = DraftBook.shared, mine = generation
        Task { @MainActor in
            guard generation == mine, book === DraftBook.shared else { return }
            await update(action)
        }
    }
    private func update(_ action: String) async {
        guard allowed, !Fixture.on, !busy, !choosing, !Task.isCancelled else { return }
        let book = DraftBook.shared
        if scope !== book {
            code = ""; connected = false; verifyUntil = nil; note = ""; checked = false
            scope = book
            guard action == "status" else { return }
        }
        if action == "status" && polling { return }
        generation += 1
        let mine = generation
        if action == "status" { polling = true } else { busy = true }
        if action == "cancel" || action == "logout" { code = ""; verifyUntil = nil; connected = false }
        defer { if action == "status" { polling = false } else { busy = false } }
        @MainActor func valid() -> Bool { allowed && !Task.isCancelled && generation == mine && book === DraftBook.shared }
        do {
            let result: [String: Any]
            if action == "status" { result = try await SharedConfig.readFromChat("/v1/codex/status") }
            else { result = try await SharedConfig.postFromChat("/v1/codex/" + action, [:], timeout: 30) }
            guard valid() else { return }
            let account = try DeviceAccount(result)
            checked = true
            let hadCode = !code.isEmpty
            code = account.code
            plan = account.plan
            connected = account.connected
            note = result["message"] as? String ?? ""
            if action == "verify" && !connected && note.isEmpty && code.isEmpty {
                note = "Access wasn’t verified. Sign in again before choosing ChatGPT."
            }
            if action == "logout" { advice = false }
            if connected || !code.isEmpty || !note.isEmpty || action == "cancel" || action == "logout" {
                verifyUntil = nil
            } else if account.verifying || hadCode || verifyUntil != nil {
                if verifyUntil == nil { verifyUntil = Date().addingTimeInterval(30) }
                if !verifying { verifyUntil = nil; note = "Sign-in still isn’t verified. Check again." }
            }
            if action == "login" && !code.isEmpty { openSignIn() }
            if connected || action == "logout" || action == "verify" { await assistant.refresh() }
        } catch {
            guard valid() else { return }
            connected = false
            if !verifying { verifyUntil = nil }
            note = error.localizedDescription
        }
    }
}

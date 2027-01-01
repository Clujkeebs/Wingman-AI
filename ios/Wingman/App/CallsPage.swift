import SwiftUI

/// A foreground conversation uses a dedicated answer endpoint with no tools.
/// Only the buttons below can send a participant or publish a message.
struct CallsPage: View {
    @ObservedObject private var voice = Voice.shared
    @ObservedObject private var call = LiveCall.shared
    @Environment(\.scenePhase) private var phase
    @State private var enabled = false
    @State private var active = false
    @State private var status = ""
    @State private var number = ""
    @State private var dial = ""
    @State private var phoneProblem = ""
    @ObservedObject private var feed = HomeFeed.shared
    @State private var link = ""
    @State private var message = ""
    @State private var busy = false
    @State private var join = false
    @State private var send = false
    @State private var feedback = ""
    @State private var online = false
    @State private var conversation: Task<Void, Never>?
    @State private var state = ""
    @State private var heard = ""
    @State private var said = ""
    @State private var turn: String?
    private var remote: Bool { !Alone.on && !HomeFeed.shared.guest }
    private var available: Bool { LocalAnswer.on ? LocalAnswer.conversational : online }

    var body: some View {
        Listing {
            if conversation == nil {
                Section {
                    Button { call.toggle() } label: {
                        Label(call.active ? "End call" : "Call Wingman", systemImage: call.active ? "phone.down.fill" : "phone.fill")
                    }
                    if !call.active && !Alone.on {
                        ForEach(feed.agents) { item in
                            Button { call.toggle(item) } label: { Label("Call " + item.name, systemImage: "phone") }
                        }
                    }
                } header: { Text("Talk while you work") } footer: {
                    Footnote("Share your screen for guidance, or use connected apps by voice. Change who you’re talking to from the call panel.")
                }
                if !call.active { phoneSection }
            }
            if !call.active { conversationSection }
            if remote && conversation == nil {
                if !number.isEmpty, let phone = URL(string: "tel:" + number) {
                    Section("Phone") {
                        Link("Call Wingman · " + number, destination: phone)
                        Text("Call from your registered number and enter your phone PIN. Voice processing and phone charges may apply.").font(.footnote)
                    }
                }
                meetingSection
                Section {
                    Link("Set up a phone number or meeting provider", destination: URL(string: "https://github.com/Clujkeebs/Wingman-AI/blob/claude/determined-maxwell-bofife/docs/CALLS.md")!)
                } footer: { Footnote("Phone numbers use Twilio. A meeting assistant needs a Recall.ai account on your server. Both services can charge you.") }
            }
        }
        .titled("Calls and meetings")
        .task(id: phase) {
            guard phase == .active else { if phase == .background { hangUp() }; return }
            guard remote, !Fixture.on else { return }
            await refresh()
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(10)) } catch { return }
                if active && !busy { await refresh() }
            }
        }
        .onDisappear { hangUp() }
    }

    nonisolated static func dialURL(_ raw: String) -> URL? {
        let clean = raw.filter { !" ().-".contains($0) }
        let digits = clean.hasPrefix("+") ? clean.dropFirst() : clean[...]
        guard (3...15).contains(digits.count), digits.allSatisfy({ "0123456789".contains($0) }) else { return nil }
        return URL(string: "tel:" + clean)
    }

    private var phoneSection: some View {
        Section {
            TextField("Phone number", text: $dial).textContentType(.telephoneNumber).keyboardType(.phonePad)
            Button {
                guard let url = Self.dialURL(dial) else { return }
                phoneProblem = ""
                UIApplication.shared.open(url, options: [:]) { ok in
                    if !ok { phoneProblem = "Calling is unavailable. Check Phone or Calls from iPhone in Settings." }
                }
            } label: { Label("Open phone dialer", systemImage: "phone.arrow.up.right") }
            .disabled(Self.dialURL(dial) == nil)
            if !phoneProblem.isEmpty { Text(phoneProblem).font(.callout) }
        } header: { Text("Regular phone call") } footer: {
            Footnote("Opens the system phone app. Your agent won’t join or record the call. On iPad, you may need Calls from iPhone.")
        }
    }

    private var conversationSection: some View {
        Section {
            if conversation != nil {
                Label(state, systemImage: "waveform").foregroundStyle(Palette.signal)
                if !heard.isEmpty { Text(heard).foregroundStyle(Palette.ink2) }
                if !said.isEmpty { Text(said) }
                Button("End call", role: .destructive) { hangUp() }
            } else {
                Button { start() } label: { Label("Talk to Wingman", systemImage: "phone.fill") }
                    .disabled(!available || voice.noting || voice.mode == .command)
                if !state.isEmpty { Text(state).font(.callout) }
                if !available {
                    Text(LocalAnswer.on ? "Choose a conversational model like Qwen in Models & sign-in. Winglet is for short commands." : "Connect an AI for voice calls on your server or choose a local Qwen model.").font(.callout)
                }
            }
        } header: { Text("In-app voice call") } footer: {
            Footnote((LocalAnswer.on ? "Uses your local model." : "Recognizes speech here and sends conversation text to your server’s voice AI.") + " Wait for Listening before speaking. No actions are taken. Leaving this page ends the call.")
        }
    }

    private func start() {
        guard !call.active, available, conversation == nil, !voice.noting, !voice.choosing, !voice.talkMode else { return }
        let local = LocalAnswer.on, route = LocalAnswer.selection, scope = DraftBook.shared
        heard = ""; said = ""
        voice.talkMode = true
        conversation = Task { @MainActor in
            var history: [(asked: String, answer: String)] = []
            @MainActor func sameRoute() -> Bool {
                scope === DraftBook.shared && LocalAnswer.on == local && (!local || LocalAnswer.selection == route)
            }
            do {
                while !Task.isCancelled && sameRoute() {
                    turn = nil
                    state = "Listening…"
                    await voice.answerChoice { text in turn = text }
                    try Task.checkCancellation()
                    while voice.choosing { try await Task.sleep(for: .milliseconds(120)) }
                    try Task.checkCancellation()
                    guard sameRoute() else { hangUp("Connection changed. Start a new call."); return }
                    guard let text = turn else {
                        hangUp(voice.problem.isEmpty ? "Call ended. Check microphone and speech permissions if needed." : voice.problem)
                        return
                    }
                    if ["hang up", "end call", "goodbye"].contains(text.lowercased().trimmingCharacters(in: .punctuationCharacters)) { hangUp(); return }
                    heard = text; state = "Thinking…"
                    let answer: String
                    if local {
                        let turns = LocalAnswer.turns(rules: "You are Wingman on a voice call. Reply warmly in two short sentences. You can only talk, never act.", before: Array(history.reversed()), now: text)
                        let source = route.source
                        guard LocalAnswer.conversational else { hangUp("This model can’t continue the call."); return }
                        guard source == .computer || !MiniAnswer.here else { hangUp("Your computer is offline. Choose Qwen to call on this device."); return }
                        answer = try await LocalAnswer.ask(turns, source) { _ in }
                    } else {
                        let prior = history.map { "Caller: " + $0.asked + "\nWingman: " + $0.answer }.joined(separator: "\n")
                        let r = try await SharedConfig.post("/v1/calls/answer", ["text": String(text.prefix(800)), "prior": String(prior.suffix(2000))], timeout: 15)
                        answer = r["answer"] as? String ?? ""
                    }
                    try Task.checkCancellation()
                    guard sameRoute() else { hangUp("Connection changed. Start a new call."); return }
                    guard !answer.isEmpty else { hangUp("I couldn’t get an answer."); return }
                    history = Array((history + [(asked: text, answer: answer)]).suffix(4))
                    said = answer; state = "Speaking…"
                    voice.say(answer, kept: local)
                    repeat { try await Task.sleep(for: .milliseconds(120)) } while voice.speaking
                    if !voice.speechProblem.isEmpty { hangUp(voice.speechProblem); return }
                }
                if !Task.isCancelled { hangUp() }
            } catch { if !Task.isCancelled { hangUp(error.localizedDescription) } }
        }
    }

    private func hangUp(_ reason: String = "Call ended.") {
        guard let running = conversation else { return }
        running.cancel(); conversation = nil
        voice.cancelChoice(); voice.stopSpeaking(); voice.talkMode = false
        turn = nil; heard = ""; said = ""; state = reason
    }

    private var meetingSection: some View {
        Section {
            if !status.isEmpty { LabeledContent("Meeting", value: status.replacingOccurrences(of: "_", with: " ")) }
            if active {
                TextField("Message for everyone", text: $message, axis: .vertical)
                Button("Review message") { send = true }.disabled(message.isEmpty || message.count > 1000)
                Button("Leave meeting", role: .destructive) { perform("leave") }
            } else if status == "check_recall_dashboard_before_retrying" {
                Text("The provider hasn’t confirmed the join. Check Recall before trying again. Refresh in two minutes.").font(.callout)
            } else if enabled {
                TextField("Meeting link", text: $link).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().privacySensitive()
                Button("Review invitation") { join = true }.disabled(link.isEmpty)
            } else { Text("To send Wingman to Zoom, Google Meet or Teams, connect Recall.ai on your server.").font(.callout) }
            Button("Refresh status") { busy = true; Task { defer { busy = false }; feedback = ""; await refresh() } }
            if !feedback.isEmpty { Text(feedback).font(.callout) }
        } header: { Text("Meeting assistant") } footer: {
            Footnote("Wingman joins as a visible participant and can send your messages. Recording is off. It won’t hear the meeting or write a transcript.")
        }
        .disabled(busy)
        .alert("Send Wingman to this meeting?", isPresented: $join) {
            Button("Join with Recall.ai") { perform("join") }
            Button("Cancel", role: .cancel) {}
        } message: { Text(link + "\n\nThe link goes to Recall.ai. Charges may apply. Join only with the host’s permission.") }
        .alert("Send to the meeting chat?", isPresented: $send) {
            Button("Send") { perform("message") }
            Button("Cancel", role: .cancel) {}
        } message: { Text(message) }
    }

    private func refresh() async {
        do {
            guard let r = try await SharedConfig.get("/v1/calls/status", timeout: 12) as? [String: Any] else { return }
            guard !Task.isCancelled else { return }
            enabled = r["enabled"] as? Bool == true
            active = r["active"] as? Bool == true
            online = r["voice"] as? Bool == true
            number = r["number"] as? String ?? ""
            status = r["status"] as? String ?? ""
        } catch { if !Task.isCancelled { feedback = error.localizedDescription } }
    }

    private func perform(_ action: String) {
        guard !busy else { return }
        busy = true; feedback = ""
        Task {
            defer { busy = false }
            var payload: [String: Any] = ["action": action]
            if action == "join" { payload["url"] = link.trimmingCharacters(in: .whitespacesAndNewlines); payload["approved"] = true }
            if action == "message" { payload["text"] = message }
            do {
                _ = try await SharedConfig.post("/v1/calls/meeting", payload, timeout: 15)
                if action == "message" { message = ""; feedback = "Message accepted by Recall." }
                if action == "join" { link = "" }
            } catch { feedback = error.localizedDescription }
            await refresh()
        }
    }
}

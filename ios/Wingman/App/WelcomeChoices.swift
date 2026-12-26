import SwiftUI

/// A private first conversation. Review the whole plan before changing the account.
struct WelcomeChoices: View {
    let done: () -> Void
    @ObservedObject private var prefs = Prefs.shared
    @ObservedObject private var voice = Voice.shared
    @State private var microphone: Task<Void, Never>?
    @State private var answers: [Int] = []
    @State private var words = ""
    @State private var hint = ""
    @State private var saving = false
    @State private var ready = false
    private let questions = [
        "Hi, I’m Wingman. How much help would you like once we’ve started?",
        "When you ask me to send or delete something, should I check with you again?",
        "When would you like things quiet?"
    ]
    private let quietOptions = ["22-8", "21-7", "0-9", "off"]
    private var choices: [[String]] { [
        ["Look ahead and suggest things", "Wait for me to ask"],
        ["Do what I clearly asked", "Check every time"],
        ["10 PM to 8 AM", "9 PM to 7 AM", "Midnight to 9 AM", "No quiet hours", "Keep my current hours"]
    ] }
    private var current: Int? {
        guard ready else { return nil }
        switch step {
        case 0: return prefs.proactive ? 0 : 1
        case 1: return prefs.ask == "big" ? 0 : 1
        case 2: return quietOptions.firstIndex(of: prefs.quiet)
        default: return nil
        }
    }
    private let detail = [
        "We’re just setting preferences. I’ll wait for your first task. You can change these anytime.",
        "I can open apps and prepare drafts either way. Payments and access changes still need your OK. Your rules apply throughout.",
        "I’ll hold ordinary notifications during these hours. Reminders still come through."
    ]
    private var step: Int { answers.count }
    var body: some View {
        NavigationStack {
            ScrollViewReader { reader in
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        ZStack {
                            Land().frame(height: 128).clipShape(RoundedRectangle(cornerRadius: 24))
                            BirdView(bird: Bird(.pip, .cobalt), size: 68).padding(10).background(Palette.page, in: Circle())
                        }
                        ForEach(answers.indices, id: \.self) { i in
                            Text(questions[i]).foregroundStyle(.secondary)
                            Text(choices[i][answers[i]]).padding(12)
                                .background(Color.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: 18))
                                .frame(maxWidth: .infinity, alignment: .trailing)
                        }
                        if step < questions.count { question } else { review }
                        if !hint.isEmpty { Text(hint).font(.callout) }
                        if !prefs.problem.isEmpty {
                            Text(prefs.problem).foregroundStyle(Palette.bad)
                            if !ready { Button("Try again") { Task { await load() } } }
                        }
                        if !answers.isEmpty { Button("Go back") { stopAnswer(); answers.removeLast(); words = ""; hint = "" } }
                        Color.clear.frame(height: 1).id("end")
                    }
                    .padding(24).frame(maxWidth: 550).frame(maxWidth: .infinity)
                    .disabled(saving)
                }
                .onChange(of: step) { _, _ in reader.scrollTo("end", anchor: .bottom) }
            }
            .navigationTitle("How we’ll work").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Keep current settings", action: done).disabled(saving) } }
        }
        .tint(Palette.accent)
        .task { await load() }
        .onDisappear { stopAnswer() }
    }
    private func load() async {
        await prefs.load()
        ready = Fixture.on || prefs.loaded && prefs.problem.isEmpty
    }
    @ViewBuilder private var question: some View {
        Text("Question \(step + 1) of 3").font(.subheadline).foregroundStyle(.secondary)
        Text(questions[step]).headline3()
        if step == 0 && UserDefaults.standard.bool(forKey: "tapsOn") {
            Text("You can delete iCTRL Runner now. I use native actions, Shortcuts and my browser. I can’t tap inside other apps.")
        }
        Text(detail[step]).foregroundStyle(.secondary)
        ForEach(0..<(step == 2 ? 4 : 2), id: \.self) { i in
            Button { choose(i) } label: {
                HStack {
                    Text(choices[step][i]).frame(maxWidth: .infinity, alignment: .leading)
                    if i == current { Text("Current").font(.footnote).foregroundStyle(Palette.ink2) }
                }.padding(8)
            }.buttonStyle(.bordered).controlSize(.large)
        }
        if step == 2 && ready && current == nil {
            Button("Keep my hours · " + Prefs.night(prefs.quiet)) { choose(4) }
        }
        HStack {
            Button {
                if voice.choosing { voice.talk(); return }
                microphone?.cancel()
                microphone = Task {
                    await voice.answerChoice { text in
                        words = text
                        reply()
                    }
                    if !Task.isCancelled && !voice.choosing { hint = voice.problem }
                }
            } label: {
                Image(systemName: voice.choosing ? "stop.fill" : "mic.fill").frame(width: 44, height: 44)
            }
            .accessibilityLabel(voice.choosing ? "Finish answer" : "Speak your answer")
            TextField("Type an answer", text: $words, axis: .vertical)
                .textFieldStyle(.roundedBorder).lineLimit(1...3)
            Button("Reply", action: reply).disabled(words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        if voice.choosing { Text(voice.transcript.isEmpty ? "Listening…" : voice.transcript).foregroundStyle(.secondary) }
    }
    private func stopAnswer() {
        microphone?.cancel()
        voice.cancelChoice()
    }
    private func choose(_ i: Int) { stopAnswer(); words = ""; hint = ""; answers.append(i) }
    private func reply() {
        guard step < questions.count else { return }
        let input = words.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber }).joined(separator: " ")
        let phrases = [
            [["yes", "yeah", "yes please", "sure", "please do", "look ahead", "be proactive", "suggest things"], ["no", "only when i ask", "wait for me"]],
            [["no", "no thanks", "just do it", "no just do it", "only big things"], ["yes", "yes please", "always ask", "ask me first", "every time"]],
            [["10 to 8", "10 pm to 8 am", "10 p m to 8 a m", "ten to eight"], ["9 to 7", "9 pm to 7 am", "9 p m to 7 a m", "nine to seven"], ["midnight to nine", "12 to 9"], ["none", "off", "no"], ["keep my hours", "keep my current hours"]]
        ]
        for i in choices[step].indices {
            if phrases[step][i].contains(input) || choices[step][i].lowercased() == input { choose(i); return }
        }
        hint = "I’m unsure which you mean. Tap the closest choice above."
    }
    @ViewBuilder private var review: some View {
        Text("Does that sound right?").headline3()
        if answers[0] == 0 { Text("I’ll look for useful next steps in your connected accounts and ongoing work.") }
        Text("You can change these in Settings under What it may do alone.")
        Button {
            var settings: [String: Any] = ["proactive": answers[0] == 0, "lookNow": false, "ask": answers[1] == 0 ? "big" : "everything"]
            if quietOptions.indices.contains(answers[2]) { settings["quiet"] = quietOptions[answers[2]] }
            saving = true
            Task {
                let saved = await prefs.saveChoices(settings)
                saving = false
                if saved { done() }
            }
        } label: {
            Text(saving ? "Saving…" : "Save and start").frame(maxWidth: .infinity)
        }.buttonStyle(.borderedProminent).controlSize(.large).disabled(!ready || saving)
    }
}

// Backups for the dot: Siri / Shortcuts phrases, the Action button and Spotlight.
import AppIntents
import UIKit

struct AskWingmanIntent: AppIntent {
    static var title: LocalizedStringResource = "Ask Wingman"
    static var description = IntentDescription("Send a command to Wingman and hear the short answer.")
    @Parameter(title: "Command", requestValueDialog: "What should I do?") var command: String
    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let say = try await QuickAsk.send(command)
        return .result(value: say, dialog: "\(say)")
    }
}

/// Siri gives up after a few seconds, so a longer job is confirmed and carried on, not waited for.
enum QuickAsk {
    /// `text` is nil when the server took the job but has no answer yet.
    struct Answer: Sendable { let text: String? }

    static func read(_ r: [String: Any]) -> Answer {
        if let say = r["say"] as? String, !say.isEmpty { return Answer(text: say) }
        let started = r["ack"] as? Bool == true || r["accepted"] as? Bool == true || r["pending"] as? Bool == true
        return Answer(text: started ? nil : "Done.")
    }

    /// The command goes out once. Without an answer we look for it on the server; we never send it again.
    static func send(_ command: String) async throws -> String {
        if await Alone.on { return "Open Wingman and ask me there. On this device alone I only answer while I’m on the screen." }
        if await LocalAnswer.on { return "Nothing sent. Open Wingman to ask your model, or choose a connected model in Models & sign-in." }
        let ref = UUID().uuidString
        await MainActor.run { InApp.revive?() }
        let hold = await BackgroundHold("Ask Wingman")
        let (stream, sink) = AsyncThrowingStream<Answer?, Error>.makeStream()
        Task {
            do {
                let r = try await SharedConfig.post("/v1/shortcut/say?json=1", ["text": command, "source": "shortcut", "originDevice": SharedConfig.deviceName, "ref": ref, "ack": true])
                sink.yield(read(r))
                sink.finish()
            } catch { sink.finish(throwing: error) }
        }
        Task {
            try? await Task.sleep(for: .seconds(4))
            sink.yield(nil)
            sink.finish()
        }
        var accepted = false
        do {
            for try await first in stream {
                if let text = first?.text { await hold.end(); return text }
                accepted = first != nil
                break
            }
        } catch { await hold.end(); throw error }
        // A short answer is worth a moment more. The task list is the proof that the server has it.
        for _ in 0..<4 {
            if let r = await row(ref) {
                accepted = true
                if r.finished, !r.reply.isEmpty { await hold.end(); return r.reply }
            }
            try? await Task.sleep(for: .milliseconds(600))
        }
        guard accepted else {
            await hold.end()
            return "I sent it, but Wingman hasn’t confirmed it yet. Check the app before you ask again."
        }
        Task { await follow(ref); await hold.end() }
        return "On it."
    }

    struct Row: Sendable { let text: String, reply: String, finished: Bool }

    static func row(_ ref: String) async -> Row? {
        guard let rows = try? await SharedConfig.get("/v1/tasks?n=20", timeout: 2) as? [[String: Any]],
              let r = rows.first(where: { $0["client_ref"] as? String == ref }) else { return nil }
        return Row(text: r["text"] as? String ?? "", reply: r["reply"] as? String ?? "", finished: r["ok"] is Int)
    }

    /// For as long as iOS allows, wait for the answer and show it as a notification. It is in Wingman either way.
    private static func follow(_ ref: String) async {
        for _ in 0..<8 {
            try? await Task.sleep(for: .seconds(3))
            if let r = await row(ref), r.finished {
                if !r.reply.isEmpty { await Notify.shared.finished(r.text, r.reply) }
                return
            }
        }
    }
}

/// Starts writing along in the room. For the Action button, Shortcuts and Siri: iOS wants Wingman in front for the microphone.
struct TakeNotesIntent: AppIntent {
    static var title: LocalizedStringResource = "Take Notes"
    static var description = IntentDescription("Wingman listens to a meeting or a class and writes along.")
    static var openAppWhenRun: Bool = true
    @MainActor func perform() async throws -> some IntentResult {
        for _ in 0..<40 where !(Wiring.booted && UIApplication.shared.applicationState == .active) { try? await Task.sleep(for: .milliseconds(200)) }
        do { try await Notes.shared.start() } catch { Brain.shared.notice = error.localizedDescription }
        return .result()
    }
}

/// The camera, one press away. For the Action button, Shortcuts and Siri.
struct LookIntent: AppIntent {
    static var title: LocalizedStringResource = "Look at This"
    static var description = IntentDescription("Opens Wingman’s camera, so you can ask about what is in front of you.")
    static var openAppWhenRun: Bool = true
    @MainActor func perform() async throws -> some IntentResult {
        for _ in 0..<40 where !(Wiring.booted && UIApplication.shared.applicationState == .active) { try? await Task.sleep(for: .milliseconds(200)) }
        Stage.shared.show(.eyes)
        return .result()
    }
}

struct WingmanStatusIntent: AppIntent {
    static var title: LocalizedStringResource = "Wingman Status"
    func perform() async throws -> some IntentResult & ProvidesDialog {
        if await Alone.on { return .result(dialog: "Ready. Open Wingman and ask.") }
        let r = try await SharedConfig.post("/v1/shortcut/say?json=1", ["text": "status", "ref": UUID().uuidString, "source": "shortcut", "originDevice": SharedConfig.deviceName], timeout: 8)
        return .result(dialog: "\((r["say"] as? String) ?? "Idle.")")
    }
}

struct WingmanShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: AskWingmanIntent(), phrases: ["Ask \(.applicationName)", "Tell \(.applicationName)", "\(.applicationName)"], shortTitle: "Ask Wingman", systemImageName: "circle.fill")
        AppShortcut(intent: StopWingmanIntent(), phrases: ["Stop \(.applicationName)", "\(.applicationName) stop"], shortTitle: "Stop Wingman", systemImageName: "stop.circle")
        AppShortcut(intent: WingmanStatusIntent(), phrases: ["\(.applicationName) status"], shortTitle: "Status", systemImageName: "list.bullet")
        AppShortcut(intent: TakeNotesIntent(), phrases: ["Take notes with \(.applicationName)", "\(.applicationName), take notes"], shortTitle: "Take Notes", systemImageName: "waveform")
        AppShortcut(intent: LookIntent(), phrases: ["Look at this with \(.applicationName)", "\(.applicationName), look at this"], shortTitle: "Look at This", systemImageName: "camera")
        AppShortcut(intent: TalkToWingmanIntent(), phrases: ["Talk to \(.applicationName)"], shortTitle: "Talk", systemImageName: "mic")
    }
}

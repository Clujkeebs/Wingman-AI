// Backups for the dot: Siri / Shortcuts phrases, the Action button and Spotlight.
import AppIntents

struct AskWingmanIntent: AppIntent {
    static var title: LocalizedStringResource = "Ask Wingman"
    static var description = IntentDescription("Send a command to Wingman and hear the short answer.")
    @Parameter(title: "Command", requestValueDialog: "What should I do?") var command: String
    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let r = try await SharedConfig.post("/v1/say?json=1", ["text": command, "source": "shortcut", "originDevice": SharedConfig.deviceName])
        let say = (r["say"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Done."
        return .result(value: say, dialog: "\(say)")
    }
}

struct WingmanStatusIntent: AppIntent {
    static var title: LocalizedStringResource = "Wingman Status"
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let r = try await SharedConfig.post("/v1/say?json=1", ["text": "status", "source": "shortcut", "originDevice": SharedConfig.deviceName])
        return .result(dialog: "\((r["say"] as? String) ?? "Idle.")")
    }
}

struct WingmanShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: AskWingmanIntent(), phrases: ["Ask \(.applicationName)", "Tell \(.applicationName)", "\(.applicationName)"], shortTitle: "Ask Wingman", systemImageName: "circle.fill")
        AppShortcut(intent: StopWingmanIntent(), phrases: ["Stop \(.applicationName)", "\(.applicationName) stop"], shortTitle: "Stop Wingman", systemImageName: "stop.circle")
        AppShortcut(intent: WingmanStatusIntent(), phrases: ["\(.applicationName) status"], shortTitle: "Status", systemImageName: "list.bullet")
        AppShortcut(intent: TalkToWingmanIntent(), phrases: ["Talk to \(.applicationName)"], shortTitle: "Talk", systemImageName: "mic")
    }
}

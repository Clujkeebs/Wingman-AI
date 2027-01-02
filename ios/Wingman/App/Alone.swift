// Wingman on this device alone, without a server: what works then, the page that begins it, what is said about the rest, and the list of
// what you said, which has no other place than here. A server you connect later takes over, and everything stays.
import SwiftUI
import WidgetKit

@MainActor
final class Alone: ObservableObject {
    static let shared = Alone()
    @Published private(set) var on = SharedConfig.alone || Fixture.alone
    static var on: Bool { shared.on }

    /// You chose it on the first page.
    func begin() {
        SharedConfig.alone = true
        // Both send what you say to a server.
        SharedConfig.useChatGPT = false; SharedConfig.flowMode = false
        on = true
        WidgetCenter.shared.reloadAllTimelines()
    }
    /// A server is connected now. It hears nothing of what was said here, and nothing here is forgotten.
    func end() {
        SharedConfig.alone = false
        guard on else { return }
        SharedConfig.defaults.set(Fresh.joined, forKey: Fresh.key)
        let stage = Stage.shared
        stage.page = nil; stage.corner = .day; stage.at = .wingman
        on = false
        Brain.shared.bringBack()
        WidgetCenter.shared.reloadAllTimelines()
    }

    // MARK: What works

    nonisolated static func has(_ place: Place) -> Bool { place == .wingman || place == .settings }
    nonisolated static func has(_ corner: Corner) -> Bool { corner == .day || corner == .today }
    /// The pages of Settings, with those behind them.
    nonisolated static func has(page: String) -> Bool { ["ais", "voice", "calls", "notifications", "voices", "use", "appearance", "updates", "server"].contains(page) }
}

/// When a server is cleared, this device forgets the same things, once. The server's own number says whether that has happened.
enum Fresh {
    static let key = "freshStart"
    /// Noted when a server is connected after a time alone: whatever number it has, what was said here stays.
    static let joined = "joined"
    /// What to note, and whether to forget. Nil: nothing changes.
    static func look(_ id: String, noted: String?) -> (note: String, forget: Bool)? {
        if noted == joined { return (id, false) }
        return id.isEmpty || noted == id ? nil : (id, true)
    }
}

// MARK: - The first page of it

struct AloneSetup: View {
    let start: () -> Void, back: () -> Void
    @ObservedObject private var models = LocalModels.shared
    private var fits: Bool { models.fits(models.suggested) }
    /// Timers need a newer system than Wingman does.
    private var can: String { "Reminders, your calendar, \(Alarms.here ? "timers, " : "")sums and opening apps" }

    var body: some View {
        FirstPage(title: "On this \(UIDevice.word) alone", text: "\(can): right here, for free. Your chats stay on this \(UIDevice.word). If you choose a web search, the search terms go to the site you select. Connect a server in Settings for agents and larger jobs.") {
            if fits { mini } else { quiet("This \(UIDevice.word) has too little memory for Winglet, the small model for questions. The rest works.") }
            Button { Haptics.tick(); start() } label: { FirstKey(text: "Start") }.buttonStyle(Pressed())
            VStack(alignment: .leading, spacing: 4) {
                quiet("Of what you say, only songs and places are looked up, by Apple.")
                Button(action: back) { Text("Back").font(.body.weight(.medium)).foregroundStyle(Palette.ink2).frame(minHeight: 44).contentShape(Rectangle()) }.buttonStyle(.plain)
            }
        }
    }
    private var mini: some View {
        MiniOffer(title: models.suggested.short, text: "An optional download for everyday requests. Works offline. Choose your model later in Settings → Models & sign-in.")
    }
    private func quiet(_ text: String) -> some View { Text(text).font(.subheadline).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
}

// MARK: - What only a server does

/// Hardly anybody gets here: the ways to these places are not shown. Siri, a widget or an old link can still lead to one.
struct NeedsServer: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Mark(size: 56, behind: Palette.room)
                VStack(alignment: .leading, spacing: 10) {
                    Text("This needs a server").headline2().accessibilityAddTraits(.isHeader)
                    Text("Agents, files, mail, notes and the camera work with a Wingman server. When you connect one, everything you have here stays.").font(.body).foregroundStyle(Palette.ink2)
                }
                .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 10) {
                    Button { leave(); Stage.shared.settings("server") } label: { QuietLabel(text: "Connect a server", filled: true) }
                    Button { leave(); Stage.shared.go(.wingman) } label: { QuietLabel(text: "Back") }
                }
                .buttonStyle(Pressed())
            }
            .padding(32).frame(maxWidth: 560, alignment: .leading).frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize).frame(maxWidth: .infinity, maxHeight: .infinity).background { Palette.room.ignoresSafeArea() }
    }
    private func leave() { Stage.shared.corner = .day }
}

// MARK: - What was said here

/// There is no server to bring it back after a restart, so it lies on this device: the last ones, in a file iOS locks together with the
/// device and leaves out of the backup.
enum SaidHere {
    struct Line: Codable, Equatable {
        let id: String, text: String, reply: String, here: String
        let failed: Bool, at: Date, ended: Date?
        // Optional for older history. Never save URLs, queries, excerpts or authority.
        var search: String? = nil
        var computer: Bool? = nil
        var codeDraft: Bool? = nil
    }
    static let most = 40
    static let file = URL.applicationSupportDirectory.appendingPathComponent("said.json")

    static func read(_ file: URL = file) -> [Line] {
        guard !Fixture.on, let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode([Line].self, from: data)) ?? []
    }
    /// The newest first.
    static func keep(_ list: [Line], _ file: URL = file) {
        guard !Fixture.on, let data = try? JSONEncoder().encode(Array(list.prefix(most))) else { return }
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: file, options: [.atomic, .completeFileProtection])
        var file = file, values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? file.setResourceValues(values)
    }
    static func forget(_ file: URL = file) { try? FileManager.default.removeItem(at: file) }
}

extension Brain.Request {
    init(_ l: SaidHere.Line) {
        let requiresWeb = l.search == "lookup"
        self.init(id: l.id, text: l.text, codex: false, progress: requiresWeb ? "Choose a source" : l.failed ? "Needs attention" : "Done",
                  here: l.here, onComputer: l.computer == true, needsWeb: requiresWeb,
                  canCheckSources: requiresWeb || l.search == "optional", draftOnly: l.codeDraft == true, codeOnly: l.codeDraft == true, kept: true,
                  reply: l.reply, finished: true, failed: l.failed, started: l.at, ended: l.ended)
    }
    /// Nil for what a server answered, and for what is still running.
    var line: SaidHere.Line? {
        guard finished, !here.isEmpty else { return nil }
        return SaidHere.Line(id: id, text: text, reply: reply, here: here, failed: failed, at: started, ended: ended,
                             search: needsWeb ? "lookup" : canCheckSources ? "optional" : nil,
                             computer: onComputer ? true : nil, codeDraft: codeOnly ? true : nil)
    }
}

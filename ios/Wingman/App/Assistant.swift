import SwiftUI

@MainActor
final class AssistantState: ObservableObject {
    static let shared = AssistantState()
    @Published private(set) var data: [String: Any] = [:]
    @Published var error = ""
    @Published var saving = false
    private var revision = 0
    private weak var accountScope: DraftBook?
    private(set) var guardedCodex = false
    var selected: Bool { accountScope === DraftBook.shared && data["use"] as? Bool == true }
    var active: Bool { accountScope === DraftBook.shared && data["active"] as? Bool == true }
    var connected: Bool { accountScope === DraftBook.shared && data["connected"] as? Bool == true }
    var paused: Bool { data["paused"] as? Bool == true }

    func refresh() async {
        revision += 1
        let current = revision, book = DraftBook.shared
        do {
            let result = try await SharedConfig.readFromChat("/v1/assistant")
            guard current == revision, !Task.isCancelled, book === DraftBook.shared else { return }
            accountScope = book
            guardedCodex = result["codexGuard"] as? Bool == true
            data = result
            error = ""
        } catch {
            if book === DraftBook.shared && current == revision && !Task.isCancelled { self.error = error.localizedDescription }
        }
    }

    func value(_ key: String) -> Binding<Bool> {
        Binding(get: { self.data[key] as? Bool ?? false }, set: { enabled in
            Task { await self.set(key, enabled: enabled) }
        })
    }

    func set(_ key: String, enabled: Bool) async {
        guard !saving else { return }
        saving = true
        defer { saving = false }
        do {
            let book = DraftBook.shared
            let result = try await SharedConfig.postFromChat("/v1/assistant", [key: enabled], timeout: 20)
            guard book === DraftBook.shared else { return }
            if book !== accountScope { guardedCodex = false }
            accountScope = book
            revision += 1
            data = result
            error = ""
        } catch { self.error = error.localizedDescription }
    }
}

/// One choice: which brain does the work.
struct BrainPage: View {
    @ObservedObject private var assistant = AssistantState.shared
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var photos = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Listing {
            ChatGPTSection()
            if assistant.active {
                Section {
                    Toggle("Allow screen images", isOn: assistant.value("vision"))
                    Toggle("Use paired devices in the background", isOn: assistant.value("unattended"))
                } footer: { Footnote("Both are off unless you turn them on. Without images, ChatGPT works from the text on the screen.") }
            }
            if assistant.connected {
                Section { Toggle("Ask ChatGPT about photos", isOn: $photos) } footer: { Footnote("Adds a photo button to the ask field. Answers only: Wingman does no work while this is on.") }
            }
        }
        .disabled(assistant.saving).titled("Default assistant")
        .task(id: phase) { if phase == .active { await assistant.refresh() } }
    }
}

struct DraftsView: View {
    @State private var rows: [[String: Any]] = []
    @State private var search = ""
    @State private var note = "Loading"
    var body: some View {
        Listing {
            if rows.isEmpty { Text(note).foregroundStyle(Palette.ink2) }
            ForEach(rows.indices, id: \.self) { index in
                let row = rows[index]
                let title = row["title"] as? String ?? "Untitled"
                if let id = row["id"] as? Int, search.isEmpty || title.localizedCaseInsensitiveContains(search) {
                    NavigationLink { DraftView(id: id, title: title) } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(title).font(.body.weight(.medium))
                            HStack {
                                if let ts = row["ts"] as? Double { Text(Date(timeIntervalSince1970: ts / 1000), style: .relative) }
                            }.font(.caption).foregroundStyle(Palette.ink2)
                        }
                    }
                }
            }
        }.titled("Drafts").searchable(text: $search)
            .task { await load() }.refreshable { await load() }
    }

    private func load() async {
        do {
            guard let result = try await SharedConfig.get("/v1/drafts") as? [[String: Any]] else { throw SharedConfig.APIError.invalid }
            rows = result
            note = "Ask Wingman to save a draft. Every version appears here."
        } catch { note = error.localizedDescription }
    }
}

private struct DraftView: View {
    let id: Int
    let title: String
    @State private var content = ""
    @State private var note = "Loading"
    var body: some View {
        ScrollView {
            Group { if content.isEmpty { Text(note).foregroundStyle(Palette.ink2) } else { Formatted(source: content) } }
                .padding(.vertical, 24).padding(.horizontal, 16).frame(maxWidth: Page.column, alignment: .leading).frame(maxWidth: .infinity)
        }.background(Palette.page).titled(title)
            .toolbar {
                if !content.isEmpty {
                    Button("Copy") { UIPasteboard.general.string = content }
                    ShareLink(item: content)
                }
            }
            .task {
                do {
                    guard let row = try await SharedConfig.get("/v1/drafts/\(id)") as? [String: Any],
                          let body = row["body"] as? String else { throw SharedConfig.APIError.invalid }
                    content = body
                } catch { note = error.localizedDescription }
            }
    }
}

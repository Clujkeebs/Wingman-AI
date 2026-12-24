import SwiftUI

@MainActor
final class AssistantState: ObservableObject {
    static let shared = AssistantState()
    @Published private(set) var data: [String: Any] = [:]
    @Published var error = ""
    @Published var saving = false
    private var revision = 0
    var active: Bool { data["active"] as? Bool == true }
    var connected: Bool { data["connected"] as? Bool == true }
    var paused: Bool { data["paused"] as? Bool == true }
    var tact: [String: Any] { data["tact"] as? [String: Any] ?? [:] }
    var title: String {
        if active { return "ChatGPT · Codex" }
        if data.isEmpty { return "Assistant settings" }
        if !connected { return "Connect ChatGPT" }
        return "ChatGPT off for commands"
    }

    func refresh() async {
        revision += 1
        let current = revision
        do {
            guard let result = try await SharedConfig.get("/v1/assistant") as? [String: Any] else { throw SharedConfig.APIError.invalid }
            guard current == revision, !Task.isCancelled else { return }
            data = result
            error = ""
        } catch {
            if current == revision && !Task.isCancelled { self.error = error.localizedDescription }
        }
    }

    func value(_ key: String) -> Binding<Bool> {
        Binding(get: { self.data[key] as? Bool ?? false }, set: { enabled in
            Task {
                self.saving = true
                defer { self.saving = false }
                do {
                    let result = try await SharedConfig.post("/v1/assistant", [key: enabled])
                    self.revision += 1
                    self.data = result
                    self.error = ""
                } catch { self.error = error.localizedDescription }
            }
        })
    }
}

/// One choice: which brain does the work.
struct BrainPage: View {
    @ObservedObject private var assistant = AssistantState.shared
    @AppStorage("useChatGPT", store: SharedConfig.defaults) private var photos = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Form {
            Section {
                if assistant.connected {
                    Picker("Brain", selection: assistant.value("use")) {
                        Text("Claude Code").tag(false)
                        Text("ChatGPT").tag(true)
                    }.pickerStyle(.inline).labelsHidden()
                } else { LabeledContent("Claude Code", value: "In use") }
                if !assistant.error.isEmpty { Text(assistant.error).foregroundStyle(.orange) }
            } header: { Text("Does the work") } footer: { Text("Uses your own plan. Sensitive actions need your OK either way.") }
            if assistant.active {
                Section {
                    Toggle("Allow screen images", isOn: assistant.value("vision"))
                    Toggle("Use paired devices in the background", isOn: assistant.value("unattended"))
                } footer: { Text("Both are off unless you turn them on. Without images, ChatGPT works from the text on the screen.") }
            }
            ChatGPTSection()
            if assistant.connected {
                Section { Toggle("Ask ChatGPT about photos", isOn: $photos) } footer: { Text("Adds a photo button to the ask field. Answers only: Wingman does no work while this is on.") }
            }
        }
        .disabled(assistant.saving).navigationTitle("Brain").navigationBarTitleDisplayMode(.inline)
        .task(id: phase) { if phase == .active { await assistant.refresh() } }
    }
}

struct DraftsView: View {
    @State private var rows: [[String: Any]] = []
    @State private var search = ""
    @State private var note = "Loading…"
    var body: some View {
        List {
            if rows.isEmpty { Text(note).foregroundStyle(.secondary) }
            ForEach(rows.indices, id: \.self) { index in
                let row = rows[index]
                let title = row["title"] as? String ?? "Untitled"
                if let id = row["id"] as? Int, search.isEmpty || title.localizedCaseInsensitiveContains(search) {
                    NavigationLink { DraftView(id: id, title: title) } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(title).font(.headline)
                            HStack {
                                Text("#\(id)")
                                if let ts = row["ts"] as? Double { Text(Date(timeIntervalSince1970: ts / 1000), style: .relative) }
                            }.font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }.navigationTitle("Drafts").searchable(text: $search)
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
    @State private var note = "Loading…"
    var body: some View {
        ScrollView {
            Text(content.isEmpty ? note : content).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding()
        }.navigationTitle(title).navigationBarTitleDisplayMode(.inline)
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

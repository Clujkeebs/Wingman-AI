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

struct AssistantSection: View {
    @ObservedObject private var assistant = AssistantState.shared
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Section {
            if !assistant.data.isEmpty {
                Toggle("Use ChatGPT for commands and Autopilot", isOn: assistant.value("use"))
                Toggle("Allow screen images", isOn: assistant.value("vision"))
                Toggle("Allow Autopilot to use paired devices", isOn: assistant.value("unattended"))
            }
            if !assistant.error.isEmpty { Text(assistant.error).foregroundStyle(.orange) }
            NavigationLink { ContextView() } label: {
                Label("Context and Tact", systemImage: "brain.head.profile")
            }
        } header: {
            Text("Assistant")
        } footer: {
            Text("ChatGPT receives relevant memories, Tact lessons and numbered screen text for device tasks. Images are optional. Background device access applies to GPT runs. Sensitive actions need your approval.")
        }
        .disabled(assistant.saving)
        .task(id: phase) { if phase == .active { await assistant.refresh() } }
    }
}

struct ContextView: View {
    @ObservedObject private var assistant = AssistantState.shared
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var facts: [[String: Any]] = []
    @State private var lessons: [[String: Any]] = []
    @State private var recent = 0
    @State private var entry = ""
    @State private var lesson = true
    @State private var busy = false
    @State private var message = ""
    @State private var resetting = false
    @State private var signingOut = false

    private var remote: Bool { assistant.tact["remote"] as? Bool == true }
    private var trimmed: String { entry.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Form {
            if !message.isEmpty { Text(message).font(.callout) }
            Section {
                LabeledContent("Recent commands", value: "\(recent) of 5")
                Button("Start fresh") { resetting = true }
                    .confirmationDialog("Start fresh across your devices?", isPresented: $resetting) {
                        Button("Reset conversation") { post("/v1/context/reset", [:], "Conversation reset.") }
                    }
            } header: { Text("Conversation") }
            footer: { Text("Wingman uses up to five exchanges from the past eight hours. Start fresh keeps History, saved facts, drafts and Tact lessons.") }

            Section {
                LabeledContent("Completed runs", value: "\(assistant.tact["done"] as? Int ?? 0)")
                if remote {
                    Label("Tact account linked", systemImage: "checkmark.circle")
                    if assistant.tact["managed"] as? Bool != true {
                        Button("Disconnect Tact", role: .destructive) { signingOut = true }
                            .confirmationDialog("Disconnect Tact from Wingman?", isPresented: $signingOut) {
                                Button("Disconnect", role: .destructive) { post("/v1/oauth/tact/signout", [:], "Disconnected.") }
                            }
                    }
                } else {
                    Button("Connect Tact MCP") { post("/v1/oauth/tact/start", [:], "Return here after signing in.") }
                }
            } header: { Text("Tact") }
            footer: { Text("Wingman learns on your server. Linking Tact also shares redacted requests, run summaries and corrections with Tact. Removing a local lesson leaves any remote copy intact.") }

            Section("Teach Wingman") {
                Picker("Save as", selection: $lesson) {
                    Text("Tact lesson").tag(true)
                    Text("Personal fact").tag(false)
                }.pickerStyle(.segmented)
                TextField(lesson ? "When drafting, lead with the decision" : "My timezone is Pacific", text: $entry, axis: .vertical).lineLimit(2...5)
                Button(lesson ? "Save lesson" : "Remember fact") {
                    post(lesson ? "/v1/tact/lesson" : "/v1/memory", ["text": trimmed], "Saved.", clear: true)
                }.disabled(trimmed.isEmpty || trimmed.utf16.count > 290)
                if trimmed.utf16.count > 290 { Text("Keep this under 291 characters.").foregroundStyle(.orange) }
            }
            records(lessons, "Tact lessons", "lesson")
            records(facts, "Saved facts", "fact")
        }
        .disabled(busy).navigationTitle("Context and Tact")
        .refreshable { await load() }
        .task(id: phase) { if phase == .active { await load() } }
    }

    @ViewBuilder private func records(_ rows: [[String: Any]], _ title: String, _ kind: String) -> some View {
        if !rows.isEmpty {
            Section(title) {
                ForEach(rows.indices, id: \.self) { index in
                    let row = rows[index]
                    Text(row["body"] as? String ?? "").textSelection(.enabled)
                        .swipeActions(allowsFullSwipe: false) {
                            Button("Forget", role: .destructive) {
                                if let id = row["id"] as? Int {
                                    post("/v1/context/forget", ["kind": kind, "id": id], "Removed from Wingman.")
                                }
                            }
                        }
                }
            }
        }
    }

    private func load() async {
        await assistant.refresh()
        do {
            guard let result = try await SharedConfig.get("/v1/context") as? [String: Any] else { throw SharedConfig.APIError.invalid }
            facts = result["facts"] as? [[String: Any]] ?? []
            lessons = result["lessons"] as? [[String: Any]] ?? []
            recent = result["recent"] as? Int ?? 0
        } catch { if !Task.isCancelled { message = error.localizedDescription } }
    }

    private func post(_ path: String, _ args: [String: Any], _ success: String, clear: Bool = false) {
        busy = true
        Task {
            defer { busy = false }
            do {
                let response = try await SharedConfig.post(path, args)
                if clear { entry = "" }
                message = success
                if let value = response["url"] as? String, let url = URL(string: value), url.scheme == "https" { openURL(url) }
                await load()
            } catch { message = error.localizedDescription }
        }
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
                                Text("#\(id) · \(row["scope"] as? String ?? "")")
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

struct StarterActions: View {
    let fill: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Start a task").font(.headline)
            starter("Use this device", "rectangle.and.hand.point.up.left", "Read my screen and tell me what I can do next.")
            starter("Work in the background", "timer", "Autopilot: prepare a draft of ")
            starter("Remember a preference", "brain.head.profile", "Remember that I prefer ")
        }
        .padding(18).background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 20))
    }

    private func starter(_ title: String, _ icon: String, _ prompt: String) -> some View {
        Button { fill(prompt) } label: {
            HStack {
                Image(systemName: icon).frame(width: 26)
                Text(title).foregroundStyle(.primary)
                Spacer()
                Image(systemName: "arrow.up.left").font(.caption).foregroundStyle(.secondary)
            }.padding(.vertical, 6).contentShape(Rectangle())
        }
    }
}

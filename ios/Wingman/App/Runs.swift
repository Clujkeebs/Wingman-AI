import SwiftUI

private struct RunItem: Identifiable {
    let id: Int
    let title: String
    let status: String
    let detail: String
    var active: Bool { status == "running" || status == "queued" }
    init?(_ data: [String: Any]) {
        guard let id = data["id"] as? Int, let status = data["status"] as? String else { return nil }
        self.id = id
        self.status = status
        title = data["title"] as? String ?? "Run #\(id)"
        detail = data["result"] as? String ?? data["last_step"] as? String ?? ""
    }
}

struct RunsView: View {
    @Environment(\.scenePhase) private var phase
    @State private var items: [RunItem] = []
    @State private var errorText = ""
    @State private var loaded = false
    @State private var stopping: Set<Int> = []

    var body: some View {
        NavigationStack {
            List {
                if !errorText.isEmpty { Text(errorText).foregroundStyle(.orange) }
                if !loaded { ProgressView() }
                else if items.isEmpty && errorText.isEmpty {
                    ContentUnavailableView("No background work yet", systemImage: "checklist", description: Text("Ask Wingman to put a task on Autopilot."))
                }
                ForEach([true, false], id: \.self) { active in
                    let runs = items.filter { $0.active == active }
                    if !runs.isEmpty {
                        Section(active ? "In progress" : "Recent") {
                            ForEach(runs) { item in
                                NavigationLink {
                                    RunDetail(id: item.id, title: item.title)
                                } label: {
                                    VStack(alignment: .leading, spacing: 6) {
                                        Text(item.status.capitalized).font(.caption.bold()).foregroundStyle(active ? Color.orange : Color.secondary)
                                        Text(item.title).font(.headline)
                                        if !item.detail.isEmpty { Text(item.detail).lineLimit(2).foregroundStyle(.secondary) }
                                        if active {
                                            Button(stopping.contains(item.id) ? "Stopping…" : "Stop run", role: .destructive) {
                                                Task { await stop(item.id) }
                                            }.buttonStyle(.bordered).disabled(stopping.contains(item.id))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle("Runs").refreshable { await load() }
            .task(id: phase) {
                while phase == .active && !Task.isCancelled {
                    await load()
                    do { try await Task.sleep(for: .seconds(items.contains(where: { $0.active }) ? 4 : 20)) } catch { return }
                }
            }
        }
    }

    private func load() async {
        defer { loaded = true }
        do {
            guard let rows = try await SharedConfig.get("/v1/queue?n=40&active=1") as? [[String: Any]] else { throw SharedConfig.APIError.invalid }
            items = rows.compactMap(RunItem.init)
            errorText = ""
        } catch { if !Task.isCancelled { errorText = error.localizedDescription } }
    }

    private func stop(_ id: Int) async {
        stopping.insert(id)
        defer { stopping.remove(id) }
        do {
            let result = try await SharedConfig.post("/v1/queue/\(id)/cancel")
            await load()
            if result["ok"] as? Bool != true { errorText = "This run already ended or could not be stopped." }
        } catch { errorText = error.localizedDescription }
    }
}

private struct RunDetail: View {
    let id: Int
    let title: String
    @State private var steps: [String] = []
    @State private var result = ""
    @State private var status = "Loading…"

    var body: some View {
        List {
            Section(status) {
                Text(title).font(.headline)
                if !result.isEmpty { Text(result).textSelection(.enabled); ShareLink(item: result) }
            }
            Section("Steps") { ForEach(steps.indices, id: \.self) { i in Text(steps[i]) } }
        }.navigationTitle("Run #\(id)").navigationBarTitleDisplayMode(.inline)
            .refreshable { await load() }.task {
                repeat {
                    await load()
                    do { try await Task.sleep(for: .seconds(4)) } catch { return }
                } while status == "running" || status == "queued"
            }
    }
    private func load() async {
        do {
            guard let row = try await SharedConfig.get("/v1/queue/\(id)") as? [String: Any] else { throw SharedConfig.APIError.invalid }
            status = row["status"] as? String ?? "Unknown"
            result = row["result"] as? String ?? ""
            steps = (row["log"] as? [[String: Any]] ?? []).compactMap { $0["text"] as? String }
        } catch { if !Task.isCancelled { status = error.localizedDescription } }
    }
}

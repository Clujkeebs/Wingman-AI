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
    var close: (() -> Void)? = nil
    @Environment(\.scenePhase) private var phase
    @ObservedObject private var assistant = AssistantState.shared
    @State private var changing = false
    @State private var adding = false
    @State private var routines: [RoutineItem] = []
    @State private var items: [RunItem] = []
    @State private var errorText = ""
    @State private var loaded = false
    @State private var stopping: Set<Int> = []

    var body: some View {
        Group {
            List {
                Section {
                    if !assistant.data.isEmpty {
                        HStack {
                            Label(assistant.paused ? "Agents are paused" : "Agents are on", systemImage: assistant.paused ? "pause.circle" : "play.circle.fill")
                            Spacer()
                            Button(assistant.paused ? "Resume" : "Pause") {
                                let command = assistant.paused ? "resume autopilot" : "pause autopilot"
                                changing = true
                                Task {
                                    defer { changing = false }
                                    do {
                                        _ = try await SharedConfig.post("/v1/say?json=1", ["text": command])
                                        await load()
                                    } catch { errorText = error.localizedDescription }
                                }
                            }.buttonStyle(.bordered).disabled(changing)
                        }
                    }
                    NavigationLink { DraftsView() } label: { Label("Drafts", systemImage: "doc.on.doc") }
                    NavigationLink { HistoryView() } label: { Label("History", systemImage: "clock") }
                } footer: {
                    Text("Pause holds new background jobs. Stop an active one below.")
                }
                if !routines.isEmpty {
                    Section("Scheduled") {
                        ForEach(routines) { routine in
                            VStack(alignment: .leading, spacing: 6) {
                                Text(routine.goal).font(.headline).lineLimit(4)
                                Text("\(routine.schedule) · \(routine.timezone) · \(routine.device)")
                                    .font(.caption).foregroundStyle(.secondary)
                                Text("Next \(routine.next.formatted(date: .abbreviated, time: .shortened))").font(.callout)
                            }
                            .swipeActions(allowsFullSwipe: false) {
                                Button("End schedule", role: .destructive) {
                                    Task {
                                        do {
                                            _ = try await SharedConfig.post("/v1/routines/\(routine.id)/stop")
                                            await load()
                                        } catch { errorText = error.localizedDescription }
                                    }
                                }
                            }
                        }
                    }
                }
                if !errorText.isEmpty { Text(errorText).foregroundStyle(.orange) }
                if !loaded { ProgressView() }
                else if items.isEmpty && routines.isEmpty && errorText.isEmpty {
                    ContentUnavailableView("Nothing in the background", systemImage: "square.stack.3d.up", description: Text("Ask Wingman for something big and it runs here. Tap + to schedule a routine."))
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
            .navigationTitle("Activity").navigationBarTitleDisplayMode(.inline).refreshable { await load() }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Button { adding = true } label: { Label("Schedule", systemImage: "plus") } }
                if let close { ToolbarItem(placement: .confirmationAction) { Button("Done", action: close) } }
            }
            .sheet(isPresented: $adding, onDismiss: { Task { await load() } }) { NewRunView() }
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
        await assistant.refresh()
        do {
            guard let rows = try await SharedConfig.get("/v1/queue?n=40&active=1") as? [[String: Any]] else { throw SharedConfig.APIError.invalid }
            items = rows.compactMap(RunItem.init)
            let scheduled = try await SharedConfig.get("/v1/routines") as? [[String: Any]] ?? []
            routines = scheduled.compactMap(RoutineItem.init)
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

private struct RoutineItem: Identifiable {
    let id: Int
    let goal: String
    let next: Date
    let schedule: String
    let device: String
    let timezone: String

    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? Int, let goal = row["goal"] as? String,
              let next = row["next"] as? Double, let schedule = row["schedule"] as? String else { return nil }
        self.id = id
        self.goal = goal
        self.next = Date(timeIntervalSince1970: next / 1000)
        self.schedule = schedule.capitalized
        self.device = row["device"] as? String == "iphone" ? "iPhone" : "iPad"
        self.timezone = row["timezone"] as? String ?? ""
    }
}

private struct NewRunView: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject private var assistant = AssistantState.shared
    @State private var task = ""
    @State private var cadence = "once"
    @State private var device = SharedConfig.deviceName
    @State private var when = Date.now
    @State private var sending = false
    @State private var note = ""
    @State private var devices: [String] = []

    private var clean: String { task.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var recurring: Bool { cadence != "once" }

    var body: some View {
        NavigationStack {
            Form {
                Section("What should Wingman do?") {
                    TextField("Prepare a short draft using my project notes…", text: $task, axis: .vertical)
                        .lineLimit(4...12)
                    if clean.utf16.count > 4000 { Text("Keep this task under 4,001 characters.").foregroundStyle(.orange) }
                }
                Section {
                    Picker("Run", selection: $cadence) {
                        Text("Once").tag("once")
                        Text("Every day").tag("daily")
                        Text("Weekdays").tag("weekdays")
                        Text("Every Monday").tag("weekly mon")
                    }
                    if recurring {
                        DatePicker("At", selection: $when, displayedComponents: .hourAndMinute)
                        Text(TimeZone.current.identifier).foregroundStyle(.secondary)
                    }
                    if devices.count > 1 {
                        Picker("On", selection: $device) { ForEach(devices, id: \.self) { Text($0 == "iphone" ? "iPhone" : $0 == "ipad" ? "iPad" : $0).tag($0) } }
                    }
                } footer: { Text("Research and writing run even when your devices are off. Work inside other apps waits until the device is connected.") }
                if assistant.paused { Text("Agents are paused, so this waits until you tap Resume in Activity.").foregroundStyle(.orange) }
                if !note.isEmpty { Text(note).foregroundStyle(.orange) }
            }
            .disabled(sending)
            .navigationTitle("New run").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(sending) }
                ToolbarItem(placement: .confirmationAction) {
                    Button(recurring ? "Schedule" : "Queue") { submit() }
                        .disabled(sending || clean.isEmpty || clean.utf16.count > 4000)
                }
            }
            .interactiveDismissDisabled(sending)
            .task {
                devices = (await Brain.shared.get("/v1/devices") as? [[String: Any]] ?? []).compactMap { $0["name"] as? String }
                if !devices.isEmpty, !devices.contains(device) { device = devices[0] }
            }
        }
    }

    private func submit() {
        var data: [String: Any] = ["goal": clean, "device": device]
        if recurring {
            let clock = Calendar.current.dateComponents([.hour, .minute], from: when)
            data["schedule"] = cadence + String(format: " %02d:%02d", clock.hour ?? 0, clock.minute ?? 0)
            data["timezone"] = TimeZone.current.identifier
        }
        sending = true
        Task {
            defer { sending = false }
            do {
                let response = try await SharedConfig.post(recurring ? "/v1/routines" : "/v1/queue", data)
                guard response["id"] is Int else { throw SharedConfig.APIError.invalid }
                dismiss()
            } catch { note = "Check Activity before trying again. " + error.localizedDescription }
        }
    }
}

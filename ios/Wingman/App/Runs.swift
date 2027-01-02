import SwiftUI

/// A run's state in the words used everywhere else.
enum RunWord {
    static func of(_ status: String) -> String {
        switch status {
        case "running": return "Working"
        case "queued": return "Waiting"
        case "done": return "Finished"
        case "cancelled", "canceled", "stopped": return "Stopped"
        default: return "Didn’t finish"
        }
    }
}

private struct RunItem: Identifiable {
    let id: Int
    let title: String
    let status: String
    let detail: String
    var active: Bool { status == "running" || status == "queued" }
    init?(_ data: [String: Any]) {
        guard let id = data["id"] as? Int, let status = data["status"] as? String, data["lane"] as? String != "agent" else { return nil } // agents have their own page
        self.id = id
        self.status = status
        title = data["title"] as? String ?? "Background job"
        detail = (data["result"] as? String).map { Speech.plain($0) } ?? (data["last_step"] as? String).flatMap(OwnerStep.shown) ?? ""
    }
}

struct RunsView: View {
    @Environment(\.scenePhase) private var phase
    @ObservedObject private var assistant = AssistantState.shared
    @State private var changing = false
    @State private var adding = false
    @State private var jobMessage = ""
    @State private var routines: [RoutineItem] = []
    @State private var items: [RunItem] = []
    @State private var errorText = ""
    @State private var loaded = false
    @State private var stopping: Set<Int> = []

    var body: some View {
        Group {
            Listing {
                Section {
                    if !assistant.data.isEmpty {
                        HStack {
                            Label(assistant.paused ? "Background work is paused" : "Background work is on", systemImage: assistant.paused ? "pause.circle" : "play.circle.fill")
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
                            }.buttonStyle(.bordered).tint(Palette.ink).disabled(changing)
                        }
                    }
                    NavigationLink { DraftsView() } label: { Label("Drafts", systemImage: "doc.on.doc") }
                    NavigationLink { HistoryView() } label: { Label("Everything you asked", systemImage: "clock") }
                    NavigationLink { NoticesView() } label: { Label("Everything it told you", systemImage: "bell") }
                    NavigationLink { ChangesView() } label: { Label("Improvements", systemImage: "wand.and.stars") }
                } footer: {
                    Footnote("Pause holds your agents and other background work. What you ask yourself still gets done.")
                }
                if !jobMessage.isEmpty {
                    HStack {
                        Text(jobMessage)
                        Spacer()
                        Button("Dismiss") { jobMessage = "" }.buttonStyle(.borderless)
                    }
                }
                if !routines.isEmpty {
                    Section("Scheduled") {
                        ForEach(routines) { routine in
                            VStack(alignment: .leading, spacing: 6) {
                                Text(routine.goal).font(.body.weight(.medium)).lineLimit(4)
                                Text("\(routine.schedule) · \(routine.timezone) · \(routine.device)")
                                    .font(.caption).foregroundStyle(Palette.ink2)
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
                if !errorText.isEmpty { Text(errorText).foregroundStyle(Palette.bad) }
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
                                        Text(RunWord.of(item.status)).font(.footnote).foregroundStyle(active || item.status == "done" || RunWord.of(item.status) == "Stopped" ? Palette.ink2 : Palette.bad)
                                        Text(item.title).font(.body.weight(.medium))
                                        if !item.detail.isEmpty { Text(item.detail).lineLimit(2).foregroundStyle(Palette.ink2) }
                                        if active {
                                            Button(stopping.contains(item.id) ? "Stopping" : "Stop") {
                                                Task { await stop(item.id) }
                                            }.buttonStyle(.bordered).tint(Palette.ink).disabled(stopping.contains(item.id))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .titled("Everything it did").refreshable { await load() }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { Button { jobMessage = ""; adding = true } label: { Label("New job", systemImage: "plus") } }
            }
            .sheet(isPresented: $adding, onDismiss: { Task { await load() } }) { NewRunView { jobMessage = $0 } }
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
            if result["ok"] as? Bool != true { errorText = "This job already ended or could not be stopped." }
        } catch { errorText = error.localizedDescription }
    }
}

private struct RunDetail: View {
    let id: Int
    let title: String
    @State private var steps: [StepLine] = []
    @State private var result = ""
    @State private var status = ""
    @State private var problem = ""

    var body: some View {
        let plain = OwnerStep.shown(steps)
        Listing {
            Section {
                Text(title).font(.body.weight(.medium))
                if !status.isEmpty { LabeledContent("Status", value: RunWord.of(status)) }
                if !problem.isEmpty { Text(problem).foregroundStyle(Palette.bad) }
                if !result.isEmpty { Formatted(source: result); ShareLink(item: result) }
            }
            if !plain.isEmpty { Section("Steps") { ForEach(plain.indices, id: \.self) { i in Text(plain[i].text) } } }
        }
        .titled("Job")
        .refreshable { await load() }
        .task {
            repeat {
                await load()
                do { try await Task.sleep(for: .seconds(4)) } catch { return }
            } while status == "running" || status == "queued"
        }
    }
    private func load() async {
        do {
            guard let row = try await SharedConfig.get("/v1/queue/\(id)") as? [String: Any] else { throw SharedConfig.APIError.invalid }
            status = row["status"] as? String ?? ""
            result = row["result"] as? String ?? ""
            steps = (row["log"] as? [[String: Any]] ?? []).compactMap { r in (r["text"] as? String).map { StepLine(text: $0, at: Date(timeIntervalSince1970: (r["ts"] as? Double ?? 0) / 1000)) } }
            problem = ""
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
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
        let target = row["device"] as? String ?? ""
        self.device = target == "iphone" ? "iPhone" : target == "ipad" ? "iPad" : target
        self.timezone = row["timezone"] as? String ?? ""
    }
}

/// A protected outbox slot for the Jobs sheet. Reading a slot never sends it.
struct NativeJobTicket: Codable, Equatable {
    static let path = "/v1/work/new-job"
    let ref: String
    let goal: String
    let device: String
    let schedule: String?
    let timezone: String?

    init(goal: String, device: String, cadence: String, at: Date, zone: TimeZone = .current) {
        ref = UUID().uuidString.lowercased()
        self.goal = goal.trimmingCharacters(in: .whitespacesAndNewlines)
        self.device = device
        if cadence == "once" {
            schedule = nil
            timezone = nil
        } else {
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = zone
            let time = calendar.dateComponents([.hour, .minute], from: at)
            schedule = cadence + String(format: " %02d:%02d", time.hour ?? 0, time.minute ?? 0)
            timezone = zone.identifier
        }
    }

    var body: [String: Any] {
        var data: [String: Any] = ["ref": ref, "goal": goal, "device": device]
        if let schedule, let timezone {
            data["schedule"] = schedule
            data["timezone"] = timezone
        }
        return data
    }

    var details: String {
        let parts: [String?] = [schedule ?? "Once", timezone, device]
        return parts.compactMap { $0 }.joined(separator: " · ")
    }

    var lookup: String { Self.path + "/" + ref }

    func receipt(_ value: [String: Any]) -> String? {
        guard value["ref"] as? String == ref,
              value["accepted"] as? Bool == true,
              value["kind"] as? String == (schedule == nil ? "once" : "routine"),
              let state = value["state"] as? String else { return nil }
        if state == "archived", value["id"] == nil { return "The server accepted this job earlier. It’s no longer listed." }
        guard let id = value["id"] as? Int, id > 0 else { return nil }
        if state == "stopped" { return "This job has stopped." }
        if schedule != nil { return state == "scheduled" ? "Schedule saved." : nil }
        switch state {
        case "queued": return "Job queued."
        case "running": return "Job started."
        case "done": return "The server marked this job finished. Check its result."
        case "failed": return "The server reported a failure. Check the job before trying again."
        default: return nil
        }
    }

    @MainActor private static func file(_ book: DraftBook) -> URL {
        book.directory.appendingPathComponent("pending-job.plist")
    }

    @MainActor static func load(_ book: DraftBook) throws -> [Self] {
        do {
            let data = try Data(contentsOf: file(book))
            let items = try PropertyListDecoder().decode([Self].self, from: data)
            var refs = Set<String>()
            for value in items {
                guard refs.insert(value.ref).inserted,
                      UUID(uuidString: value.ref)?.uuidString.lowercased() == value.ref,
                      (value.schedule == nil) == (value.timezone == nil) else { throw SharedConfig.APIError.invalid }
            }
            return items
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
            return []
        }
    }

    @MainActor func reserve(_ book: DraftBook) throws {
        let items = try Self.load(book)
        guard items.count < 20, !items.contains(where: { $0.ref == ref }) else { throw SharedConfig.APIError.invalid }
        try book.save([self] + items, Self.file(book))
    }

    enum Operation { case create, check }

    @MainActor func exchange(_ operation: Operation, in book: DraftBook,
                             current: @MainActor () -> DraftBook,
                             post: @MainActor (String, [String: Any]) async throws -> [String: Any],
                             get: @MainActor (String) async throws -> [String: Any]) async throws -> String? {
        try Task.checkCancellation()
        guard current() === book, try Self.load(book).contains(self) else { throw SharedConfig.APIError.invalid }
        let response: [String: Any]
        switch operation {
        case .create: response = try await post(Self.path, body)
        case .check: response = try await get(lookup)
        }
        try Task.checkCancellation()
        guard current() === book, try Self.load(book).contains(self) else { throw SharedConfig.APIError.invalid }
        guard let message = receipt(response) else { return nil }
        try remove(book)
        return message
    }

    @MainActor func remove(_ book: DraftBook) throws {
        var items = try Self.load(book)
        guard let index = items.firstIndex(of: self) else { throw SharedConfig.APIError.invalid }
        items.remove(at: index)
        if items.isEmpty { try FileManager.default.removeItem(at: Self.file(book)) }
        else { try book.save(items, Self.file(book)) }
    }
}

@MainActor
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
    @State private var scope: DraftBook?
    @State private var pending: NativeJobTicket?
    @State private var tickets: [NativeJobTicket] = []
    @State private var ready = false
    @State private var editingCopy = false
    let report: (String) -> Void

    init(report: @escaping (String) -> Void) { self.report = report }

    private var clean: String { task.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var recurring: Bool { cadence != "once" }

    var body: some View {
        NavigationStack {
            Listing {
                if let scope, scope !== DraftBook.shared {
                    Text("Your account changed. Close this sheet and reopen Jobs.")
                } else if let pending {
                    recovery(pending)
                } else if ready {
                    fields
                } else if note.isEmpty { ProgressView() }
                if !note.isEmpty { Text(note).foregroundStyle(Palette.bad) }
            }
            .disabled(sending)
            .titled(pending == nil ? "New job" : "Check job")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() }.disabled(sending) }
                ToolbarItem(placement: .confirmationAction) {
                    if ready, pending == nil, scope === DraftBook.shared {
                        Button(recurring ? "Schedule" : "Queue") { submit() }
                            .disabled(sending || clean.isEmpty || clean.utf16.count > 4000)
                    }
                }
            }
            .alert("Start a separate draft?", isPresented: $editingCopy) {
                Button("Keep receipt", role: .cancel) {}
                Button("Edit as new", role: .destructive) { editCopy() }
            } message: {
                Text("This removes the local recovery copy. The original may still run. Check your jobs first to avoid a duplicate. Only the text is copied.")
            }
            .interactiveDismissDisabled(sending)
            .task { await open() }
        }
    }

    @ViewBuilder private func recovery(_ ticket: NativeJobTicket) -> some View {
        Section {
            Text(ticket.goal).textSelection(.enabled)
            Text(ticket.details).foregroundStyle(Palette.ink2)
            Button("Check receipt") { check(ticket) }
            Button("Edit as a new job", role: .destructive) { editingCopy = true }
        } header: {
            Text(sending ? "Checking job" : "Receipt not confirmed")
        } footer: {
            Footnote("Checking only reads this job. Closing keeps the protected recovery copy here.")
        }
        if tickets.count > 1 {
            Section("Other requests to check") {
                ForEach(tickets.filter { $0.ref != ticket.ref }, id: \.ref) { other in
                    Button { pending = other; note = "" } label: {
                        VStack(alignment: .leading) {
                            Text(other.goal).lineLimit(2)
                            Text(other.details).font(.caption)
                        }
                    }
                }
            }
        }
        if tickets.count < 20 {
            Button("Start a different job") {
                task = ""
                cadence = "once"
                device = SharedConfig.deviceName
                pending = nil
                note = ""
            }
        } else {
            Text("Check or clear an earlier request to make room for another job.")
        }
    }

    @ViewBuilder private var fields: some View {
        Section("What should Wingman do?") {
            TextField("Prepare a short draft using my project notes…", text: $task, axis: .vertical)
                .lineLimit(4...12)
            if clean.utf16.count > 4000 { Text("Keep this task under 4,001 characters.").foregroundStyle(Palette.bad) }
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
                Text(TimeZone.current.identifier).foregroundStyle(Palette.ink2)
            }
            Picker("On", selection: $device) {
                ForEach(devices, id: \.self) { Text($0 == "iphone" ? "iPhone" : $0 == "ipad" ? "iPad" : $0).tag($0) }
            }
        } footer: {
            Footnote("Jobs need a running server and a connected AI. Device actions also need that device online. A protected copy stays here until receipt is confirmed.")
        }
        if assistant.paused { Text("Background work is paused. This job will wait for Resume.").foregroundStyle(Palette.bad) }
    }

    @MainActor private func open() async {
        guard scope == nil else { return }
        let book = DraftBook.shared
        scope = book
        do {
            tickets = try NativeJobTicket.load(book)
            pending = tickets.first
            devices = [device]
            ready = true
        } catch {
            note = "Couldn’t read the protected job. Unlock this device and reopen Jobs."
            return
        }
        let rows = try? await SharedConfig.readChatValue("/v1/devices") as? [[String: Any]]
        guard !Task.isCancelled, book === DraftBook.shared else { return }
        for name in (rows ?? []).compactMap({ $0["name"] as? String }) where !devices.contains(name) {
            devices.append(name)
        }
    }

    private func submit() {
        guard ready, let scope, scope === DraftBook.shared, pending == nil, !sending,
              !clean.isEmpty, clean.utf16.count <= 4000 else { return }
        guard SharedConfig.configured else { note = "Connect your Wingman server in Settings first."; return }
        let ticket = NativeJobTicket(goal: clean, device: device, cadence: cadence, at: when)
        do { try ticket.reserve(scope) } catch {
            note = "Couldn’t save the job safely. Close and reopen Jobs to check for an earlier request."
            return
        }
        tickets.insert(ticket, at: 0)
        pending = ticket
        sendOrRead(ticket, .create)
    }

    private func check(_ ticket: NativeJobTicket) {
        sendOrRead(ticket, .check)
    }

    private func sendOrRead(_ ticket: NativeJobTicket, _ operation: NativeJobTicket.Operation) {
        guard !sending, let scope, scope === DraftBook.shared, pending == ticket else { return }
        sending = true
        note = ""
        Task { @MainActor in
            defer { sending = false }
            do {
                let result = try await ticket.exchange(operation, in: scope,
                    current: { DraftBook.shared },
                    post: { try await SharedConfig.postFromChat($0, $1, timeout: 30) },
                    get: { try await SharedConfig.readFromChat($0) })
                guard !Task.isCancelled, scope === DraftBook.shared, pending == ticket else { return }
                guard let message = result else {
                    note = "No matching receipt. Check your jobs before starting a new one."
                    return
                }
                report(message)
                dismiss()
            } catch {
                guard scope === DraftBook.shared, pending == ticket else { return }
                note = "Couldn’t confirm this job. " + error.localizedDescription
            }
        }
    }

    private func editCopy() {
        guard !sending, let scope, scope === DraftBook.shared, let pending else { return }
        do { try pending.remove(scope) } catch {
            note = "This copy changed. Close and reopen Jobs."
            return
        }
        tickets.removeAll { $0.ref == pending.ref }
        task = pending.goal
        cadence = "once"
        device = SharedConfig.deviceName
        self.pending = nil
        note = ""
    }
}

import SwiftUI

/// A server job belongs to one owner database. Its id is never a queue number.
struct WorkIntent: Equatable {
    var thread: String
    var after: String? = nil
    var replace: String? = nil
}

@MainActor final class WorkShelf: ObservableObject {
    static let shared = WorkShelf()
    struct Topic: Identifiable, Decodable {
        let id, title: String
        let revision, pinned, manual: Int
    }
    struct Job: Identifiable, Decodable {
        let ref, thread, state, reason: String
        let task: Int?
        var id: String { ref }
        var active: Bool { ["running", "waiting", "queued"].contains(state) }
        var status: String {
            switch reason {
            case "resume": return "Paused after restart. Review your saved draft."
            case "approval": return "Waiting for approval"
            case "device": return "Waiting for your device"
            case "worker": return state == "running" ? "Server worker running" : "Queued for a server worker"
            case "stopping": return "Stop requested"
            case "dependency": return state == "failed" ? "Prerequisite did not finish" : "Waiting for an earlier task"
            default: break
            }
            switch state {
            case "completed": return "Reply ready"
            case "running": return "Running on server"
            case "queued": return "Queued on server"
            case "cancelled": return "Cancelled"
            case "failed": return "Needs attention"
            case "waiting": return "Waiting"
            default: return "Outcome uncertain. Check before retrying."
            }
        }
    }
    struct Snapshot: Decodable {
        let version: Int
        let threads: [Topic]
        let jobs: [Job]
    }
    @Published private(set) var snapshot: Snapshot?
    @Published private(set) var issue = ""
    private var owner: DraftBook?
    private var token = UUID()
    private var latest: String?
    private var focus: String?
    var focusedTitle: String? { visible?.threads.first(where: { $0.id == focus })?.title }
    var available: Bool {
        !LocalAnswer.on && !Alone.on && !Fixture.on && OwnAis.shared.canGroupWork && !HomeFeed.shared.guest
    }
    var visible: Snapshot? { available && owner === DraftBook.shared ? snapshot : nil }
    func clear() {
        token = UUID(); snapshot = nil; owner = nil; latest = nil; focus = nil; issue = ""
    }
    func startNew() { latest = nil; focus = nil }
    func sending(_ id: String, active: Bool, intent: WorkIntent?) -> String? {
        if owner !== DraftBook.shared { clear(); owner = DraftBook.shared }
        latest = id
        return intent?.thread ?? (active ? nil : focus)
    }
    func accepted(_ id: String, thread: String?) {
        guard available, latest == id, owner === DraftBook.shared, let thread, UUID(uuidString: thread) != nil else { return }
        focus = thread
        Task { await load() }
    }
    private func take(_ response: [String: Any]) throws {
        let value = try JSONDecoder().decode(Snapshot.self, from: JSONSerialization.data(withJSONObject: response))
        guard value.version == 1, Set(value.jobs.map(\.id)).count == value.jobs.count,
              Set(value.threads.map(\.id)).count == value.threads.count,
              value.jobs.allSatisfy({ UUID(uuidString: $0.id) != nil }),
              value.threads.allSatisfy({ UUID(uuidString: $0.id) != nil }) else { throw SharedConfig.APIError.invalid }
        snapshot = value
        issue = ""
    }
    func load(change: [String: Any]? = nil) async {
        guard available else { clear(); return }
        let book = DraftBook.shared, generation = UUID()
        if owner !== book { clear(); owner = book }
        token = generation
        do {
            let data: [String: Any]
            if let change { data = try await SharedConfig.postFromChat("/v1/work/thread", change) }
            else { data = try await SharedConfig.readFromChat("/v1/work") }
            guard generation == token, book === DraftBook.shared, available, !Task.isCancelled else { return }
            try take(data)
        } catch {
            guard book === DraftBook.shared, generation == token, !Task.isCancelled else { return }
            snapshot = nil
            issue = "Couldn’t verify tasks. Refresh to check the server."
        }
    }
    func stop(_ job: Job) async {
        let book = DraftBook.shared
        guard visible?.jobs.contains(where: { $0.id == job.id && $0.active }) == true else { return }
        if Brain.shared.requests.contains(where: { $0.id == job.id && !$0.finished }) {
            Brain.shared.cancelCurrent(only: job.id)
        } else {
            do {
                let r = try await SharedConfig.postFromChat("/v1/work/interrupt", ["refs": [job.id]])
                guard available, book === DraftBook.shared, (r["stopped"] as? [String]) == [job.id] else {
                    if book === DraftBook.shared { issue = "Stop unconfirmed. Refresh before repeating." }
                    return
                }
            } catch {
                if book === DraftBook.shared { issue = "Stop unconfirmed. Refresh before repeating." }
                return
            }
        }
        if book === DraftBook.shared { await load() }
    }
}

struct WorkList: View {
    @ObservedObject private var shelf = WorkShelf.shared
    @ObservedObject private var brain = Brain.shared
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var search = ""
    @State private var shown = true
    @ObservedObject private var recovery = DraftBook.shared
    @State private var loading = true
    private var topics: [WorkShelf.Topic] {
        (shelf.visible?.threads ?? []).filter { search.isEmpty || $0.title.localizedCaseInsensitiveContains(search) }
    }
    var body: some View {
        NavigationStack {
            List {
                if !shelf.issue.isEmpty { Text(shelf.issue) }
                if recovery === DraftBook.shared && recovery.recoverable(at: .wingman, turns: brain.requests).contains(where: { $0.mode == "On-device request" }) {
                    Section("Saved on this device") {
                        Label("A local request has no result. Open it in chat before trying again.", systemImage: "pause.circle")
                    }
                }
                let local = brain.requests.filter { !$0.finished && !$0.here.isEmpty }
                if !local.isEmpty {
                    Section("On this device") {
                        ForEach(local) { r in
                            VStack(alignment: .leading) {
                                Text(phase == .active ? r.progress : "Paused or interrupted. Check your draft on return.")
                                Button("Stop", role: .destructive) { brain.cancelCurrent(only: r.id) }.frame(minHeight: 44)
                            }
                        }
                    }
                }
                if shelf.available {
                    Section("Server conversations") {
                        if loading { ProgressView("Checking tasks") }
                        ForEach(topics) { t in
                            NavigationLink {
                                WorkDetail(id: t.id, owner: DraftBook.shared)
                            } label: {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(t.title).font(.headline)
                                    if t.pinned == 1 { Label("Pinned", systemImage: "pin").font(.caption) }
                                    if let job = shelf.visible?.jobs.first(where: { $0.thread == t.id }) {
                                        Text(job.status).font(.subheadline)
                                    }
                                }.frame(minHeight: 44)
                            }
                        }
                        if !loading && topics.isEmpty && shelf.issue.isEmpty { Text("No matching conversations.") }
                    }
                } else {
                    Text("Server work is unavailable in this mode. Local work needs Wingman open. Check saved messages after an interruption.")
                }
            }
            .searchable(text: $search, prompt: "Find conversations")
            .navigationTitle("Tasks")
            .toolbar { Button("Done") { dismiss() } }
            .refreshable { await shelf.load() }
            .onDisappear { shown = false }
            .onAppear { shown = true }
            .task(id: phase == .active && shown) {
                guard phase == .active && shown else { return }
                repeat {
                    await shelf.load()
                    loading = false
                    guard shelf.visible?.jobs.contains(where: { $0.active }) == true else { return }
                    do { try await Task.sleep(for: .seconds(5)) } catch { return }
                } while !Task.isCancelled
            }
        }
    }
}

private struct WorkDetail: View {
    let id: String
    let owner: DraftBook
    @ObservedObject private var shelf = WorkShelf.shared
    @Environment(\.scenePhase) private var phase
    @State private var title = ""
    @State private var message = ""
    @State private var replacement: WorkShelf.Job?
    @State private var note = ""
    @State private var history: [Entry] = []
    struct Entry: Decodable, Identifiable {
        let id: String
        let text: String
        let reply: String?
    }
    private var topic: WorkShelf.Topic? { shelf.visible?.threads.first { $0.id == id } }
    private func refresh() async {
        guard owner === DraftBook.shared, shelf.available, UUID(uuidString: id) != nil else { return }
        await shelf.load()
        do {
            guard owner === DraftBook.shared, shelf.available, !Task.isCancelled else { return }
            let response = try await SharedConfig.readFromChat("/v1/work/history?id=" + id)
            guard owner === DraftBook.shared, shelf.available, !Task.isCancelled else { return }
            history = try JSONDecoder().decode([Entry].self, from: JSONSerialization.data(withJSONObject: response["turns"] ?? []))
        } catch {
            if owner === DraftBook.shared { note = "Couldn’t load this conversation." }
        }
    }
    private func send(_ intent: WorkIntent) {
        guard owner === DraftBook.shared, shelf.available,
              Brain.shared.sendWork(message, intent: intent) else { note = "Check the selected AI, saved draft or connection. Nothing sent."; return }
        Stage.shared.show(.day)
        Stage.shared.workList = false
    }
    private var empty: Bool { message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    var body: some View {
        Form {
            if let t = topic, owner === DraftBook.shared {
                Section {
                    TextField("Conversation title", text: $title)
                    Button("Rename") {
                        Task { guard owner === DraftBook.shared else { return }; await shelf.load(change: ["id": id, "revision": t.revision, "title": title]) }
                    }.disabled(title.isEmpty || title == t.title)
                    Button(t.pinned == 1 ? "Unpin" : "Pin title") {
                        Task { guard owner === DraftBook.shared else { return }; await shelf.load(change: ["id": id, "revision": t.revision, "pinned": t.pinned != 1]) }
                    }
                }
                Section("Continue this conversation") {
                    TextField("Next request", text: $message, axis: .vertical)
                    Button("Send") { send(WorkIntent(thread: id)) }.disabled(empty)
                    if !note.isEmpty { Text(note) }
                }
                Section("Requests") {
                    ForEach((shelf.visible?.jobs ?? []).filter { $0.thread == id }) { job in
                        VStack(alignment: .leading, spacing: 6) {
                            if let row = history.first(where: { $0.id == job.id }) {
                                Text(row.text).fontWeight(.medium)
                                if let reply = row.reply { Text(reply).textSelection(.enabled) }
                            } else { Text("Request " + String(job.id.prefix(6))) }
                            Text(job.status).font(.subheadline).foregroundStyle(.secondary)
                            if job.reason == "not started", job.state == "cancelled",
                               let item = owner.visible.first(where: { $0.id == job.id && $0.photos.isEmpty && ($0.parts ?? []).isEmpty }) {
                                Button("Review unsent text") { if owner === DraftBook.shared { message = item.text } }
                                    .disabled(!empty).frame(minHeight: 44)
                            }
                            if job.active {
                                Button("Stop this request", role: .destructive) { Task { guard owner === DraftBook.shared else { return }; await shelf.stop(job) } }.frame(minHeight: 44)
                                if job.reason == "approval" {
                                    Button("Review approval in chat") { Stage.shared.show(.day); Stage.shared.workList = false }.frame(minHeight: 44)
                                }
                                if job.reason != "resume" {
                                    Button("Send after this succeeds") { send(WorkIntent(thread: id, after: job.id)) }.disabled(empty).frame(minHeight: 44)
                                    if !["device","worker","stopping"].contains(job.reason) {
                                        Button("Replace this request", role: .destructive) { replacement = job }.disabled(empty).frame(minHeight: 44)
                                    }
                                }
                            }
                        }.buttonStyle(.borderless)
                    }
                }
            } else { Text(shelf.issue.isEmpty ? "Conversation unavailable." : shelf.issue) }
        }
        .navigationTitle(topic?.title ?? "Conversation")
        .task(id: phase) {
            guard phase == .active else { return }
            if title.isEmpty { title = topic?.title ?? "" }
            await refresh()
            while !Task.isCancelled && shelf.visible?.jobs.contains(where: { $0.thread == id && $0.active }) == true {
                do { try await Task.sleep(for: .seconds(5)) } catch { return }
                guard owner === DraftBook.shared && shelf.available else { return }
                await shelf.load()
                if shelf.visible?.jobs.contains(where: { $0.thread == id && $0.active }) != true { await refresh() }
            }
        }
        .refreshable { await refresh() }
        .alert("Stop this request and send the replacement?", isPresented: Binding(get: { replacement != nil }, set: { if !$0 { replacement = nil } }), presenting: replacement) { job in
            Button("Replace", role: .destructive) { send(WorkIntent(thread: id, replace: job.id)) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in Text("Anything already done may remain in effect.") }
    }
}

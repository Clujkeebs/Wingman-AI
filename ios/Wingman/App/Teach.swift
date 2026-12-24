// Teaching: say how an answer should have been, or give a rule. The agent works from both on every run, and you can take
// them along as a file that trains a model of your own.
import SwiftUI

struct Lesson: Identifiable, Equatable {
    let id: Int, ask: String, good: String
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? Int, let good = r["good"] as? String else { return nil }
        self.id = id; self.good = good; ask = r["ask"] as? String ?? ""
    }
}

@MainActor
final class Lessons: ObservableObject {
    @Published private(set) var list: [Lesson] = []
    @Published private(set) var problem = ""
    @Published var file: URL?
    let who: String
    /// "wingman-self" is Wingman; an agent goes by its slug.
    init(_ who: String) { self.who = who }
    private var path: String { "/v1/lessons/" + who }
    func load() async { guard !Fixture.on else { return }; await run { try await SharedConfig.get(path) as? [String: Any] } }
    func add(_ good: String, ask: String = "") async -> Bool { await run { try await SharedConfig.post(path, ["good": good, "ask": ask]) } }
    func remove(_ l: Lesson) { list.removeAll { $0.id == l.id }; Task { try? await SharedConfig.delete(path + "/\(l.id)"); await load() } }
    /// The training file, ready to share.
    func export() async {
        guard let url = URL(string: SharedConfig.brainURL + path + "/export") else { return }
        var req = URLRequest(url: url, timeoutInterval: 30)
        req.setValue("Bearer \(SharedConfig.token)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = try? await URLSession.shared.data(for: req), (response as? HTTPURLResponse)?.statusCode == 200, !data.isEmpty else { problem = "Correct or approve an answer first. Those make the training file."; return }
        let to = FileManager.default.temporaryDirectory.appendingPathComponent(who + "-training.jsonl")
        do { try data.write(to: to, options: .atomic); file = to; problem = "" } catch { problem = error.localizedDescription }
    }
    private func run(_ ask: () async throws -> [String: Any]?) async -> Bool {
        do { guard let r = try await ask() else { throw SharedConfig.APIError.invalid }; list = (r["list"] as? [[String: Any]] ?? []).compactMap(Lesson.init); problem = ""; return true }
        catch { if !Task.isCancelled { problem = error.localizedDescription }; return false }
    }
}

/// One answer, made right.
struct TeachView: View {
    let name: String, ask: String
    @StateObject private var lessons: Lessons
    @State private var good: String
    @State private var rule = ""
    @State private var saving = false
    @Environment(\.dismiss) private var dismiss
    init(who: String, name: String, ask: String, answer: String) {
        self.name = name; self.ask = ask
        _lessons = StateObject(wrappedValue: Lessons(who)); _good = State(wrappedValue: answer); original = answer
    }
    private let original: String
    private var clean: String { rule.trimmingCharacters(in: .whitespacesAndNewlines) }
    var body: some View {
        NavigationStack {
            Listing {
                if !ask.isEmpty { Section("You asked") { Text(ask).foregroundStyle(Palette.ink2) } }
                Section { TextField("The answer", text: $good, axis: .vertical).lineLimit(4...20) } header: { Text("The right answer") } footer: { Footnote("Change it to how you want it, or leave it when it is just right.") }
                Section { TextField("Always give the price first", text: $rule, axis: .vertical).lineLimit(1...4) } header: { Text("From now on") } footer: { Footnote("A rule \(name) follows every time.") }
                if !lessons.problem.isEmpty { Text(lessons.problem).foregroundStyle(Palette.bad) }
            }
            .navigationTitle("Teach \(name)").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(saving || good.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) }
            }
        }
        .tint(Palette.signal)
    }
    private func save() {
        saving = true
        Task {
            defer { saving = false }
            // With only a rule typed, the answer itself was not judged.
            if !clean.isEmpty, !(await lessons.add(clean)) { return }
            if clean.isEmpty || good != original, !(await lessons.add(good, ask: ask)) { return }
            Haptics.tick(); dismiss()
        }
    }
}

/// Everything it was taught.
struct LessonsView: View {
    let name: String
    @StateObject private var lessons: Lessons
    @State private var rule = ""
    init(who: String, name: String) { self.name = name; _lessons = StateObject(wrappedValue: Lessons(who)) }
    private var clean: String { rule.trimmingCharacters(in: .whitespacesAndNewlines) }
    var body: some View {
        Listing {
            Section {
                ForEach(lessons.list.filter(\.ask.isEmpty)) { l in Text(l.good).swipeActions { forget(l) } }
                HStack {
                    TextField("From now on, always…", text: $rule, axis: .vertical).lineLimit(1...4)
                    Button("Add") { let r = clean; rule = ""; Task { if !(await lessons.add(r)) { rule = r } } }.buttonStyle(.borderless).disabled(clean.isEmpty)
                }
            } header: { Text("Rules") } footer: { Footnote("You can also just tell \(name) while you talk.") }
            Section {
                ForEach(lessons.list.filter { !$0.ask.isEmpty }) { l in
                    VStack(alignment: .leading, spacing: 4) { Text(l.ask).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(2); Text(l.good).lineLimit(4) }.swipeActions { forget(l) }
                }
            } header: { Text("Answers you approved or corrected") } footer: { Footnote("Touch and hold an answer, then choose Teach. The closest ones guide every new answer.") }
            Section {
                if let file = lessons.file { ShareLink("Share the training file", item: file) } else { Button("Make a training file") { Task { await lessons.export() } } }
            } footer: { Footnote("For training a model of your own at any service that takes chat examples in JSONL.") }
            if !lessons.problem.isEmpty { Text(lessons.problem).font(.callout).foregroundStyle(Palette.bad) }
        }
        .navigationTitle("What \(name) learned").navigationBarTitleDisplayMode(.inline)
        .task { await lessons.load() }
    }
    private func forget(_ l: Lesson) -> some View { Button("Forget", role: .destructive) { lessons.remove(l) } }
}

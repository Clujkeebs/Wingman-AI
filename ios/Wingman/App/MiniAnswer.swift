// Winglet at work: the small model on this device writes what it would do, the rules decide whether that is really what you said, and it is
// done with Apple's own interfaces. Nothing is sent anywhere. What is beyond it goes to the server, or is said plainly.
import UIKit

@MainActor
enum MiniAnswer {
    enum Outcome { case said(String), failed(String), beyond(String) }
    static var here: Bool { MiniRules.supports(LocalModels.shared.current?.id) && MiniRules.shared.setup != nil }

    /// What it did last, to take it back.
    private static var last: (at: Date, back: [(what: String, args: [String: Any])], names: String)?

    static func ask(_ text: String, model: LocalModel, before: [(asked: String, answer: String)], progress: LocalProgress? = nil, onText: @escaping @MainActor (String) -> Void) async throws -> Outcome {
        let rules = MiniRules.shared
        guard let setup = rules.setup else { return .beyond("other") }
        let device = UIDevice.current.userInterfaceIdiom == .phone ? "iPhone" : "iPad"
        let system = setup.system.replacingOccurrences(of: "{device}", with: device).replacingOccurrences(of: "{today}", with: Date().formatted(Date.FormatStyle(date: .complete, time: .omitted, locale: Locale(identifier: "en_US"))))
        // Only what was talked about lately goes along, its own answers in the form it writes in.
        let turns = LocalAnswer.turns(rules: system, before: before.prefix(3).map { (asked: $0.asked, answer: rules.form($0.answer)) }, now: text)
        // A partial sentence can be rejected when confidence and the full request are checked.
        let route = LocalAnswer.selection, book = DraftBook.shared
        let written = try await LocalModels.shared.act(turns, grammar: setup.grammar, model: model, progress: progress) { _ in }
        try Task.checkCancellation()
        guard route == LocalAnswer.selection, book === DraftBook.shared else { throw CancellationError() }
        guard !written.raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw LocalProblem.silent }
        switch rules.plan(written, said: before.prefix(2).reversed().map(\.asked) + [text], answer: before.first?.answer ?? "") {
        case .say(let words), .ask(let words):
            guard !LocalAnswer.unverified(words) else { throw LocalAnswer.Unverified() }
            onText(words)
            return .said(words)
        case .pass(let why): return .beyond(why)
        case .run(let steps):
            progress?("Using device tools")
            return await run(steps, intent: text)
        }
    }

    /// Done without any model, so also before one is here. Nil: that takes a model.
    static func known(_ text: String) async -> Outcome? {
        if MiniRules.shared.undoes(text), let done = last, Date().timeIntervalSince(done.at) < 600 { return await undo(done.back, done.names) }
        switch MiniRules.shared.first(text) {
        case .say(let words): return .said(words)
        case .run(let steps): return await run(steps, intent: text)
        default: return nil
        }
    }
    /// Is there anything in it for this device alone? Asked before it is sent anywhere.
    static func knows(_ text: String) -> Bool { MiniRules.shared.first(text) != nil }

    private static func run(_ steps: [[String: Any]], intent: String) async -> Outcome {
        var said: [String] = [], back: [(what: String, args: [String: Any])] = [], names: [String] = []
        let route = LocalAnswer.selection, book = DraftBook.shared
        for step in steps {
            if let held = MiniRules.shared.withdrawn(intent) { return .failed(held) }
            guard !Task.isCancelled, route == LocalAnswer.selection, book === DraftBook.shared else {
                return .failed("Stopped. Check any steps already completed.")
            }
            let tool = step["tool"] as? String ?? "", args = step["args"] as? [String: Any] ?? [:]
            do {
                let result: Any
                if tool == "finish" {
                    let title = args["title"] as? String ?? "", rows = try await DeviceTools.run("todos", [:]) as? [[String: String]] ?? []
                    guard let one = MiniRules.shared.match(title, rows), let id = one["id"] else { throw DeviceTools.Problem("I don’t see just one “\(title)” in Reminders, so I ticked nothing off.") }
                    guard !Task.isCancelled, route == LocalAnswer.selection, book === DraftBook.shared else { throw CancellationError() }
                    if let held = MiniRules.shared.withdrawn(intent) { return .failed(held) }
                    result = try await DeviceTools.run("finish_todo", ["id": id])
                    back.append(("reopen_todo", ["id": id]))
                } else {
                    result = try await DeviceTools.run(tool, args)
                    let id = (result as? [String: Any])?["id"] as? String ?? (result as? [String: String])?["id"] ?? ""
                    if !id.isEmpty {
                        if tool == "add_todo" { back.append(("remove_todo", ["id": id])) }
                        if tool == "add_event" { back.append(("remove_event", ["id": id])) }
                        if tool == "alarm" { back.append(("alarm", ["do": "cancel", "id": id])) }
                    }
                }
                if let title = args["title"] as? String, !title.isEmpty { names.append("“\(title)”") }
                said.append(MiniRules.shared.told(step, result))
            } catch {
                keep(back, names)
                return .failed((said + [error.localizedDescription]).joined(separator: " "))
            }
        }
        keep(back, names)
        return .said(said.joined(separator: " "))
    }
    private static func keep(_ back: [(what: String, args: [String: Any])], _ names: [String]) {
        if !back.isEmpty { last = (Date(), back, names.joined(separator: ", ")) }
    }
    private static func undo(_ back: [(what: String, args: [String: Any])], _ names: String) async -> Outcome {
        last = nil
        do { for b in back.reversed() { _ = try await DeviceTools.run(b.what, b.args) } } catch { return .failed("I couldn’t take all of it back. \(error.localizedDescription)") }
        return .said(names.isEmpty ? "Taken back." : "Taken back: \(names).")
    }
}

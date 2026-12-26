// Answers that never leave home: from a model on this device, or one on your own computer. Used when you turn it on, and by
// itself when your server can't be reached.
import Foundation

@MainActor
enum LocalAnswer {
    /// Everything you ask stays here until you turn it off.
    static let onKey = "answerHere"
    /// Which of the two, once both are set up.
    static let computerKey = "answerFromComputer"
    /// Also when there is no server at all.
    static var on: Bool { Alone.on || SharedConfig.defaults.bool(forKey: onKey) }
    enum Source { case device, computer }
    private static var computer: Bool { HomeComputer.shared.ready && (SharedConfig.defaults.bool(forKey: computerKey) || !LocalModels.shared.ready) }
    static var conversational: Bool { computer || (LocalModels.shared.ready && !MiniAnswer.here) }
    static var ready: Bool { LocalModels.shared.ready || HomeComputer.shared.ready }
    static var name: String { name(computer ? .computer : .device) }
    static func name(_ s: Source) -> String { s == .computer ? HomeComputer.shared.model : LocalModels.shared.current?.name ?? "" }
    /// Your computer only when it answers right now: away from home the model on this device takes over.
    static func source() async -> Source {
        guard computer else { return .device }
        guard LocalModels.shared.ready else { return .computer }
        return await HomeComputer.shared.awake() ? .computer : .device
    }

    /// Only the day, not the time: a model reads everything again when its first words change.
    static func rules(device: String, now: Date = Date()) -> String {
        "You are Wingman, a personal assistant that runs on the owner's own \(device) right now, without the internet. You can explain, write, plan and work things out. You can't open apps, look things up or send anything: say so in one short sentence when they ask for that. Answer in plain words, short unless they ask for more. Today is \(now.formatted(date: .complete, time: .omitted))."
    }
    /// What was said, oldest first, then the new one. The engine leaves out the oldest when it gets too much.
    nonisolated static func turns(rules: String, before: [(asked: String, answer: String)], now text: String) -> [LocalTurn] {
        var out = [LocalTurn(who: .system, text: rules)]
        for b in before.prefix(30).reversed() where !b.answer.isEmpty { out.append(LocalTurn(who: .owner, text: b.asked)); out.append(LocalTurn(who: .wingman, text: String(b.answer.prefix(1500)))) }
        out.append(LocalTurn(who: .owner, text: text))
        return out
    }
    static func ask(_ turns: [LocalTurn], _ source: Source, onText: @escaping @MainActor (String) -> Void) async throws -> String {
        if source == .computer { return try await HomeComputer.shared.answer(turns, onText: onText) }
        return try await LocalModels.shared.answer(turns, onText: onText)
    }
}

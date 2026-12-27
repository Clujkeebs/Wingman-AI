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
    static func name(_ s: Source) -> String { s == .computer ? HomeComputer.shared.model : LocalModels.shared.current?.short ?? "" }
    /// Your computer only when it answers right now: away from home the model on this device takes over.
    static func source() async -> Source {
        guard computer else { return .device }
        guard LocalModels.shared.ready else { return .computer }
        return await HomeComputer.shared.awake() ? .computer : .device
    }

    /// Only the day, not the time: a model reads everything again when its first words change.
    static func rules(device: String, now: Date = Date()) -> String {
        "You are Wingman, a personal assistant that runs on the owner's own \(device) right now, without the internet. You can explain, write, plan and work things out. This turn has no tools or live screen. Never claim you saw an account, sent something or performed an action. Use only facts you know or the user supplied. If something is missing, say what you need and suggest one useful next step. Answer in plain words, short unless they ask for more. Today is \(now.formatted(date: .complete, time: .omitted))."
    }
    /// Newest first. Never use the assistant's own examples to infer a topic.
    nonisolated static func related(_ recent: [(asked: String, answer: String)], to text: String) -> [(asked: String, answer: String)] {
        let noise = Set("the and for you your can could would will please what how about when where why want need help tell show make create with open today write draft plan from now that are was have into build some website give find just".split(separator: " ").map(String.init))
        func terms(_ s: String) -> Set<String> {
            Set(s.lowercased().split { !$0.isLetter && !$0.isNumber }.map(String.init).filter { $0.count >= 3 && !noise.contains($0) })
        }
        var next = text
        var result: [(asked: String, answer: String)] = []
        for turn in recent.prefix(3) where !turn.answer.isEmpty {
            let follow = next.range(of: #"\b(it|its|that|this|those|them|these|the same|the other|the (?:first|second|third|fourth|fifth|last) (?:one|item|option)|your answer)\b|^(and|then|also|again|yes|no|continue|go on|shorter|longer|what about|how about|keep going)\b"#, options: [.regularExpression, .caseInsensitive]) != nil
            let greeting = next.range(of: #"^(?:hello|hi|hey|thanks|thank you)\b"#, options: [.regularExpression, .caseInsensitive]) != nil
            let newRequest = next.range(of: #"^(open|send|check|find|make|set|call|show|write|explain|start|schedule|remind|stop|play|read|search|book|cancel|create)\b"#, options: [.regularExpression, .caseInsensitive]) != nil
            let reply = !greeting && !newRequest && turn.answer.hasSuffix("?") && next.split(separator: " ").count < 4 && !next.contains("?")
            guard follow || reply || !terms(turn.asked).isDisjoint(with: terms(next)) else { break }
            result.append((String(turn.asked.prefix(700)), String(turn.answer.prefix(900))))
            next = turn.asked
        }
        return result
    }
    /// What was said, oldest first, then the new one. The engine leaves out the oldest when it gets too much.
    nonisolated static func turns(rules: String, before: [(asked: String, answer: String)], now text: String) -> [LocalTurn] {
        var out = [LocalTurn(who: .system, text: rules)]
        for b in before.prefix(30).reversed() where !b.answer.isEmpty { out.append(LocalTurn(who: .owner, text: b.asked)); out.append(LocalTurn(who: .wingman, text: String(b.answer.prefix(1500)))) }
        out.append(LocalTurn(who: .owner, text: text))
        return out
    }
    struct Unverified: LocalizedError {
        var errorDescription: String? { "I can’t verify that with this model. Check the app before trying again." }
    }

    /// Only for generated prose. Device tools supply their own receipts.
    nonisolated static func unverified(_ text: String) -> Bool {
        let claim = #"(?:^|[.!?\n]\s*)(?:okay[,.]?\s+|sure[,.]?\s+|yes[,.]?\s+)?(?:i(?:['’]ve| have)?(?: just| already| now)? (?:sent|emailed|paid|booked|scheduled|transferred|published|ordered|deleted|opened|installed|posted|uploaded|cancell?ed|submitted|set (?:a |the |your )?(?:timer|alarm|reminder)|checked your (?:account|email|calendar|inbox)|can see your screen)|i(?:['’]ll| will) remind you|(?:your )?(?:payment|email|message|order|transfer|alarm|reminder|timer|meeting) (?:is |was |has been )?(?:now )?(?:confirmed|sent|scheduled|placed|set|successful|complete|went through))\b|^\s*(?:all )?done[.! ]*$"#
        return text.trimmingCharacters(in: .whitespacesAndNewlines).range(of: claim, options: [.regularExpression, .caseInsensitive]) != nil
    }

    static func ask(_ turns: [LocalTurn], _ source: Source, onText: @escaping @MainActor (String) -> Void) async throws -> String {
        var pending = "", rejected = false
        let receive: @MainActor (String) -> Void = { piece in
            guard !rejected else { return }
            pending += piece
            guard let end = pending.lastIndex(where: { ".!?\n".contains($0) }) else { return }
            let sentence = String(pending[...end])
            guard !unverified(sentence) else { rejected = true; return }
            onText(sentence)
            pending.removeSubrange(...end)
        }
        let answer: String
        if source == .computer { answer = try await HomeComputer.shared.answer(turns, onText: receive) }
        else { answer = try await LocalModels.shared.answer(turns, onText: receive) }
        try Task.checkCancellation()
        guard !rejected, !unverified(answer) else { throw Unverified() }
        if !pending.isEmpty { onText(pending) }
        return answer
    }
}

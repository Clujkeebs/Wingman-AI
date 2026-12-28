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
    struct Selection: Equatable {
        let source: Source
        let deviceID: String
        let address: String
        let computerModel: String
        let privateMode: Bool

        func available(installed: [String], computerReady: Bool) -> Bool {
            if source == .computer { return computerReady }
            return deviceID.isEmpty ? !installed.isEmpty : installed.contains(deviceID)
        }
    }
    static var selection: Selection {
        let computer = on && SharedConfig.defaults.bool(forKey: computerKey)
        return Selection(source: computer ? .computer : .device, deviceID: LocalModels.shared.chosen,
                         address: computer ? HomeComputer.shared.address : "",
                         computerModel: computer ? HomeComputer.shared.model : "", privateMode: on)
    }
    static var conversational: Bool { ready && (selection.source == .computer || !MiniAnswer.here) }
    static var ready: Bool {
        let models = LocalModels.shared
        return selection.available(installed: models.all.filter { models.states[$0.id] == .ready }.map(\.id),
                                   computerReady: HomeComputer.shared.ready)
    }
    static var name: String { name(selection.source) }
    static func name(_ s: Source) -> String {
        if s == .computer { return "My computer · " + HomeComputer.shared.model }
        return LocalModels.shared.automatic ? "Winglet Auto" : LocalModels.shared.current?.short ?? "Device tools"
    }
    static func source() async -> Source { selection.source }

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
    // This path can only produce text. An email draft, code block or pasted instruction
    // never goes back through the device action decoder.
    nonisolated static let writingRules = "You are a helpful writing assistant. Write the requested text in plain language. Be specific and concise. No tools or external access. Return only the draft, not JSON."
    nonisolated static func writing(_ input: String, previous: String? = nil) -> Bool {
        let words = input.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        func matches(_ pattern: String) -> Bool { words.range(of: pattern, options: .regularExpression) != nil }
        if matches(#"\b(?:actually stop|never ?mind|forget it|do not|don['’]t|my screen|my inbox|my calendar|my contacts|my files|latest|real.time|and (?:then )?(?:send|post|buy|publish|schedule|run|install))\b"#) { return false }
        if let previous, matches(#"^(?:(?:make|rewrite|translate) (?:it|that|this)|shorter|longer|more formal|more casual|try again)\b"#) {
            return writing(previous)
        }
        return matches(#"^(?:(?:can|could|would) you |please |help me )*(?:draft|write|rewrite|brainstorm|translate|summari[sz]e|shorten|proofread|rephrase|explain|outline|debug|refactor|plan|suggest|list ideas|correct my|say this|give me (?:\d+ |some )?(?:ideas|names|examples|[a-z]+ ideas)|make (?:this|it|a plan|a checklist|a draft)|create (?:a plan|a checklist|an outline)|how (?:can|do|would) i|what(?: is|['’]s) the difference)\b"#)
            && !matches(#"^(?:please )?(?:write|plan) .*\b(?:to my list|in my calendar|on my list|in reminders|in notes|to my reminders)\b"#)
    }

    nonisolated static func nextStep(_ why: String, request: String) -> String {
        switch why {
        case "screen": return "I don’t have a screen image here. Paste the text or describe the control you see."
        case "web": return "I don’t have live results on this device. Paste the source here and I can summarize it."
        case "files": return "Paste the part of the document you want me to work on."
        case "person": return "I haven’t sent or purchased anything. I can draft a message here for you to review."
        case "unsure":
            if request.localizedCaseInsensitiveContains("remind") { return "What should I remind you about, and when? Nothing was added." }
            return "I couldn’t match that to a device action. Try one step at a time or choose another AI."
        default: return "I couldn’t verify an answer locally. Try a shorter question or choose another AI."
        }
    }

    struct Unverified: LocalizedError {
        var errorDescription: String? { "I can’t verify that with this model. Check the app before trying again." }
    }

    /// Only for generated prose. Device tools supply their own receipts.
    nonisolated static func unverified(_ text: String) -> Bool {
        let claim = #"(?:^|[.!?\n]\s*)(?:okay[,.]?\s+|sure[,.]?\s+|yes[,.]?\s+)?(?:i(?:['’]ve| have)?(?: just| already| now)? (?:sent|emailed|paid|booked|scheduled|transferred|published|ordered|deleted|opened|installed|posted|uploaded|cancell?ed|submitted|set (?:a |the |your )?(?:timer|alarm|reminder)|checked your (?:account|email|calendar|inbox)|can see your screen)|i(?:['’]ll| will) remind you|(?:your )?(?:payment|email|message|order|transfer|alarm|reminder|timer|meeting) (?:is |was |has been )?(?:now )?(?:confirmed|sent|scheduled|placed|set|successful|complete|went through))\b|^\s*(?:all )?done[.! ]*$"#
        return text.trimmingCharacters(in: .whitespacesAndNewlines).range(of: claim, options: [.regularExpression, .caseInsensitive]) != nil
    }

    static func ask(_ turns: [LocalTurn], _ source: Source, writing: Bool = false, model: LocalModel? = nil, onText: @escaping @MainActor (String) -> Void) async throws -> String {
        var pending = "", rejected = false
        let receive: @MainActor (String) -> Void = { piece in
            guard !rejected else { return }
            pending += piece
            if writing && pending.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("{\"do\"") { rejected = true; return }
            guard let end = pending.lastIndex(where: { ".!?\n".contains($0) }) else { return }
            let sentence = String(pending[...end])
            guard !unverified(sentence) else { rejected = true; return }
            onText(sentence)
            pending.removeSubrange(...end)
        }
        let answer: String
        if source == .computer {
            guard selection.source == .computer else { throw CancellationError() }
            answer = try await HomeComputer.shared.answer(turns, onText: receive)
        }
        else { answer = try await LocalModels.shared.answer(turns, writing: writing, model: model, onText: receive) }
        try Task.checkCancellation()
        guard !answer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw LocalProblem.silent }
        guard !rejected, !unverified(answer) else { throw Unverified() }
        if !pending.isEmpty { onText(pending) }
        return answer
    }
}

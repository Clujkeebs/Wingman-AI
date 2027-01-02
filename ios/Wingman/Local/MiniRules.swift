// Between what the small model writes and what happens: src/core/mini.ts, the very same code that is tested and measured on the server's side,
// run by Apple's JavaScriptCore. It gets words and gives back what may be done; it can reach nothing on this device by itself.
import Foundation
import JavaScriptCore

@MainActor
final class MiniRules {
    static let shared = MiniRules()
    /// Winglet, the model all of this was measured with.
    nonisolated static let model = "winglet"
    nonisolated static let quick = "winglet-quick"
    nonisolated static func supports(_ id: String?) -> Bool { id == model || id == quick }

    struct Setup: Decodable { let system: String; let grammar: String; let limit: Double; let sayLimit: Double? }
    struct Step: Codable, Equatable { let `do`: String; let tool: String }
    enum Plan { case say(String), ask(String), pass(String), run([[String: Any]]) }

    private let js: JSContext?
    let setup: Setup?

    init(bundle: Bundle = .main) {
        guard let file = bundle.url(forResource: "mini", withExtension: "js"), let code = try? String(contentsOf: file, encoding: .utf8), let js = JSContext() else { js = nil; setup = nil; return }
        js.evaluateScript(code)
        self.js = js
        let said = js.evaluateScript("JSON.stringify(Mini.SETUP)")?.toString() ?? ""
        setup = try? JSONDecoder().decode(Setup.self, from: Data(said.utf8))
    }

    /// Everything goes in and comes out as JSON, so nothing of the app itself is ever within its reach.
    private func call(_ name: String, _ given: [Any]) -> Any? {
        guard let js, let data = try? JSONSerialization.data(withJSONObject: given), let text = String(data: data, encoding: .utf8) else { return nil }
        js.exception = nil
        js.setObject(text as NSString, forKeyedSubscript: "given" as NSString)
        let out = js.evaluateScript("JSON.stringify([Mini.\(name).apply(null, JSON.parse(given))])")?.toString() ?? ""
        guard js.exception == nil, let list = try? JSONSerialization.jsonObject(with: Data(out.utf8)) as? [Any] else { return nil }
        return list.first.flatMap { $0 is NSNull ? nil : $0 }
    }
    private static var now: Double { (Date().timeIntervalSince1970 * 1000).rounded() }
    private static var zone: String { TimeZone.current.identifier }

    /// What needs no model at all: sums, the clock, the calendar, lists, timers, sound. Nil: that is for a model.
    func withdrawn(_ text: String) -> String? {
        guard let result = call("checkIntent", [text]) as? String else { return "Couldn’t check this request. Please try again." }
        return result.isEmpty ? nil : result
    }
    func compare(_ kind: String, rows: [[String: Any]], budget: String) -> String {
        call("planDraft", [kind, rows, budget]) as? String ?? "Couldn’t compare these entries."
    }
    func planning(_ text: String) -> String {
        let extra = call("planningAdvice", [text]) as? String ?? ""
        return extra.isEmpty ? "" : " " + extra
    }
    func agentIntent(_ text: String) -> String { call("agentIntent", [text]) as? String ?? "work" }
    func holdCommand(_ text: String) -> String? { call("holdCommand", [text]) as? String }
    enum CodeRequest: String { case draft, execution }
    func codeRequest(_ text: String) -> CodeRequest? {
        guard let value = call("codeRequest", [text]) as? String else { return nil }
        return CodeRequest(rawValue: value)
    }
    enum Conversation: String { case question, lookup, access, other }
    func conversation(_ text: String) -> Conversation {
        Conversation(rawValue: call("conversation", [text]) as? String ?? "") ?? .other
    }
    /// Suggest only. A nil recommendation retains the existing default.
    func preferredSource(_ text: String) -> String? { call("preferredSource", [text]) as? String }
    func declinedSearch(_ text: String) -> Bool { (call("declinesLookup", [text]) as? Bool) ?? true }
    func privateTerms(_ text: String) -> Bool { (call("privateTerms", [text]) as? Bool) ?? true }
    func topic(_ text: String) -> String { call("topic", [text]) as? String ?? "" }
    func references(_ index: String, _ object: [String: Any]) -> [[String: String]]? {
        call("references", [index, object]) as? [[String: String]]
    }
    func first(_ text: String) -> Plan? { (call("first", [text, Self.now, Self.zone]) as? [String: Any]).map(read) }
    func followUp(_ text: String, asked: String, answer: String) -> String? {
        call("orderFollowUp", [text, asked, answer]) as? String
    }
    /// What it may do with that. `said`: the last things you said, the newest last.
    func plan(_ w: LocalEngine.Written, said: [String], answer: String) -> Plan {
        let pieces = w.pieces.map { ["text": $0.text, "sure": $0.sure.isFinite ? $0.sure : -99] as [String: Any] }
        return (call("judge", [w.raw, pieces, ["said": said, "answer": answer], Self.now, Self.zone]) as? [String: Any]).map(read) ?? .pass("unsure")
    }
    private func read(_ p: [String: Any]) -> Plan {
        switch p["do"] as? String {
        case "say": return .say(p["text"] as? String ?? "")
        case "ask": return .ask(p["text"] as? String ?? "")
        case "run": return .run(p["steps"] as? [[String: Any]] ?? [])
        default: return .pass(p["why"] as? String ?? "unsure")
        }
    }
    func told(_ step: [String: Any], _ result: Any) -> String { call("told", [step, JSONSerialization.isValidJSONObject([result]) ? result : "ok", Self.now, Self.zone]) as? String ?? "Done." }
    func match(_ title: String, _ rows: [[String: String]]) -> [String: String]? { call("match", [title, rows]) as? [String: String] }
    func sorry(_ why: String, _ alone: String) -> String { call("sorry", [why, alone]) as? String ?? "I can’t do that by myself on this device." }
    func sofar(_ raw: String) -> String { call("sofar", [raw]) as? String ?? "" }
    /// An answer from before, in the form it writes in.
    func form(_ answer: String) -> String { call("form", [answer]) as? String ?? "" }
    func undoes(_ text: String) -> Bool { call("undoes", [text]) as? Bool ?? false }
}

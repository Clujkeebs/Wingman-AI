// The work itself: what you asked as a headline, the steps in plain words, where Wingman is acting, then the answer.
import SwiftUI

struct StepLine: Equatable { let text: String; let at: Date }

/// What the owner may see of a step. Old brains and stored rows still carry plumbing; it is dropped here.
enum OwnerStep {
    static func shown(_ raw: String) -> String? {
        let t = raw.trimmingCharacters(in: .whitespacesAndNewlines), low = t.lowercased()
        guard !t.isEmpty, low != "working", low != "thinking", !t.contains("_"), !plumbing.contains(where: low.hasPrefix),
              low.firstMatch(of: /\b(tact|mcp|toolsearch)\b/) == nil else { return nil }
        return t
    }
    private static let plumbing = ["screen task", "screen read", "tap:", "recall", "remember:", "project list", "project upsert", "project run", "metric record",
                                   "report:", "recent tasks", "rule list", "rule propose", "heard “", "using chatgpt", "verifying the result", "reading controls",
                                   "checking the selected", "checking the text field", "inspecting the screen", "looking up saved", "planning the steps", "running a check"]
    static func shown(_ steps: [StepLine]) -> [StepLine] {
        steps.reduce(into: []) { out, s in
            if let t = shown(s.text), out.last?.text != t { out.append(StepLine(text: t, at: s.at)) }
        }
    }
}

extension Brain.Request {
    var running: Bool { !finished && !uncertain }
    var answer: String { reply.isEmpty ? (running ? "" : progress) : reply }
    /// A question has its own controls. The server's confirmation event
    /// carries no turn ID, so it cannot identify a specific response as held.
    var waitingLabel: String? {
        guard running, reply.isEmpty else { return nil }
        if capturing || onComputer || (!here.isEmpty && !here.hasPrefix("Screen")) { return progress }
        return OwnerStep.shown(progress) ?? "Working"
    }
    /// "9:41" today, "23 Dec" before that.
    var time: String {
        Calendar.current.isDateInToday(started) ? started.formatted(date: .omitted, time: .shortened) : started.formatted(.dateTime.day().month(.abbreviated))
    }
}

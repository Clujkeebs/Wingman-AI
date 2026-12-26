import SwiftUI

/// The owner can close both inputs locally, even offline and during speech.
/// A generation prevents an in-flight frame from returning after a close/reopen.
@MainActor
final class VisualPrivacy: ObservableObject {
    static let shared = VisualPrivacy()
    @Published private(set) var closed = ScreenLink.covered
    private(set) var generation = UUID()

    nonisolated static func command(_ text: String) -> Bool? {
        let words = text.lowercased().split(whereSeparator: { !$0.isLetter }).joined(separator: " ")
        switch words {
        case "close your eyes", "close eyes", "please close your eyes", "close your eyes please", "stop looking", "stop watching me", "look away", "shut your eyes", "can you close your eyes", "close its eyes": return true
        case "open your eyes", "open eyes", "please open your eyes", "open your eyes please", "you can look again": return false
        default: return nil
        }
    }

    @discardableResult func handle(_ text: String) -> Bool {
        guard let close = Self.command(WakeWords.strip(text)) else { return false }
        set(close)
        return true
    }

    func set(_ close: Bool) {
        generation = UUID()
        closed = close
        ScreenLink.cover(close)
        if close {
            Brain.shared.closeSight()
            AgentChat.cancelPictures()
            Eyes.shared.closeNow()
            Paper.shared.shown = false
            ScreenShare.shared.covered()
        } else {
            Task { await ScreenShare.shared.check() }
        }
        Haptics.tick()
        let status = close ? "Eyes closed. Camera and screen access are off." : "Eyes open. Only an active broadcast can show your screen."
        Brain.shared.notice = status
        if LiveCall.shared.active, Speech.When.current.allows(spoken: true) { Voice.shared.say(status) }
    }
}

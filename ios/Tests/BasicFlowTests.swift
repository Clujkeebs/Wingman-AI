import UIKit
import XCTest
@testable import Wingman

@MainActor
final class BasicFlowTests: XCTestCase {
    func testCallsStartOffAndOnlyDirectRequestsHangUp() {
        XCTAssertFalse(LiveCall().active)
        XCTAssertFalse(Bubble.shared.bubbleEnabled)
        XCTAssertTrue(LiveCall.endsCall("Hang up."))
        XCTAssertTrue(LiveCall.endsCall("End this call!"))
        XCTAssertFalse(LiveCall.endsCall("How do I hang up?"))
        XCTAssertFalse(LiveCall.endsCall("End the calendar meeting"))
    }

    func testOneWordCanInterruptAnActiveCallOnly() {
        XCTAssertTrue(Voice.canTakeTurn(live: true, followUp: false, text: "stop"))
        XCTAssertFalse(Voice.canTakeTurn(live: true, followUp: false, text: "   "))
        XCTAssertFalse(Voice.canTakeTurn(live: false, followUp: false, text: "send this email"))
        XCTAssertFalse(Voice.canTakeTurn(live: false, followUp: true, text: "yes"))
        XCTAssertTrue(Voice.canTakeTurn(live: false, followUp: true, text: "please continue"))
    }

    func testExplicitScreenQuestionWithoutBroadcastStaysLocal() {
        for question in ["What can you see on my screen?", "What’s on screen?", "Can you see my screen?", "Read my screen"] {
            XCTAssertTrue(ScreenGuide.requiresFrame(question), question)
        }
        for other in ["Can you see if the build finished?", "Lock my screen", "Share my screen", "Design a settings screen"] {
            XCTAssertFalse(ScreenGuide.requiresFrame(other), other)
        }
        let brain = Brain()
        guard !ScreenShare.shared.available, !ScreenLink.covered, !Fixture.on else { return }
        brain.say("What is on my screen?")
        XCTAssertTrue(brain.requests.first?.needsScreen == true)
        XCTAssertTrue(brain.requests.first?.finished == true)
        XCTAssertNil(brain.requests.first?.task)
    }

    func testScreenQuestionsNeedAnActiveBroadcast() {
        for question in ["Can you see my screen?", "What's on screen?", "What should I tap?", "What about now?", "Swap these coins", "Can you see it now?"] {
            XCTAssertTrue(ScreenGuide.requested(question, sharing: true), question)
            XCTAssertFalse(ScreenGuide.requested(question, sharing: false), question)
        }
        XCTAssertTrue(ScreenGuide.stops("Stop sharing my screen."))
        XCTAssertTrue(ScreenGuide.stops("Turn off screen sharing"))
        XCTAssertFalse(ScreenGuide.stops("How do I stop sharing?"))
        for other in ["Can you see if I have a meeting?", "Share my screen", "Stop sharing my screen", "Lock my screen", "Open Calendar", "Start the build", "What is this year's revenue?"] {
            XCTAssertFalse(ScreenGuide.requested(other, sharing: true), other)
        }
    }

    func testPrivacyCommandsAndDialer() {
        XCTAssertEqual(VisualPrivacy.command("Close your eyes."), true)
        XCTAssertEqual(VisualPrivacy.command("Open your eyes!"), false)
        XCTAssertNil(VisualPrivacy.command("What does open your eyes mean?"))
        XCTAssertNil(VisualPrivacy.command("Do not open your eyes"))
        XCTAssertEqual(CallsPage.dialURL("+1 (202) 555-0100")?.absoluteString, "tel:+12025550100")
        XCTAssertNil(CallsPage.dialURL("555-0100,123"))
        XCTAssertNil(CallsPage.dialURL("555*123#"))
        XCTAssertNil(CallsPage.dialURL("tel:1234"))
    }

    func testCursorDoesNotCrossWindowsOrMoveOffscreen() {
        let point = AgentTarget(["action": "click", "x": 0.34, "y": 0.66])
        XCTAssertEqual(point?.point, CGPoint(x: 0.34, y: 0.66))
        XCTAssertNil(AgentTarget(["action": "click", "x": 1.1, "y": 0.66]))
        XCTAssertNil(AgentTarget(["action": "open", "x": 0.34, "y": 0.66]))
    }

    func testWalletGuidanceUsesPositionsAndSuppressesSecrets() {
        let items = [ScreenGuide.Label(text: "Recovery phrase", x: 0.3, y: 0.9),
                     ScreenGuide.Label(text: "do not repeat these words", x: 0.4, y: 0.4),
                     ScreenGuide.Label(text: "Swap", x: 0.9, y: 0.1)]
        XCTAssertTrue(ScreenGuide.sensitive("Enter a verification code"))
        XCTAssertTrue(ScreenGuide.sensitive("My wallet"))
        let guide = ScreenGuide.local("Swap these coins", items)
        XCTAssertTrue(guide.local)
        XCTAssertTrue(guide.text.contains("bottom right"))
        XCTAssertFalse(guide.text.contains("repeat"))
        XCTAssertFalse(ScreenGuide.local("What do you see?", items).text.contains("repeat"))
        XCTAssertTrue(ScreenGuide.local("Where is Swap?", []).text.contains("can’t identify"))
    }

    func testBlankAndUnreadableFramesDoNotInventControls() async {
        let labels = await ScreenGuide.labels(Data([1, 2, 3]))
        XCTAssertTrue(labels.isEmpty)
        XCTAssertTrue(ScreenGuide.local("Can you see it?", labels).text.contains("couldn’t read"))
        let done = ScreenGuide.Label(text: "Done", x: 0.1, y: 0.95)
        XCTAssertTrue(ScreenGuide.local("Where is Done?", [done]).text.contains("top left"))
    }

    func testFailedVoiceDoesNotSelectAnotherVoice() {
        XCTAssertEqual(ServerVoice.route(selected: true, privateReply: false, connected: true), .server)
        XCTAssertEqual(ServerVoice.route(selected: true, privateReply: true, connected: true), .text)
        XCTAssertEqual(ServerVoice.route(selected: true, privateReply: false, connected: false), .text)
        XCTAssertEqual(ServerVoice.route(selected: false, privateReply: true, connected: false), .device)
    }

    func testStoppedRowIgnoresLateReplies() {
        let b = Brain()
        b.requests = [.init(id: "old", text: "test", codex: false, task: 99, here: "Screen")]
        b.cancelCurrent()
        b.handle(["type": "delta", "task": 99, "text": "late"])
        b.handle(["type": "done", "task": 99, "say": "late", "ok": true])
        XCTAssertEqual(b.requests.first?.reply, "Stopped.")
        XCTAssertFalse(b.requests.contains(where: \.running))
    }
}

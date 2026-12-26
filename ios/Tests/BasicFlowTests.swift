import XCTest
@testable import Wingman

@MainActor
final class BasicFlowTests: XCTestCase {
    func testCallsStartOffAndOnlyDirectRequestsHangUp() {
        XCTAssertFalse(SkyLive().active)
        XCTAssertFalse(Bubble.shared.bubbleEnabled)
        XCTAssertTrue(SkyLive.endsCall("Hang up."))
        XCTAssertTrue(SkyLive.endsCall("End Sky Live!"))
        XCTAssertFalse(SkyLive.endsCall("How do I hang up?"))
        XCTAssertFalse(SkyLive.endsCall("End the calendar meeting"))
    }

    func testOneWordCanInterruptAnActiveCallOnly() {
        XCTAssertTrue(Voice.canTakeTurn(live: true, followUp: false, text: "stop"))
        XCTAssertFalse(Voice.canTakeTurn(live: true, followUp: false, text: "   "))
        XCTAssertFalse(Voice.canTakeTurn(live: false, followUp: false, text: "send this email"))
        XCTAssertFalse(Voice.canTakeTurn(live: false, followUp: true, text: "yes"))
        XCTAssertTrue(Voice.canTakeTurn(live: false, followUp: true, text: "please continue"))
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

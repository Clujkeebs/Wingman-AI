// Who does what, in words that need nothing else, and what Wingman may open by itself.
import XCTest
@testable import Wingman

@MainActor
final class WhoTests: XCTestCase {
    private func agent(_ more: [String: Any]) -> AgentItem { AgentItem(["slug": "scout", "name": "Scout", "status": "idle"].merging(more) { $1 })! }

    func testEachAgentSaysWhatItDoes() {
        XCTAssertEqual(agent(["status": "working", "step": "Comparing three stores"]).line, "Comparing three stores")
        XCTAssertEqual(agent(["status": "waiting"]).line, "Waits for your answer")
        XCTAssertEqual(agent(["status": "paused"]).line, "Paused")
        XCTAssertEqual(agent(["last": ["who": "agent", "text": "It is down\nto $479."]]).line, "It is down to $479.")
        XCTAssertEqual(agent([:]).line, "Nothing to do right now")
        let next = Calendar.current.date(byAdding: .minute, value: 1, to: Date())!
        XCTAssertTrue(agent(["last": ["who": "owner", "text": "Look again"], "next": next.timeIntervalSince1970 * 1000]).line.hasPrefix("Next: "))
    }

    func testHowLongItHasBeenAtIt() {
        let now = Date()
        XCTAssertEqual(Doing.spell(now.addingTimeInterval(-20), now: now), ""); XCTAssertEqual(Doing.spell(now.addingTimeInterval(-250), now: now), "4 min")
        XCTAssertEqual(Doing.spell(now.addingTimeInterval(-7500), now: now), "2 h 5 min"); XCTAssertEqual(Doing.spell(nil, now: now), "")
        XCTAssertNotNil(agent(["status": "working", "since": now.timeIntervalSince1970 * 1000]).since)
    }

    func testARoomOnlyOpensWhenThereIsSomethingToSee() {
        let stage = Stage(), quiet = agent([:]), browsing = agent(["browser": ["url": "https://a.example", "title": "A"]]), closed = agent(["browser": ["url": "https://a.example", "title": "A", "closed": true]])
        XCTAssertFalse(stage.room([quiet]), "the talk has the page to itself")
        stage.corner = .things; XCTAssertTrue(stage.room([]))
        stage.corner = .day; stage.at = .agent("scout"); XCTAssertFalse(stage.room([quiet])); XCTAssertTrue(stage.room([browsing])); XCTAssertFalse(stage.room([closed]))
        stage.at = .new; XCTAssertFalse(stage.room([browsing])); stage.at = .settings; XCTAssertTrue(stage.room([]))
    }

    func testTheMapOfTheScreenStaysBetweenTwoSteps() {
        let stage = Stage(), aim = Aim(x: 0.5, y: 0.5, aspect: 1.4, pressed: true, boxes: [])
        XCTAssertFalse(stage.acting); stage.acts(aim, running: true); XCTAssertTrue(stage.acting); stage.acts(nil, running: true); XCTAssertTrue(stage.acting, "between two steps")
        XCTAssertTrue(stage.room([])); stage.acts(aim, running: false); XCTAssertFalse(stage.acting)
    }

    func testOnlyPlacesAreOpened() {
        for good in ["https://a.example/x?y=1", "ebay://", "sms:+15550100&body=hi", "maps://?daddr=x"] { XCTAssertTrue(Opener.may(URL(string: good)!), good) }
        for bad in ["javascript:alert(1)", "wingman://connect?url=x", "ictrl://start", "file:///etc/hosts", "data:text/html,x"] { XCTAssertFalse(Opener.may(URL(string: bad)!), bad) }
        XCTAssertTrue(DeviceTools.can.contains("open"))
    }

    func testYourCalendarIsNotShownBeforeYouSaySo() {
        let was = UserDefaults.standard.object(forKey: "todayHere"); defer { UserDefaults.standard.set(was, forKey: "todayHere") }
        UserDefaults.standard.removeObject(forKey: "todayHere"); XCTAssertFalse(TodayFeed().on)
    }

    func testACardThatNamesAnAgent() {
        XCTAssertEqual(ShownCard(["id": 1, "card": ["kind": "agent", "slug": "scout"]])?.what, .agent("scout")); XCTAssertNil(ShownCard(["id": 1, "card": ["kind": "agent"]]))
    }

    /// A run that ended without a result never reads as done.
    func testStoppedIsNotDone() {
        var row: [String: Any] = ["slug": "scout", "name": "Scout", "status": "idle", "last": ["who": "agent", "text": "I stopped: the page did not load.", "ts": 1.0]]
        XCTAssertEqual(AgentItem(row)!.line, "I stopped: the page did not load.")
        row["failed"] = true
        XCTAssertEqual(AgentItem(row)!.line, "Stopped: the page did not load.")
    }
    func testDialsStayInTheirRange() {
        XCTAssertEqual(Dials.aim(from: 0.9, to: nil, by: 0.3), 1)
        XCTAssertEqual(Dials.aim(from: 0.1, to: nil, by: -0.3), 0)
        XCTAssertEqual(Dials.aim(from: 0.5, to: 0.25, by: 0), 0.25)
    }
}

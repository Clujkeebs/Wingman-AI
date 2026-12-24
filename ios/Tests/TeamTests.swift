import XCTest
@testable import Wingman

/// What the server says about agents, notices and reminders, and what this device makes of it.
@MainActor
final class TeamTests: XCTestCase {
    private func agent(_ more: [String: Any] = [:]) -> AgentItem {
        AgentItem(["slug": "scout", "name": "Scout", "status": "idle", "kind": "agent", "role": "Watch prices"].merging(more) { _, new in new })!
    }
    private func notice(_ more: [String: Any] = [:]) -> NoticeItem {
        NoticeItem(["id": 4, "title": "Done", "kind": "done"].merging(more) { _, new in new })!
    }

    func testAnAgentSaysInOneLineWhatItIsDoing() {
        XCTAssertEqual(agent().line, "Watch prices", "a new one shows its job")
        XCTAssertEqual(agent(["status": "working", "step": "Reading 3 pages"]).line, "Reading 3 pages")
        XCTAssertEqual(agent(["status": "working", "step": "mcp__tact__start"]).line, "Working", "no tool names")
        XCTAssertEqual(agent(["status": "waiting"]).line, "Needs your OK")
        XCTAssertEqual(agent(["last": ["who": "agent", "text": "It is **$479** now."]]).line, "It is $479 now.")
        XCTAssertEqual(agent(["last": ["who": "owner", "text": "Check again"]]).line, "You: Check again")
        XCTAssertEqual(agent(["last": ["who": "note", "text": "[internal]"]]).line, "Watch prices", "Wingman’s own notes stay out")
        XCTAssertNil(AgentItem(["name": "No slug"]))
    }

    func testACodingSessionLinksToItsBranch() {
        XCTAssertEqual(agent(["kind": "code", "repo": "a/b", "branch": "wingman/x"]).page?.absoluteString, "https://github.com/a/b/tree/wingman/x")
        XCTAssertNil(agent(["repo": "a/b"]).page)
    }

    func testNotesToAnAgentAreNotPartOfTheConversation() {
        XCTAssertNil(AgentMessage(["id": 1, "who": "note", "text": "The owner said yes"]))
        XCTAssertEqual(AgentMessage(["id": 2, "who": "owner", "text": "Hi"])?.mine, true)
    }

    func testHomeShowsEachThingOnce() {
        let names: Set<String> = ["scout"]
        XCTAssertTrue(notice().onHome(agents: names))
        XCTAssertFalse(notice(["agent": "scout"]).onHome(agents: names), "its row says so already")
        XCTAssertTrue(notice(["agent": "scout", "kind": "problem"]).onHome(agents: names))
        XCTAssertFalse(notice(["approval": "a3", "kind": "needs"]).onHome(agents: names), "the question above the input says so")
        XCTAssertFalse(notice(["seen": 1]).onHome(agents: names))
    }

    func testNotificationsOfferTheRightAnswer() {
        XCTAssertEqual(Notify.category(notice(["kind": "idea"]), several: false), "idea")
        XCTAssertEqual(Notify.category(notice(["agent": "scout"]), several: false), "agent")
        XCTAssertEqual(Notify.category(notice(["kind": "remind"]), several: false), "remind")
        XCTAssertEqual(Notify.category(notice(["kind": "idea"]), several: true), "news")
        XCTAssertTrue(Notify.shows(category: "remind", active: true), "a timer rings while you look at Wingman too")
    }

    func testARemindersNameIsItsMoment() {
        let r = ReminderItem(["id": 7, "at": 1_800_000_000_000.0, "text": "tea", "kind": "timer"])!
        XCTAssertEqual(r.key, "remind-7-1800000000"); XCTAssertEqual(r.title, "Time’s up"); XCTAssertEqual(r.body, "tea")
        XCTAssertFalse("remind-71-1".hasPrefix(ReminderItem.prefix(7)))
    }

    func testAnAgentsQuestionHoldsNothingUp() {
        XCTAssertTrue(PendingConfirm(id: "a12", text: "", because: []).lasting)
        XCTAssertFalse(PendingConfirm(id: "abc12", text: "", because: []).lasting)
        XCTAssertFalse(PendingConfirm(id: "c1", text: "", because: []).lasting)
    }

    func testOnlySignInsThatWorkAreAskedFor() {
        let list = [Service(id: "github", name: "GitHub", what: "", state: "blocked"), Service(id: "notion", name: "Notion", what: "", state: "available"),
                    Service(id: "composio", name: "Mail", what: "", state: "connected"), Service(id: "tact", name: "Tact", what: "", state: "available")]
        XCTAssertEqual(ConnectCard.missing(list).map(\.id), ["tact"])
        XCTAssertEqual(ConnectCard.missing([]), [], "nothing before the server has answered")
    }

    func testQuietHoursReadLikeAClock() {
        XCTAssertEqual(Prefs.night("22-8"), "10 PM to 8 AM"); XCTAssertEqual(Prefs.night("0-9"), "Midnight to 9 AM"); XCTAssertEqual(Prefs.night("off"), "Off")
        XCTAssertEqual(Prefs.nights("23-6").last, "23-6")
    }
}

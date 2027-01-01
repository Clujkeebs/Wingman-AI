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
        XCTAssertEqual(agent().line, "Nothing to do right now")
        XCTAssertEqual(agent(["status": "working", "step": "Reading 3 pages"]).line, "Reading 3 pages")
        XCTAssertEqual(agent(["status": "working", "step": "mcp__tact__start"]).line, "Working", "no tool names")
        XCTAssertEqual(agent(["status": "waiting"]).line, "Waits for your answer")
        XCTAssertEqual(agent(["last": ["who": "agent", "text": "It is **$479** now."]]).line, "It is $479 now.", "a reply alone does not certify completion")
        XCTAssertEqual(agent(["last": ["who": "owner", "text": "Check again"]]).line, "Nothing to do right now", "your own words are not what it did")
        XCTAssertEqual(agent(["last": ["who": "note", "text": "[internal]"]]).line, "Nothing to do right now", "Wingman’s own notes stay out")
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
        let now = Date()
        XCTAssertTrue(notice().inTalk(now)); XCTAssertTrue(notice(["agent": "scout"]).inTalk(now), "a helper reports in the talk")
        XCTAssertFalse(notice(["approval": "a3", "kind": "needs"]).inTalk(now), "the question itself is there"); XCTAssertFalse(notice(["kind": "idea", "idea": true]).inTalk(now), "an offer is a question")
        XCTAssertTrue(notice(["agent": "looking-ahead", "kind": "needs"]).inTalk(now), "a question that needs words stands nowhere else")
        XCTAssertFalse(notice(["seen": 1, "ts": now.timeIntervalSince1970 * 1000 - 3 * 86_400_000]).inTalk(now), "old news leaves"); XCTAssertTrue(notice(["seen": 1, "ts": now.timeIntervalSince1970 * 1000]).inTalk(now))
    }

    func testOpeningMainChatDoesNotReadAgentOrGroupUpdates() {
        let feed = HomeFeed()
        let agent = notice(["id": 2, "agent":"elite-coder"])
        let group = notice(["id": 3, "group":"shop"])
        let approval = notice(["id":4, "agent":"elite-coder", "approval":"a3", "kind":"needs"])
        let pick = notice(["id":5, "agent":"elite-coder","kind":"needs","options":["one","two"]])
        feed.notices = [agent,group,approval,pick,notice(["id": 1])]
        XCTAssertEqual(feed.news.map(\.id), [1])
        XCTAssertEqual(feed.notices.filter { !$0.seen }.count, 5)
        XCTAssertTrue(pick.asksToPick)
        XCTAssertFalse(approval.inMainChat(Date()))
    }

    func testLiveWorkNeverBecomesAnotherAgentsOrAnUnfinishedCheckmark() {
        let brain = Brain()
        let a = agent(["status":"working","run":71,"step":"Searching sources"])
        let b = agent(["status":"working","run":72,"slug":"writer"])
        @MainActor func step(_ id: Int, _ phase: String, _ text: String, _ timestamp: Double) {
            brain.handle(["type":"step","kind":"tool","qid":id,"phase":phase,"text":text,"ts":timestamp])
        }
        step(71,"doing","Searching sources",1000)
        step(72,"doing","Editing the app",1100)
        XCTAssertEqual(brain.activity(a),"Searching sources")
        XCTAssertEqual(Doing.of(b,brain),"Editing the app")
        XCTAssertNil(brain.jobSteps[71])
        step(71,"done","Found two sources",1400)
        step(71,"doing","Delayed event",1200)
        XCTAssertNil(brain.activity(a))
        XCTAssertEqual(brain.activity(b),"Editing the app")
        XCTAssertEqual(brain.jobSteps[71]?.map(\.text),["Found two sources"])
        step(72,"quiet","Working",1500)
        XCTAssertNil(brain.activity(b))
        step(72,"doing","mcp__gmail__search_threads",1600)
        XCTAssertNil(brain.activity(b))
        XCTAssertNil(brain.jobSteps[72])
        brain.handle(["type":"step","qid":72,"text":"Comparing stores","ts":1700.0])
        XCTAssertEqual(brain.activity(b),"Comparing stores")
        brain.handle(["type":"step","qid":72,"kind":"text","text":"I plan to compare them.","ts":1800.0])
        XCTAssertEqual(brain.activity(b),"Comparing stores")
        XCTAssertNil(brain.jobSteps[72])
        step(72,"done","Compared three stores",1900)
        XCTAssertNil(brain.activity(b))
        XCTAssertEqual(brain.jobSteps[72]?.map(\.text),["Compared three stores"])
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

    func testQuietHoursReadLikeAClock() {
        XCTAssertEqual(Prefs.night("22-8"), "10 PM to 8 AM"); XCTAssertEqual(Prefs.night("0-9"), "Midnight to 9 AM"); XCTAssertEqual(Prefs.night("off"), "Off")
        XCTAssertEqual(Prefs.nights("23-6").last, "23-6")
    }

    func testAnAgentsQuestionIsFoundByWhoAsksAndSaidWithoutItsName() {
        let q = PendingConfirm(["id": "a3", "text": "Scout: Send it to Dana", "agent": "scout", "from": "Scout"])!
        XCTAssertEqual(q.agent, "scout"); XCTAssertEqual(q.plain, "Send it to Dana")
        XCTAssertEqual(PendingConfirm(["id": "c1", "text": "Note: ok"])?.plain, "Note: ok")
    }

    func testQuestionsOnTheServerJoinAndLeaveTheOnesHere() {
        let held = PendingConfirm(id: "c1", text: "Buy", because: []), old = PendingConfirm(id: "a1", text: "Old", because: []), new = PendingConfirm(id: "a2", text: "New", because: [])
        XCTAssertEqual(PendingConfirm.merged([held, old], server: [new]).map(\.id), ["c1", "a2"])
        XCTAssertEqual(PendingConfirm.merged([held], server: [held, new]).map(\.id), ["c1", "a2"])
    }

    func testOnlyWhatRangAndWasNotShownHereRingsLater() {
        let at = Date().timeIntervalSince1970 * 1000
        let list = [notice(["id": 1, "ts": at, "sent": 1]), notice(["id": 2, "ts": at, "sent": 0]), notice(["id": 3, "ts": at, "sent": 1, "approval": "a9", "kind": "needs"]), notice(["id": 4, "ts": at, "sent": 1, "seen": 1]), notice(["id": 5, "ts": at, "sent": 1])]
        XCTAssertEqual(Notify.missed(list, shown: ["1"]).map(\.id), [3, 5])
        XCTAssertEqual(Notify.missed(list, shown: ["1", "a9"]).map(\.id), [5], "that question has rung already")
        XCTAssertEqual(Notify.remember(["2", "1"], in: ["1"]), ["1", "2"])
    }

    func testASessionKnowsItsTimeAndItsBreak() {
        let start = Date(timeIntervalSince1970: 1_000_000), ms = 1_000_000_000.0, minute = 60_000.0
        let row: [String: Any] = ["on": true, "goal": "Essay", "started": ms, "until": ms + 50 * minute, "rest": 0, "today": 75 * minute, "streak": 3, "watching": true]
        let lock = LockState(row)!
        XCTAssertEqual(lock.done(start.addingTimeInterval(25 * 60)), 0.5, accuracy: 0.001); XCTAssertEqual(lock.done(start.addingTimeInterval(9999)), 1)
        XCTAssertFalse(lock.resting(start)); XCTAssertEqual(lock.record, "1 h 15 min today, 3 days in a row")
        XCTAssertTrue(LockState(row.merging(["rest": ms + 5 * minute]) { _, new in new })!.resting(start)); XCTAssertNil(LockState(nil))
        XCTAssertEqual(LockState.words(45 * 60), "45 min"); XCTAssertEqual(LockState().record, "")
        XCTAssertEqual(ReminderItem(["id": 1, "at": ms, "text": "Essay", "kind": "lock"])?.title, "Session done")
    }

    func testAMixedVoiceIsWrittenAndReadBack() {
        var mix = VoiceMix(); mix.share = 45; mix.speed = 110
        XCTAssertEqual(mix.id, "mix:am_puck+af_heart:45:110"); XCTAssertEqual(VoiceMix(mix.id), mix); XCTAssertNil(VoiceMix("am_puck"))
        XCTAssertEqual(VoiceMix.paced("am_puck", 100), "am_puck"); XCTAssertEqual(VoiceMix.paced("am_puck", 85), "mix:am_puck+am_puck:0:85")
        XCTAssertEqual(VoiceMix.paced(mix.id, 90), "mix:am_puck+af_heart:45:99"); XCTAssertEqual(VoiceMix.paced("own:3:x", 90), "own:3:x")
        XCTAssertEqual(VoiceNames.title("am_puck"), "Puck"); XCTAssertEqual(VoiceNames.title(mix.id), "Your mix")
    }

    func testOwnAisAreReadWithoutTheirKeys() {
        let ai = OwnAi(["id": 1, "preset": "openai", "name": "OpenAI", "model": "m", "key": "…abcd", "ok": false, "why": "OpenAI didn’t accept the key.", "agents": false])
        XCTAssertEqual(ai?.key, "…abcd"); XCTAssertEqual(ai?.ok, false); XCTAssertEqual(ai?.speaks, true); XCTAssertNil(OwnAi(["id": 1]))
        XCTAssertEqual(AiPreset(["id": "groq", "name": "Groq", "keys": "https://console.groq.com/keys"])?.keys?.host(), "console.groq.com"); XCTAssertNil(AiPreset(["id": "other", "name": "Your own server", "keys": ""])?.keys)
    }

    func testAnAnswerAtHomeKnowsWhatWasSaid() {
        let before = [(asked: "second", answer: "b"), (asked: "failed", answer: ""), (asked: "first", answer: "a")]
        let turns = LocalAnswer.turns(rules: "r", before: before, now: "third")
        XCTAssertEqual(turns.map(\.text), ["r", "first", "a", "second", "b", "third"]); XCTAssertEqual(turns.map(\.who), [.system, .owner, .wingman, .owner, .wingman, .owner])
    }

    func testATapInTheBrowserIsAPlaceOnThePage() {
        XCTAssertEqual(BrowserFeed.place(CGPoint(x: 50, y: 25), in: CGSize(width: 200, height: 100)), [0.25, 0.25]); XCTAssertEqual(BrowserFeed.place(CGPoint(x: -5, y: 400), in: CGSize(width: 200, height: 100)), [0, 1]); XCTAssertNil(BrowserFeed.place(.zero, in: .zero))
        XCTAssertEqual(agent(["browser": ["url": "https://example.com/a", "title": "A page"]]).browserTitle, "A page"); XCTAssertNil(agent(["browser": NSNull()]).browserURL)
    }

    func testTodayShowsWhatIsNextAndNothingElse() {
        var utc = Calendar(identifier: .gregorian); utc.timeZone = TimeZone(identifier: "UTC")!
        let now = Date(timeIntervalSince1970: 1_800_014_400), h = 3600.0 // noon
        func item(_ id: String, _ hours: Double?, event: Bool = false) -> TodayItem { TodayItem(id: id, title: id, at: hours.map { now.addingTimeInterval($0 * h) }, event: event) }
        let all = [item("tonight", 8), item("no time", nil), item("over", -1, event: true), item("tomorrow", 13), item("late", -20), item("soon", 1, event: true), item("months ago", -900), item("later", 9)]
        XCTAssertEqual(TodayItem.pick(all, now: now, calendar: utc).map(\.id), ["late", "soon", "tonight"])
        // Due today without a time: not late, after what has a time, and never in the way of the next appointment.
        let day = [1, 2, 3].map { TodayItem(id: "day \($0)", title: "day \($0)", at: now.addingTimeInterval(-12 * h), event: false, whole: true) }
        XCTAssertEqual(TodayItem.pick(day + [item("dentist", 1, event: true), item("tonight", 8)], now: now, calendar: utc).map(\.id), ["dentist", "tonight", "day 1"])
        XCTAssertFalse(day[0].late(now, calendar: utc)); XCTAssertEqual(day[0].when(now, calendar: utc), "Today"); XCTAssertTrue(day[0].late(now.addingTimeInterval(24 * h), calendar: utc))
        XCTAssertEqual(TodayItem.pick([item("a", -3), item("b", -4), item("c", -5), item("dentist", 1, event: true)], now: now, calendar: utc).map(\.id), ["c", "b", "dentist"])
        XCTAssertTrue(item("late", -20).late(now)); XCTAssertFalse(item("over", -1, event: true).late(now)); XCTAssertEqual(DeviceTools.date("2027-01-15T12:00:00Z"), Date(timeIntervalSince1970: 1_800_014_400)); XCTAssertNil(DeviceTools.date("tomorrow"))
    }

    func testWhatWingmanRemindsOfIsSomethingToDoToo() {
        var utc = Calendar(identifier: .gregorian); utc.timeZone = TimeZone(identifier: "UTC")!
        let now = Date(timeIntervalSince1970: 1_800_014_400), h = 3600.0 // noon
        func ring(_ id: Int, _ text: String, _ hours: Double, _ kind: String = "reminder", _ schedule: String = "") -> ReminderItem? {
            ReminderItem(["id": id, "at": (now.timeIntervalSince1970 + hours * h) * 1000, "text": text, "kind": kind, "schedule": schedule])
        }
        let rings = [ring(1, "Ship the card", 24), ring(2, "Pasta", 0.1, "timer"), ring(3, "Stretch", 3, "reminder", "daily 15:00"), ring(4, "call Mom", 2)].compactMap { $0 }
        let day = [TodayItem(id: "a", title: "Dentist", at: now.addingTimeInterval(h), event: true), TodayItem(id: "b", title: "Call mom", at: now.addingTimeInterval(4 * h), event: false)]
        let all = TodayItem.together(day, rings, calendar: utc)
        XCTAssertEqual(all.map(\.title), ["Dentist", "Call mom", "Ship the card"])
        XCTAssertEqual(all.last?.own, 1); XCTAssertNil(day[0].own)
        XCTAssertTrue(all.last?.when(now, calendar: utc).hasPrefix("Tomorrow, ") ?? false)
        XCTAssertEqual(TodayItem(id: "w", title: "w", at: now.addingTimeInterval(20 * h), event: false, whole: true).when(now, calendar: utc), "Tomorrow")
    }

    func testAComputerComesInWithSixDigits() {
        XCTAssertEqual(ComputerItem.code("482 913"), "482913"); XCTAssertEqual(ComputerItem.code("482-913"), "482913")
        for wrong in ["", "48291", "4829134", "abc def"] { XCTAssertNil(ComputerItem.code(wrong), wrong) }
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertEqual(ComputerItem(["id": 3, "name": "Chrome on Windows", "last": 1_799_999_000_000.0])?.state(now), "In use")
        XCTAssertTrue(ComputerItem(["id": 3, "name": "Chrome on Windows", "last": 1_799_000_000_000.0])?.state(now).hasPrefix("Last here") ?? false)
        XCTAssertNil(ComputerItem(["name": "no number"]))
    }

    func testAGuestIsInvitedHereOrPaused() {
        let now = Date(timeIntervalSince1970: 1_800_000_000), ms = 1_800_000_000_000.0
        XCTAssertEqual(Guest(["id": 1, "name": "Dana"])?.state(now), "Invited"); XCTAssertEqual(Guest(["id": 1, "name": "Dana", "joined": ms, "last": ms - 5000])?.state(now), "Here now")
        XCTAssertEqual(Guest(["id": 1, "name": "Dana", "joined": ms, "blocked": 1])?.state(now), "Paused"); XCTAssertNil(Guest(["name": "x"]))
    }

    func testButtonsSayWhatTheyDo() {
        for (q, yes) in [("Send “Running late” to Matt", "Send it"), ("Put the new product page live", "Put it live"), ("Buy the iPad Air for $479 at Northgate", "Buy it"), ("Delete 14 old mails", "Delete it"), ("Is this the right address?", "Yes, do it")] {
            XCTAssertEqual(Answer.yes(q), yes, q)
        }
        XCTAssertEqual(Answer.asked("Put the page live"), "Put the page live?"); XCTAssertEqual(Answer.asked("Really?"), "Really?"); XCTAssertEqual(Answer.asked("Three mails wait."), "Three mails wait.")
    }

    func testTheShapeFollowsTheWindow() {
        XCTAssertTrue(Page(width: 1180, height: 776).three); XCTAssertFalse(Page(width: 820, height: 1130).three); XCTAssertTrue(Page(width: 820, height: 1130).two)
        XCTAssertFalse(Page(width: 1024, height: 1320).three); XCTAssertFalse(Page(width: 393, height: 760).two)
        XCTAssertFalse(Page(width: 683, height: 512).two, "too low for a room above the talk"); XCTAssertTrue(Page(width: 800, height: 820).two)
    }

    func testARecordingKnowsWhoItIsFor() {
        let stage = Stage()
        stage.hearing = "scout"; stage.starts("tap")
        XCTAssertEqual(stage.hearing, "scout", "you tapped its button")
        stage.starts("wake")
        XCTAssertNil(stage.hearing, "“Hey Wingman” is for Wingman, whoever you talked to before")
        XCTAssertFalse(stage.heard("text Dana")); XCTAssertEqual(stage.takeBefore(), "")
    }

    func testHandingSomethingOverHappensOnce() {
        let item = TodayItem(id: "1", title: "Send the invoice to Lena", at: nil, event: false), feed = HomeFeed.shared, there = feed.agents
        defer { feed.agents = there }
        feed.agents = []; XCTAssertFalse(TodayFeed.shared.handed(item))
        feed.agents = [agent(["role": "Get this done for the owner, as far as it can be done without them, and tell them the result: Send the invoice to Lena"])]
        XCTAssertTrue(TodayFeed.shared.handed(item), "an agent has it already")
    }

    func testTheDiscShowsWhatIsLeft() {
        let r = CGRect(x: 0, y: 0, width: 100, height: 100)
        XCTAssertTrue(Slice(part: 1).path(in: r).contains(CGPoint(x: 90, y: 50)))
        XCTAssertFalse(Slice(part: 0.25).path(in: r).contains(CGPoint(x: 90, y: 50)), "gone clockwise from the top"); XCTAssertTrue(Slice(part: 0.25).path(in: r).contains(CGPoint(x: 30, y: 30)))
    }
}

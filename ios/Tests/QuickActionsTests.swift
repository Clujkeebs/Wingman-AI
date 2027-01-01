import XCTest
@testable import Wingman

final class QuickActionsTests: XCTestCase {
    func testMissionChoicesAndLegacyBody() throws {
        let raw: [[String: Any]] = [
            ["id":"debug","title":"Debug","detail":"Reproduce first"],
            ["id":"debug","title":"Duplicate","detail":"duplicate"],
            ["id":"off","title":"Off","detail":"reserved"],
            ["id":"bad link","title":"Bad","detail":"not allowed"]
        ]
        let skills = MissionSkill.catalog(raw)
        XCTAssertEqual(skills.map(\.id), ["debug"])
        let start = Date(timeIntervalSince1970: 1_773_000_000)
        let day = MissionSkill.day(from: start)
        XCTAssertEqual(day.timeIntervalSince(start), 86_400)
        let body = try XCTUnwrap(MissionSkill.request("  Fix the editor  ", until: day, launch: false, review: true, method: "debug", available: skills))
        XCTAssertEqual(body["method"] as? String, "debug")
        XCTAssertEqual(body["review"] as? Bool, true)
        XCTAssertEqual(body["until"] as? String, day.ISO8601Format())
        XCTAssertEqual(body["what"] as? String, "Fix the editor")
        let legacy = try XCTUnwrap(MissionSkill.request("Do this", until: nil, launch: false, review: false, method: "auto", available: []))
        XCTAssertEqual(Set(legacy.keys), ["what"])
        for invalid in ["off", "debug", "unexpected"] {
            XCTAssertNil(MissionSkill.request("Verify the plan", until: nil, launch: false, review: false, method: invalid, available: []))
        }
        XCTAssertNil(MissionSkill.request(String(repeating: "🐦", count: 301), until: nil, launch: false, review: false, method: "auto", available: skills))
        XCTAssertEqual(AgentGoal(["what": "Check this", "state":"on", "method":"debug"])?.method, "debug")
        XCTAssertNil(AgentGoal(["what": "Check this", "state":"on"])?.method)
    }

    func testMissionRefMatchesOnlyTheIntendedStartAndStop() throws {
        let id = UUID()
        let body = try XCTUnwrap(MissionSkill.request("Test the app", until: nil, launch: false, review: false, method: "auto", available: [], ref: id))
        XCTAssertEqual(body["ref"] as? String, id.uuidString.lowercased())
        let row: [String: Any] = ["what":"Test the app", "state":"on", "since":42]
        let live = try XCTUnwrap(AgentGoal(row.merging(["ref":id.uuidString]) { _, b in b }))
        let changed = AgentGoal(row.merging(["ref":UUID().uuidString]) { _, b in b })
        XCTAssertNil(live.stopSuffix(ifCurrent: changed))
        XCTAssertNil(live.stopSuffix(ifCurrent: nil))
        XCTAssertNil(live.stopSuffix(ifCurrent: AgentGoal(row)))
        XCTAssertEqual(live.stopSuffix(ifCurrent: live), "/goal/" + id.uuidString.lowercased())
        XCTAssertNil(AgentGoal(row.merging(["ref":"invalid/path"]) { _, b in b }))
        XCTAssertEqual(AgentGoal(row)?.stopSuffix(ifCurrent: AgentGoal(row)), "/goal")
    }

    func testAnimalStylesRoundTripWithoutChangingLegacyPayload() throws {
        let style = ["shape":"owl", "kin":"cobalt", "accent":"sun", "motion":"calm"]
        let bird = try XCTUnwrap(Bird(style))
        XCTAssertEqual(bird.payload(styled: true), style)
        XCTAssertEqual(bird.payload(styled: false), ["shape":"owl", "kin":"cobalt"])
        XCTAssertEqual(Bird(bird.row)?.motion, .natural)
        XCTAssertNil(Bird(["shape":"pip", "accent":"unknown"])?.accent)
        XCTAssertEqual(Bird(["shape":"pip", "motion":"unknown"])?.motion, .natural)
    }

    func testAnimalMotionSmoothnessAndInactivity() {
        for mode in AnimalMotion.allCases {
            for mask in 0..<16 {
                let current = mode.animates(active: mask & 1 > 0, working: mask & 2 > 0, reduced: mask & 4 > 0, fixture: mask & 8 > 0)
                XCTAssertEqual(current, mode != .still && mask == 3)
            }
            var previous = AnimalPose.frame(0, motion: mode)
            var blink = false
            for tick in 1...1200 {
                let pose = AnimalPose.frame(Double(tick) / 60, motion: mode)
                XCTAssertTrue((-11...0).contains(pose.angle))
                XCTAssertTrue((0...1.45).contains(pose.lift))
                XCTAssertTrue((0...1).contains(pose.lid))
                XCTAssertLessThan(hypot(pose.gaze.x, pose.gaze.y), 0.38)
                XCTAssertLessThan(hypot(pose.gaze.x - previous.gaze.x, pose.gaze.y - previous.gaze.y), 0.075)
                XCTAssertLessThan(abs(pose.angle - previous.angle), 2)
                if mode == .still { XCTAssertEqual(pose, .focused) }
                if pose.lid < 0.12 { blink = true }
                previous = pose
            }
            XCTAssertEqual(blink, mode != .still)
        }
    }

    func testMenuScopesAndSavedTemplates() throws {
        let saved = try XCTUnwrap(ChatSkill.builtIns.first { $0.title == "Debug a failure" })
        let all = ["Saved", "Work", "Everyday", "Create"].flatMap { ChatSkill.filtered("", pins: [saved.id], section: $0) }
        XCTAssertEqual(all.count, ChatSkill.builtIns.count)
        XCTAssertEqual(Set(all.map(\.id)), Set(ChatSkill.builtIns.map(\.id)))
        XCTAssertEqual(ChatSkill.filtered("Failure debug", pins: [saved.id], section: "Saved").map(\.id), [saved.id])
        let menu = [QuickItem(.models, "Models & sign-in", "cpu"), QuickItem(.board, "Team", "bird")]
        XCTAssertEqual(QuickItem.matches(menu, "Winglet offline").map(\.id), [.models])
        XCTAssertEqual(QuickItem.matches([QuickItem(.tact, "Tact", "brain")], "resume").map(\.id), [.tact])
        XCTAssertEqual(QuickItem.matches(menu, "mission").map(\.id), [.board])
        XCTAssertEqual(SettingsEntry.groups(guest: false, alone: false, search: "ChatGPT sign-in").flatMap(\.pages).map(\.id), ["ais"])
        XCTAssertTrue(SettingsEntry.groups(guest: false, alone: true, search: "memory").isEmpty)
        XCTAssertEqual(SettingsEntry.groups(guest: false, alone: false, search: "Tact").flatMap(\.pages).map(\.id), ["connections"])
    }

    func testSearchAndKeyboard() {
        let rows = [QuickItem(.models, "Your AIs", "cpu", "ChatGPT · Qwen"), QuickItem(.calls, "Calls", "phone")]
        XCTAssertEqual(QuickItem.matches(rows, "qwen YOUR").map(\.id), [.models])
        XCTAssertEqual(QuickItem.matches(rows, "unknown").count, 0)
        XCTAssertEqual(QuickItem.moved(0, -1, 2), 1)
        XCTAssertEqual(QuickItem.moved(1, 1, 2), 0)
        XCTAssertEqual(QuickItem.moved(1, -1, 0), 0)
        XCTAssertEqual(Set(ChatSkill.builtIns.map(\.id)).count, ChatSkill.builtIns.count)
        XCTAssertEqual(ReplyName.label("Free AI"), "Kilo · free")
        XCTAssertEqual(ReplyName.label("codex"), "ChatGPT")
    }

    @MainActor func testPlannerResumesInOriginalScopeOnly() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let first = DraftBook(directory: root)
        var draft = DraftPlan()
        draft.entries[0].name = "Ticket"
        draft.entries[0].amount = "45"
        draft.entries[0].fees = "3.50"
        try first.storePlan(draft, kind: .trip)
        draft.entries[0].fees = "backup code SAMPLE"
        XCTAssertThrowsError(try first.storePlan(draft, kind: .trip))
        draft.entries[0].fees = "0"
        draft.entries[0].name = "secret key: SAMPLE"
        XCTAssertThrowsError(try first.storePlan(draft, kind: .trip))
        XCTAssertTrue(MiniRules.shared.declinedSearch("Seattle offline only"))
        XCTAssertFalse(MiniRules.shared.declinedSearch("Seattle hotels"))
        let saved = try XCTUnwrap(DraftBook(directory: root).readPlan(.trip))
        XCTAssertTrue(MiniRules.shared.compare("trip", rows: saved.entries.map(\.row), budget: "").contains("$48.50"))
        XCTAssertNil(try first.readPlan(.shopping))
        XCTAssertNil(try DraftBook(directory: root.appendingPathComponent("other")).readPlan(.trip))
        try first.storePlan(nil, kind: .trip)
        XCTAssertNil(try first.readPlan(.trip))
    }

    @MainActor func testLaterDoesNotAnswer() async {
        var sent = 0
        let q = Question(id: "1", from: "Scout", agent: nil, text: "Publish?", detail: "", yes: "Yes", no: "No",
                         accept: { sent += 1 }, refuse: { sent += 1 }, always: { sent += 1 })
        let folds = FoldedQuestions()
        folds.toggle(q)
        XCTAssertTrue(folds.contains("1", "Publish?"))
        XCTAssertFalse(folds.contains("1", "A new question?"))
        folds.toggle(q)
        XCTAssertFalse(folds.contains("1", "Publish?"))
        XCTAssertEqual(sent, 0)
    }

    func testLocalWritingDoesNotRouteRealActionsToTheWriter() {
        for s in ["Write a checklist for the store", "Can you draft an email about my order?", "Summarize this: open Safari", "Write Python code to sort names", "Make this friendlier: I’m busy"] {
            XCTAssertTrue(LocalAnswer.writing(s), s)
        }
        for s in ["Send the quote", "Write a note and send it", "Open Safari", "What is on my screen?", "Check my inbox", "Remind me to write a letter", "Write milk on my list"] {
            XCTAssertFalse(LocalAnswer.writing(s), s)
        }
        XCTAssertTrue(LocalAnswer.writing("Make it shorter", previous: "Write a short story"))
        XCTAssertFalse(LocalAnswer.writing("Make it shorter", previous: "Open the clock"))
    }

    func testNoReceiptForGeneratedLocalProse() {
        for claim in ["I’ve just sent the message.", "Okay, I paid the invoice.", "Your reminder has been set.", "Done.", "I can see your screen.", "Got it. I’ll remind you tomorrow."] {
            XCTAssertTrue(LocalAnswer.unverified(claim), claim)
        }
        for safe in ["I can't send that.", "You can set a timer.", "I wrote a draft.", "I haven't paid it.", "Try saying “I sent it” instead."] {
            XCTAssertFalse(LocalAnswer.unverified(safe), safe)
        }
        let earlier = [(asked: "Plan a menu", answer: "How many people?")]
        XCTAssertTrue(LocalAnswer.related(earlier, to: "Open Calendar").isEmpty)
        XCTAssertEqual(LocalAnswer.related(earlier, to: "Four people").count, 1)
    }

    func testRelevantHistoryForOnDeviceModels() {
        let past = [(asked: "Plan a menu", answer: "Try soup"), (asked: "Promote bass lessons", answer: "Post a flyer")]
        XCTAssertTrue(LocalAnswer.related(past, to: "How does photosynthesis work?").isEmpty)
        XCTAssertEqual(LocalAnswer.related(past, to: "Make it shorter").map(\.asked), ["Plan a menu"])
        XCTAssertEqual(LocalAnswer.related(past, to: "Revise my menu").count, 1)
    }

    func testUpdateVerifiesResultBeforeReplacingAnything() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let base = dir.appendingPathComponent("base"), patch = dir.appendingPathComponent("update"), out = dir.appendingPathComponent("new")
        try Data([1, 2, 3, 4]).write(to: base)
        let delta = Data("WLD1".utf8) + Data([6, 0, 0, 0, 99, 100, 98, 102, 1, 0])
        try delta.write(to: patch)
        let checksum = "df3f619804a92fdb4057192dc43dd748ea778adc52bc498ce80524c014b81119"
        XCTAssertThrowsError(try WingletUpdate.restore(base: base, patch: patch, output: out, bytes: 4, expected: "wrong"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: out.path))
        try WingletUpdate.restore(base: base, patch: patch, output: out, bytes: 4, expected: checksum)
        XCTAssertEqual(try Data(contentsOf: out), Data(count: 4))
        XCTAssertEqual(try Data(contentsOf: base), Data([1, 2, 3, 4]))
    }
}

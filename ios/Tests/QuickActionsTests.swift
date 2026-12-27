import XCTest
@testable import Wingman

final class QuickActionsTests: XCTestCase {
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

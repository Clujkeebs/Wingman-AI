import XCTest
@testable import Wingman

@MainActor
final class SpeechStreamTests: XCTestCase {
    func testSentencesComeOutAsTheyFinish() {
        var feed = SentenceFeed()
        XCTAssertEqual(feed.add("It is 3"), [])
        XCTAssertEqual(feed.add(".5 degrees. Dr"), ["It is 3.5 degrees."])
        XCTAssertEqual(feed.add(". Lee called"), [], "a title is not the end of a sentence")
        XCTAssertEqual(feed.add("! Call back"), ["Dr. Lee called!"])
        XCTAssertEqual(feed.rest(), "Call back")
        XCTAssertEqual(SpeechText.sentences("1. Milk\n2. Eggs"), ["1. Milk", "2. Eggs"])
        XCTAssertEqual(SpeechText.sentences("See this.\n```\na. b. c.\n```\nDone."), ["See this.", "```\na. b. c.\n```", "Done."])
    }

    func testLongTextIsCutToFit() {
        let parts = SpeechText.chunks(String(repeating: "word ", count: 300))
        XCTAssertTrue(parts.count > 1 && parts.allSatisfy { $0.count <= 400 })
        XCTAssertEqual(parts.joined(separator: " ").split(separator: " ").count, 300, "nothing is lost")
        XCTAssertTrue(SpeechText.chunks(String(repeating: "x", count: 1500)).allSatisfy { $0.count <= 400 })
    }

    func testAnAnswerIsNeverSaidTwice() {
        var a = AnswerSpeech()
        XCTAssertEqual(a.stream("It is sunny. Take a "), ["It is sunny."])
        XCTAssertEqual(a.finish("It is sunny. Take a hat."), ["Take a hat."])
        var tool = AnswerSpeech()
        tool.alreadySaid("Opening it now.")
        XCTAssertEqual(tool.finish("Opening it now."), [])
        var plain = AnswerSpeech()
        XCTAssertEqual(plain.finish("Opening Calculator."), ["Opening Calculator."])
        XCTAssertEqual(plain.finish("On it."), [])
    }

    func testTextBeforeAToolIsDropped() {
        var a = AnswerSpeech()
        XCTAssertEqual(a.stream("Let me look"), [])
        a.workStarted()
        XCTAssertEqual(a.stream("You have two meetings. "), ["You have two meetings."])
        XCTAssertEqual(a.finish("You have two meetings."), [])
    }

    func testALongAnswerPointsToTheScreenOnce() {
        var a = AnswerSpeech()
        let text = (0..<30).map { "This is sentence number \($0). " }.joined()
        let said = a.stream(text)
        XCTAssertEqual(said.last, AnswerSpeech.more)
        XCTAssertLessThanOrEqual(said.dropLast().joined().count, AnswerSpeech.limit)
        XCTAssertEqual(a.finish(text), [])
    }

    func testTheEndOfACommand() {
        let t = Date(timeIntervalSince1970: 0)
        var e = Endpointer()
        e.begin(at: t)
        XCTAssertFalse(e.finished(at: t + 5), "nothing said yet")
        e.hear(0.5, at: t + 1)
        XCTAssertTrue(e.heard("open notes", at: t + 1))
        XCTAssertFalse(e.heard("open notes", at: t + 1.2), "unchanged words do not start the wait again")
        e.hear(0.01, at: t + 1.3)
        XCTAssertFalse(e.finished(at: t + 1.5))
        XCTAssertTrue(e.finished(at: t + 1.61))
        _ = e.heard("open notes and", at: t + 1.2)
        XCTAssertFalse(e.finished(at: t + 1.9), "it clearly goes on")
        XCTAssertTrue(e.finished(at: t + 2.21))
    }

    func testJobStepsInBothShapes() throws {
        let new = try XCTUnwrap(Brain.JobStep(["type": "step", "qid": 7, "kind": "tool", "text": "Reading", "ts": 2000.0]))
        XCTAssertEqual(new.kind, "tool"); XCTAssertEqual(new.at, Date(timeIntervalSince1970: 2))
        let old = try XCTUnwrap(Brain.JobStep(["type": "step", "qid": 7, "text": "Reading"]))
        XCTAssertEqual(old.kind, "step")
        XCTAssertNil(Brain.JobStep(["type": "step", "task": 7, "text": "Reading"]))
    }

    func testOnlyAWaveIsPlayed() {
        XCTAssertFalse(ServerVoice.isWave(Data("{\"error\":\"not ready\"}".utf8)))
        XCTAssertTrue(ServerVoice.isWave(Data("RIFF".utf8) + Data(count: 60)))
    }
}

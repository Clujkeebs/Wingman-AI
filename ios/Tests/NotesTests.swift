import XCTest
@testable import Wingman

final class NotesTests: XCTestCase {
    /// The recognizer gives the whole text again and again, with changes at its end. Every word ends up in a line, once.
    func testARoomIsCutIntoLines() {
        var r = RoomWords()
        XCTAssertEqual(r.hear("so the", closed: false), [])
        XCTAssertEqual(r.tail, "so the")
        XCTAssertEqual(r.hear("So the booth costs four hundred.", closed: true), ["So the booth costs four hundred."])
        XCTAssertEqual(r.hear("So the booth costs four hundred. That's a lot", closed: false), [])
        XCTAssertEqual(r.tail, "That's a lot")
        XCTAssertEqual(r.roll(), "That's a lot", "a new recognition loses nothing")
        XCTAssertNil(r.roll())
        XCTAssertEqual(r.hear("Something new", closed: true), ["Something new"])
    }
    func testALongSpeechWithoutAPauseIsCutAtSentences() {
        let words = String(repeating: "one two three four five six seven eight nine ten. ", count: 30).split(separator: " ")
        var r = RoomWords(), out: [String] = []
        for i in stride(from: 3, through: words.count, by: 3) { out += r.hear(words.prefix(i).joined(separator: " "), closed: false) }
        out += r.hear(words.joined(separator: " "), closed: true)
        XCTAssertEqual(out.joined(separator: " "), words.joined(separator: " "))
        XCTAssertGreaterThan(out.count, 4)
        XCTAssertTrue(out.allSatisfy { $0.hasSuffix(".") })
    }

    func testANewStretchInThePlaceOfTheLastOne() {
        var r = RoomWords()
        _ = r.hear("First we talk about the hall.", closed: true)
        XCTAssertEqual(r.hear("First we talk about the hall. I think we should go.", closed: true), ["I think we should go."])
        XCTAssertEqual(r.hear("First we talk about the hall. I think we can", closed: false), [])
        XCTAssertEqual(r.tail, "I think we can", "it opens the same and is new, and nothing from before comes again")
        var s = RoomWords()
        _ = s.hear("That is a lot of money.", closed: true)
        XCTAssertEqual(s.hear("That is a lot of", closed: false), [])
        XCTAssertEqual(s.tail, "", "the same one, a word shorter")
    }
    @MainActor func testShortWordsAreAboutTheNotes() {
        for s in ["stop", "Stop everything."] { XCTAssertEqual(Notes.order(s), .all, s) }
        for s in ["stop taking notes", "Stop the meeting notes", "The meeting’s over.", "class is over", "please stop recording"] { XCTAssertEqual(Notes.order(s), .stop, s) }
        for s in ["pause", "hold on", "pause the notes"] { XCTAssertEqual(Notes.order(s), .pause, s) }
        for s in ["continue", "resume", "go on with the notes"] { XCTAssertEqual(Notes.order(s), .resume, s) }
        for s in ["never mind", "stop the music", "what did they just say", "my speech is done", "take notes"] { XCTAssertNil(Notes.order(s), s) }
    }

    private func note(_ more: [String: Any] = [:]) -> Note? {
        Note(["id": "n1", "title": "Booth", "at": 1_798_000_000_000.0, "secs": 1500, "state": "ready", "sum": ["gist": "The booth is taken.", "decided": ["Blue banner"],
              "tasks": [["what": "Call the printer", "who": "Lena", "due": "2099-01-12", "quote": "I'll call him", "state": "open"], ["what": "Pay", "due": "2001-01-01", "state": "added"]]]].merging(more) { $1 })
    }
    func testTheServersNotesAreRead() throws {
        let n = try XCTUnwrap(note())
        XCTAssertEqual(n.tasks.map(\.what), ["Call the printer", "Pay"])
        XCTAssertTrue(n.tasks[0].under.hasPrefix("Lena, "))
        XCTAssertNotNil(n.tasks[0].rings)
        XCTAssertNil(n.tasks[1].rings, "a day that is over rings for nothing")
        XCTAssertTrue(n.when.hasSuffix("25 minutes"))
        XCTAssertNil(Note(["title": "without a name"]))
    }
    func testWhatIsSentOnHasTheShortVersionFirst() throws {
        let text = try XCTUnwrap(note()).shared
        XCTAssertTrue(text.hasPrefix("Booth\n"))
        XCTAssertTrue(text.contains("Decided\n- Blue banner"))
        XCTAssertTrue(text.contains("- Call the printer (Lena, "))
        let bare = try XCTUnwrap(note(["sum": [:] as [String: Any], "lines": [["t": 1, "text": "Only this."]]])).shared
        XCTAssertTrue(bare.hasSuffix("Only this."), "without a short version the words themselves")
    }
    func testANoticeKnowsWhichNotesItIsAbout() {
        XCTAssertEqual(NoticeItem(["id": 1, "title": "Your notes are ready", "key": "notes:abc"])?.notes, "abc")
        XCTAssertEqual(NoticeItem(["id": 1, "title": "Your notes are ready", "notes": "abc"])?.notes, "abc")
        XCTAssertEqual(NoticeItem(["id": 1, "title": "Mail", "key": "mail"])?.notes, "")
    }
    @MainActor func testTheTimeStandsStillWhileItIsPaused() {
        let start = Date(timeIntervalSince1970: 1000)
        var l = Notes.Live(id: "a", at: start, title: "", since: start)
        XCTAssertEqual(l.secs(start.addingTimeInterval(90)), 90)
        l.before = 90; l.since = nil; l.paused = true
        XCTAssertEqual(l.secs(start.addingTimeInterval(500)), 90)
    }
}

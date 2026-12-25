import XCTest
@testable import Wingman

/// What needs real photos is tried by the app itself (PhotoCheck in Fixture.swift): the simulator allows a test none.
@MainActor
final class LibraryTests: XCTestCase {
    func testAWordIsLookedForUnderApplesNames() {
        XCTAssertEqual(Gaze.words("the red Cars"), ["red", "car"])
        XCTAssertEqual(Gaze.words("my puppy"), ["dog"])
        XCTAssertEqual(Gaze.names(for: ["dog"], among: ["dog", "hot_dog", "hunting_dog", "cat"]), ["dog", "hunting_dog"])
        XCTAssertTrue(Gaze.names(for: ["charizard"], among: ["dog", "cat"]).isEmpty)
    }
    func testAListIsFoundHoweverItIsCalled() { // the same names as on the server
        XCTAssertEqual(DeviceTools.listKey("Groceries"), DeviceTools.listKey("grocery list"))
        XCTAssertEqual(DeviceTools.listKey("Gifts"), "gift")
        XCTAssertEqual(DeviceTools.listKey("Bus"), "bus")
    }
    func testItsVoiceIsWhatWasAskedFor() async throws {
        let d = UserDefaults.standard, keys = ["speechVoice", "serverVoice", Speech.paceKey, "speakWhen"], was = keys.map { d.object(forKey: $0) }
        defer { for (key, old) in zip(keys, was) { if let old { d.set(old, forKey: key) } else { d.removeObject(forKey: key) } } }
        keys.forEach(d.removeObject(forKey:))
        let before = try await Dials.turn("voice", [:]) as? [String: Any]
        XCTAssertEqual(before?["voice"] as? String, "am_puck")
        XCTAssertEqual(before?["pace"] as? Int, 100)
        let now = try await Dials.turn("voice", ["voice": "af_heart", "pace": 85, "speak": "never"]) as? [String: Any]
        XCTAssertEqual(now?["voice"] as? String, "af_heart")
        XCTAssertEqual(now?["pace"] as? Int, 85)
        XCTAssertEqual(now?["speak"] as? String, "never")
        XCTAssertFalse(Speech.When.current.allows(spoken: true))
        let far = try await Dials.turn("voice", ["pace": 300]) as? [String: Any]
        XCTAssertEqual(far?["pace"] as? Int, 130)
    }
    func testAFileNameStaysInItsFolder() {
        XCTAssertEqual(Handing.safe("../../Library/x.pdf"), "x.pdf")
        XCTAssertEqual(Handing.safe(".."), "file")
        XCTAssertEqual(Handing.safe("Flyer, blue.pdf"), "Flyer, blue.pdf")
    }
    func testDaysComeAsTheServerWritesThem() {
        XCTAssertEqual(Library.day("2026-12-19T05:00:00.000Z"), Library.day("2026-12-19T05:00:00Z"))
        XCTAssertNil(Library.day(""))
    }
    func testACardOfPhotosIsRead() {
        let card = ShownCard(["id": 1, "card": ["kind": "photos", "ids": ["a", "b"], "count": 26]])
        XCTAssertEqual(card?.what, .photos(["a", "b"], count: 26))
        XCTAssertNil(ShownCard(["id": 1, "card": ["kind": "photos", "ids": []]]))
    }

    /// Photos and Vision wait for helpers of their own. Looked at on the threads all tasks share, a few at once stopped the whole app for good.
    func testLookingAtManyPhotosNeverStandsStill() async {
        let seen = await withTaskGroup(of: Bool.self) { group in
            for _ in 0..<24 {
                group.addTask(priority: .userInitiated) {
                    await Gaze.apart(20, else: false) {
                        let helper = DispatchSemaphore(value: 0)
                        Task.detached { helper.signal() }
                        helper.wait()
                        return true
                    }
                }
            }
            var n = 0
            for await yes in group where yes { n += 1 }
            return n
        }
        XCTAssertEqual(seen, 24)
    }
    func testAPictureThatNeverAnswersIsLetGo() async {
        let start = Date(), never = DispatchSemaphore(value: 0)
        let said = await Gaze.apart(0.3, else: "none") { () -> String in never.wait(); return "late" }
        XCTAssertEqual(said, "none")
        XCTAssertLessThan(Date().timeIntervalSince(start), 5)
        never.signal() // its answer comes too late now, and must not end the app
        try? await Task.sleep(for: .milliseconds(200))
    }
}

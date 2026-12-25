import Photos
import Vision
import XCTest
@testable import Wingman

/// The workflow runs these a second time once the simulator's photos are allowed; the first time what needs them is skipped.
@MainActor
final class LibraryTests: XCTestCase {
    private func allowed() throws {
        let now = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        try XCTSkipUnless(now == .authorized || now == .limited, "photos aren’t allowed here: \(now.rawValue)")
    }
    private func add(_ words: String) async throws {
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 900, height: 600)).image { c in
            UIColor.white.setFill()
            c.fill(CGRect(x: 0, y: 0, width: 900, height: 600))
            (words as NSString).draw(at: CGPoint(x: 60, y: 240), withAttributes: [.font: UIFont.boldSystemFont(ofSize: 84), .foregroundColor: UIColor.black])
        }
        try await PHPhotoLibrary.shared().performChanges { _ = PHAssetChangeRequest.creationRequestForAsset(from: picture) }
    }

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
    func testTheyAreFoundByKindAndDay() async throws {
        try allowed()
        for kind in ["photo", "screenshot", "video", "selfie", "favorite"] { // a rule iOS doesn’t know would end the app here
            XCTAssertGreaterThanOrEqual(Library.matching(["from": "2020-01-01T00:00:00.000Z", "to": "2099-01-01T00:00:00.000Z"], kind: kind).count, 0, kind)
        }
        try await add("Hello")
        let last = try await Library.run(["do": "find", "kind": "photo", "last": 1]) as? [String: Any], item = (last?["items"] as? [[String: Any]])?.first
        XCTAssertEqual(last?["count"] as? Int, 1)
        XCTAssertLessThan(abs((item?["at"] as? Double ?? 0) / 1000 - Date().timeIntervalSince1970), 120)
        let old = try await Library.run(["do": "find", "kind": "photo", "to": "1990-01-01T00:00:00.000Z"]) as? [String: Any]
        XCTAssertEqual(old?["count"] as? Int, 0)
        let id = try XCTUnwrap(item?["id"] as? String), asset = try XCTUnwrap(PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject)
        let big = await PhotoTaker.picture(asset, side: 1800, whole: true)
        XCTAssertGreaterThan(big?.size.width ?? 0, 500)
    }
    func testWhatIsWrittenInOneIsFound() async throws {
        try allowed()
        try await add("Charizard 4/102")
        let ask = VNRecognizeTextRequest(), blank = UIGraphicsImageRenderer(size: CGSize(width: 60, height: 60)).image { _ in }
        try XCTSkipIf((try? VNImageRequestHandler(cgImage: XCTUnwrap(blank.cgImage)).perform([ask])) == nil, "this simulator can’t read pictures")
        let said = try await Library.run(["do": "find", "about": "charizard"]) as? [String: Any]
        XCTAssertGreaterThan(said?["looked"] as? Int ?? 0, 0)
        XCTAssertEqual(said?["count"] as? Int, 1)
    }
}

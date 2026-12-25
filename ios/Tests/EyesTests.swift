import UIKit
import XCTest
@testable import Wingman

/// When the camera takes the next picture by itself, and what is kept of it.
final class EyesTests: XCTestCase {
    /// A table, and something on it.
    private func view(_ thing: UInt8? = nil, at x: Int = 10, light: Int = 0) -> [UInt8] {
        (0..<Stillness.high).flatMap { y in (0..<Stillness.wide).map { c in
            let on = thing != nil && (6..<18).contains(y) && (x..<x + 10).contains(c)
            return UInt8(clamping: Int(on ? thing! : 90 + UInt8((c + y) % 5)) + light)
        } }
    }
    /// How often it takes one while this is seen for so long, ten times a second.
    private func watch(_ s: inout Stillness, _ t: inout Double, _ seconds: Double, _ picture: (Int) -> [UInt8]) -> Int {
        var taken = 0
        for i in 0..<Int(seconds * 10) { t += 0.1; if s.see(picture(i), at: t) { taken += 1 } }
        return taken
    }

    func testEachNewThingIsTakenOnce() {
        var s = Stillness(), t = 0.0
        XCTAssertEqual(watch(&s, &t, 2) { _ in self.view(220) }, 1, "what already lies there")
        XCTAssertEqual(watch(&s, &t, 5) { _ in self.view(220) }, 0, "and not again")
        XCTAssertEqual(watch(&s, &t, 1) { i in self.view(220, at: (i * 5) % 20) }, 0, "nothing while it moves")
        XCTAssertEqual(watch(&s, &t, 2) { _ in self.view(20) }, 1, "the next one")
    }
    func testAnEmptyTableIsAskedAboutOnce() {
        var s = Stillness(), t = 0.0
        XCTAssertEqual(watch(&s, &t, 1) { _ in self.view() }, 1)
        s.nothingThere()
        for shade: UInt8 in [220, 30, 180] {
            XCTAssertEqual(watch(&s, &t, 0.4) { i in self.view(shade, at: (i * 7) % 20) }, 0)
            XCTAssertEqual(watch(&s, &t, 1) { _ in self.view(shade) }, 1)
            XCTAssertEqual(watch(&s, &t, 0.4) { i in self.view(shade, at: (i * 7) % 20) }, 0)
            XCTAssertEqual(watch(&s, &t, 1) { _ in self.view() }, 0, "the table again")
        }
    }
    func testLightAndAWobbleAreNothingNew() {
        var s = Stillness(), t = 0.0
        XCTAssertEqual(watch(&s, &t, 1) { _ in self.view(200) }, 1)
        XCTAssertEqual(watch(&s, &t, 3) { i in self.view(200, light: i % 2 * 8) }, 0)
        s.again()
        XCTAssertEqual(watch(&s, &t, 1) { _ in self.view(200) }, 1, "unless it is asked to look again")
    }
    func testSomethingUnreadableIsNotTakenWithoutEnd() {
        var s = Stillness(), t = 0.0
        XCTAssertEqual(watch(&s, &t, 1) { _ in self.view(200) }, 1)
        s.unread()
        XCTAssertEqual(watch(&s, &t, 60) { _ in self.view(200) }, 0, "it only lies there")
        XCTAssertEqual(watch(&s, &t, 0.4) { i in self.view(200, at: (i * 7) % 20) }, 0)
        XCTAssertEqual(watch(&s, &t, 1) { _ in self.view(200) }, 1, "turned, it may be readable now")
    }

    func testThePictureIsCutToTheThing() throws {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let data = UIGraphicsImageRenderer(size: CGSize(width: 1000, height: 500), format: format).jpegData(withCompressionQuality: 0.9) { c in UIColor.brown.setFill(); c.fill(CGRect(x: 0, y: 0, width: 1000, height: 500)) }
        let part = try XCTUnwrap(Pictures.cut(data, [0.5, 0.2, 0.2, 0.6]))
        XCTAssertEqual(part.size.width, 280, accuracy: 2); XCTAssertEqual(part.size.height, 340, accuracy: 2)
        XCTAssertEqual(try XCTUnwrap(Pictures.cut(data, [])).size.width, 1000, accuracy: 1)
        XCTAssertEqual(try XCTUnwrap(Pictures.cut(data, [0.9, 0.9, 0.4, 0.4])).size.width, 140, accuracy: 2, "never past the edge")
        XCTAssertNil(Pictures.cut(Data([1, 2, 3]), []))
    }

    @MainActor func testAnEntryKnowsItsPicture() throws {
        let m = try XCTUnwrap(Mini(["slug": "cards", "title": "Cards", "fields": [["key": "name", "label": "Name", "type": "text"]], "show": ["title": "name"], "rows": [["id": 3, "pic": "ab12cd34", "box": [0.1, 0.2, 0.3, 0.4], "data": ["name": "Mew"]], ["id": 2, "data": ["name": "Typed in"]]]]))
        XCTAssertEqual(m.rows[0].pic, "ab12cd34"); XCTAssertEqual(m.rows[0].box, [0.1, 0.2, 0.3, 0.4])
        XCTAssertEqual(m.rows[1].pic, ""); XCTAssertEqual(m.rows[1].box, [])
    }
}

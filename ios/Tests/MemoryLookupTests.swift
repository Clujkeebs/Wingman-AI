import XCTest
@testable import Wingman

@MainActor
final class MemoryLookupTests: XCTestCase {
    private func sample() throws -> MemoryLookup.Page {
        try XCTUnwrap(MemoryLookup.Page.parse([
            "facts": [
                ["id": 5, "body": "Zürich meeting", "revision": "personal:current"],
                ["id": 6, "body": "I like 京都駅"]
            ],
            "lessons": [["id": 5, "body": "Use the ferry"]]
        ]))
    }

    func testOlderServerFiltersLoadedListWithoutIssuingAQuery() throws {
        var lookup = MemoryLookup()
        lookup.replace(try sample(), supportsFind: false)
        lookup.text = "MEETing  zurich"
        XCTAssertEqual(lookup.visible.facts.map(\.id), ["fact5"])
        XCTAssertNil(lookup.begin())
        XCTAssertNotNil(lookup.hint)
        lookup.text = "京都"
        XCTAssertEqual(lookup.visible.facts.map(\.id), ["fact6"])
        lookup.text = "ferry"
        XCTAssertEqual(lookup.visible.lessons.map(\.id), ["lesson5"])
        lookup.text = " "
        XCTAssertEqual(lookup.visible.facts.count, 2)
        XCTAssertNil(lookup.begin())
    }

    func testSearchUsesBodyAndOnlyOnSubmission() throws {
        var lookup = MemoryLookup()
        lookup.replace(try sample(), supportsFind: true)
        lookup.text = "  amber & teal  "
        XCTAssertNil(lookup.pending)
        let request = try XCTUnwrap(lookup.begin())
        XCTAssertEqual(request.path, "/v1/context/find")
        XCTAssertEqual(request.payload, ["query":"amber & teal"])
        XCTAssertNil(lookup.begin())
        let legacy = try XCTUnwrap(MemoryLookup.Row(["id": 12, "body": "amber & teal", "key": "personal:old"], kind: "fact"))
        lookup.finish(request, page: MemoryLookup.Page(facts: [legacy]))
        XCTAssertEqual(lookup.visible.facts.first?.revision, "personal:old")
        lookup.text = ""
        XCTAssertNil(lookup.pending)
        XCTAssertEqual(lookup.visible.facts.count, 2)
    }

    func testChangedTextOrRefreshedListInvalidatesEvenAnIdenticalOldSearch() throws {
        var lookup = MemoryLookup()
        let page = try sample()
        lookup.replace(page, supportsFind: true)
        lookup.text = "ferry"
        let stale = try XCTUnwrap(lookup.begin())
        lookup.text = "meeting"
        lookup.text = "ferry"
        let current = try XCTUnwrap(lookup.begin())
        XCTAssertNotEqual(stale.id, current.id)
        lookup.finish(stale, page: MemoryLookup.Page())
        XCTAssertEqual(lookup.pending, current)
        XCTAssertEqual(lookup.visible.lessons.map(\.id), ["lesson5"])
        lookup.replace(MemoryLookup.Page(), supportsFind: false)
        lookup.finish(current, page: page)
        XCTAssertTrue(lookup.visible.lessons.isEmpty)
        XCTAssertTrue(lookup.visible.facts.isEmpty)
        XCTAssertNil(lookup.pending)
    }

    func testLookupFailureKeepsEditableMatchesAndDoesNotRemoveTheSameNumberedLesson() throws {
        var lookup = MemoryLookup()
        let page = try sample()
        lookup.replace(page, supportsFind: true)
        lookup.text = "meeting"
        let request = try XCTUnwrap(lookup.begin())
        XCTAssertNil(MemoryLookup.Page.parse(["facts": "broken"]))
        lookup.finish(request, page: nil)
        XCTAssertTrue(lookup.failed)
        XCTAssertEqual(lookup.visible.facts.first?.revision, "personal:current")
        let retry = try XCTUnwrap(lookup.begin())
        lookup.remove(try XCTUnwrap(page.facts.first))
        lookup.finish(retry, page: page)
        lookup.text = ""
        XCTAssertEqual(lookup.visible.facts.map(\.id), ["fact6"])
        XCTAssertEqual(lookup.visible.lessons.map(\.id), ["lesson5"])
    }

    func testLookupTooLongAndRestrictedDoNotLookLikeEmptyResults() throws {
        var lookup = MemoryLookup()
        lookup.replace(try sample(), supportsFind: true)
        lookup.text = String(repeating: "a", count: 301)
        XCTAssertNil(lookup.begin())
        XCTAssertNotNil(lookup.hint)
        lookup.text = "private"
        let request = try XCTUnwrap(lookup.begin())
        lookup.finish(request, page: MemoryLookup.Page(restricted: true))
        XCTAssertTrue(lookup.visible.restricted)
        XCTAssertNotNil(lookup.hint)
        lookup.text = "other"
        let next = try XCTUnwrap(lookup.begin())
        lookup.finish(next, page: MemoryLookup.Page(limited: true))
        XCTAssertTrue(lookup.visible.limited)
        XCTAssertNotNil(lookup.hint)
    }
}

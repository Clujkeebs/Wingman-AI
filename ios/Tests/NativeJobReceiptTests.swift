import XCTest
@testable import Wingman

@MainActor
final class NativeJobReceiptTests: XCTestCase {
    private func book() throws -> DraftBook {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        addTeardownBlock { try? FileManager.default.removeItem(at: directory) }
        return DraftBook(directory: directory)
    }

    private func one() -> NativeJobTicket {
        NativeJobTicket(goal: "  Prepare a trail list  ", device: "iphone", cadence: "once", at: .now)
    }

    private func accepted(_ ticket: NativeJobTicket) -> [String: Any] {
        ["ref": ticket.ref, "accepted": true, "kind": "once", "state": "queued", "id": 42]
    }

    func testRecoveredReceiptIsReadOnlyAfterTheSendLosesItsAnswer() async throws {
        let original = try book(), request = one()
        var posts: [String] = [], reads: [String] = []
        try request.reserve(original)
        XCTAssertThrowsError(try request.reserve(original))
        do {
            _ = try await request.exchange(.create, in: original, current: { original }, post: { path, data in
                posts.append(path)
                XCTAssertEqual(data["ref"] as? String, request.ref)
                XCTAssertEqual(data["goal"] as? String, "Prepare a trail list")
                XCTAssertEqual(data["device"] as? String, "iphone")
                XCTAssertNil(data["timezone"])
                XCTAssertNil(data["schedule"])
                throw URLError(.networkConnectionLost)
            }, get: { _ in XCTFail("unexpected read"); return [:] })
            XCTFail("Missing response must leave a recoverable job")
        } catch let error as URLError { XCTAssertEqual(error.code, .networkConnectionLost) }
        let reopened = DraftBook(directory: original.directory)
        let pending = try XCTUnwrap(NativeJobTicket.load(reopened).first)
        XCTAssertEqual(pending, request)
        let result = try await pending.exchange(.check, in: reopened, current: { reopened },
            post: { _, _ in XCTFail("Readback must not send"); return [:] },
            get: { path in reads.append(path); return self.accepted(request) })
        XCTAssertEqual(result, "Job queued.")
        XCTAssertEqual(posts, ["/v1/work/new-job"])
        XCTAssertEqual(reads, ["/v1/work/new-job/" + request.ref])
        XCTAssertTrue(try NativeJobTicket.load(reopened).isEmpty)
    }

    func testWeeklyChoiceRetainsOriginalClockAndOnlyItsOwnReceiptCounts() throws {
        let date = try XCTUnwrap(ISO8601DateFormatter().date(from: "2027-01-04T16:30:00Z"))
        let tz = try XCTUnwrap(TimeZone(identifier: "America/Chicago"))
        let r = NativeJobTicket(goal: "Summarize the week", device: "ipad", cadence: "weekly mon", at: date, zone: tz)
        XCTAssertEqual(r.body["schedule"] as? String, "weekly mon 10:30")
        XCTAssertEqual(r.body["timezone"] as? String, tz.identifier)
        XCTAssertEqual(r.body["device"] as? String, "ipad")
        XCTAssertNil(r.receipt(accepted(r)))
        var saved: [String: Any] = ["ref": r.ref, "accepted": true, "id": 9, "kind": "routine", "state": "scheduled"]
        XCTAssertEqual(r.receipt(saved), "Schedule saved.")
        saved["ref"] = one().ref
        XCTAssertNil(r.receipt(saved))
        saved["ref"] = r.ref
        saved["accepted"] = false
        XCTAssertNil(r.receipt(saved))
        saved["accepted"] = true
        saved["state"] = "done"
        XCTAssertNil(r.receipt(saved))
    }

    func testUncertainReadDoesNotClearOrDuplicateAndOldCallbackCannotEraseANewerJob() async throws {
        let scope = try book(), r = one(), later = one()
        try r.reserve(scope)
        let pending = try await r.exchange(.check, in: scope, current: { scope },
            post: { _, _ in XCTFail("Unexpected POST"); return [:] },
            get: { _ in ["ref": r.ref, "state": "unknown"] })
        XCTAssertNil(pending)
        XCTAssertEqual(try NativeJobTicket.load(scope), [r])
        do {
            _ = try await r.exchange(.check, in: scope, current: { scope }, post: { _, _ in XCTFail(); return [:] },
                get: { _ in
                    try r.remove(scope)
                    try later.reserve(scope)
                    return self.accepted(r)
                })
            XCTFail("A superseded receipt cannot dismiss the newer job")
        } catch SharedConfig.APIError.invalid {}
        XCTAssertEqual(try NativeJobTicket.load(scope), [later])
    }

    func testSwitchedAccountBlocksBeforeAndAfterNetworkAccess() async throws {
        let first = try book(), second = try book(), r = one(), other = one()
        try r.reserve(first)
        try other.reserve(second)
        var active = first
        do {
            _ = try await r.exchange(.check, in: first, current: { active }, post: { _, _ in XCTFail(); return [:] },
                get: { _ in active = second; return self.accepted(r) })
            XCTFail("Scope changed while suspended")
        } catch SharedConfig.APIError.invalid {}
        do {
            _ = try await r.exchange(.create, in: first, current: { active }, post: { _, _ in XCTFail(); return [:] },
                get: { _ in XCTFail(); return [:] })
            XCTFail("No network operation may start in another account")
        } catch SharedConfig.APIError.invalid {}
        XCTAssertEqual(try NativeJobTicket.load(first), [r])
        XCTAssertEqual(try NativeJobTicket.load(second), [other])
    }

    func testUnreadableRecoveryNeverAllowsReplacementAndAnArchivedReceiptNeedsNoCurrentID() throws {
        let scope = try book(), r = one()
        try r.reserve(scope)
        let file = scope.directory.appendingPathComponent("pending-job.plist")
        try Data([7, 14]).write(to: file)
        XCTAssertThrowsError(try NativeJobTicket.load(scope))
        XCTAssertThrowsError(try one().reserve(scope))
        XCTAssertEqual(try Data(contentsOf: file), Data([7, 14]))
        XCTAssertNotNil(r.receipt(["ref": r.ref, "accepted": true, "state": "archived", "kind": "once"]))
        XCTAssertNil(r.receipt(["ref": r.ref, "accepted": true, "state": "queued", "kind": "once"]))
    }

    func testIndependentJobCanFinishWithoutDroppingAReceiptLostOnTheSameDevice() async throws {
        let scope = try book(), earlier = one(), later = one()
        XCTAssertNotEqual(earlier.ref, later.ref)
        try earlier.reserve(scope)
        try later.reserve(scope)
        XCTAssertEqual(try NativeJobTicket.load(scope), [later, earlier])
        let sent = try await later.exchange(.create, in: scope, current: { scope },
            post: { _, data in
                XCTAssertEqual(data["ref"] as? String, later.ref)
                return self.accepted(later)
            }, get: { _ in XCTFail(); return [:] })
        XCTAssertEqual(sent, "Job queued.")
        XCTAssertEqual(try NativeJobTicket.load(scope), [earlier])
        let unknown = try await earlier.exchange(.check, in: scope, current: { scope },
            post: { _, _ in XCTFail(); return [:] }, get: { _ in self.accepted(later) })
        XCTAssertNil(unknown)
        XCTAssertEqual(try NativeJobTicket.load(scope), [earlier])
    }
}

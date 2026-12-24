import XCTest
@testable import Wingman

final class GroupStoreTests: XCTestCase {
    private let ours = "group.com.example.wingman"

    private func emptyStore(_ name: String = #function) -> UserDefaults {
        let suite = "test." + name.filter { $0.isLetter }
        UserDefaults().removePersistentDomain(forName: suite)
        return UserDefaults(suiteName: suite)!
    }

    func testUsesTheGroupTheSignerGranted() {
        let signed = ours + ".TEAM123456"
        XCTAssertEqual(GroupStore.resolve(listed: ["group.other.app", signed], configured: ours) { $0 == signed }, signed)
        XCTAssertEqual(GroupStore.resolve(listed: [], configured: ours) { $0 == ours }, ours)
    }

    func testAGroupThatCannotBeOpenedIsNotUsed() {
        XCTAssertNil(GroupStore.resolve(listed: [ours + ".TEAM123456"], configured: ours) { _ in false })
        XCTAssertNil(GroupStore.resolve(listed: ["group.other.app"], configured: ours) { $0 == "group.other.app" }, "never another app's group")
        XCTAssertNil(GroupStore.resolve(listed: [ours + "2.TEAM123456"], configured: ours) { $0 != self.ours })
    }

    func testTheSavedConnectionMovesFromTheOldPrivateFile() throws {
        let home = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let folder = home.appendingPathComponent("Library/Preferences")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: home) }
        let old: [String: Any] = ["brainURL": "https://brain.example", "token": "test-key", "flowMode": true]
        try PropertyListSerialization.data(fromPropertyList: old, format: .binary, options: 0).write(to: folder.appendingPathComponent(ours + ".plist"))

        let store = emptyStore()
        XCTAssertTrue(GroupStore.recover(into: store, from: [[:], GroupStore.privateFile(ours, home: home.path)]))
        XCTAssertEqual(store.string(forKey: "brainURL"), "https://brain.example")
        XCTAssertEqual(store.string(forKey: "token"), "test-key")
        XCTAssertTrue(store.bool(forKey: "flowMode"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: folder.appendingPathComponent(ours + ".plist").path), "the old copy stays")
        XCTAssertTrue(GroupStore.privateFile("nothing.here", home: home.path).isEmpty)
    }

    func testAKeyIsNeverSentToAServerItDoesNotBelongTo() {
        let store = emptyStore()
        store.set("https://new.example", forKey: "brainURL")
        XCTAssertFalse(GroupStore.recover(into: store, from: [["token": "old-key"]]))
        XCTAssertNil(store.string(forKey: "token"))
        XCTAssertTrue(GroupStore.recover(into: store, from: [["token": "stray"], ["brainURL": "https://old.example", "token": "old-key"]]))
        XCTAssertEqual(store.string(forKey: "brainURL"), "https://old.example")
        XCTAssertEqual(store.string(forKey: "token"), "old-key")
    }

    func testADisconnectIsNotUndone() {
        let store = emptyStore()
        store.set("", forKey: "brainURL"); store.set("", forKey: "token")
        XCTAssertFalse(GroupStore.recover(into: store, from: [["brainURL": "https://old.example", "token": "old-key"]]))
        XCTAssertEqual(store.string(forKey: "token"), "")
    }

    func testAConnectionThatWorksIsLeftAlone() {
        let store = emptyStore()
        store.set("https://new.example", forKey: "brainURL"); store.set("new-key", forKey: "token")
        XCTAssertTrue(GroupStore.recover(into: store, from: [["brainURL": "https://old.example", "token": "old-key", "flowMode": true]]))
        XCTAssertEqual(store.string(forKey: "brainURL"), "https://new.example")
        XCTAssertNil(store.object(forKey: "flowMode"))
    }
}

@MainActor
final class BubbleTests: XCTestCase {
    func testTheButtonFollowsWhatWingmanIsDoing() {
        XCTAssertFalse(Bubble.isPaused(floating: false, busy: false), "iOS only floats something that plays")
        XCTAssertTrue(Bubble.isPaused(floating: true, busy: false), "idle offers play, which is talk")
        XCTAssertFalse(Bubble.isPaused(floating: true, busy: true), "busy offers pause, which is stop")
        for state in ["listening", "working", "speaking"] { XCTAssertTrue(BubbleFace(state: state).busy, state) }
        for state in ["idle", "done", "needs-you"] { XCTAssertFalse(BubbleFace(state: state).busy, state) }
    }

    func testItOnlyPromisesWhatWorks() {
        XCTAssertEqual(BubbleFace.hint(wake: true, canTalk: false), "Open Wingman to talk")
        XCTAssertEqual(BubbleFace.hint(wake: false, canTalk: true), "Tap play to talk")
        XCTAssertEqual(BubbleFace.hint(wake: true, canTalk: true), "Say “Hey Wingman”")
        XCTAssertEqual(BubbleFace(state: "idle", text: "Connecting", hint: "Tap play to talk").line, "Tap play to talk")
        XCTAssertEqual(BubbleFace(state: "done", text: "It is 21 degrees.", hint: "Tap play to talk").line, "It is 21 degrees.")
    }

    func testItDrawsAFrame() throws {
        let picture = try XCTUnwrap(BubbleFace(state: "working", text: "Opening Notes", hint: "").image())
        XCTAssertEqual(picture.width, 960)
        XCTAssertNotNil(Bubble.sampleBuffer(from: picture))
    }
}

@MainActor
final class DeviceLinkTests: XCTestCase {
    func testTheStartLinkComesBackToWingman() throws {
        let parts = try XCTUnwrap(URLComponents(url: DeviceControl.startLink, resolvingAgainstBaseURL: false))
        XCTAssertEqual(parts.scheme, "ictrl"); XCTAssertEqual(parts.host, "start")
        XCTAssertEqual(parts.queryItems?.first { $0.name == "callback" }?.value, "wingman://runner")
    }

    func testAskOnlyClaimsWhatTheServerSaid() {
        XCTAssertEqual(QuickAsk.read(["say": "It is 9:41.", "ok": true]).text, "It is 9:41.")
        XCTAssertEqual(QuickAsk.read(["ok": true, "say": ""]).text, "Done.")
        XCTAssertNil(QuickAsk.read(["ack": true, "task": 7]).text)
    }
}

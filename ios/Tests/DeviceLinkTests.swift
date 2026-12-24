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
    private func face(_ now: BubbleFace.Now) -> BubbleFace { .make(now) }

    func testAnApprovalComesFirst() {
        for state in ["working", "listening", "done", "idle"] {
            let f = face(.init(state: state, live: "Tapping Send", confirm: "Send “Hi” to Matt", heard: "hello", answer: "Done.", speaking: true))
            XCTAssertEqual(f.mood, .waiting, state)
            XCTAssertEqual(f.title, "Needs your OK")
            XCTAssertEqual(f.detail, "Send “Hi” to Matt")
        }
        XCTAssertEqual(Wiring.shownState(confirm: true, listening: true, running: true, brain: "done"), "needs-you")
        XCTAssertEqual(Wiring.shownState(confirm: false, listening: true, running: true, brain: "done"), "listening")
        XCTAssertEqual(Wiring.shownState(confirm: false, listening: false, running: true, brain: "needs-you"), "working", "answered, so it carries on")
        XCTAssertEqual(Wiring.shownState(confirm: false, listening: false, running: false, brain: "done"), "done")
    }

    func testItSaysWhatIsGoingOn() {
        let working = face(.init(state: "working", live: "Opening Messages", request: "Go to my texts"))
        XCTAssertEqual(working.title, "Opening Messages"); XCTAssertEqual(working.detail, "Go to my texts")
        XCTAssertFalse(working.stops); XCTAssertTrue(face(.init(state: "working", live: "Tapping Matt", acting: true)).stops, "in another app a tap is Stop")
        XCTAssertEqual(face(.init(state: "working")).title, "Working")
        XCTAssertEqual(face(.init(state: "listening")).title, "Listening")
        XCTAssertEqual(face(.init(state: "listening", heard: "open  notes", level: 1)).title, "open notes")
        XCTAssertEqual(face(.init(state: "listening", level: 1)).level, 8)
        XCTAssertEqual(face(.init(state: "done", answer: "It is 21 degrees. Rain later.", age: 1)).title, "It is 21 degrees.")
        XCTAssertEqual(face(.init(state: "done", answer: "It is 21 degrees.", age: 7)).title, "Ready", "an answer does not stay all day")
        XCTAssertEqual(face(.init(state: "idle", micOff: true)).title, "Mic off")
    }

    func testIdleExplainsNoControls() {
        for off in [true, false] {
            let f = face(.init(micOff: off)), words = (f.title + " " + f.detail).lowercased()
            for word in ["tap", "play", "say"] { XCTAssertFalse(words.contains(word), words) }
        }
    }

    func testThePlayerIsOnlyTheFallback() {
        XCTAssertEqual(Bubble.kind(misses: 0), .call)
        XCTAssertEqual(Bubble.kind(misses: 1), .call)
        XCTAssertEqual(Bubble.kind(misses: 2), .player)
    }

    func testThePointerIsWhereWingmanActs() {
        let wide = BubbleFace.outline(1180.0 / 820), tall = BubbleFace.outline(820.0 / 1180)
        XCTAssertEqual(wide.width / wide.height, 1180.0 / 820, accuracy: 0.01)
        XCTAssertEqual(tall.width / tall.height, 820.0 / 1180, accuracy: 0.01)
        for s in [wide, tall] { XCTAssertLessThanOrEqual(s.height, 100); XCTAssertLessThanOrEqual(s.width, 112.01) }
        let r = CGRect(x: 10, y: 20, width: 100, height: 50)
        XCTAssertEqual(BubbleFace.place(.init(x: 0.25, y: 0.5, aspect: 2), in: r), CGPoint(x: 35, y: 45))
        XCTAssertEqual(BubbleFace.place(.init(x: 1.4, y: -1, aspect: 2), in: r), CGPoint(x: 110, y: 20), "never outside the screen")
    }

    func testItDrawsAtTheSizeOfTheWindow() throws {
        let f = face(.init(state: "working", live: "Tapping Matt", map: .init(x: 0.2, y: 0.4, aspect: 1.44, pressed: true)))
        for size in [CGSize(width: 360, height: 132), CGSize(width: 220, height: 81), CGSize(width: 520, height: 190)] {
            let picture = try XCTUnwrap(f.image(size))
            XCTAssertEqual(picture.width, Int(size.width) * 2); XCTAssertEqual(picture.height, Int(size.height) * 2)
            XCTAssertNotNil(Bubble.sampleBuffer(from: picture))
        }
    }

    func testOnlyApprovalsShowInFront() {
        XCTAssertTrue(Notify.shows(category: "approval", active: true))
        XCTAssertTrue(Notify.shows(category: "approval", active: false))
        XCTAssertFalse(Notify.shows(category: "", active: true))
        XCTAssertFalse(Notify.shows(category: "runner", active: true))
        XCTAssertTrue(Notify.shows(category: "", active: false))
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

    func testOnlyANewRequestStartsTheHelper() {
        let now = Date(), before = now.addingTimeInterval(-10), after = now.addingTimeInterval(-2)
        func may(wants: Bool = true, up: Bool = false, active: Bool = true, busy: Bool = false, tried: Bool = false, asked: Date?, down: Date?) -> Bool {
            DeviceControl.mayStart(wantsOn: wants, up: up, active: active, busy: busy, tried: tried, asked: asked, down: down, now: now)
        }
        XCTAssertTrue(may(asked: after, down: before))
        XCTAssertTrue(may(asked: after, down: nil), "never seen running")
        XCTAssertFalse(may(asked: before, down: after), "stopped in the middle of that job")
        XCTAssertFalse(may(asked: nil, down: before))
        XCTAssertFalse(may(wants: false, asked: after, down: before))
        XCTAssertFalse(may(up: true, asked: after, down: before))
        XCTAssertFalse(may(active: false, asked: after, down: before))
        XCTAssertFalse(may(busy: true, asked: after, down: before))
        XCTAssertFalse(may(tried: true, asked: after, down: before), "once per outage")
        XCTAssertFalse(may(asked: now.addingTimeInterval(-31), down: now.addingTimeInterval(-60)))
    }
}

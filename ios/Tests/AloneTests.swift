// Wingman on this device alone: what is shown, what is never sent, and what stays when a server comes later.
import XCTest
@testable import Wingman

@MainActor
final class AloneTests: XCTestCase {
    func testSearchRoutesAndScopes() {
        for (q, id) in [("ChatGPT", "ais"), ("github", "connections"), ("pause", "voice"), ("Dusk", "appearance"), ("reset", "advanced")] {
            XCTAssertTrue(SettingsEntry.groups(guest: false, alone: false, search: q).flatMap { $0.pages }.contains { $0.id == id })
        }
        for group in SettingsEntry.groups(guest: false, alone: true, search: "") {
            XCTAssertTrue(group.pages.allSatisfy { Alone.has(page: $0.id) })
        }
    }

    func testOnlyWhatWorksIsShown() {
        let pages = SettingsEntry.all(guest: false, alone: true).map(\.id)
        XCTAssertEqual(pages, ["ais", "voice", "calls", "notifications", "use", "appearance", "updates", "server"])
        for p in pages + ["voices"] { XCTAssertTrue(Alone.has(page: p), p) }
        for p in ["connections", "vault", "people", "me", "alone", "advanced", "memory", "whens", "computers", "activity", "screen", "lock", "typing", "brain", ""] { XCTAssertFalse(Alone.has(page: p), p) }
        XCTAssertTrue(pages.contains(SettingsEntry.first(alone: true)))
        XCTAssertEqual(SettingsEntry.first(alone: false), "connections")
        XCTAssertFalse(SettingsEntry.all(guest: false).map(\.id).contains("server"), "with a server nothing changes")
    }

    func testPlacesThatNeedAServer() {
        for p in [Place.wingman, .settings] { XCTAssertTrue(Alone.has(p)) }
        for p in [Place.agent("scout"), .group("mugs"), .new, .newGroup, .lock] { XCTAssertFalse(Alone.has(p)) }
        for c in [Corner.day, .today] { XCTAssertTrue(Alone.has(c)) }
        for c in [Corner.things, .mail, .files, .tact, .notes, .note("n"), .mini("cards"), .looks("x"), .eyes, .online] { XCTAssertFalse(Alone.has(c)) }
    }

    func testItOnlyAsksForWhatItUses() {
        XCTAssertFalse(Use.alone.contains(.screen))
        XCTAssertFalse(Use.alone.contains(.camera))
        XCTAssertFalse(Use.alone.contains(.notifications))
        XCTAssertFalse(Use.contacts.whatAlone.contains("number"), "looking people up goes through the server")
    }

    /// Every request goes through one place, and without a server that place refuses before anything is sent.
    func testNothingIsSentWithoutAServer() async throws {
        try XCTSkipIf(SharedConfig.configured, "this one is connected")
        func refused(_ what: String, _ ask: () async throws -> Void) async {
            do { try await ask(); XCTFail(what) } catch { guard case SharedConfig.APIError.serverless = error else { return XCTFail("\(what): \(error)") } }
        }
        await refused("get") { _ = try await SharedConfig.get("/v1/home") }
        await refused("post") { _ = try await SharedConfig.post("/v1/say", ["text": "hi"]) }
        await refused("patch") { _ = try await SharedConfig.patch("/v1/agents/x", [:]) }
        await refused("delete") { try await SharedConfig.delete("/v1/reminders/1") }
        await refused("bytes") { _ = try await SharedConfig.bytes("/v1/files/1") }
        await refused("upload") { _ = try await SharedConfig.upload("/v1/share/file", Data(), name: "x") }
    }

    /// The first thing you see are examples. In front of an empty talk each of them has to work, also before any model is here.
    func testTheExamplesNeedNoModel() {
        let rules = MiniRules()
        for idea in Hello.alone(false) { XCTAssertNotNil(rules.first(idea.0), idea.0) }
        XCTAssertEqual(Hello.alone(true).count, 3)
    }

    /// "Turn Private off" and "when your server can be reached" make no sense here.
    func testWhatIsTooMuchLeadsToAServer() {
        let rules = MiniRules()
        for why in ["web", "person", "hard", "unsure"] {
            let said = rules.sorry(why, "alone")
            XCTAssertFalse(said.contains("Private"), said)
            XCTAssertFalse(said.contains("can be reached"), said)
        }
        XCTAssertTrue(rules.sorry("web", "alone").lowercased().contains("connect a server"), rules.sorry("web", "alone"))
    }

    // MARK: What was said

    func testComputerContextRequiresTheSameLiveSession() {
        let selected = UUID()
        let route = LocalAnswer.Selection(source: .computer, deviceID: "", address: "lab.local", computerModel: "same-name",
                                          privateMode: true, computerSession: selected)
        XCTAssertTrue(route.acceptsContext(selected))
        XCTAssertFalse(route.acceptsContext(UUID()))
        XCTAssertFalse(route.acceptsContext(nil))
        var changed = route
        changed.computerSession = UUID()
        XCTAssertNotEqual(route, changed)
        XCTAssertFalse(changed.acceptsContext(selected))
    }

    func testSearchControlRestoresWithoutResendingOrKeepingResults() throws {
        let previous = Data(#"{"id":"a","text":"Ordinary","reply":"Old","here":"iPad","failed":false,"at":0}"#.utf8)
        let old = try JSONDecoder().decode(SaidHere.Line.self, from: previous)
        XCTAssertEqual(Brain.Request(old).line, old)
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { SaidHere.forget(file) }
        let session = UUID()
        var row = Brain.Request(id: "lookup", text: "Current headlines", codex: false, here: "My computer · same-name",
                                onComputer: true, computerSession: session, needsWeb: true, canCheckSources: true,
                                reply: "Choose a source", finished: true, failed: true)
        row.sources = Research.Result(index: .reference, query: "hidden-query", sources: [], reply: "hidden-excerpt")
        let line = try XCTUnwrap(row.line)
        SaidHere.keep([line, old], file)
        let disk = String(decoding: try Data(contentsOf: file), as: UTF8.self)
        XCTAssertFalse(disk.contains("hidden-"))
        XCTAssertFalse(disk.contains(session.uuidString))
        let back = Brain.Request(try XCTUnwrap(SaidHere.read(file).first))
        XCTAssertTrue(back.finished && back.failed && back.needsWeb && back.canCheckSources && back.onComputer)
        XCTAssertFalse(back.running)
        XCTAssertNil(back.computerSession)
        XCTAssertNil(back.sources)
        XCTAssertEqual(back.line, line)
    }

    func testWhatWasSaidLiesHere() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { SaidHere.forget(file) }
        XCTAssertEqual(SaidHere.read(file), [])
        let at = Date(timeIntervalSince1970: 1_800_000_000)
        let lines = (0..<60).map { SaidHere.Line(id: "\($0)", text: "Ask \($0)", reply: "Answer", here: "iPad", failed: $0 == 1, at: at.addingTimeInterval(-Double($0)), ended: nil) }
        SaidHere.keep(lines, file)
        XCTAssertEqual(SaidHere.read(file), Array(lines.prefix(SaidHere.most)), "the newest ones")
        SaidHere.forget(file)
        XCTAssertEqual(SaidHere.read(file), [])
    }

    func testOnlyWhatWasAnsweredHereIsKept() {
        let line = SaidHere.Line(id: "a", text: "What’s 18% of 64?", reply: "11.52.", here: "iPad", failed: false, at: Date(), ended: nil)
        let back = Brain.Request(line)
        XCTAssertEqual(back.line, line)
        XCTAssertTrue(back.finished)
        XCTAssertTrue(back.kept, "read out by this device, never by a server")
        XCTAssertNil(Brain.Request(id: "b", text: "x", codex: false, reply: "y", finished: true).line, "a server answered this one")
        XCTAssertNil(Brain.Request(id: "c", text: "x", codex: false, here: "iPad").line, "still running")
    }

    /// A server that was cleared once makes its devices forget. One you connect after a time alone must not.
    func testConnectingAServerForgetsNothing() {
        XCTAssertEqual(Fresh.look("7", noted: Fresh.joined)?.note, "7")
        XCTAssertEqual(Fresh.look("7", noted: Fresh.joined)?.forget, false)
        XCTAssertEqual(Fresh.look("", noted: Fresh.joined)?.note, "", "never cleared: when it is one day, that counts")
        XCTAssertEqual(Fresh.look("7", noted: "")?.forget, true)
        XCTAssertEqual(Fresh.look("8", noted: "7")?.forget, true)
        XCTAssertNil(Fresh.look("7", noted: "7"))
        XCTAssertNil(Fresh.look("", noted: "7"))
        XCTAssertNil(Fresh.look("", noted: nil))
    }
}

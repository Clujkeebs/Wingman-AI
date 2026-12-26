import XCTest
import AVFoundation
import SwiftUI
@testable import Wingman

@MainActor
final class SpeechTests: XCTestCase {
    func testEveryAnswerIsSpoken() {
        XCTAssertEqual(Speech.reply("Opening Calculator."), "Opening Calculator.", "instant commands used to be skipped")
        XCTAssertEqual(Speech.reply("Open Setup on the iPad and tap Pair this device first."), "Open Setup on the iPad and tap Pair this device first.")
        XCTAssertNil(Speech.reply("On it."))
        XCTAssertNil(Speech.reply("  "))
        XCTAssertEqual(Speech.reply("See [the page](https://example.com)."), "See the page.")
    }

    func testOnlySpokenQuestionsGetSpokenAnswers() {
        XCTAssertTrue(Speech.When.spoke.allows(spoken: true)); XCTAssertFalse(Speech.When.spoke.allows(spoken: false))
        XCTAssertTrue(Speech.When.always.allows(spoken: false)); XCTAssertFalse(Speech.When.never.allows(spoken: true))
        UserDefaults.standard.removeObject(forKey: "speakWhen"); XCTAssertEqual(Speech.When.current, .spoke)
    }

    private func wait(_ what: String, _ seconds: Double = 25, _ done: () -> Bool) async {
        for _ in 0..<Int(seconds * 10) where !done() { try? await Task.sleep(for: .milliseconds(100)) }
        XCTAssertTrue(done(), what)
    }

    /// Select an installed voice explicitly. A disconnected server voice must stay silent.
    private func selectVoice(_ source: String) -> () -> Void {
        let d = UserDefaults.standard
        let old = d.object(forKey: "speechVoice"), id = d.object(forKey: "voiceId")
        d.set(source, forKey: "speechVoice")
        d.removeObject(forKey: "voiceId")
        return {
            Voice.shared.stopSpeaking()
            d.set(old, forKey: "speechVoice")
            d.set(id, forKey: "voiceId")
        }
    }

    func testServerVoiceIsNeverReplacedWhenDisconnected() {
        XCTAssertTrue(ServerVoice.usesDevice(alone: true, selection: nil))
        XCTAssertFalse(ServerVoice.usesDevice(alone: true, selection: "puck"))
        XCTAssertTrue(ServerVoice.usesDevice(alone: false, selection: "device"))
        let restore = selectVoice("puck")
        defer { restore() }
        let v = Voice.shared
        v.mode = .command
        v.say("This must stay private.", kept: true)
        v.cancelCommand()
        XCTAssertFalse(v.speaking)
        XCTAssertTrue(v.speechProblem.contains("stays private"), v.speechProblem)
    }

    func testStopDropsAHeldAnswer() {
        let restore = selectVoice("device")
        defer { restore() }
        let v = Voice.shared
        v.mode = .command
        v.say("Do not read this after stop.")
        v.stopSpeaking()
        v.cancelCommand()
        XCTAssertFalse(v.speaking)
    }

    /// Plays for real through the simulator's audio.
    func testTypedAnswerPlaysWithNoMicrophone() async {
        let restore = selectVoice("device")
        defer { restore() }
        let v = Voice.shared
        v.say("Testing.")
        XCTAssertTrue(v.speaking)
        XCTAssertEqual(AVAudioSession.sharedInstance().category, .playback, "Silent Mode must not mute it")
        await wait("speech never finished") { !v.speaking }
        XCTAssertFalse(v.speechProblem.contains("didn’t start"), v.speechProblem)
    }

    func testAnswerWaitsWhileYouTalkThenPlays() async {
        let restore = selectVoice("device")
        defer { restore() }
        let v = Voice.shared
        v.mode = .command
        v.say("Later.")
        XCTAssertFalse(v.speaking, "it must not talk over you")
        v.cancelCommand()
        XCTAssertTrue(v.speaking)
        v.stopSpeaking()
        XCTAssertFalse(v.speaking)
        v.stopListening()
    }

    func testANewAnswerIsNotCutOffByTheOldOneEnding() async {
        let restore = selectVoice("device")
        defer { restore() }
        let v = Voice.shared
        v.say("One.")
        v.stopSpeaking()
        v.say("This second answer keeps going.")
        try? await Task.sleep(for: .milliseconds(400))
        XCTAssertTrue(v.speaking)
        v.stopSpeaking()
    }
}

final class LinkTests: XCTestCase {
    func testSignInReturn() {
        XCTAssertEqual(SignInReturn(URL(string: "wingman://signed-in?name=notion")!), .connected("notion"))
        XCTAssertEqual(SignInReturn(URL(string: "wingman://signed-in?error=Sign-in%20was%20cancelled.")!), .failed("Sign-in was cancelled."))
        XCTAssertNil(SignInReturn(URL(string: "wingman://connect?url=a&token=b")!))
    }
}

/// Needs `python3 tools/slow_files.py` running on this machine (CI starts it).
@MainActor
final class DownloadTests: XCTestCase {
    private let base = "http://127.0.0.1:8155"
    private var dir: URL!
    override func setUp() async throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        guard (try? await URLSession.shared.data(from: URL(string: base + "/log?reset=1")!)) != nil else { throw XCTSkip("no test server") }
    }
    private func make() -> DeveloperFiles {
        DeveloperFiles(files: ["small", "big"].map { RemoteFile(name: $0, url: URL(string: "\(base)/\($0)")!, dest: dir.appendingPathComponent($0), share: $0 == "big" ? 0.9 : 0.1) },
                       configuration: .default)
    }
    private func log() async throws -> String { String(decoding: try await URLSession.shared.data(from: URL(string: base + "/log")!).0, as: UTF8.self) }

    func testGetInPartsResumesOnlyTheMissingBytes() async throws {
        let model = LocalModel(id: UUID().uuidString, name: "Sample", maker: "Tests", about: "", license: "",
                               bytes: 20000, sha256: "", url: URL(string: base + "/small")!, memory: 1)
        LocalModel.makeFolder()
        defer { try? FileManager.default.removeItem(at: model.pieces) }
        try Data(repeating: 120, count: 7500).write(to: model.pieces)
        try await ModelTransfer.fetch(model, mobile: false) { _ in }
        let calls = try await log()
        XCTAssertTrue(calls.contains("small 7500"))
        XCTAssertFalse(calls.contains("small 0"))
        XCTAssertEqual(try Data(contentsOf: model.pieces), Data(repeating: 120, count: 20000))
        XCTAssertFalse(ModelTransfer.accepts(status: 200, range: nil, bytes: 20000, start: 7500, end: 19999, total: 20000))
        XCTAssertFalse(ModelTransfer.accepts(status: 206, range: "bytes 0-12499/20000", bytes: 12500, start: 7500, end: 19999, total: 20000))
    }

    func testStoppedDownloadCarriesOnAndKeepsFinishedFiles() async throws {
        let first = make()
        let run = Task { try await first.download() }
        for _ in 0..<1200 where first.progress < 0.3 { try await Task.sleep(for: .milliseconds(50)) } // CI simulators are slow
        let reached = first.progress
        XCTAssertGreaterThanOrEqual(reached, 0.3)
        XCTAssertLessThan(reached, 1)
        await first.pause()
        _ = await run.result
        XCTAssertFalse(first.running)
        // Wingman was closed: a new model, the same folder.
        let second = make()
        try await second.download()
        XCTAssertTrue(second.complete)
        XCTAssertEqual(second.progress, 1)
        XCTAssertEqual(try Data(contentsOf: dir.appendingPathComponent("big")).count, 6_000_000)
        let lines = try await log().split(separator: "\n")
        XCTAssertEqual(lines.filter { $0 == "small 0" }.count, 1, "a finished file is never fetched twice")
        XCTAssertEqual(lines.filter { $0 == "big 0" }.count, 1, "the big file never starts over")
        XCTAssertTrue(lines.contains { $0.hasPrefix("big ") && $0 != "big 0" }, "it resumed part way")
    }

    func testTwoTapsShareOneDownload() async throws {
        let f = make()
        async let a: Void = f.download()
        async let b: Void = f.download()
        _ = try await (a, b)
        let starts = try await log().split(separator: "\n").filter { $0.hasPrefix("big") }.count
        XCTAssertEqual(starts, 1)
    }

    func testAMissingFileSaysSo() async {
        let f = DeveloperFiles(files: [RemoteFile(name: "gone", url: URL(string: base + "/gone")!, dest: dir.appendingPathComponent("gone"), share: 1)], configuration: .default)
        do { try await f.download(); XCTFail("should not finish") } catch { XCTAssertTrue(error.localizedDescription.contains("HTTP 404"), error.localizedDescription) }
        XCTAssertFalse(f.complete)
    }
}

final class UpdateTests: XCTestCase {
    private func source(_ build: String, _ link: String) -> Data {
        try! JSONSerialization.data(withJSONObject: ["apps": [["name": "Wingman", "versions": [["version": "0.4.30", "buildVersion": build, "downloadURL": link]]]]])
    }
    private let link = "https://github.com/clujkeebs/wingman-ai/releases/download/ios-latest/Wingman-30.ipa"

    func testOnlyANewerBuildFromOurOwnReleaseIsOffered() throws {
        let build = try XCTUnwrap(Updates.newer(source("30", link), than: 22))
        XCTAssertEqual(build.number, 30)
        XCTAssertNil(Updates.newer(source("30", link), than: 30), "same build")
        XCTAssertNil(Updates.newer(source("30", link), than: 31), "never goes back")
        XCTAssertNil(Updates.newer(source("30", "https://example.com/Wingman-30.ipa"), than: 22), "someone else's file")
        XCTAssertNil(Updates.newer(source("31", link), than: 22), "file and build must match")
        XCTAssertNil(Updates.newer(Data("no".utf8), than: 22))
    }

    func testSideStoreGetsTheWholeAddress() throws {
        let build = try XCTUnwrap(Updates.newer(source("30", link), than: 22))
        let url = try XCTUnwrap(Updates.installLink(build)), parts = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false))
        XCTAssertEqual(parts.scheme, "sidestore"); XCTAssertEqual(parts.host, "install")
        XCTAssertEqual(parts.queryItems?.first(where: { $0.name == "url" })?.value, link)
    }
}

/// What the owner sees of a job: plain words only.
@MainActor
final class StepTests: XCTestCase {
    func testToolNamesNeverShow() {
        for raw in ["mcp__gmail__search_threads", "Tact start", "Using MCP tools", "ToolSearch", "tap: 12", "Reading controls", "Working", "  "] {
            XCTAssertNil(OwnerStep.shown(raw), raw)
        }
        for plain in ["Opened Messages", "Typed “On my way”", "Contacted the clinic"] { XCTAssertEqual(OwnerStep.shown(plain), plain) }
    }

    private func brain() -> Brain {
        let b = Brain()
        b.requests = [Brain.Request(id: "a", text: "Open Messages", codex: false, task: 7)]
        return b
    }

    func testOnlyFinishedStepsAreListed() {
        let b = brain()
        func step(_ phase: String?, _ text: String) {
            var e: [String: Any] = ["type": "step", "task": 7, "kind": "tool", "text": text]
            if let phase { e["phase"] = phase }
            b.handle(e)
        }
        step("quiet", "Looking at the screen")
        XCTAssertEqual(b.requests[0].steps.count, 0); XCTAssertEqual(b.liveLine, "Working")
        step("doing", "Tapping Send")
        XCTAssertEqual(b.requests[0].steps.count, 0); XCTAssertEqual(b.liveLine, "Tapping Send")
        step("done", "Tapped Send")
        XCTAssertEqual(b.requests[0].steps.map(\.text), ["Tapped Send"]); XCTAssertEqual(b.liveLine, "Working")
        step(nil, "mcp__notion__search")
        XCTAssertEqual(b.requests[0].steps.count, 1)
        step(nil, "Opened Notes") // an older server sends no phase
        XCTAssertEqual(b.requests[0].steps.map(\.text), ["Tapped Send", "Opened Notes"])
    }

    func testThePointerGoesAway() async {
        let b = brain()
        b.handle(["type": "pointer", "device": "ipad", "x": 1.4, "y": 0.5, "aspect": 1.44, "phase": "press"])
        XCTAssertEqual(b.aim, Aim(x: 1, y: 0.5, aspect: 1.44, pressed: true), "kept on the screen")
        b.handle(["type": "pointer", "x": 0.2, "y": 0.5, "aspect": 0.0, "phase": "move"])
        XCTAssertEqual(b.aim?.x, 1, "a bad shape is ignored")
        b.handle(["type": "pointer", "x": 0.2, "y": 0.5, "aspect": 1.44, "phase": "move", "boxes": [[0.1, 0.1, 0.3, 0.05, 0], [0.9, 0.5, 0.4, 0.1, 1], [0.1, 0.2], [2, 2, 0.1, 0.1, 1]] as [[Double]]])
        b.handle(["type": "pointer", "x": 0.2, "y": 0.5, "aspect": 1.44, "phase": "press"])
        XCTAssertEqual(b.aim?.boxes.count, 2, "the press keeps the outline, and a bad box is dropped")
        XCTAssertEqual(b.aim?.boxes.last?.frame.maxX ?? 0, 1, accuracy: 0.001)
        try? await Task.sleep(for: .seconds(2.5))
        XCTAssertNil(b.aim)
    }

    func testAnApprovalKnowsWhenItEnds() {
        XCTAssertEqual(PendingConfirm(["id": "1", "text": "Send it", "expiresAt": 2_000.0])?.expiresAt, Date(timeIntervalSince1970: 2))
        XCTAssertNil(PendingConfirm(["id": "1", "text": "Send it"])?.expiresAt)
        XCTAssertNil(PendingConfirm(["id": "1"]))
    }
}

/// Sizes that must hold in every window.
@MainActor
final class LayoutTests: XCTestCase {
    func testOneMarginPerWidth() {
        XCTAssertEqual(Page(width: 599, height: 800).gutter, 16); XCTAssertEqual(Page(width: 600, height: 800).gutter, 24)
        XCTAssertTrue(Page(width: 380, height: 480).short); XCTAssertFalse(Page(width: 620, height: 680).short)
    }

    func testTheMapKeepsTheShapeOfTheScreen() {
        for (w, h) in [(1180, 820), (820, 1180), (620, 680), (380, 480), (402, 874)] as [(CGFloat, CGFloat)] {
            let page = Page(width: w, height: h)
            for aspect in [1180.0 / 820, 820.0 / 1180, 402.0 / 874] {
                let size = AimMap.size(aspect, in: page.map)
                XCTAssertEqual(Double(size.width / size.height), aspect, accuracy: 0.01)
                XCTAssertLessThanOrEqual(size.width, page.map.width + 0.5); XCTAssertLessThanOrEqual(size.height, page.map.height + 0.5)
            }
        }
    }

    /// However long the words are, both buttons fit above the input in the smallest window.
    func testAnApprovalAlwaysFits() async throws {
        let page = Page(width: 380, height: 480)
        let q = Question(id: "c", from: "Wingman", agent: nil, text: String(repeating: "Send this long message to everyone. ", count: 40), detail: "You have not written to them before.",
                         yes: "Send it", no: "Not yet", expires: Date().addingTimeInterval(120), accept: {}, refuse: {})
        let card = QuestionBlock(q: q, limit: page.decision)
        let host = UIHostingController(rootView: card)
        host.safeAreaRegions = [] // the card alone, not the status bar and home bar of the test iPad
        let window = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first.map(UIWindow.init(windowScene:)))
        window.rootViewController = host; window.isHidden = false
        // The words are measured on the first layout and the card grows on the next; a busy simulator takes its time.
        var height: CGFloat = 0
        for _ in 0..<50 {
            window.layoutIfNeeded()
            height = host.sizeThatFits(in: CGSize(width: 348, height: 2000)).height
            if height > 200 { break }
            try? await Task.sleep(for: .milliseconds(100))
        }
        XCTAssertGreaterThan(height, 200, "the words never got their room"); XCTAssertLessThanOrEqual(height, 480 - 82 - 60, "no room left for the input")
        window.isHidden = true
    }
}

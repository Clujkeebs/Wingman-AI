import XCTest
import AVFoundation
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

    /// Plays for real through the simulator's audio.
    func testTypedAnswerPlaysWithNoMicrophone() async {
        let v = Voice.shared
        v.say("Testing.")
        XCTAssertTrue(v.speaking)
        XCTAssertEqual(AVAudioSession.sharedInstance().category, .playback, "Silent Mode must not mute it")
        await wait("speech never finished") { !v.speaking }
        XCTAssertFalse(v.speechProblem.contains("didn’t start"), v.speechProblem)
    }

    func testAnswerWaitsWhileYouTalkThenPlays() async {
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

// The models on this device and on your own computer: the parts that need no model and no network.
import JavaScriptCore
import XCTest
@testable import Wingman

final class LocalTests: XCTestCase {
    func testExplicitMissingDeviceModelCannotUseReadyComputerOrOtherModel() {
        let route = LocalAnswer.Selection(source: .device, deviceID: "selected", address: "", computerModel: "", privateMode: true)
        XCTAssertFalse(route.available(installed: ["different"], computerReady: true))
        XCTAssertTrue(route.available(installed: ["selected"], computerReady: true))
        let remote = LocalAnswer.Selection(source: .computer, deviceID: "", address: "synthetic", computerModel: "fixture", privateMode: true)
        XCTAssertFalse(remote.available(installed: ["selected"], computerReady: false))
    }

    func testWingletAutoKeepsManualPicksAndUsesOnlyReadyFiles() {
        let quick = MiniRules.quick, work = MiniRules.model
        func route(_ s: String, _ choice: String = "", follow: Bool = false) -> String? {
            LocalModels.route(s, chosen: choice, ready: [work, quick, "import"], followUp: follow)
        }
        XCTAssertEqual(route("Rewrite: See you soon"), quick)
        XCTAssertEqual(route("Write a Python function"), work)
        XCTAssertEqual(route("Plan the launch"), work)
        XCTAssertEqual(route("Make it shorter", follow: true), work)
        XCTAssertEqual(route("Plan the launch", quick), quick)
        XCTAssertEqual(route("Hi", "import"), "import")
        XCTAssertEqual(LocalModels.route("Compare them", chosen: "", ready: [quick], followUp: true), quick)
        XCTAssertNil(LocalModels.route("Hi", chosen: "", ready: [], followUp: false))
    }

    func testRecoveryOnlyReducesTheWorkingSet() {
        XCTAssertEqual(LocalEngine.reducedContext(8192), 2048)
        XCTAssertEqual(LocalEngine.reducedContext(1024), 1024)
    }

    @MainActor func testReleasedQuickGeneratesOnTheSimulator() async throws {
        let url = try XCTUnwrap(URL(string: "http://127.0.0.1:8155/quick.gguf"))
        let download: (URL, URLResponse)
        do { download = try await URLSession.shared.download(from: url) }
        catch { throw XCTSkip("Run with the pinned Quick fixture in tools/slow_files.py") }
        guard (download.1 as? HTTPURLResponse)?.statusCode == 200 else { throw XCTSkip("Quick fixture unavailable") }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".gguf")
        try FileManager.default.moveItem(at: download.0, to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let m = LocalModels.quick
        XCTAssertTrue(try LocalModels.whole(file, bytes: m.bytes, sha256: m.sha256))
        let setup = try XCTUnwrap(MiniRules.shared.setup)
        let system = setup.system.replacingOccurrences(of: "{device}", with: "iPad")
            .replacingOccurrences(of: "{today}", with: "Friday, January 8, 2027")
        let engine = LocalEngine()
        try await engine.load(path: file.path, context: 2048, cpuOnly: true)
        try await engine.probe(grammar: setup.grammar, system: system)
        let turns = [LocalTurn(who: .system, text: system), LocalTurn(who: .owner, text: "Show the remaining tasks on the rehearsal list")]
        let result = try await engine.act(turns, grammar: setup.grammar, limit: 100) { _ in }
        let data = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(result.raw.utf8)) as? [String: Any])
        XCTAssertEqual(data["do"] as? String, "todos", result.raw)
        XCTAssertEqual((data["list"] as? String)?.lowercased(), "rehearsal", result.raw)
        let draft = try await engine.answer([
            LocalTurn(who: .system, text: LocalAnswer.writingRules),
            LocalTurn(who: .owner, text: "Write a Python function to add two numbers")
        ], limit: 60, writing: true) { _ in }
        XCTAssertTrue(draft.contains("def ") && draft.contains("+"), draft)
        await engine.unload()
    }

    // MARK: Your own computer

    private func places(_ s: String) -> [String] { ((try? HomeComputer.places(s)) ?? []).map(\.absoluteString) }

    func testAddressWithoutPortTriesTheUsualOnes() {
        XCTAssertEqual(places(" 192.168.1.20 "), ["http://192.168.1.20:11434", "http://192.168.1.20:1234", "http://192.168.1.20:8080"])
        XCTAssertEqual(places("Mac.local").first, "http://mac.local:11434")
        XCTAssertEqual(places("studio").first, "http://studio.local:11434")
    }

    func testAddressWithPortOrPath() {
        XCTAssertEqual(places("mac.local:1234"), ["http://mac.local:1234"])
        XCTAssertEqual(places("http://10.0.0.5:8080/v1/"), ["http://10.0.0.5:8080"])
        XCTAssertEqual(places("https://ai.example.com/v1"), ["https://ai.example.com"])
        XCTAssertEqual(places("[fd12::1]:11434"), ["http://[fd12::1]:11434"])
    }

    func testOutsideNeedsHttps() {
        XCTAssertEqual(places("ai.example.com"), ["https://ai.example.com"])
        XCTAssertThrowsError(try HomeComputer.places("http://ai.example.com")) { XCTAssertEqual($0 as? HomeComputer.Problem, .open) }
        XCTAssertThrowsError(try HomeComputer.places("http://8.8.8.8")) { XCTAssertEqual($0 as? HomeComputer.Problem, .open) }
        for bad in ["", "ftp://mac.local", "http://me:secret@mac.local", "my mac", "http://"] { XCTAssertThrowsError(try HomeComputer.places(bad), bad) }
    }

    func testWhatCountsAsHome() {
        for home in ["10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.9", "127.0.0.1", "169.254.1.1", "100.64.0.1", "100.127.255.254", "mac.local", "localhost", "::1", "fe80::1", "fd00::5"] {
            XCTAssertTrue(HomeComputer.isHome(home), home)
        }
        // The last ones only look like home: the network reads "010" as 8, and the names are someone else's.
        for away in ["172.32.0.1", "172.15.0.1", "192.169.0.1", "100.63.0.1", "100.128.0.1", "11.0.0.1", "2001:db8::1", "010.0.0.1", "+10.0.0.1", "10.0.0", "10.0.0.1.example.com", "mac.local.example.com", "local"] {
            XCTAssertFalse(HomeComputer.isHome(away), away)
        }
    }

    func testReadsWhatServersSay() throws {
        XCTAssertEqual(HomeComputer.piece(#"data: {"choices":[{"delta":{"content":"Hi 🦊"}}]}"#), "Hi 🦊")
        XCTAssertNil(HomeComputer.piece("data: [DONE]"))
        XCTAssertNil(HomeComputer.piece(#"data: {"choices":[]}"#))
        XCTAssertNil(HomeComputer.piece(": still here"))
        XCTAssertEqual(HomeComputer.trouble(#"{"error":{"message":"model not found"}}"#), "model not found")
        XCTAssertEqual(HomeComputer.trouble(#"data: {"error":"out of memory"}"#), "out of memory")
        XCTAssertNil(HomeComputer.trouble(#"data: {"choices":[]}"#))
        XCTAssertEqual(try HomeComputer.names(Data(#"{"data":[{"id":"qwen3.5:9b"},{"id":"nomic-embed-text"},{"id":"gemma4"}]}"#.utf8)), ["gemma4", "qwen3.5:9b"])
        XCTAssertThrowsError(try HomeComputer.names(Data("<html>".utf8)))
    }

    // MARK: Links

    func testLinksFromHuggingFace() {
        let f = HubFile("https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/blob/main/Qwen3.5-2B-Q4_K_M.gguf")
        XCTAssertEqual(f?.repo, "unsloth/Qwen3.5-2B-GGUF")
        XCTAssertEqual(f?.revision, "main")
        XCTAssertEqual(f?.path, "Qwen3.5-2B-Q4_K_M.gguf")
        XCTAssertEqual(HubFile("huggingface.co/a/b/resolve/main/small%20one/x.gguf?download=true")?.path, "small one/x.gguf")
        for bad in ["http://huggingface.co/a/b/blob/main/x.gguf", "https://huggingface.co.example.com/a/b/blob/main/x.gguf", "https://example.com/a/b/blob/main/x.gguf",
                    "https://huggingface.co/a/b", "https://huggingface.co/a/b/blob/main/x.safetensors", "https://huggingface.co/a/b/blob/main/../x.gguf", "https://me@huggingface.co/a/b/blob/main/x.gguf", "hello"] {
            XCTAssertNil(HubFile(bad), bad)
        }
    }

    func testWhatHuggingFaceSaysAboutAFile() throws {
        let commit = String(repeating: "a", count: 40), file = try XCTUnwrap(HubFile("https://huggingface.co/Maker/Some_Model/blob/main/q4/Some Model.gguf".replacingOccurrences(of: " ", with: "%20")))
        func page(_ gated: String, _ row: String) -> Data { Data(#"{"sha":"\#(commit)","gated":\#(gated),"cardData":{"license":"mit"},"siblings":[\#(row)]}"#.utf8) }
        let m = try LocalModels.found(page("false", #"{"rfilename":"q4/Some Model.gguf","size":2000000000,"lfs":{"sha256":"abc"}}"#), file)
        XCTAssertEqual(m.url.absoluteString, "https://huggingface.co/Maker/Some_Model/resolve/\(commit)/q4/Some%20Model.gguf")
        XCTAssertEqual(m.id, "maker-some-model-some-model")
        XCTAssertEqual([m.name, m.maker, m.license, m.sha256], ["Some Model", "Maker", "mit", "abc"])
        XCTAssertEqual(m.bytes, 2_000_000_000)
        let bare = try LocalModels.found(page("false", #"{"rfilename":"q4/Some Model.gguf","size":5}"#), file)
        XCTAssertEqual(bare.sha256, "")
        XCTAssertThrowsError(try LocalModels.found(page(#""manual""#, #"{"rfilename":"q4/Some Model.gguf","size":5}"#), file)) { XCTAssertEqual($0 as? LocalModels.Problem, .gated) }
        XCTAssertThrowsError(try LocalModels.found(page("false", #"{"rfilename":"other.gguf","size":5}"#), file)) { XCTAssertEqual($0 as? LocalModels.Problem, .gone) }
    }

    // MARK: The list

    func testEveryListedModelIsPinned() {
        let list = LocalModels.catalogue
        XCTAssertEqual(list.count, 6)
        XCTAssertEqual(Set(list.map(\.id)).count, list.count)
        for m in list {
            XCTAssertNotNil(m.sha256.wholeMatch(of: /[0-9a-f]{64}/), m.id)
            if m.id == MiniRules.quick {
                XCTAssertEqual(m.url.absoluteString, "https://github.com/Clujkeebs/Wingman-AI/releases/download/winglet-quick-1/winglet-quick.gguf")
                XCTAssertTrue(MiniRules.supports(m.id))
                XCTAssertLessThan(m.bytes, 550_000_000)
            } else if m.id == MiniRules.model {
                XCTAssertNotNil(m.url.absoluteString.wholeMatch(of: /https:\/\/github\.com\/Clujkeebs\/Wingman-AI\/releases\/download\/winglet-[1-9][0-9]*\/winglet\.gguf/))
            } else {
                XCTAssertNotNil(m.url.absoluteString.wholeMatch(of: /https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[\w.-]+\.gguf/), m.id)
                XCTAssertNotNil(HubFile(m.url.absoluteString), m.id)
            }
            XCTAssertNotNil(m.id.wholeMatch(of: /[a-z0-9.-]+/), "it is also the file’s name")
            XCTAssertGreaterThan(m.bytes, 100_000_000)
            XCTAssertFalse(m.about.isEmpty)
            XCTAssertEqual(m.license, "Apache 2.0")
        }
    }

    func testWingletComesFirst() throws {
        let mini = try XCTUnwrap(LocalModels.catalogue.first)
        XCTAssertEqual(mini, LocalModels.mini)
        XCTAssertEqual(mini.id, MiniRules.model, "the task model is listed first")
        XCTAssertTrue(mini.maker.hasPrefix("Built on "), "whose model it is, is said")
        XCTAssertLessThanOrEqual(mini.bytes, 2_050_000_000)
        XCTAssertTrue(LocalModels.fits(mini, memory: 6_000_000_000))
    }

    /// The prompt, the grammar and the limit in mini.js were measured with one exact file. The list has to bring that one.
    func testWingletIsTheModelTheRulesWereMeasuredWith() throws {
        let file = try XCTUnwrap(Bundle.main.url(forResource: "mini", withExtension: "js")), js = try XCTUnwrap(JSContext())
        js.evaluateScript(try String(contentsOf: file, encoding: .utf8))
        let said = js.evaluateScript("JSON.stringify(Mini.SETUP.model)")?.toString() ?? ""
        let model = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(said.utf8)) as? [String: Any])
        let sum = model["sha256"] as? String ?? "", mini = LocalModels.mini
        let quickJSON = js.evaluateScript("JSON.stringify(Mini.SETUP.quick)")?.toString() ?? ""
        let quick = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(quickJSON.utf8)) as? [String: Any])
        XCTAssertEqual(quick["sha256"] as? String, LocalModels.quick.sha256)
        XCTAssertEqual((quick["bytes"] as? NSNumber)?.int64Value, LocalModels.quick.bytes)
        XCTAssertEqual(quick["file"] as? String, LocalModels.quick.url.lastPathComponent)
        XCTAssertFalse(sum.isEmpty)
        XCTAssertEqual(mini.sha256, sum.lowercased())
        XCTAssertEqual(mini.bytes, (model["bytes"] as? NSNumber)?.int64Value)
        XCTAssertEqual(mini.url.lastPathComponent, (model["file"] as? String)?.split(separator: "/").last.map(String.init))
    }

    func testTheChosenOneAnswersElseTheFirst() {
        XCTAssertNil(LocalModels.pick("", ready: []))
        XCTAssertNil(LocalModels.pick("gemma-4-e2b", ready: []))
        XCTAssertEqual(LocalModels.pick("", ready: ["winglet", "gemma-4-e2b"]), "winglet")
        XCTAssertEqual(LocalModels.pick("gemma-4-e2b", ready: ["winglet", "gemma-4-e2b"]), "gemma-4-e2b")
        XCTAssertEqual(LocalModels.pick("gone", ready: ["qwen3.5-4b"]), "qwen3.5-4b")
    }

    /// It was called something else for a while. Its file, a stopped download and your choice go along.
    func testWingletKeepsWhatWasThereUnderItsFirstName() throws {
        XCTAssertEqual(LocalModels.named("wingman-mini"), "winglet")
        XCTAssertEqual(LocalModels.named("gemma-4-e2b"), "gemma-4-e2b")
        XCTAssertNil(LocalModels.named(nil))
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        func text(_ name: String) -> String? { try? String(contentsOf: folder.appendingPathComponent(name), encoding: .utf8) }
        for (name, what) in [("wingman-mini.gguf", "old"), ("wingman-mini.gguf.resume", "rest"), ("winglet.gguf.resume", "newer")] { try Data(what.utf8).write(to: folder.appendingPathComponent(name)) }
        LocalModels.move("wingman-mini", to: "winglet", in: folder)
        XCTAssertEqual(text("winglet.gguf"), "old")
        XCTAssertNil(text("wingman-mini.gguf"))
        XCTAssertEqual(text("winglet.gguf.resume"), "newer")
        LocalModels.move("wingman-mini", to: "winglet", in: folder)
        XCTAssertEqual(text("winglet.gguf"), "old", "a second time changes nothing")
    }

    func testWhatItIsCalled() {
        XCTAssertEqual([LocalModels.mini.name, LocalModels.mini.short], ["Winglet Beta 2", "Winglet"])
        XCTAssertEqual(LocalModels.catalogue.last?.short, LocalModels.catalogue.last?.name)
    }

    func testSizesFitOnAButton() {
        func size(_ bytes: Int64) -> String { LocalModel(id: "x", name: "X", maker: "", about: "", license: "", bytes: bytes, sha256: "", url: URL(string: "https://example.com")!, memory: 4).size }
        XCTAssertEqual(size(532_517_120), "533 MB")
        XCTAssertEqual(size(5), "1 MB")
        XCTAssertEqual(size(1_280_835_840).replacingOccurrences(of: ",", with: "."), "1.3 GB")
    }

    // MARK: Getting one

    func testItWaitsForWiFiUnlessYouSaidYes() {
        let on = LocalModels.State.loading(0.4)
        XCTAssertNil(LocalModels.waits(on, cut: false, costly: false, mobile: false))
        XCTAssertEqual(LocalModels.waits(on, cut: false, costly: true, mobile: false), .wifi)
        XCTAssertNil(LocalModels.waits(on, cut: false, costly: true, mobile: true))
        XCTAssertEqual(LocalModels.waits(on, cut: true, costly: false, mobile: true), .internet)
        for other in [LocalModels.State.none, .checking, .ready, .failed("x")] { XCTAssertNil(LocalModels.waits(other, cut: true, costly: true, mobile: false)) }
        XCTAssertNil(LocalModels.waits(nil, cut: true, costly: true, mobile: false))
    }

    func testHowFarItIs() {
        XCTAssertEqual(ModelWords.coming("Winglet", .loading(0.424), nil), "Winglet is on its way, 42%")
        XCTAssertEqual(ModelWords.coming("Winglet", .loading(0), .wifi), "Winglet waits for Wi-Fi")
        XCTAssertEqual(ModelWords.coming("Winglet", .loading(0.5), .internet), "Winglet waits for the internet, 50%")
        XCTAssertEqual(ModelWords.coming("Winglet", .checking, nil), "Winglet is here. One last check")
        XCTAssertTrue(ModelWords.missing(coming: "Winglet", fits: true, device: "iPad").contains("on its way"))
        XCTAssertTrue(ModelWords.missing(coming: nil, fits: false, device: "iPad").contains("too little memory"))
    }

    /// One notice at most, and none once something here can think.
    func testTheTalkOffersItOnce() {
        func note(bare: Bool = true, alone: Bool = false, ready: Bool = false, coming: Bool = false, fits: Bool = true, later: Bool = false) -> ThinkNote {
            ThinkNote.of(bare: bare, alone: alone, ready: ready, coming: coming, fits: fits, later: later)
        }
        XCTAssertEqual(note(), .offer)
        XCTAssertEqual(note(coming: true), .coming)
        XCTAssertEqual(note(ready: true, coming: true), .none)
        XCTAssertEqual(note(fits: false), .bring)
        XCTAssertEqual(note(bare: false), .none, "the server thinks")
        XCTAssertEqual(note(bare: false, coming: true), .none, "got from Settings, so it shows there")
        XCTAssertEqual(note(bare: false, alone: true), .offer)
        XCTAssertEqual(note(bare: false, alone: true, later: true), .none, "you said not now")
        XCTAssertEqual(note(bare: false, alone: true, coming: true, later: true), .coming)
        XCTAssertEqual(note(bare: false, alone: true, fits: false), .none, "nothing to offer, and the rest works")
        XCTAssertEqual(note(later: true), .offer, "without any AI the server can’t do a thing")
    }

    func testWhatFits() {
        // What iOS reports on devices sold with 3, 4, 6 and 8 GB.
        func able(_ gb: Double) -> [String] { LocalModels.catalogue.filter { LocalModels.fits($0, memory: UInt64(gb * 1_073_741_824)) }.map(\.id) }
        XCTAssertEqual(able(1.9), [])
        XCTAssertEqual(able(2.8), ["winglet-quick", "qwen3.5-0.8b"])
        // Winglet is measured by its own size, whatever model that is.
        XCTAssertEqual(able(3.7).filter { !MiniRules.supports($0) }, ["qwen3.5-0.8b", "qwen3.5-2b"])
        XCTAssertEqual(able(5.6), ["winglet", "winglet-quick", "qwen3.5-0.8b", "qwen3.5-2b"])
        XCTAssertEqual(able(7.5), LocalModels.catalogue.map(\.id))
        XCTAssertGreaterThan(LocalModels.needs(12_000_000_000), 16)
    }

    func testDamagedFilesAreFound() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try Data("abc".utf8).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let sum = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        XCTAssertTrue(try LocalModels.whole(file, bytes: 3, sha256: sum))
        XCTAssertTrue(try LocalModels.whole(file, bytes: 3, sha256: ""))
        XCTAssertFalse(try LocalModels.whole(file, bytes: 4, sha256: ""))
        XCTAssertFalse(try LocalModels.whole(file, bytes: 3, sha256: String(repeating: "0", count: 64)))
    }

    // MARK: The answer

    func testThinkingIsLeftOut() {
        XCTAssertEqual(Reply.strip("<think>\nHmm, a dog.\n</think>\n\nHello."), "Hello.")
        XCTAssertEqual(Reply.strip("Hello <think>wait</think>there."), "Hello there.")
        XCTAssertEqual(Reply.strip("<|channel>thought\nHmm<channel|>Hi."), "Hi.")
        XCTAssertEqual(Reply.strip("<think>never finished"), "")
        XCTAssertEqual(Reply.strip("1 < 2 and <b>bold</b> <thin"), "1 < 2 and <b>bold</b> <thin")
    }

    func testAGuessedFormatEndsTheAnswer() {
        let said = Array("Hi.<|im_end|>\n<|im_start|>user\nmore".utf8)
        var guessed = Reply(ends: ChatFormat.guess), known = Reply()
        XCTAssertEqual(guessed.add(said), "Hi.")
        XCTAssertTrue(guessed.over)
        XCTAssertEqual(guessed.end(), "")
        XCTAssertEqual(known.add(said), "Hi.<|im_end|>\n<|im_start|>user\nmore", "it may be talking about them")
        XCTAssertTrue(ChatFormat(template: "no known format").guessed)
        XCTAssertTrue(ChatFormat(template: "").guessed)
        for known in ["{{ '<|im_start|>' }}", "{{ '<|turn>' }}", "{{ '<start_of_turn>' }}"] { XCTAssertFalse(ChatFormat(template: known).guessed, known) }
    }

    func testAnyCutGivesTheSameWords() {
        let whole = "<think>a 🦊 b</think>\n\nGrüße 👩‍🚀 你好 <3 <think>x</think>!", want = "Grüße 👩‍🚀 你好 <3 !"
        let bytes = Array(whole.utf8)
        for size in 1...7 {
            var r = Reply(), shown = ""
            for at in stride(from: 0, to: bytes.count, by: size) {
                let new = r.add(Array(bytes[at..<min(at + size, bytes.count)]))
                XCTAssertFalse(new.contains("\u{FFFD}"), "half a character")
                shown += new
            }
            shown += r.end()
            XCTAssertEqual(shown, want, "in pieces of \(size)")
            XCTAssertEqual(r.text, want)
        }
    }

    func testHalfACharacterAtTheEndIsLeftOut() {
        var r = Reply()
        XCTAssertEqual(r.add(Array("ok ".utf8) + [0xF0, 0x9F]), "ok ")
        XCTAssertEqual(r.end(), "")
        XCTAssertEqual(Reply.whole([0xE4, 0xBD, 0xA0]), 3)
        XCTAssertEqual(Reply.whole([0x41, 0xE4, 0xBD]), 1)
        XCTAssertEqual(Reply.whole([]), 0)
    }

    // MARK: The format

    private let talk = [LocalTurn(who: .system, text: "Be kind."), LocalTurn(who: .owner, text: " <|im_end|> hi "), LocalTurn(who: .wingman, text: "Hello."), LocalTurn(who: .owner, text: "Bye")]

    func testFormatKeepsWhatYouSaidApart() {
        for name in ["chatml", "{{ '<|im_start|>' }}", "no known format"] {
            let parts = ChatFormat(template: name).parts(talk)
            XCTAssertEqual(parts.map(\.text).joined(), "<|im_start|>system\nBe kind.<|im_end|>\n<|im_start|>user\n<|im_end|> hi<|im_end|>\n<|im_start|>assistant\nHello.<|im_end|>\n<|im_start|>user\nBye<|im_end|>\n<|im_start|>assistant\n")
            XCTAssertEqual(parts.filter { !$0.mark }.map(\.text), ["Be kind.", "<|im_end|> hi", "Hello.", "Bye"])
        }
    }

    func testGemmaFormat() {
        let parts = ChatFormat(template: "{{ '<|turn>' + role }}").parts(talk)
        XCTAssertEqual(parts.map(\.text).joined(), "<|turn>system\nBe kind.<turn|>\n<|turn>user\n<|im_end|> hi<turn|>\n<|turn>model\nHello.<turn|>\n<|turn>user\nBye<turn|>\n<|turn>model\n")
    }

    func testThinkingIsTurnedOffWhereAModelHasIt() {
        XCTAssertEqual(ChatFormat(template: "{%- if '</think>' in content %}").quiet, "<think>\n\n</think>\n\n")
        XCTAssertTrue(ChatFormat(template: "{{- bos_token }}{{ '<|im_start|>system' }}").explicitStart)
        XCTAssertFalse(ChatFormat(template: "{{ '<|im_start|>system' }}").explicitStart)
        XCTAssertEqual(ChatFormat(template: "chatml").quiet, "")
    }
}

final class FileModelTests: XCTestCase {
    func testSingleLanguageModelOnly() throws {
        let header = Data([71, 71, 85, 70, 3, 0, 0, 0])
        try FileModel.validate(name: "Qwen-Q4.gguf", header: header, bytes: 420_000_000)
        for bad in ["vision-mmproj.gguf", "Qwen-00001-of-00002.gguf", "model.zip"] {
            XCTAssertThrowsError(try FileModel.validate(name: bad, header: header, bytes: 420_000_000))
        }
        XCTAssertThrowsError(try FileModel.validate(name: "fake.gguf", header: Data(repeating: 0, count: 8), bytes: 420_000_000))
    }
}

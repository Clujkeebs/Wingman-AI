// The models on this device and on your own computer: the parts that need no model and no network.
import XCTest
@testable import Wingman

final class LocalTests: XCTestCase {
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
        XCTAssertEqual(list.count, 4)
        XCTAssertEqual(Set(list.map(\.id)).count, list.count)
        for m in list {
            XCTAssertNotNil(m.sha256.wholeMatch(of: /[0-9a-f]{64}/), m.id)
            XCTAssertNotNil(m.url.absoluteString.wholeMatch(of: /https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[\w.-]+\.gguf/), m.id)
            XCTAssertNotNil(HubFile(m.url.absoluteString), m.id)
            XCTAssertNotNil(m.id.wholeMatch(of: /[a-z0-9.-]+/), "it is also the file’s name")
            XCTAssertGreaterThan(m.bytes, 100_000_000)
            XCTAssertFalse(m.about.isEmpty)
            XCTAssertEqual(m.license, "Apache 2.0")
        }
    }

    func testWhatFits() {
        // What iOS reports on devices sold with 3, 4, 6 and 8 GB.
        func able(_ gb: Double) -> [String] { LocalModels.catalogue.filter { LocalModels.fits($0, memory: UInt64(gb * 1_073_741_824)) }.map(\.id) }
        XCTAssertEqual(able(1.9), [])
        XCTAssertEqual(able(2.8), ["qwen3.5-0.8b"])
        XCTAssertEqual(able(3.7), ["qwen3.5-0.8b", "qwen3.5-2b"])
        XCTAssertEqual(able(5.6), ["qwen3.5-0.8b", "qwen3.5-2b"])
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
        XCTAssertEqual(ChatFormat(template: "chatml").quiet, "")
    }
}

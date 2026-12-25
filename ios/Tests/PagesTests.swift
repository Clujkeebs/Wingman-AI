import WebKit
import XCTest
@testable import Wingman

/// Pages inside Wingman, on Apple's own web engine, with the very scripts the server sends.
@MainActor
final class PagesTests: XCTestCase {
    private static let html = """
        <title>Shop</title><h1>Sales this week</h1><p>14 cards, 612 dollars.</p>
        <label>Search <input id=q oninput="document.querySelector('#e').textContent='heard '+this.value"></label>
        <select aria-label="Sort" onchange="document.querySelector('#e').textContent='sorted '+this.value"><option>Newest</option><option>Blue "card"</option></select>
        <div contenteditable aria-label="Note" oninput="document.querySelector('#e').textContent='note '+this.innerText"></div>
        <button onclick="document.querySelector('#e').textContent='seen'">Mark as seen</button><p id=e></p>
        <form onsubmit="event.preventDefault();document.querySelector('#e').textContent='sent '+this.k.value"><input name=k placeholder="Order"><button>Go</button></form>
        <input type=file name=photo accept="image/*" style="display:none" onchange="document.querySelector('#e').textContent=this.files[0].name+' '+this.files[0].size">
        <div style="height:3000px"></div>
        """
    private func scripts() throws -> [String: String] {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appending(path: "pad-scripts.json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: String])
    }
    /// One script on the page, and what it gave back.
    private func run(_ js: String, settle: Bool = false) async throws -> Any {
        let answer = try await Pages.shared.run(["op": "run", "page": "test", "js": js, "settle": settle])
        let r = try XCTUnwrap(answer as? [String: Any])
        return try JSONSerialization.jsonObject(with: Data(try XCTUnwrap(r["value"] as? String).utf8), options: .fragmentsAllowed)
    }
    private func text() async throws -> String { try await run("return JSON.stringify(document.querySelector('#e').textContent)") as? String ?? "" }

    func testAPageIsReadAndUsedAsByHand() async throws {
        let js = try scripts()
        _ = await Pages.shared.put("test", Self.html, at: "https://shop.example/")
        func number(_ name: String) async throws -> Int {
            let read = try await run(js["read"]!)
            let items = try XCTUnwrap((read as? [String: Any])?["items"] as? [[String: Any]])
            return try XCTUnwrap(items.first { ($0["names"] as? [String])?.contains(name) == true }?["i"] as? Int, name)
        }
        let read = try await run(js["read"]!)
        let page = try XCTUnwrap(read as? [String: Any])
        XCTAssertEqual(page["more"] as? Bool, true)
        XCTAssertTrue((page["items"] as? [[String: Any]] ?? []).contains { ($0["t"] as? String)?.contains("612 dollars") == true })

        func use(_ script: String, _ name: String) async throws -> String {
            let n = try await number(name)
            return try await run(js[script]!.replacingOccurrences(of: "777", with: String(n)), settle: true) as? String ?? ""
        }
        var how = try await use("type", "Search"); XCTAssertEqual(how, "ok")
        var now = try await text(); XCTAssertEqual(now, "heard Blue \"card\"")
        how = try await use("type", "Sort"); XCTAssertEqual(how, "ok")
        now = try await text(); XCTAssertEqual(now, "sorted Blue \"card\"")
        how = try await use("type", "Note"); XCTAssertEqual(how, "ok")
        now = try await text(); XCTAssertEqual(now, "note Blue \"card\"")
        how = try await use("click", "Mark as seen"); XCTAssertEqual(how, "ok")
        now = try await text(); XCTAssertEqual(now, "seen")
        how = try await use("type", "Order"); XCTAssertEqual(how, "ok")
        let focus = try await run(js["focus"]!) as? [String: Any]; XCTAssertEqual(focus?["on"] as? String, "field")
        _ = try await run(js["enter"]!, settle: true)
        now = try await text(); XCTAssertEqual(now, "sent Blue \"card\"")
        // A picture goes into a field nobody sees, as if it had been picked.
        _ = try await run(js["piece"]!)
        how = try await use("attach", "photo (pictures), one"); XCTAssertEqual(how, "ok")
        now = try await text(); XCTAssertEqual(now, "card.jpg 5")
        _ = try await run(js["scroll"]!)
        let down = try await run("return JSON.stringify(scrollY)") as? Double ?? 0; XCTAssertGreaterThan(down, 100)
        // What was typed for the owner here is ours to read again, and stays readable.
        let again = try await run(js["read"]!) as? [String: Any]
        XCTAssertTrue((again?["items"] as? [[String: Any]] ?? []).contains { ($0["v"] as? String) == "Blue \"card\"" })
        XCTAssertFalse(Pages.shared.open["test"]!.canBecomeFirstResponder, "out of sight, it never takes the keyboard")
        let shot = try await Pages.shared.run(["op": "shot", "page": "test"]) as? [String: String]; XCTAssertGreaterThan(shot?["jpeg"]?.count ?? 0, 1000)
        _ = try await Pages.shared.run(["op": "close", "page": "test"])
        do { _ = try await run("return '1'"); XCTFail("it is closed") } catch { XCTAssertEqual(error.localizedDescription, "closed") }
    }

    /// While you sign in, nothing reads that page. An agent's page never comes over what you are doing.
    func testSigningInIsYoursAlone() async throws {
        _ = await Pages.shared.put("agent-scout", Self.html, at: "https://www.shop.example/login")
        _ = try await Pages.shared.run(["op": "ask", "page": "agent-scout", "who": "scout", "why": "to see your orders"])
        XCTAssertNil(Pages.shared.showing)
        let want = try XCTUnwrap(Pages.shared.wants.first)
        XCTAssertEqual(want.host, "shop.example")
        Pages.shared.show(want)
        do { _ = try await Pages.shared.run(["op": "run", "page": "agent-scout", "js": "return '1'"]); XCTFail("you are typing there") } catch {}
        Pages.shared.later(want)
        XCTAssertEqual(Pages.shared.wants.count, 1)
        // The page goes, and what the agent waits for stays, with its address.
        _ = try await Pages.shared.run(["op": "close", "page": "agent-scout"])
        XCTAssertEqual(Pages.shared.wants.map(\.address), ["https://www.shop.example/login"])
        XCTAssertNil(Pages.shared.hosts["agent-scout"])
        Pages.shared.forgetAll()
        XCTAssertTrue(Pages.shared.wants.isEmpty)
    }

    /// The name above the page is the site that answered, whatever was asked for.
    func testTheSiteIsTheOneThatIsThere() async throws {
        _ = await Pages.shared.put("test", Self.html, at: "https://www.shop.example/")
        XCTAssertEqual(Pages.shared.hosts["test"], "shop.example")
        _ = await Pages.shared.put("test", "<title>Other</title><p>elsewhere</p>", at: "https://evil.example/")
        XCTAssertEqual(Pages.shared.hosts["test"], "evil.example")
        _ = await Pages.shared.put("test", Self.html, at: "http://shop.example/")
        do { _ = try await Pages.shared.run(["op": "ask", "page": "test", "who": "scout", "why": "x"]); XCTFail("anyone could listen there") } catch {}
        XCTAssertEqual(Pages.site("signin.ebay.com"), "ebay.com")
        XCTAssertEqual(Pages.site("ebay.com"), "ebay.com")
        _ = try await Pages.shared.run(["op": "close", "page": "test"])
    }

    /// What the owner types themselves is never read, also when the page moves it to another field.
    func testWhatYouTypeIsNotRead() async throws {
        let js = try scripts()
        let view = await Pages.shared.put("test", "<title>Code</title><input id=a aria-label=First><input id=b aria-label=Second><p id=e></p>", at: "https://shop.example/")
        // A hand's typing is trusted, and so is this, from the page's own side.
        _ = try await view.callAsyncJavaScript("const a = document.querySelector('#a'); a.focus(); document.execCommand('insertText', false, 'my own words'); document.querySelector('#b').value = 'my own words'", arguments: [:], in: nil, contentWorld: .page)
        let read = try await run(js["read"]!) as? [String: Any]
        let values = (read?["items"] as? [[String: Any]] ?? []).compactMap { $0["v"] as? String }
        XCTAssertEqual(values.filter { $0 == "(filled)" }.count, 2, "\(values)")
        XCTAssertFalse(values.contains { $0.contains("own") })
        _ = try await Pages.shared.run(["op": "close", "page": "test"])
    }

    func testAPlaceInTheSamePageIsNoOtherPage() {
        let here = URL(string: "https://mail.example/u/0/#inbox")
        XCTAssertFalse(Pages.other(URL(string: "https://mail.example/u/0/#sent")!, here))
        for else_ in ["https://mail.example/u/1/#inbox", "https://mail.example/u/0/", "https://a.example/"] { XCTAssertTrue(Pages.other(URL(string: else_)!, here), else_) }
        XCTAssertTrue(Pages.other(URL(string: "https://a.example/#x")!, nil))
    }
    func testOnlyTheInternetIsOpened() {
        for good in ["https://www.ebay.com/sh/ovw", "http://a.example/x", "https://8.8.8.8/"] { XCTAssertTrue(Pages.may(URL(string: good)!), good) }
        for bad in ["http://192.168.1.1/", "http://10.0.0.4", "http://172.20.0.1", "http://localhost:8787", "http://printer.local", "file:///etc/hosts", "http://127.0.0.1", "http://router/", "itms-apps://x.y"] { XCTAssertFalse(Pages.may(URL(string: bad)!), bad) }
    }
}

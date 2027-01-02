// Finding an app among all those the server can link, and the link to an account there with what it pays.
import XCTest
@testable import Wingman

@MainActor
final class ServicesTests: XCTestCase {
    private func service(_ id: String, _ name: String, _ state: String = "available", what: String = "") -> Service { Service(id: id, name: name, what: what, state: state) }
    private func names(_ typed: String, _ mine: [Service], _ words: String, _ list: [Service]) -> [String] { Services.shown(typed, mine: mine, found: (words, list)).map { $0.name + ($0.state == "connected" ? "*" : "") } }

    func testYoursFirstThenTheServersOrder() {
        let mine = [service("gmail", "Gmail", "connected"), service("own", "Mail at home", "connected"), service("notion", "Notion")]
        let found = [service("gmail", "Gmail"), service("mailchimp", "Mailchimp"), service("zoho_mail", "Zoho Mail")]
        XCTAssertEqual(names("mail", mine, "mail", found), ["Mail at home*", "Gmail*", "Mailchimp", "Zoho Mail"], "each once, with the state it really has")
        XCTAssertEqual(names(" mail ", mine, "mail", found).count, 4)
        XCTAssertEqual(names("", mine, "mail", found), [])
    }

    func testBuiltInChatGPTLoginIsSeparateFromAPIsAndOtherServices() {
        for q in ["ChatGPT", "Chat GPT", "ChatGPT sign-in", "Sign in with ChatGPT", "Codex"] {
            XCTAssertTrue(Services.chatGPTSignIn(q))
        }
        for q in ["", "OpenAI API", "ChatGPT API", "chat", "my codex app"] {
            XCTAssertFalse(Services.chatGPTSignIn(q))
        }
    }

    func testWhileTheServerStillLooks() {
        let mine = [service("gmail", "Gmail", "connected")], found = [service("mailchimp", "Mailchimp"), service("mailjet", "Mailjet")]
        XCTAssertEqual(names("mailch", mine, "mail", found), ["Mailchimp"], "what still fits of the answer before")
        XCTAssertEqual(names("gm", mine, "", []), ["Gmail*"])
        XCTAssertEqual(names("max", mine, "mail", found), [], "an answer to other words is no answer")
    }

    func testARowOfTheServer() {
        let s = Service(["id": "maxfusion", "name": "Maxfusion", "what": "Pictures and videos", "group": "make", "how": "page", "state": "available", "key": true, "join": ["url": "https://example.com/r/1", "note": "Wingman earns a share."]])
        XCTAssertEqual(s?.join?.note, "Wingman earns a share.")
        XCTAssertEqual(s.map(ServicesView.line), "Pictures and videos", "what it asks for stands there before you tap")
        XCTAssertNil(Service(["id": "x", "name": "X", "state": "available"])?.join)
    }

    /// The link pays Wingman. Without the words that say so it is not shown, and neither is one that isn't safe.
    func testNoPaidLinkWithoutItsNote() {
        XCTAssertNil(Service.Join(["url": "https://example.com/r/1"]))
        XCTAssertNil(Service.Join(["url": "https://example.com/r/1", "note": "  "]))
        XCTAssertNil(Service.Join(["url": "http://example.com/r/1", "note": "A share."]))
        XCTAssertNil(Service.Join(["url": "javascript:alert(1)", "note": "A share."]))
        XCTAssertNil(Service.Join(nil))
        XCTAssertNotNil(Service.Join(["url": "https://example.com/r/1", "note": "A share."]))
    }

    func testHowManyThereAre() {
        let services = Services()
        services.take(["all": 2280, "found": [["id": "a", "name": "A", "state": "available"], ["name": "no id"]]], "a")
        XCTAssertEqual(services.all, 2280)
        XCTAssertEqual(services.found.list.map(\.id), ["a"])
        services.take([:], "b")
        XCTAssertEqual(services.all, 0, "an older server doesn’t say")
    }
}

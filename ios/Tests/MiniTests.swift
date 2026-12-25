// The rules of the small model in Apple's own JavaScriptCore: the same file and the same answers as in test/mini.test.ts.
import XCTest
@testable import Wingman

@MainActor
final class MiniTests: XCTestCase {
    private let rules = MiniRules()

    private func written(_ raw: String, sure: Double = -0.01) -> LocalEngine.Written {
        LocalEngine.Written(raw: raw, pieces: raw.map { LocalEngine.Piece(text: String($0), sure: $0 == "o" ? sure : -0.0001) })
    }
    private func steps(_ p: MiniRules.Plan?) -> [[String: Any]] { if case .run(let s) = p { return s }; return [] }
    private func why(_ p: MiniRules.Plan) -> String { if case .pass(let w) = p { return w }; return "" }

    func testTheRulesAreHere() throws {
        let setup = try XCTUnwrap(rules.setup)
        XCTAssertTrue(setup.grammar.contains("root ::="))
        XCTAssertTrue(setup.system.contains("{today}"))
        XCTAssertGreaterThan(setup.limit, 0)
    }

    func testEverydayThingsNeedNoModel() throws {
        guard case .say(let sum)? = rules.first("what's 12 times 13") else { return XCTFail("no sum") }
        XCTAssertEqual(sum, "156.")
        let todo = try XCTUnwrap(steps(rules.first("hey um remind me to call mum tomorrow at 9")).first)
        XCTAssertEqual(todo["tool"] as? String, "add_todo")
        let args = try XCTUnwrap(todo["args"] as? [String: Any]), due = try XCTUnwrap(DeviceTools.date(args["due"] as? String ?? ""))
        XCTAssertEqual(args["title"] as? String, "Call mum")
        XCTAssertEqual(Calendar.current.component(.hour, from: due), 9)
        XCTAssertTrue(Calendar.current.isDateInTomorrow(due))
        XCTAssertEqual(steps(rules.first("add milk, eggs and bread to my shopping list")).count, 3)
        for other in ["don't set an alarm", "who was napoleon", "what's the weather near me", ""] { XCTAssertNil(rules.first(other), other) }
    }

    func testOnlyWhatYouSaidIsDone() {
        let good = written(#"{"do":"todo","title":"feed the cat","when":"tomorrow at 9","list":""}"#)
        XCTAssertEqual(steps(rules.plan(good, said: ["tomorrow at 9 the cat, feed the cat I mean, note it"], answer: "")).count, 1)
        XCTAssertEqual(why(rules.plan(good, said: ["call mum tomorrow at 9"], answer: "")), "unsure")
        XCTAssertEqual(why(rules.plan(written(#"{"do":"todo","title":"feed the cat","when":"","list":""}"#, sure: -4), said: ["feed the cat"], answer: "")), "unsure", "it wasn't sure itself")
        XCTAssertEqual(why(rules.plan(written(#"{"do":"say","text":"It is 68 degrees."}"#), said: ["what's the weather"], answer: "")), "web")
        XCTAssertEqual(why(rules.plan(written("{nonsense"), said: ["hello"], answer: "")), "unsure")
    }

    func testWhatIsSaidComesFromTheDevice() throws {
        let look = try XCTUnwrap(steps(rules.first("am i free tomorrow")).first)
        XCTAssertEqual(rules.told(look, [[String: Any]]()), "Yes, nothing in your calendar tomorrow.")
        XCTAssertEqual(rules.match("milk", [["id": "1", "title": "Buy milk"], ["id": "2", "title": "Call Sam"]])?["id"], "1")
        XCTAssertEqual(rules.sofar(#"{"do":"say","text":"It is \"big\" and"#), #"It is "big" and"#)
        XCTAssertTrue(rules.undoes("Undo that."))
        XCTAssertFalse(rules.undoes("undo my last ten years"))
        XCTAssertTrue(rules.sorry("web", "private").contains("Private"))
    }

    func testAModelThatGoesInCirclesIsStopped() {
        XCTAssertTrue(LocalEngine.circles(String(repeating: "and then it went on and on and never came to an end, ", count: 8)))
        XCTAssertFalse(LocalEngine.circles("A short answer that says something once and then is over, as it should be."))
    }
}

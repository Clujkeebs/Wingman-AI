import XCTest
@testable import Wingman

/// What the server sends for cards, small apps, mail and questions with answers to pick from.
final class CornerTests: XCTestCase {
    func testCards() throws {
        let pick = try XCTUnwrap(ShownCard(["id": 4, "task": 9, "card": ["kind": "choices", "title": "Two that fit", "items": [["title": "One", "value": "$5", "picture": "http://plain.example/a.png"], ["title": "Two"]]], "state": ["picked": 1]]))
        guard case .choices(let list, _) = pick.what else { return XCTFail("not choices") }
        XCTAssertEqual(list.map(\.title), ["One", "Two"])
        XCTAssertEqual(list[0].picture, "", "a picture has to come over https")
        XCTAssertEqual(pick.picked, 1)
        let table = try XCTUnwrap(ShownCard(["id": 5, "card": ["kind": "table", "columns": ["A", "B", "C"], "rows": [["1"], ["1", "2", "3", "4"]]]]))
        XCTAssertEqual(table.what, .table(["A", "B", "C"], [["1", "", ""], ["1", "2", "3"]]), "every row is as wide as the head")
        XCTAssertEqual(ShownCard(["id": 5, "card": ["kind": "text", "title": "Caption", "text": "Pulled it!"]])?.what, .text("Pulled it!")); XCTAssertNil(ShownCard(["id": 5, "card": ["kind": "text", "text": ""]]))
        XCTAssertNil(ShownCard(["id": 6, "card": ["kind": "hologram"]]), "a kind this version cannot draw is left out")
        let line = try XCTUnwrap(ShownCard(["id": 7, "card": ["kind": "chart", "type": "line", "series": [["name": "a", "points": [["x", 1], ["y", 2.5]]], ["name": "one point", "points": [["x", 1]]]]]]))
        guard case .chart(let bars, _, let series) = line.what else { return XCTFail("not a chart") }
        XCTAssertFalse(bars); XCTAssertEqual(series.map(\.name), ["a"])
        XCTAssertEqual(series[0].points.map(\.y), [1, 2.5])
    }

    func testEveryAIsAnswer() throws {
        let card = try XCTUnwrap(ShownCard(["id": 8, "card": ["kind": "voices", "title": "", "items": [["name": "Claude", "model": "", "text": "Yes."], ["name": "Grok", "model": "m", "text": "", "why": "It took too long."]]]]))
        guard case .voices(let list) = card.what else { return XCTFail("not voices") }
        XCTAssertEqual(list.map(\.why), ["", "It took too long."])
        XCTAssertEqual(RoundCard.split("Buy the 2.5 inch one now. It lasts longer.").first, "Buy the 2.5 inch one now.")
        XCTAssertEqual(RoundCard.split("Buy the 2.5 inch one now. It lasts longer.").rest, "It lasts longer.")
        XCTAssertEqual(RoundCard.split("Yes, get that one\nIt is cheaper").first, "Yes, get that one")
        XCTAssertEqual(RoundCard.split("Yes").first, "Yes")
        XCTAssertEqual(RoundCard.split("Yes").rest, "")
    }

    @MainActor func testCardsArePutTogether() throws {
        func card(_ id: Int, _ title: String) throws -> ShownCard { try XCTUnwrap(ShownCard(["id": id, "card": ["kind": "checklist", "title": title, "items": ["a"]]])) }
        let now = Cards.joined([try card(1, "old"), try card(3, "three")], [try card(1, "new"), try card(2, "two")])
        XCTAssertEqual(now.map(\.title), ["new", "two", "three"])
    }

    func testSmallApp() throws {
        let app = try XCTUnwrap(Mini([
            "slug": "cards", "title": "Cards", "one": "card", "currency": "USD",
            "fields": [["key": "name", "label": "Card", "type": "text"], ["key": "paid", "label": "Paid", "type": "money"], ["key": "day", "label": "Day", "type": "date"], ["key": "state", "label": "State", "type": "choice", "options": ["To ship", "Sold"]],
                       ["key": "done", "label": "Shipped", "type": "check"], ["key": "profit", "label": "Profit", "type": "money", "sum": "paid * 2"]],
            "show": ["title": "name", "value": "paid", "done": "done", "group": "state", "sort": "paid", "down": true],
            "totals": [["label": "Paid", "type": "money", "value": 52], ["label": "Cards", "type": "number", "value": 3]],
            "rows": [["id": 1, "data": ["name": "A", "paid": 12, "state": "Sold", "done": false]], ["id": 2, "data": ["name": "B", "paid": 40, "state": "Sold", "done": true]],
                     ["id": 3, "data": ["name": "C", "paid": 5, "state": "To ship", "done": false, "day": "2026-12-24"]], ["id": 4, "data": ["name": "D", "paid": 30.5, "state": "Sold", "done": false]]],
        ] as [String: Any]))
        XCTAssertEqual(app.sorted.map(\.title), ["To ship", "Sold"], "groups in the order of the choices")
        XCTAssertEqual(app.sorted[1].rows.map(\.id), [4, 1, 2], "the largest first, what is ticked off last")
        XCTAssertEqual(app.rows[1].data["done"], .flag(true), "yes and no are not numbers")
        XCTAssertEqual(app.rows[0].data["paid"], .number(12))
        XCTAssertTrue(app.written("paid", .number(30.5)).contains("30.50"))
        XCTAssertFalse(app.written("paid", .number(12)).contains("12.00"))
        XCTAssertTrue(app.written("day", .text("2026-12-24")).contains("24"))
        XCTAssertEqual(app.fields.filter { !$0.worked }.count, 5, "what is worked out is not asked for")
    }

    func testMail() throws {
        let letter = try XCTUnwrap(Letter(["thread": "t1", "who": "Maria", "state": "sending", "draft": "Hi", "at": 1_790_000_000_000.0]))
        XCTAssertTrue(letter.sending)
        let promise = try XCTUnwrap(Promise(["id": 1, "owes": "me", "who": "Lena", "what": "Send it", "due": "2026-12-28", "state": "offered"]))
        XCTAssertTrue(promise.mine); XCTAssertFalse(promise.kept); XCTAssertTrue(promise.day.contains("28"))
        XCTAssertEqual(try XCTUnwrap(Promise(["id": 2, "what": "x"])).day, "")
    }

    func testAnswersToPick() throws {
        let ask = try XCTUnwrap(NoticeItem(["id": 1, "kind": "needs", "title": "Trips has a question", "agent": "trips", "options": "[\"Friday\",\"Saturday\"]"]))
        XCTAssertEqual(ask.options, ["Friday", "Saturday"])
        XCTAssertTrue(ask.asksToPick)
        XCTAssertFalse(ask.inTalk(Date()), "it stands with its buttons, not as news")
        let plain = try XCTUnwrap(NoticeItem(["id": 2, "kind": "needs", "title": "Which one?", "agent": "trips"]))
        XCTAssertFalse(plain.asksToPick); XCTAssertTrue(plain.inTalk(Date()))
        let agent = try XCTUnwrap(AgentItem(["slug": "trips", "name": "Trips", "status": "waiting", "asks": ["q": "Which day?", "options": ["Friday", "Saturday"]]]))
        XCTAssertEqual(agent.question, "Which day?"); XCTAssertEqual(agent.options.count, 2)
    }

    /// "Open my card sales app", said to Wingman: it goes there itself, and never to a place that isn't here.
    @MainActor
    func testPlacesAskedForByVoice() throws {
        let stage = Stage.shared
        for (to, corner) in [("files", Corner.files), ("mail", .mail), ("today", .today), ("tact", .tact), ("notes", .notes), ("things", .things), ("mini:card-sales", .mini("card-sales")), ("home", .day)] {
            XCTAssertTrue(Wiring.go(to), to)
            XCTAssertEqual(stage.at, .wingman, to); XCTAssertEqual(stage.corner, corner, to)
        }
        XCTAssertTrue(Wiring.go("settings:memory"))
        XCTAssertEqual(stage.at, .settings); XCTAssertEqual(stage.page, "memory")
        for no in ["settings:pay", "agent:nobody-here", "mini:", "nowhere", "", "javascript:x"] { XCTAssertFalse(Wiring.go(no), no) }
        XCTAssertEqual(stage.at, .settings, "a place that isn't here changes nothing")
        XCTAssertTrue(Wiring.go("home"))
    }

    func testAPauseSaysUntilWhen() throws {
        let day = Date(timeIntervalSince1970: 1_798_214_400), row: [String: Any] = ["slug": "scout", "name": "Scout", "status": "paused"]
        XCTAssertEqual(try XCTUnwrap(AgentItem(row)).line, "Paused")
        let soon = try XCTUnwrap(AgentItem(row.merging(["until": Date().addingTimeInterval(4 * 86_400).timeIntervalSince1970 * 1000]) { $1 }))
        XCTAssertTrue(soon.line.hasPrefix("Paused until ") && soon.line.contains("day at "), soon.line)
        XCTAssertTrue(AgentItem.said(day.addingTimeInterval(20 * 86_400), now: day).contains(" at "))
        XCTAssertTrue(AgentItem.said(Calendar.current.date(byAdding: .day, value: 1, to: day)!, now: day).hasPrefix("tomorrow at "))
    }
}

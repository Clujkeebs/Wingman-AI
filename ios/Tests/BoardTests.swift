// The board, being locked in, tables, tips, usage, and cards: what the server says about them, and what is checked before a card is kept.
import SwiftUI
import XCTest
@testable import Wingman

@MainActor
final class BoardTests: XCTestCase {
    /// As it comes over the wire: a yes is a number there too.
    private func json(_ text: String) throws -> [String: Any] { try XCTUnwrap(JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any]) }

    // MARK: The board

    func testARowOfTheBoard() throws {
        let row = try XCTUnwrap(BoardRow(json(#"""
        {"slug":"scout","name":"Scout","bird":{"shape":"owl","kin":"cobalt"},"state":"blocked","task":"Compare prices","now":null,"progress":{"done":9,"all":7},"needs":"Buy it for $479?","ask":"a12",
         "next":"goes on by itself, round 3 of 12","last":{"at":1766650000000,"text":"It dropped."},"files":[{"id":3,"name":"Prices.csv"},{"name":"no id"}],"waiting":2,"locked":true,"ai":null,"since":null}
        """#)))
        XCTAssertEqual(row.state, .blocked); XCTAssertEqual(row.ask, "a12"); XCTAssertEqual(row.now, ""); XCTAssertNil(row.since)
        XCTAssertEqual(row.done, 7, "never more than there is"); XCTAssertEqual(row.files.count, 1); XCTAssertEqual(row.waiting, 2); XCTAssertTrue(row.locked)
        XCTAssertEqual(row.saidAt, Date(timeIntervalSince1970: 1_766_650_000))
    }

    func testARowFromAnotherVersion() {
        XCTAssertNil(BoardRow(["name": "Nobody"]))
        let bare = BoardRow(["slug": "a", "name": "A", "state": "dreaming"])
        XCTAssertEqual(bare?.state, .idle, "an unknown word is nothing to act on"); XCTAssertEqual(bare?.all, 0); XCTAssertEqual(bare?.files.count, 0)
    }

    func testTheLineAboveTheTalk() {
        func row(_ state: String, needs: String = "") -> BoardRow { BoardRow(["slug": UUID().uuidString, "name": "A", "state": state, "needs": needs])! }
        XCTAssertEqual(BoardRow.sum([row("running"), row("running", needs: "Buy it?")]), "1 working, 1 needs you", "one that asked and goes on needs you too")
        XCTAssertEqual(BoardRow.sum([row("failed", needs: "No internet")]), "", "that is why it stopped, not a question")
        XCTAssertEqual(BoardRow.sum([row("blocked"), row("running"), row("running"), row("idle")]), "2 working, 1 needs you")
        XCTAssertEqual(BoardRow.sum([row("blocked"), row("blocked")]), "2 need you")
        XCTAssertEqual(BoardRow.sum([row("done"), row("idle")]), "")
    }

    // MARK: Locked in

    func testAGoalSaysHowFarItIsAndHowItEnded() throws {
        let now = Date(timeIntervalSince1970: 1_766_650_000), ms = now.timeIntervalSince1970 * 1000
        let on = try XCTUnwrap(AgentGoal(["what": "Find one", "state": "on", "runs": 2, "most": 12]))
        XCTAssertEqual(on.line(now: now), "Round 3 of 12"); XCTAssertNil(on.end(now: now))
        XCTAssertEqual(AgentGoal(["what": "Find one", "state": "on", "runs": 12, "most": 12])?.line(now: now), "Round 12 of 12")
        XCTAssertTrue(try XCTUnwrap(AgentGoal(["what": "Find one", "state": "on", "runs": 0, "most": 3, "until": ms + 3_600_000])).line(now: now).hasPrefix("Round 1 of 3, until "))
        let done = AgentGoal(["what": "Find one", "state": "done", "said": "It is in the table Prices.", "ended": ms - 3_600_000])
        XCTAssertEqual(done?.end(now: now), "Agent report: It is in the table Prices."); XCTAssertNil(done?.end(now: now.addingTimeInterval(86_400)), "for a day")
        XCTAssertNil(AgentGoal(nil)); XCTAssertNil(AgentGoal(["state": "on"]))
    }

    func testOpenThingsComeFirst() {
        let rows: [[String: Any]] = [["id": 1, "what": "a", "state": "done"], ["id": 2, "what": "b", "state": "dropped"], ["id": 3, "what": "c", "state": "open"], ["id": 4, "what": "d"]]
        XCTAssertEqual(GoalItem.sorted(rows.compactMap(GoalItem.init)).map(\.id), [3, 4, 1, 2])
    }

    func testHowItsDoing() {
        XCTAssertEqual(AgentHow(["days": 30, "runs": 27, "done": 25, "failed": 2, "fixed": 1])?.line, "27 runs in 30 days, 25 done, you put 1 right")
        XCTAssertEqual(AgentHow(["days": 30, "runs": 1, "done": 1, "fixed": 0])?.line, "1 run in 30 days, 1 done")
        XCTAssertNil(AgentHow(["days": 30, "runs": 0]), "nothing to say")
    }

    // MARK: Tables

    func testATableAndItsNumbers() throws {
        let day = 86_400_000.0
        let rows = (0..<5).map { "{\"at\":\(1_766_000_000_000 + Double($0) * day),\"cells\":[\"Shop\",\(500 - $0),\($0 % 2 == 0),null]}" }.joined(separator: ",")
        let table = try XCTUnwrap(TableData(json("{\"name\":\"Prices\",\"columns\":[\"Store\",\"Price\",\"In stock\",\"Note\"],\"total\":812,\"rows\":[\(rows)]}")))
        XCTAssertEqual(table.numbers, [1], "a yes is no number"); XCTAssertEqual(table.rows[0].cells[2], .yes(true)); XCTAssertEqual(table.rows[1].cells[2].text, "No"); XCTAssertEqual(table.rows[0].cells[3], .none)
        XCTAssertTrue(table.timed); XCTAssertEqual(table.total, 812)
        let line = try XCTUnwrap(table.line(1))
        XCTAssertFalse(line.bars); XCTAssertEqual(line.series.points.map(\.y), [500, 499, 498, 497, 496]); XCTAssertEqual(Set(line.series.points.map(\.x)).count, 5)
    }

    func testRowsOfOneMomentStandByTheirNames() throws {
        func table(_ names: [String]) -> TableData? { TableData(["columns": ["Store", "Price"], "rows": names.enumerated().map { ["at": 1_766_000_000_000.0, "cells": [$0.element, 10.5 + Double($0.offset)] as [Any]] as [String: Any] }]) }
        let shops = try XCTUnwrap(table(["A", "B", "C", "D"]))
        XCTAssertFalse(shops.timed); XCTAssertEqual(shops.line(1)?.bars, true)
        XCTAssertNil(table(["A", "A", "C", "D"])?.line(1), "two points with one name would lie over each other"); XCTAssertNil(table(["A", "B", "C"])?.line(1), "three are read faster than drawn")
        XCTAssertEqual(TableData.Cell.number(2026).text, "2026")
        XCTAssertEqual(TableData(["columns": ["a", "b"], "rows": [["cells": ["x"]]]])?.rows.first?.cells.count, 2, "a short row is filled up")
    }

    // MARK: Messages and tips

    func testAMessageThatWaits() {
        let base: [String: Any] = ["id": 1, "ts": 1_766_000_000_000.0, "text": "And two more stores"]
        let waits = AgentMessage(base.merging(["who": "owner", "state": "waits", "told": "Check two more stores."]) { $1 })
        XCTAssertEqual(waits?.waits, true); XCTAssertEqual(waits?.told, "Check two more stores.")
        XCTAssertEqual(AgentMessage(base.merging(["who": "owner", "told": "And two more stores"]) { $1 })?.told, "", "the same words are nothing to show")
        XCTAssertEqual(AgentMessage(base.merging(["who": "agent", "state": "waits"]) { $1 })?.waits, false)
    }

    func testTipsFromAPost() {
        let card: [String: Any] = ["kind": "tips", "id": 4, "from": "Kim on X", "to": NSNull(), "tips": [["n": 1, "rule": "Begin with the number.", "why": "Faster."], ["n": 2, "rule": ""]]]
        XCTAssertEqual(ShownCard(["id": 9, "card": card])?.what, Offer(card).map { ShownCard.What.tips($0) }); XCTAssertEqual(Offer(card)?.tips.count, 1); XCTAssertNil(Offer(card)?.kept)
        XCTAssertEqual(Offer(card.merging(["kept": [Int]()]) { $1 })?.kept, []); XCTAssertNil(Offer(["id": 4, "tips": [[String: Any]]()]))
        XCTAssertTrue(LearnSheet.link("https://x.com/kim/status/1")); XCTAssertFalse(LearnSheet.link("look: https://x.com/kim")); XCTAssertFalse(LearnSheet.link("Be brief."))
    }

    // MARK: Usage, things online, apps to install

    func testUsage() throws {
        let u = UsageInfo(try json(#"{"plan":{"name":"Plan","day":{"used":141,"resets":1766650000000},"week":null},"today":[],"agents":[{"slug":"a","name":"A","runs":2,"tokens":5},{"slug":"b","name":"B","runs":1,"tokens":9},{"slug":"c","name":"C","runs":0,"tokens":0}],"tact":{"used":3,"limit":10,"unlimited":true},"limited":null}"#))
        XCTAssertEqual(u.day?.used, 1); XCTAssertNil(u.week); XCTAssertNil(u.tact); XCTAssertEqual(u.most, "Most today: B with 1 run, then A with 2"); XCTAssertFalse(u.empty)
        XCTAssertTrue(UsageInfo([:]).empty)
    }

    func testAutoAndFree() {
        XCTAssertNil(AutoPick(nil)); XCTAssertEqual(AutoPick(["on": true, "last": (0..<5).map { ["ai": "A\($0)", "what": "x", "why": ""] } as [[String: Any]]])?.last.count, 3)
        XCTAssertEqual(AiPreset(["id": "kilo", "name": "Free AI", "free": true, "note": "Read this."])?.note, "Read this."); XCTAssertEqual(AiPreset(["id": "x", "name": "X"])?.free, false)
    }

    func testWhatIsOnline() {
        let row: [String: Any] = ["slug": "shop", "name": "Shop", "url": "https://shop.example/a", "people": 12, "rows": 340, "data": true]
        XCTAssertEqual(OnlineThing(row)?.line, "12 people have an account, 340 entries"); XCTAssertEqual(OnlineThing(row)?.address, "shop.example/a")
        XCTAssertNil(OnlineThing(row.merging(["url": "javascript:alert(1)"]) { $1 }))
        let file: [String: Any] = ["id": 1, "name": "App.ipa"]
        XCTAssertNotNil(ShelfFile(file.merging(["install": "sidestore://install?url=x"]) { $1 })?.install); XCTAssertNil(ShelfFile(file.merging(["install": "https://bad.example"]) { $1 })?.install, "only SideStore installs"); XCTAssertNil(ShelfFile(file)?.install)
        XCTAssertEqual(GroupItem(["slug": "p", "name": "Scout and Echo", "pair": true])?.pair, true); XCTAssertEqual(GroupItem(["slug": "p", "name": "P"])?.pair, false)
    }

    // MARK: Logins and cards

    func testALogin() {
        XCTAssertEqual(Login.site(" https://www.eBay.com/signin?x=1 "), "ebay.com"); XCTAssertEqual(Login.site("shop.example"), "shop.example"); XCTAssertEqual(Login.site("ebay"), "ebay")
        let l = Login(["id": 3, "site": "ebay.com", "user": "k…@example.com", "allow": "whatever", "password": "never read"])
        XCTAssertEqual(l?.id, "3"); XCTAssertEqual(l?.allow, .ask, "what isn’t known asks"); XCTAssertNil(l?.used); XCTAssertFalse("\(l!)".contains("never read"))
        XCTAssertNil(Login(["id": 3]))
    }

    /// These are the numbers card companies print in their own manuals.
    func testOneWrongDigitShows() {
        for good in ["4242 4242 4242 4242", "5555555555554444", "378282246310005", "6011-1111-1111-1117", "3530111333300000"] { XCTAssertTrue(CardCheck.luhn(good), good) }
        for bad in ["4242 4242 4242 4241", "4242424242424224", "", "4242", "0000 0000 0000 0000", "42424242424242424242424"] { XCTAssertFalse(CardCheck.luhn(bad), bad) }
    }

    func testWhichCardItIs() {
        for (n, brand) in [("4242", "Visa"), ("5105", "Mastercard"), ("2221", "Mastercard"), ("2720", "Mastercard"), ("3782", "American Express"), ("6011", "Discover"), ("3530", "JCB"), ("3056", "Diners Club"), ("6200", "UnionPay"), ("9999", "Card")] { XCTAssertEqual(CardCheck.brand(n), brand, n) }
        XCTAssertEqual(CardCheck.spaced("4242424242424242"), "4242 4242 4242 4242"); XCTAssertEqual(CardCheck.spaced("378282246310005"), "3782 822463 10005"); XCTAssertEqual(CardCheck.spaced("4242 4"), "4242 4")
        XCTAssertTrue(CardCheck.code("123", brand: "Visa")); XCTAssertFalse(CardCheck.code("12a", brand: "Visa")); XCTAssertFalse(CardCheck.code("1234", brand: "Visa")); XCTAssertTrue(CardCheck.code("1234", brand: "American Express"))
    }

    func testACardHoldsUntilTheEndOfItsMonth() throws {
        let calendar = Calendar(identifier: .gregorian), now = try XCTUnwrap(calendar.date(from: DateComponents(year: 2026, month: 12, day: 31, hour: 12)))
        func check(_ s: String) -> CardCheck.Expiry { CardCheck.expiry(s, now: now, calendar: calendar) }
        XCTAssertEqual(check("12/26"), .good(month: 12, year: 2026)); XCTAssertEqual(check("11/26"), .over); XCTAssertEqual(check("0128"), .good(month: 1, year: 2028)); XCTAssertEqual(check("9 / 2028"), .good(month: 9, year: 2028)); XCTAssertEqual(check("01/2020"), .over)
        for bad in ["13/28", "00/28", "", "12", "1/2/28", "abc", "12/99", "12/028"] { XCTAssertEqual(check(bad), .wrong, bad) }
    }

    func testACardNeverPrintsItself() {
        let card = CardSecret(number: "4242424242424242", month: 9, year: 2028, name: "Sam", zip: "02139")
        var out = ""
        dump(card, to: &out)
        for text in ["\(card)", String(reflecting: card), String(describing: [card]), out] { XCTAssertFalse(text.contains("4242"), text); XCTAssertFalse(text.contains("Sam"), text) }
    }
}

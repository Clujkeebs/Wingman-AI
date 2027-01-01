// The birds, what an agent does by itself, and groups: what the server says about them, and what this device makes of it.
import SwiftUI
import XCTest
@testable import Wingman

@MainActor
final class FlockTests: XCTestCase {
    private func agent(_ more: [String: Any] = [:]) -> AgentItem { AgentItem(["slug": "scout", "name": "Scout", "status": "idle", "role": "Watch prices"].merging(more) { $1 })! }

    // MARK: Birds

    func testAPathIsReadAsItIsWritten() {
        // Several numbers after one letter, two pieces in one text, and lines across and down.
        let two = BirdPath.parse("M38 84V94M56 84V94")
        XCTAssertEqual(two.boundingRect, CGRect(x: 38, y: 84, width: 18, height: 10))
        XCTAssertEqual(BirdPath.parse("M10 10H30V20H10Z").boundingRect, CGRect(x: 10, y: 10, width: 20, height: 10))
        XCTAssertEqual(BirdPath.parse("M0 0 10 0 10 10Z").boundingRect, CGRect(x: 0, y: 0, width: 10, height: 10), "more pairs after M are lines")
        XCTAssertTrue(BirdPath.parse("M10 10H30V30H10Z").contains(CGPoint(x: 20, y: 20))); XCTAssertFalse(BirdPath.parse("M10 10H30V30H10Z").contains(CGPoint(x: 5, y: 20)))
        XCTAssertEqual(BirdPath.parse("M0 0C0 10 10 10 10 0").currentPoint, CGPoint(x: 10, y: 0)); XCTAssertEqual(BirdPath.parse("M0 0Q5 -8 10 -2.5").currentPoint, CGPoint(x: 10, y: -2.5))
        XCTAssertTrue(BirdPath.parse("").isEmpty)
    }

    func testEveryBirdStaysInItsBox() {
        for shape in BirdShape.allCases {
            var all = CGRect.null
            for part in shape.parts {
                switch part {
                case .path(let d, _), .wing(let d, _, _), .line(let d, _, _):
                    let path = BirdPath.parse(d)
                    XCTAssertFalse(path.isEmpty, "\(shape)"); all = all.union(path.boundingRect)
                case .circle(let x, let y, let r, _): all = all.union(CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r))
                }
            }
            XCTAssertTrue(CGRect(x: 0, y: 0, width: 100, height: 100).contains(all), "\(shape): \(all)"); XCTAssertGreaterThan(all.height, 70, "\(shape)")
            XCTAssertFalse(shape.eyes.isEmpty)
        }
    }

    func testTheServerSaysWhichBirdItIs() {
        XCTAssertEqual(agent(["bird": ["shape": "toucan", "kin": "sun"]]).bird, Bird(.toucan, .sun))
        XCTAssertNil(agent().bird, "an older server says nothing")
        XCTAssertEqual(Bird(["shape": "dodo", "kin": "leaf"]), Bird(.pip, .leaf), "one this version does not know")
        XCTAssertNil(Bird("toucan")); XCTAssertEqual(Bird(Bird(.kiwi, .brick).row), Bird(.kiwi, .brick))
        XCTAssertEqual(Faces.of(agent(["bird": ["shape": "toucan", "kin": "sun"]])), Bird(.toucan, .sun))
    }

    func testABirdFitsTheJobAndNobodyLooksTheSame() {
        XCTAssertEqual(Faces.shape(name: "Inbox", job: "Sort new mail every hour", code: false), .pelican)
        XCTAssertEqual(Faces.shape(name: "Scout", job: "Watch the price of the iPad", code: false), .owl)
        XCTAssertEqual(Faces.shape(name: "Shop page", job: "Make it faster", code: true), .woodpecker)
        XCTAssertEqual(Faces.shape(name: "Bo", job: "", code: false), Faces.shape(name: "Bo", job: "", code: false))
        XCTAssertEqual(Faces.colour(.owl, taken: []), .cobalt); XCTAssertEqual(Faces.colour(.owl, taken: [.cobalt]), .tangerine); XCTAssertEqual(Faces.colour(.owl, taken: Set(BirdColour.allCases)), .cobalt)
    }

    func testWordsCanBeReadOnEveryColour() {
        for c in BirdColour.allCases {
            let day = Kin.day(c.hex.tint), night = Kin.night(c.hex.body)
            XCTAssertGreaterThan(Shades.contrast(0x131316, day), 7, "\(c)"); XCTAssertGreaterThan(Shades.contrast(0xF4F4F2, night), 7, "\(c)")
            XCTAssertGreaterThanOrEqual(Shades.contrast(Shades.readable(c.hex.body, on: day), day), 4.5, "\(c)"); XCTAssertGreaterThanOrEqual(Shades.contrast(Shades.readable(c.hex.tint, on: night), night), 4.5, "\(c)")
        }
        XCTAssertEqual(Shades.contrast(0x000000, 0xFFFFFF), 21, accuracy: 0.01); XCTAssertEqual(Shades.mix(0x000000, 0xFFFFFF, 0.5), 0x808080)
    }

    func testWingsRestBetweenTheirBeats() {
        XCTAssertEqual(BirdView.beat(1.8), 0); XCTAssertLessThan(BirdView.beat(0.2), -5)
        for t in stride(from: 0.0, to: 6, by: 0.1) { XCTAssertLessThanOrEqual(abs(BirdView.beat(t)), 11); XCTAssertLessThan(abs(BirdView.gaze(t).x), 0.38, "the pupil stays in the eye") }
    }

    // MARK: Its details

    func testARoutineIsReadAndItsHoursCanBeChanged() throws {
        let r = try XCTUnwrap(Routine(["id": "m1", "title": "Prices", "when": "Every weekday at 8:00", "task": "Look", "on": true, "next": 1_800_000_000_000.0, "last": NSNull(), "kind": "time", "schedule": "weekdays 08:00"]))
        XCTAssertEqual(r.next, Date(timeIntervalSince1970: 1_800_000_000)); XCTAssertNil(r.last); XCTAssertFalse(r.event)
        var hours = try XCTUnwrap(Hours(r.schedule))
        XCTAssertEqual(hours.days, .work); hours.days = .one("fri"); hours.hour = 16; hours.minute = 5; XCTAssertEqual(hours.text, "weekly fri 16:05")
        for odd in [nil, "every 2h", "weekly xyz 10:00", "daily 25:00", "manual"] { XCTAssertNil(Hours(odd), odd ?? "nil") }
        XCTAssertEqual(Hours("daily 7:05")?.text, "daily 07:05")
        XCTAssertNil(Routine(["title": "No number"])); XCTAssertEqual(Routine(["id": "w3", "title": "Mail", "kind": "event"])?.event, true)
    }

    func testWhatItKeepsInMindSaysWhereItIsFrom() {
        let now = Date().timeIntervalSince1970 * 1000
        XCTAssertEqual(AgentNote(["id": 3, "text": "Only blue", "from": "You said it", "at": now])?.line, "You said it, today"); XCTAssertNil(AgentNote(["id": 3, "text": ""]))
        XCTAssertEqual(AgentApp(["id": "gmail", "name": "Gmail", "use": "read"])?.use, .read); XCTAssertEqual(AgentApp(["id": "x", "name": "X", "use": "later"])?.use, .off, "what is not known is not allowed")
    }

    // MARK: Groups

    func testAGroupSaysInOneLineWhatIsGoingOn() throws {
        let row: [String: Any] = ["slug": "mugs", "name": "Mugs", "about": "", "answers": "all", "lead": NSNull(), "members": ["scout"], "status": "idle", "step": NSNull(), "last": ["who": "agent", "agent": "scout", "text": "It is **live**", "ts": 1.0], "unseen": 2, "at": 1.0]
        let g = try XCTUnwrap(GroupItem(row))
        XCTAssertEqual(g.answers, .all); XCTAssertEqual(g.lead, ""); XCTAssertEqual(g.line([agent()]), "Scout: It is live"); XCTAssertEqual(g.line([]), "It is live", "someone who left")
        XCTAssertEqual(GroupItem(row.merging(["last": ["who": "owner", "agent": NSNull(), "text": "Go on", "ts": 1.0]]) { $1 })?.line([]), "You: Go on")
        XCTAssertEqual(GroupItem(row.merging(["status": "working", "step": "Scout: Reading"]) { $1 })?.line([]), "Scout: Reading"); XCTAssertEqual(GroupItem(row.merging(["status": "waiting"]) { $1 })?.line([]), "Waits for your answer")
        XCTAssertEqual(GroupItem(["slug": "a", "name": "A"])?.line([]), "Nothing said yet"); XCTAssertNil(GroupItem(["name": "A"]))
        XCTAssertEqual(NoticeItem(["id": 1, "title": "Done", "group": "mugs"])?.group, "mugs")
    }

    func testWhatOneSaysInARowIsJoined() throws {
        func m(_ id: Int, _ who: String, _ agent: String, _ at: Double) throws -> GroupMessage { try XCTUnwrap(GroupMessage(["id": id, "who": who, "agent": agent, "text": "x", "ts": at * 1000])) }
        let one = try m(1, "agent", "scout", 0)
        XCTAssertTrue(try m(2, "agent", "scout", 60).follows(one)); XCTAssertFalse(try m(2, "agent", "inbox", 60).follows(one)); XCTAssertFalse(try m(2, "agent", "scout", 7200).follows(one)); XCTAssertFalse(one.follows(nil))
        XCTAssertFalse(try m(3, "owner", "", 1).follows(try m(2, "owner", "", 0))); XCTAssertNil(GroupMessage(["id": 1, "who": "robot", "text": "x"]))
    }

    func testNamesAreFoundWithTheirSpaces() {
        let text = "@Shop page ask @shop, @Scouting no, @you yes, a@you.com no"
        XCTAssertEqual(Mentions.find(text, ["Shop", "Shop page", "Scout"]).map(\.name), ["Shop page", "Shop", "you"])
        XCTAssertEqual(Mentions.open("hi @", ["Scout"]), ""); XCTAssertEqual(Mentions.open("hi @sc", ["Scout"]), "sc"); XCTAssertEqual(Mentions.open("@Shop pa", ["Shop page"]), "Shop pa")
        for none in ["hi", "a@sc", "@Scout go", "@zz"] { XCTAssertNil(Mentions.open(none, ["Scout"]), none) }
        XCTAssertEqual(Mentions.complete("hi @sc", "Scout"), "hi @Scout ")
        let tinted = Mentions.tinted(AttributedString("Ask @Scout now"), ["Scout": Kin(.cobalt)])
        XCTAssertEqual(String(tinted.characters), "Ask @Scout now"); XCTAssertEqual(tinted.runs.count, 3)
    }

    func testAGroupIsPutTogether() {
        var draft = GroupDraft()
        draft.toggle("scout"); XCTAssertFalse(draft.ready, "one is no group"); draft.toggle("inbox"); XCTAssertTrue(draft.ready)
        XCTAssertEqual(draft.body["lead"] as? String, "scout"); draft.lead = "inbox"; XCTAssertEqual(draft.body["lead"] as? String, "inbox"); draft.toggle("inbox"); XCTAssertEqual(draft.body["lead"] as? String, "scout")
        for i in 0..<12 { draft.toggle("a\(i)") }
        XCTAssertEqual(draft.members.count, GroupDraft.most)
        XCTAssertEqual(GroupDraft.called(["A"]), "A"); XCTAssertEqual(GroupDraft.called(["A", "B", "C"]), "A, B and C"); XCTAssertEqual(GroupDraft.called(["A", "B", "C", "D"]), "A, B and 2 more")
    }

    func testSameGroupSlugNeverSharesDraftOrApprovalAcrossOwners() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let a = DraftBook(directory: root.appendingPathComponent("a"))
        let b = DraftBook(directory: root.appendingPathComponent("b"))
        let slug = UUID().uuidString, ref = UUID().uuidString
        let first = GroupChat.open(slug, in: a)
        first.unsent = "Only for A"
        first.asks = ["approval-a"]
        XCTAssertTrue(first === GroupChat.open(slug, in: a))
        XCTAssertTrue(a.begin(ref, place: .group(slug), text: first.unsent))
        let second = GroupChat.open(slug, in: b)
        XCTAssertFalse(second === first)
        XCTAssertTrue(second.unsent.isEmpty)
        XCTAssertTrue(second.asks.isEmpty)
        XCTAssertFalse(first.current)
        await first.say("Only for A", reference: ref)
        XCTAssertEqual(a.visible.count, 1)
        XCTAssertEqual(a.visible.first?.rejected, true)
        XCTAssertTrue(b.visible.isEmpty)
        XCTAssertTrue(GroupChat.open(slug, in: b) === second)
    }

    func testWhatYouSayToAGroupIsNotForWingman() {
        let stage = Stage()
        stage.hearing = Stage.ear("mugs"); stage.starts("tap")
        XCTAssertEqual(stage.hearing, "group:mugs")
        stage.at = .group("mugs"); XCTAssertFalse(stage.room([])); stage.starts("wake"); XCTAssertNil(stage.hearing)
    }

    func testTheCrewIsATable() {
        let card = ShownCard(["id": 1, "card": ["kind": "crew", "title": "Overnight", "rows": [["slug": "scout", "did": "Compared 3 stores", "needs": NSNull()], ["slug": "inbox", "did": "Sorted 63 mails", "needs": "2 to approve"], ["did": "nobody"]]]])
        XCTAssertEqual(card?.what, .crew([.init(slug: "scout", did: "Compared 3 stores", needs: ""), .init(slug: "inbox", did: "Sorted 63 mails", needs: "2 to approve")]))
        XCTAssertNil(ShownCard(["id": 1, "card": ["kind": "crew", "rows": [[String: Any]]()]]))
    }
}

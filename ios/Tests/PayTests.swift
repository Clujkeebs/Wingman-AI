// A payment ends in one way that everybody knows of: you answered, or it is said that nothing was paid. And what stands around it: which
// device is asked, whose window covers a page, and rules from a post that hold only when they do.
import UIKit
import XCTest
@testable import Wingman

@MainActor
final class PayTests: XCTestCase {
    private func payment(_ seconds: TimeInterval = 60) -> Payment { Payment(shop: "Northgate", host: "northgate.example", amount: "$38.90", what: "", card: nil, until: Date().addingTimeInterval(seconds)) }
    private func soon(_ seconds: Double = 5, _ done: @MainActor () -> Bool) async -> Bool {
        for _ in 0..<Int(seconds * 10) { if done() { return true }; try? await Task.sleep(for: .milliseconds(100)) }
        return done()
    }

    /// The server gives up on an answer when the line is gone. The question has to go as well, and you are told.
    func testALostLineEndsTheQuestion() async throws {
        let wallet = Wallet.shared, p = payment()
        let asked = Task { try await wallet.ask(p) }
        let up = await soon { wallet.asking?.id == p.id }
        XCTAssertTrue(up)
        Brain.shared.notice = ""
        wallet.lost()
        XCTAssertNil(wallet.asking)
        XCTAssertTrue(Brain.shared.notice.contains("nothing was paid"), Brain.shared.notice)
        do { _ = try await asked.value; XCTFail("it can’t have been paid") } catch { XCTAssertTrue(error.localizedDescription.contains("nothing was paid"), error.localizedDescription) }
        let late = await wallet.agree(p, card: KeptCard(id: "none", brand: "Visa", last4: "4242", label: ""), code: "123")
        XCTAssertNotNil(late, "a yes that comes after it says so")
        let gone = await soon { Handing.front?.presentingViewController == nil }
        XCTAssertTrue(gone, "also when the page was still on its way in")
        Brain.shared.notice = ""
        wallet.lost()
        XCTAssertEqual(Brain.shared.notice, "", "without a payment a lost line is nothing to talk about")
    }

    func testNoIsNo() async throws {
        let wallet = Wallet.shared, p = payment()
        let asked = Task { try await wallet.ask(p) }
        let up = await soon { wallet.asking?.id == p.id && (wallet.shown || UIApplication.shared.applicationState != .active) }
        try XCTSkipUnless(up && UIApplication.shared.applicationState == .active, "the question needs Wingman in front")
        wallet.refuse(p)
        do { _ = try await asked.value; XCTFail("you said no") } catch { XCTAssertEqual(error.localizedDescription, "You said no.") }
        let gone = await soon { Handing.front?.presentingViewController == nil }
        XCTAssertTrue(gone, "nothing is left on the screen")
    }

    /// Closing a page takes everything along that lies over it. The question comes back, because nobody answered it.
    func testTheQuestionComesBackWhenThePageBelowItCloses() async throws {
        try XCTSkipUnless(UIApplication.shared.applicationState == .active, "the question needs Wingman in front")
        let root = try XCTUnwrap(Handing.front), below = UIViewController(), wallet = Wallet.shared, p = payment()
        root.present(below, animated: false)
        let laid = await soon { below.viewIfLoaded?.window != nil }
        try XCTSkipUnless(laid, "this window shows no pages")
        let asked = Task { try await wallet.ask(p) }
        let up = await soon { wallet.shown && Handing.front !== below }
        XCTAssertTrue(up)
        try await Task.sleep(for: .seconds(1)) // it slides in first
        root.dismiss(animated: false)
        let back = await soon(8) { below.presentingViewController == nil && wallet.shown }
        XCTAssertTrue(back)
        XCTAssertEqual(wallet.asking?.id, p.id, "it still waits for you")
        wallet.refuse(p)
        _ = try? await asked.value
        let gone = await soon { Handing.front?.presentingViewController == nil }
        XCTAssertTrue(gone)
    }

    /// The server asks the device that says it can pay. A card on the iPhone must not be looked for on the iPad.
    func testOnlyADeviceWithACardCanPay() {
        XCTAssertEqual(DeviceTools.can.contains("card"), !Wallet.shared.cards.isEmpty && !HomeFeed.shared.guest)
        XCTAssertEqual(Wallet.shared.pays, !Wallet.shared.cards.isEmpty && !HomeFeed.shared.guest)
    }

    // MARK: The cover

    func testOnlyItsOwnWindowCoversAPage() {
        let mine = NSObject(), other = NSObject()
        XCTAssertTrue(CoverWindow.concerns(mine, mine))
        XCTAssertFalse(CoverWindow.concerns(mine, other), "the second window was closed")
        XCTAssertFalse(CoverWindow.concerns(mine, nil))
        XCTAssertTrue(CoverWindow.concerns(nil, other), "not known yet: rather covered once too often")
    }

    // MARK: Rules from a post

    func testUndecidedUntilYouSaySo() throws {
        let row: [String: Any] = ["id": 4, "from": "Kim on X", "tips": [["n": 1, "rule": "Begin with the number."]]]
        let new = try XCTUnwrap(Offer(row)), old = try XCTUnwrap(Offer(row.merging(["kept": [1]]) { $1 }))
        XCTAssertTrue(Learning.open(new, [:]))
        XCTAssertFalse(Learning.open(new, [4: []]), "none of it is an answer too")
        XCTAssertFalse(Learning.open(old, [:]), "answered somewhere else")
        XCTAssertFalse(Learning.open(nil, [:]))
    }
}

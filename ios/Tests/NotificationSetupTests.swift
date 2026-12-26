import XCTest
import UserNotifications
@testable import Wingman

final class NotificationSetupTests: XCTestCase {
    func testNotificationsRequireActualPermission() {
        XCTAssertFalse(Notify.canDeliver(.notDetermined))
        XCTAssertFalse(Notify.canDeliver(.denied))
        XCTAssertTrue(Notify.canDeliver(.authorized))
        XCTAssertTrue(Notify.canDeliver(.provisional))
    }
}

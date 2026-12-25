import CoreLocation
import XCTest
@testable import Wingman

@MainActor
final class AroundTests: XCTestCase {
    func testTheServerNeverHearsTheSpot() {
        XCTAssertEqual(Around.rough(42.360081), 42.4)
        XCTAssertEqual(Around.rough(-71.058884), -71.1)
    }
    func testTheWayThereIsApplesMap() throws {
        let link = try XCTUnwrap(URLComponents(string: Around.way("Joe’s & Sons", CLLocationCoordinate2D(latitude: 42.36, longitude: -71.05))))
        XCTAssertEqual(link.host, "maps.apple.com")
        XCTAssertEqual(link.queryItems?.first { $0.name == "daddr" }?.value, "42.36,-71.05")
        XCTAssertEqual(link.queryItems?.first { $0.name == "q" }?.value, "Joe’s & Sons")
    }
    func testTheDeviceTellsWhatItIs() async throws {
        let said = await Around.device()
        XCTAssertNotNil(said["system"] as? String)
        XCTAssertGreaterThan(said["total"] as? Double ?? 0, 1e9)
        do { _ = try await Around.run(["do": "dance"]); XCTFail("it can’t") } catch {}
    }
}

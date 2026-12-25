// "Remind me when I get there": finds the place through Apple Maps. Where you are stays on this device and Apple's Maps;
// your server only hears the name and address of the places you asked for, and the town you are in.
import CoreLocation
import EventKit
import MapKit
import UIKit

@MainActor
enum Places {
    struct Found {
        let name: String
        let address: String
        let spot: CLLocation
    }

    /// The nearest place with that name, or the address itself.
    static func find(_ words: String) async throws -> Found {
        let own = ["home", "my home", "my house", "work", "my work", "the office", "my office", "school", "here"]
        guard !own.contains(words.lowercased()) else { throw DeviceTools.Problem("It needs the address for “\(words)”. Ask for it once and remember it.") }
        let ask = MKLocalSearch.Request()
        ask.naturalLanguageQuery = words
        ask.resultTypes = [.address, .pointOfInterest]
        // A full address needs no nearest one, so it never asks where you are.
        let whole = NSRange(words.startIndex..., in: words)
        let address = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.address.rawValue)
        let me = address?.firstMatch(in: words, range: whole) == nil ? await here() : nil
        if let me { ask.region = MKCoordinateRegion(center: me.coordinate, latitudinalMeters: 30_000, longitudinalMeters: 30_000) }
        guard let items = try? await MKLocalSearch(request: ask).start().mapItems, !items.isEmpty else { throw DeviceTools.Problem("Maps finds no place called “\(words)”. Try its address.") }
        let all = items.compactMap { item -> Found? in
            guard let spot = item.placemark.location else { return nil }
            return Found(name: item.name ?? words, address: item.placemark.title ?? "", spot: spot)
        }
        guard let first = all.first else { throw DeviceTools.Problem("Maps finds no place called “\(words)”. Try its address.") }
        // Of the places that really have that name the nearest, else what Maps thinks is meant.
        let same = all.filter { $0.name.localizedCaseInsensitiveContains(words) }
        guard let me else { return first }
        return same.min { $0.spot.distance(from: me) < $1.spot.distance(from: me) } ?? first
    }

    static func alarm(_ place: Found, leaving: Bool) -> EKAlarm {
        let there = EKStructuredLocation(title: place.name)
        there.geoLocation = place.spot
        there.radius = 150
        let ring = EKAlarm()
        ring.structuredLocation = there
        ring.proximity = leaving ? .leave : .enter
        return ring
    }

    /// Where this device is, to pick the nearest one and to know the town. Asked once, and never needed for a full address.
    static func here() async -> CLLocation? {
        let state = CLLocationManager().authorizationStatus
        guard state != .denied, state != .restricted, UIApplication.shared.applicationState == .active else { return nil }
        let session = CLServiceSession(authorization: .whenInUse)
        defer { session.invalidate() }
        let look = Task { () -> CLLocation? in
            for try await now in CLLocationUpdate.liveUpdates() {
                if let spot = now.location { return spot }
                if now.authorizationDenied || now.authorizationDeniedGlobally { return nil }
            }
            return nil
        }
        let late = Task { try? await Task.sleep(for: .seconds(state == .notDetermined ? 12 : 5)); look.cancel() }
        defer { late.cancel() }
        return try? await look.value
    }
}

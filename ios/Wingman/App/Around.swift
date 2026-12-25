// The town you are in, what is near you on Apple's map, and how this device is doing. Asked for by your server when you ask, and answered
// without opening anything. The spot itself stays here: your server hears the town, and a position rounded to about seven miles.
import CoreLocation
import MapKit
import UIKit

@MainActor
enum Around {
    static func run(_ a: [String: Any]) async throws -> Any {
        func text(_ key: String) -> String { (a[key] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
        switch text("do") {
        case "where": return try await text("name").isEmpty ? town() : town(named: text("name"))
        case "near": return try await near(text("what"), nearest: a["nearest"] as? Bool ?? false)
        case "way": return try await way(to: text("to"), walking: a["walking"] as? Bool ?? false)
        case "device": return await device()
        default: throw DeviceTools.Problem("This version of Wingman can’t do that yet.")
        }
    }

    // MARK: The town

    private static let key = "aroundTown"
    /// The last one, for when Wingman is not in front: iOS tells an app where it is only while you use it.
    private static var last: [String: Any]? { UserDefaults.standard.dictionary(forKey: key) }

    static func town() async throws -> [String: Any] {
        if let spot = await Places.here(), let mark = try? await CLGeocoder().reverseGeocodeLocation(spot).first, var said = tell(mark, at: spot) {
            said["at"] = Date().timeIntervalSince1970 * 1000
            UserDefaults.standard.set(said, forKey: key)
            return said
        }
        if let last { return last }
        switch CLLocationManager().authorizationStatus {
        case .denied, .restricted: throw DeviceTools.Problem("You don’t let Wingman know where you are. Allow it in the Settings app, or say the town with it.")
        default: throw DeviceTools.Problem("Open Wingman for a moment, so it can see which town you are in. Or say the town with it.")
        }
    }
    static func town(named name: String) async throws -> [String: Any] {
        guard let mark = try? await CLGeocoder().geocodeAddressString(name).first, let spot = mark.location, let said = tell(mark, at: spot) else { throw DeviceTools.Problem("I can't tell where that is.") }
        return said
    }
    private static func tell(_ mark: CLPlacemark, at spot: CLLocation) -> [String: Any]? {
        guard let town = mark.locality ?? mark.subAdministrativeArea ?? mark.administrativeArea ?? mark.country else { return nil }
        return ["town": town, "region": mark.administrativeArea ?? "", "country": mark.isoCountryCode ?? "",
                "lat": rough(spot.coordinate.latitude), "lon": rough(spot.coordinate.longitude), "tz": (mark.timeZone ?? .current).identifier]
    }
    /// One digit behind the point: enough for the weather, and no address.
    nonisolated static func rough(_ x: Double) -> Double { (x * 10).rounded() / 10 }

    // MARK: Near you

    static func near(_ what: String, nearest: Bool) async throws -> [[String: Any]] {
        guard !what.isEmpty else { throw DeviceTools.Problem("What are you looking for?") }
        let exact = await Places.here()
        let me: CLLocation
        if let exact { me = exact } else if let last, let lat = last["lat"] as? Double, let lon = last["lon"] as? Double { me = CLLocation(latitude: lat, longitude: lon) } else { _ = try await town(); throw DeviceTools.Problem("Open Wingman for a moment, so it can see what is near you.") }
        let ask = MKLocalSearch.Request()
        ask.naturalLanguageQuery = what
        ask.resultTypes = [.pointOfInterest]
        ask.region = MKCoordinateRegion(center: me.coordinate, latitudinalMeters: 20_000, longitudinalMeters: 20_000)
        guard let items = try? await MKLocalSearch(request: ask).start().mapItems else { return [] }
        var found: [(CLLocationDistance, [String: Any])] = []
        for item in items {
            guard let name = item.name, let spot = item.placemark.location else { continue }
            let far = spot.distance(from: me)
            guard far < 80_000 else { continue }
            var one: [String: Any] = ["name": name, "address": address(item.placemark), "go": way(name, spot.coordinate)]
            // Without the exact spot, a distance would only be a guess.
            if exact != nil { one["meters"] = far.rounded() }
            if let phone = item.phoneNumber { one["phone"] = phone }
            if let url = item.url { one["url"] = url.absoluteString }
            found.append((far, one))
        }
        if nearest { found.sort { $0.0 < $1.0 } }
        return found.prefix(8).map { $0.1 }
    }
    private static func address(_ p: MKPlacemark) -> String {
        let street = [p.subThoroughfare, p.thoroughfare].compactMap { $0 }.joined(separator: " ")
        return [street, p.locality ?? ""].filter { !$0.isEmpty }.joined(separator: ", ")
    }
    nonisolated static func way(_ name: String, _ to: CLLocationCoordinate2D) -> String {
        var link = URLComponents(string: "https://maps.apple.com/")!
        link.queryItems = [URLQueryItem(name: "daddr", value: "\(to.latitude),\(to.longitude)"), URLQueryItem(name: "q", value: name)]
        return link.url?.absoluteString ?? ""
    }

    /// How long it takes from here, as Apple’s map says right now.
    static func way(to words: String, walking: Bool) async throws -> [String: Any] {
        guard let me = await Places.here() else { throw DeviceTools.Problem("Open Wingman for a moment, so it can see where you start.") }
        let place = try await Places.find(words)
        let ask = MKDirections.Request()
        ask.source = MKMapItem(placemark: MKPlacemark(coordinate: me.coordinate))
        ask.destination = MKMapItem(placemark: MKPlacemark(coordinate: place.spot.coordinate))
        ask.transportType = walking ? .walking : .automobile
        guard let answer = try? await MKDirections(request: ask).calculateETA() else { throw DeviceTools.Problem("Maps knows no way to \(place.name).") }
        return ["minutes": (answer.expectedTravelTime / 60).rounded(), "meters": answer.distance.rounded(), "name": place.name, "address": place.address]
    }

    // MARK: This device

    static func device() async -> [String: Any] {
        let me = UIDevice.current
        me.isBatteryMonitoringEnabled = true
        if me.batteryLevel < 0 { try? await Task.sleep(for: .milliseconds(150)) }
        var said: [String: Any] = ["model": me.userInterfaceIdiom == .pad ? "iPad" : "iPhone", "system": me.systemName + " " + me.systemVersion, "saving": ProcessInfo.processInfo.isLowPowerModeEnabled]
        if me.batteryLevel >= 0 {
            said["battery"] = Double(me.batteryLevel)
            said["charging"] = me.batteryState == .charging || me.batteryState == .full
        }
        let home = URL(fileURLWithPath: NSHomeDirectory())
        if let room = try? home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey]) {
            if let free = room.volumeAvailableCapacityForImportantUsage { said["free"] = Double(free) }
            if let total = room.volumeTotalCapacity { said["total"] = Double(total) }
        }
        return said
    }
}

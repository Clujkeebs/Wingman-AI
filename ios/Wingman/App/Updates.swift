import SwiftUI

/// Keeps the app current: finds a newer published build and hands it to SideStore,
/// which signs it for this device. iOS lets no app replace itself, so SideStore's own Install tap is the one step left.
@MainActor
final class Updates: ObservableObject {
    struct Build: Equatable { let number: Int, version: String, ipa: URL }

    static let shared = Updates()
    nonisolated static let releases = "https://github.com/Clujkeebs/Wingman-AI/releases/download/ios-latest/"
    @Published private(set) var available: Build?
    /// Seconds until the update opens by itself. Nil when it is waiting for a tap.
    @Published private(set) var countdown: Int?
    private var checked = Date.distantPast
    private var timer: Task<Void, Never>?

    static var automatic: Bool { UserDefaults.standard.object(forKey: "autoUpdate") as? Bool ?? true }
    private static var installed: Int { Int(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "") ?? 0 }

    func check() async {
        guard !Fixture.on, Date().timeIntervalSince(checked) > 600, let url = URL(string: Self.releases + "source.json") else { return }
        let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        guard let (data, response) = try? await URLSession.shared.data(for: request), (response as? HTTPURLResponse)?.statusCode == 200 else { return }
        checked = Date()
        available = Self.newer(data, than: Self.installed)
    }

    /// The published build when it is newer than `mine`. Only this app's own release files are accepted.
    nonisolated static func newer(_ data: Data, than mine: Int) -> Build? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let app = (root["apps"] as? [[String: Any]])?.first(where: { $0["name"] as? String == "Wingman" }),
              let latest = (app["versions"] as? [[String: Any]])?.first,
              let number = Int(latest["buildVersion"] as? String ?? ""), number > mine,
              let link = latest["downloadURL"] as? String,
              link.lowercased() == (releases + "Wingman-\(number).ipa").lowercased(),
              let ipa = URL(string: link) else { return nil }
        return Build(number: number, version: latest["version"] as? String ?? "\(number)", ipa: ipa)
    }

    nonisolated static func installLink(_ build: Build) -> URL? {
        var c = URLComponents()
        c.scheme = "sidestore"; c.host = "install"
        c.queryItems = [URLQueryItem(name: "url", value: build.ipa.absoluteString)]
        return c.url
    }

    /// Opens the update by itself, once per build, and only while nothing is happening.
    func offer(idle: @escaping @MainActor () -> Bool) {
        guard let build = available, timer == nil, Self.automatic, idle(),
              UserDefaults.standard.integer(forKey: "updateOffered") < build.number,
              let probe = URL(string: "sidestore://"), UIApplication.shared.canOpenURL(probe) else { return }
        countdown = 5
        timer = Task { [weak self] in
            while let self, let left = self.countdown, left > 0 {
                do { try await Task.sleep(for: .seconds(1)) } catch { return }
                guard idle(), Self.automatic else { self.wait(); return }
                self.countdown = left - 1
            }
            guard let self, !Task.isCancelled else { return }
            self.install()
        }
    }

    /// Stops the countdown. The update stays one tap away.
    func wait() { timer?.cancel(); timer = nil; countdown = nil }

    func later() {
        if let build = available { UserDefaults.standard.set(build.number, forKey: "updateOffered") }
        wait()
    }

    func install() {
        guard let build = available, let link = Self.installLink(build) else { return }
        later()
        UIApplication.shared.open(link)
    }
}

struct UpdateBanner: View {
    @ObservedObject private var updates = Updates.shared

    var body: some View {
        if let build = updates.available {
            HStack(spacing: 14) {
                Image(systemName: "arrow.down.circle.fill").font(.title2).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Wingman \(build.version) is ready").font(.subheadline.weight(.semibold))
                    Text(updates.countdown.map { "Opening SideStore in \($0). Tap Install there." } ?? "Tap Install in SideStore. Your setup stays.")
                        .font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                }
                Spacer(minLength: 8)
                if updates.countdown != nil { Button("Later") { updates.later() }.buttonStyle(.bordered).tint(Palette.ink).controlSize(.small) }
                else { Button("Update") { updates.install() }.buttonStyle(.borderedProminent).tint(Palette.button).foregroundStyle(Palette.buttonText).controlSize(.small) }
            }
            .padding(14).plate()
        }
    }
}

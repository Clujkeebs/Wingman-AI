// The HUD: a big, glanceable Wingman for a second screen. On iPad it is its own window you can drag to an
// external monitor; on iPhone (or an iPad in mirroring mode) it fills an external display on its own,
// so the monitor shows Wingman instead of a mirror of the phone.
import SwiftUI
import UIKit

struct HUDView: View {
    @ObservedObject var brain = Brain.shared
    @ObservedObject var voice = Voice.shared
    @ObservedObject var relay = Relay.shared
    var color: Color { switch voice.mode == .command ? "listening" : brain.state { case "listening": .blue; case "working": .orange; case "needs-you": .red; case "done": .green; default: .gray } }
    var body: some View {
        GeometryReader { geo in
            let side = min(geo.size.width, geo.size.height)
            HStack(spacing: side * 0.08) {
                Circle().fill(color.gradient).frame(width: side * 0.32, height: side * 0.32).shadow(color: color.opacity(0.6), radius: side * 0.05)
                    .animation(.easeInOut(duration: 0.25), value: brain.state)
                VStack(alignment: .leading, spacing: side * 0.025) {
                    Text(SharedConfig.flowMode ? "Flow" : "Wingman").font(.system(size: side * 0.035, weight: .semibold)).foregroundStyle(.secondary)
                    Text(voice.mode == .command ? (voice.transcript.isEmpty ? "Listening…" : voice.transcript) : brain.statusText)
                        .font(.system(size: side * 0.06, weight: .semibold)).lineLimit(3).minimumScaleFactor(0.5)
                    if SharedConfig.flowMode, !brain.lastFlow.isEmpty {
                        Text(brain.lastFlow).font(.system(size: side * 0.04)).lineLimit(6).minimumScaleFactor(0.5)
                    } else if !brain.lastSay.isEmpty {
                        Text(brain.lastSay).font(.system(size: side * 0.04)).foregroundStyle(.secondary).lineLimit(4).minimumScaleFactor(0.5)
                    }
                    HStack(spacing: side * 0.05) {
                        Label(brain.lastAckMs.map { "\(Int($0)) ms" } ?? "–", systemImage: "bolt.fill")
                        Label(brain.connected ? "brain on" : "brain off", systemImage: "cloud")
                        Label(relay.runnerUp ? "hands ready" : "hands away", systemImage: "hand.tap")
                        if !brain.confirms.isEmpty { Label("\(brain.confirms.count) need you", systemImage: "exclamationmark.circle.fill").foregroundStyle(.red) }
                    }.font(.system(size: side * 0.03)).foregroundStyle(.secondary)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(side * 0.08).frame(width: geo.size.width, height: geo.size.height)
        }
        .background(Color.black).preferredColorScheme(.dark)
    }
}

/// Gives an external display (non-interactive role) the HUD instead of a mirror.
final class AppDelegate: NSObject, UIApplicationDelegate {
    /// iOS finished Apple's files while Wingman was closed.
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        DeveloperFiles.shared.wakeDone = completionHandler
    }
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        if session.role == .windowExternalDisplayNonInteractive {
            let c = UISceneConfiguration(name: "External HUD", sessionRole: session.role)
            c.delegateClass = ExternalHUDDelegate.self
            return c
        }
        return UISceneConfiguration(name: nil, sessionRole: session.role)
    }
}

final class ExternalHUDDelegate: NSObject, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: ws)
        w.rootViewController = UIHostingController(rootView: HUDView())
        w.isHidden = false
        window = w
    }
}

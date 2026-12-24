// The HUD: a big, glanceable Wingman for a second screen. On iPad it is its own window you can drag to an
// external monitor; on iPhone (or an iPad in mirroring mode) it fills an external display on its own,
// so the monitor shows Wingman instead of a mirror of the phone.
import SwiftUI
import UIKit

struct HUDView: View {
    @ObservedObject var brain = Brain.shared
    @ObservedObject var voice = Voice.shared
    @ObservedObject var relay = Relay.shared
    @ObservedObject private var feed = HomeFeed.shared
    private var now: Brain.Request? { brain.requests.first { !$0.finished && !$0.uncertain } }
    private var mood: Mood {
        if voice.mode == .command { return .listening }
        if !brain.pressing.isEmpty { return .waiting }
        if now != nil { return .working }
        return brain.connected ? .idle : brain.offline ? .paused : .connecting
    }
    var body: some View {
        GeometryReader { geo in
            let side = min(geo.size.width, geo.size.height)
            HStack(spacing: side * 0.1) {
                Companion(mood: mood, level: voice.level, size: side * 0.28)
                VStack(alignment: .leading, spacing: side * 0.03) {
                    Text(now == nil || mood != .working ? mood.word : brain.liveLine).font(.system(size: side * 0.045, weight: .medium)).foregroundStyle(.white.opacity(0.75))
                    Text(voice.mode == .command ? (voice.transcript.isEmpty ? "What do you need?" : voice.transcript) : now?.text ?? (brain.lastSay.isEmpty ? "All clear." : Speech.plain(brain.lastSay)))
                        .font(.system(size: side * 0.065, weight: .semibold)).lineLimit(5).minimumScaleFactor(0.5)
                    ForEach(Array(OwnerStep.shown(now?.steps ?? []).suffix(3).enumerated()), id: \.offset) { _, step in
                        Label(step.text, systemImage: "checkmark").font(.system(size: side * 0.036)).lineLimit(1)
                    }
                }
                .foregroundStyle(.white).frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(side * 0.08).frame(width: geo.size.width, height: geo.size.height)
            .overlay(alignment: .bottom) { team(side).padding(side * 0.05) }
        }
        .background { Sky() }.preferredColorScheme(.dark)
    }

    /// Your agents along the bottom: who is working, and on what.
    @ViewBuilder private func team(_ side: CGFloat) -> some View {
        if !feed.agents.isEmpty {
            HStack(spacing: side * 0.03) {
                ForEach(feed.agents.prefix(3)) { a in
                    HStack(spacing: side * 0.02) {
                        Circle().fill(a.waiting ? Palette.hold : a.working ? Palette.good : Color.white.opacity(0.4)).frame(width: side * 0.018, height: side * 0.018)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(a.name).font(.system(size: side * 0.03, weight: .semibold))
                            Text(a.line).font(.system(size: side * 0.024)).foregroundStyle(.white.opacity(0.75))
                        }
                        .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .foregroundStyle(.white).padding(.horizontal, side * 0.04).padding(.vertical, side * 0.025)
            .background(.white.opacity(0.10), in: RoundedRectangle(cornerRadius: side * 0.03, style: .continuous))
        }
    }
}

/// Gives an external display (non-interactive role) the HUD instead of a mirror.
final class AppDelegate: NSObject, UIApplicationDelegate {
    /// iOS finished a download while Wingman was closed: a model, or Apple's files.
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        if identifier == LocalModels.sessionName { MainActor.assumeIsolated { LocalModels.shared.finishEvents = completionHandler }; return }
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

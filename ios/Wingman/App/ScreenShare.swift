// Seeing your screen, with Apple's own screen sharing: you start it with Apple's button, iPadOS shows its red sign for as long as it
// goes on, and you end it there. Wingman never looks by itself. A picture leaves this device only when your server asks for one, because
// you asked something about your screen.
import ReplayKit
import SwiftUI
import UIKit

@MainActor
final class ScreenShare: ObservableObject {
    static let shared = ScreenShare()
    @Published private(set) var on = false
    @Published private(set) var lastFrame: Date?
    var available: Bool { on || ScreenLink.marked }
    private var ear: ScreenLink.Ear?
    private var front: NSObjectProtocol?
    /// How often the sharing part said that it is there.
    private var heard = 0
    /// Asked for while you were in another app: the button comes up when you open Wingman before this moment.
    private var askBy = Date.distantPast

    /// The name of the sharing part in this install. SideStore changes names when it signs, and it can leave the part out.
    static let part: String? = {
        let folder = Bundle.main.builtInPlugInsURL
        let all = folder.flatMap { try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil) } ?? []
        for url in all where url.pathExtension == "appex" {
            guard let bundle = Bundle(url: url), let about = bundle.object(forInfoDictionaryKey: "NSExtension") as? [String: Any] else { continue }
            if about["NSExtensionPointIdentifier"] as? String == "com.apple.broadcast-services-upload" { return bundle.bundleIdentifier }
        }
        return nil
    }()
    static let can = part != nil && ScreenLink.folder != nil

    init() {
        guard !Fixture.on, Self.can else { return }
        ear = ScreenLink.Ear([.began, .ended, .here]) { s in Task { @MainActor in ScreenShare.shared.hear(s) } }
        // Signals are lost while Wingman sleeps.
        front = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { _ in
            Task { @MainActor in await ScreenShare.shared.opened() }
        }
        Task { await check() }
    }

    func covered() {
        askBy = .distantPast
        set(false)
    }

    func disconnect() {
        askBy = .distantPast
        ScreenLink.disconnect()
        set(false)
    }

    private func opened() async {
        let wanted = Date() < askBy
        askBy = .distantPast
        if await !check(), wanted, !ScreenLink.disconnected, !ScreenLink.covered { _ = try? await ask() }
    }
    private func hear(_ s: ScreenLink.Signal) {
        switch s {
        case .here: heard += 1
        case .began: set(ScreenLink.marked) // any app can send a signal, only the sharing part can leave its mark
        case .ended: set(ScreenLink.marked)
        case .fresh: break
        }
    }
    private func set(_ now: Bool) {
        guard now != on else { return }
        on = now
        if !now { lastFrame = nil }
        else {
            // Verify locally once. This does not send a picture and does not grant a model any access.
            Task { if on && lastFrame == nil { _ = try? await frame() } }
        }
        // While you share, your questions come from other apps. Asleep, Wingman could not answer them.
        Voice.shared.keepAlive(now)
        Brain.shared.tellSharing()
    }
    /// Wait for the extension without deleting its state on a lost signal.
    @discardableResult func check() async -> Bool {
        guard ScreenLink.marked else { set(false); return false }
        let there = await answers()
        // A delayed extension must not lose its shared folder. It clears the mark on broadcastFinished.
        if !there, let shot = ScreenLink.read(), Date().timeIntervalSince(shot.at) < 3 { set(true); return true }
        set(there && ScreenLink.marked)
        return on
    }
    /// Asks the sharing part for its newest picture. False: it isn't there any more.
    private func answers() async -> Bool {
        let before = heard
        ScreenLink.send(.fresh)
        for _ in 0..<50 where heard == before { if Task.isCancelled { return false }; try? await Task.sleep(for: .milliseconds(50)) }
        return heard != before
    }

    // MARK: Asked by your server

    func run(_ a: [String: Any]) async throws -> Any {
        guard Self.can else { throw DeviceTools.Problem("This install of Wingman has no screen sharing. Install it again and keep its extensions.") }
        switch a["do"] as? String ?? "" {
        case "look": return try await look()
        case "state": return ["on": await check()]
        case "ask": return try await ask()
        default: throw DeviceTools.Problem("This version of Wingman can’t do that yet.")
        }
    }

    enum Next: Equatable { case take, wait, over }
    /// An extension heartbeat cannot make an old frame current.
    nonisolated static func next(age: TimeInterval?, answered: Bool?) -> Next {
        if answered == false { return .over }
        guard let age else { return .wait }
        return age >= 0 && age < 5 ? .take : .wait
    }

    private func look() async throws -> [String: Any] {
        guard !LocalAnswer.on else { throw DeviceTools.Problem("Private is on, so no picture of your screen leaves this device.") }
        guard let session = ScreenLink.session else { throw off }
        let generation = VisualPrivacy.shared.generation
        let shot = try await frame()
        let labels = await ScreenGuide.labels(shot.jpeg)
        guard !labels.isEmpty, !ScreenGuide.sensitive(labels.map(\.text).joined(separator: " ")) else {
            throw DeviceTools.Problem("I couldn’t safely share this view. Ask about the screen in Wingman for on-device guidance.")
        }
        let packed = try await Self.pack(shot.jpeg, at: shot.at)
        guard generation == VisualPrivacy.shared.generation, !LocalAnswer.on, session == ScreenLink.session else { throw off }
        return packed
    }

    func frame() async throws -> (jpeg: Data, at: Date) {
        guard !ScreenLink.covered else { throw DeviceTools.Problem("Eyes closed. Tap Open eyes first.") }
        guard Self.can else { throw DeviceTools.Problem("This install has no working screen extension. Update in place and keep the screen extension.") }
        guard let session = ScreenLink.session else { set(false); throw off }
        // Flush the pending last movement before reading, even when the previous JPEG is young.
        let before = heard
        ScreenLink.send(.fresh)
        for _ in 0..<6 where heard == before { try await Task.sleep(for: .milliseconds(20)) }
        var answered: Bool? = heard == before ? nil : true
        for _ in 0..<12 {
            try Task.checkCancellation()
            guard session == ScreenLink.session else { throw off }
            let shot = ScreenLink.read()
            switch Self.next(age: shot.map { Date().timeIntervalSince($0.at) }, answered: answered) {
            case .take: if let shot, session == ScreenLink.session { set(true); lastFrame = shot.at; return shot }
            case .over: set(false); throw DeviceTools.Problem("The broadcast didn’t respond. Stop it in Control Center, then start Wingman again.")
            case .wait: if answered == nil { answered = await answers() } else { try? await Task.sleep(for: .milliseconds(300)) } // the first one is on its way
            }
        }
        throw DeviceTools.Problem("No recent frame. Scroll slightly and check again, or attach a screenshot.")
    }
    private var off: DeviceTools.Problem { .init("No screen frame. Tap Share screen and confirm Start Broadcast, or attach a screenshot.") }

    /// Small enough to send, with its size.
    nonisolated static func pack(_ jpeg: Data, at: Date, most: Int = 260_000) async throws -> [String: Any] {
        let made = await Task.detached(priority: .userInitiated) { () -> (Data, CGSize)? in
            guard let image = UIImage(data: jpeg) else { return nil }
            var small = jpeg
            for quality in [0.45, 0.3, 0.15] where small.count > most { small = image.jpegData(compressionQuality: quality) ?? small }
            return (small, CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale))
        }.value
        guard let (data, size) = made else { throw DeviceTools.Problem("The picture of your screen didn’t come out. Ask me again.") }
        return ["image": data.base64EncodedString(), "w": Int(size.width), "h": Int(size.height), "at": (at.timeIntervalSince1970 * 1000).rounded()]
    }

    /// Puts Apple's button in front of you. Only you can start it.
    func ask() async throws -> String {
        guard !ScreenLink.covered else { throw DeviceTools.Problem("Eyes closed. Tap Open eyes first.") }
        guard Self.can else { throw DeviceTools.Problem("Keep Wingman’s screen extension when you install it to share your screen.") }
        for _ in 0..<15 where UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(200)) }
        guard UIApplication.shared.applicationState == .active, let top = Handing.front else {
            askBy = Date().addingTimeInterval(120)
            Notify.shared.finished("Share your screen", "Tap to open Wingman. The button comes up there.")
            throw DeviceTools.Problem("Sharing your screen starts in Wingman. Open it, and the button is there.")
        }
        if !(top is UIHostingController<ShareScreenSheet>) {
            let sheet = UIHostingController(rootView: ShareScreenSheet { [weak top] in top?.dismiss(animated: true) })
            sheet.sheetPresentationController?.detents = [.medium(), .large()]
            top.present(sheet, animated: true)
        }
        return "shown"
    }
}

/// What it means, and Apple's button.
struct ShareScreenSheet: View {
    @ObservedObject private var share = ScreenShare.shared
    let close: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text(share.on ? "You’re sharing your screen" : "Share your screen").headline2().accessibilityAddTraits(.isHeader)
                Text((LiveCall.shared.active ? "Switch to the app you want help with and ask “What should I tap next?”" : "For hands-free help in another app, tap Call. You can also use Split View.") + (LocalAnswer.on ? " Screen reading stays on this device." : " A screen question can send an image to your server and its AI.") + " Hide private information. Tap the red indicator to stop.").font(.title3).foregroundStyle(Palette.ink2)
                if share.on {
                    Button(action: close) { QuietLabel(text: "Done", filled: true) }.buttonStyle(Pressed())
                } else {
                    QuietLabel(text: "Share my screen", filled: true).accessibilityHidden(true).overlay { ShareButton() }
                    Text(ScreenLink.disconnected ? "Use the red indicator to stop the previous broadcast first, then start a new one." : "Then tap Start Broadcast. If nothing comes up, open Control Center, touch and hold the record button and choose Wingman.").font(.footnote).foregroundStyle(Palette.ink2)
                }
            }
            .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading).padding(28)
        }
        .background(Palette.page)
        .onChange(of: share.on) { _, on in if on { close() } }
    }
}

/// Apple's own button, laid over ours without its picture. Nothing else can start sharing.
private struct ShareButton: UIViewRepresentable {
    func makeUIView(context: Context) -> RPSystemBroadcastPickerView {
        let button = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 180, height: 44))
        button.preferredExtension = ScreenShare.part
        button.showsMicrophoneButton = false
        for case let inner as UIButton in button.subviews {
            inner.setImage(nil, for: .normal)
            inner.accessibilityLabel = "Share my screen"
            inner.frame = button.bounds
            inner.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        }
        return button
    }
    func updateUIView(_ view: RPSystemBroadcastPickerView, context: Context) {}
}

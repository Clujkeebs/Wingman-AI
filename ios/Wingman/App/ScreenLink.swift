// What Wingman and its screen sharing part (ios/Screen) have in common: one picture in the folder both can open, and four signals that
// carry nothing. Compiled into both, so it needs Foundation and the shared folder's name only.
import Foundation

enum ScreenLink {
    /// iPadOS brings these to every app that asks for them. What is true lies in the shared folder, so a false one changes nothing.
    enum Signal: String, CaseIterable, Sendable {
        case began, ended
        /// Wingman wants the newest picture now.
        case fresh
        /// Sharing goes on, and the newest picture lies there.
        case here
    }

    /// The longer side of the picture.
    static let side: CGFloat = 1400

    /// Caches: never in a backup. Nil when this install was given no shared folder.
    static let folder: URL? = GroupStore.resolved
        .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }?
        .appendingPathComponent("Library/Caches/screen", isDirectory: true)
    static var picture: URL? { folder?.appendingPathComponent("now.jpg") }
    /// Lies there for as long as you share.
    private static var mark: URL? { folder?.appendingPathComponent("on") }

    private static var blocked: URL? { folder?.appendingPathComponent("closed") }
    static var disconnected: Bool { blocked.map { FileManager.default.fileExists(atPath: $0.path) } ?? false }
    static func disconnect() {
        if let blocked { try? Data().write(to: blocked, options: .atomic) }
        if let picture { try? FileManager.default.removeItem(at: picture) }
    }
    static var covered: Bool { SharedConfig.defaults.bool(forKey: "visualPrivacyClosed") }
    static func cover(_ close: Bool) {
        SharedConfig.defaults.set(close, forKey: "visualPrivacyClosed")
        if close, broadcasting { pause(); _ = begin() }
        if close, let picture { try? FileManager.default.removeItem(at: picture) }
    }
    static var broadcasting: Bool { !disconnected && mark.map { FileManager.default.fileExists(atPath: $0.path) } ?? false }
    static var marked: Bool { !covered && broadcasting }
    static var session: Data? {
        guard marked, let mark, let data = try? Data(contentsOf: mark), !data.isEmpty else { return nil }
        return data
    }
    static func pause() {
        if let mark { try? FileManager.default.removeItem(at: mark) }
        if let picture { try? FileManager.default.removeItem(at: picture) }
    }
    static func begin() -> Bool {
        guard let folder, let mark else { return false }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return (try? Data(UUID().uuidString.utf8).write(to: mark, options: .atomic)) != nil
    }
    /// The picture goes with it.
    static func clear() { if let folder { try? FileManager.default.removeItem(at: folder) } }

    /// The newest picture and when it was taken.
    static func read() -> (jpeg: Data, at: Date)? {
        guard marked, let picture, let about = try? FileManager.default.attributesOfItem(atPath: picture.path),
              let at = about[.modificationDate] as? Date, let jpeg = try? Data(contentsOf: picture), !jpeg.isEmpty else { return nil }
        return (jpeg, at)
    }

    private static func name(_ s: Signal) -> CFString { (SharedConfig.group + ".screen." + s.rawValue) as CFString }
    static func send(_ s: Signal) {
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(name(s)), nil, nil, true)
    }

    /// Hears the signals, on the main thread. Keep it for as long as you listen.
    final class Ear {
        fileprivate let heard: (Signal) -> Void
        init(_ signals: [Signal], _ heard: @escaping (Signal) -> Void) {
            self.heard = heard
            let me = Unmanaged.passUnretained(self).toOpaque()
            for s in signals {
                CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), me, { _, me, name, _, _ in
                    guard let me, let last = (name?.rawValue as String?)?.split(separator: ".").last, let s = Signal(rawValue: String(last)) else { return }
                    Unmanaged<Ear>.fromOpaque(me).takeUnretainedValue().heard(s)
                }, ScreenLink.name(s), nil, .deliverImmediately)
            }
        }
        deinit { CFNotificationCenterRemoveEveryObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque()) }
    }
}

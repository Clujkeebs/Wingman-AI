// Shares your screen with Wingman, while you want it to. iPadOS starts this part when you tap Start Broadcast, shows its red sign for as
// long as it runs, and ends it when you tap that. It keeps one picture, the newest, about one a second, in a folder only Wingman can open.
// Nothing is recorded, no sound is used, and nothing leaves the device from here: Wingman takes the picture when you ask about your screen.
import CoreImage
import ImageIO
import ReplayKit

final class SampleHandler: RPBroadcastSampleHandler, @unchecked Sendable {
    /// Everything below belongs to this queue. iPadOS ends this part at 50 MB, so there is one drawing room and one spare picture.
    private let work = DispatchQueue(label: "wingman.screen", qos: .utility)
    private lazy var painter = CIContext(options: [.cacheIntermediates: false])
    private let colours = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
    private var ear: ScreenLink.Ear?
    private static let pause = 1.0
    private var last = -10.0
    /// A screen that stands still sends nothing more, so the last picture of a movement waits here until its second is over.
    private var spare: CVPixelBuffer?
    private var spareSession: Data?
    private var way = CGImagePropertyOrientation.up
    private var waits = false
    private var paused = false
    private var now: Double { ProcessInfo.processInfo.systemUptime }

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        ScreenLink.clear() // one from a time that ended badly
        guard ScreenLink.begin() else {
            let why = "This install of Wingman can’t share the screen. Install it again and keep its extensions."
            finishBroadcastWithError(NSError(domain: "Wingman", code: 1, userInfo: [NSLocalizedDescriptionKey: why, NSLocalizedFailureReasonErrorKey: why]))
            return
        }
        work.sync { ear = ScreenLink.Ear([.fresh]) { [weak self] _ in self?.hurry() } }
        ScreenLink.send(.began)
    }

    override func broadcastPaused() {
        work.sync {
            paused = true
            spare = nil
            waits = false
            ScreenLink.pause()
            ScreenLink.send(.ended)
        }
    }

    override func broadcastResumed() {
        work.sync { last = -10; paused = false; if !ScreenLink.disconnected { _ = ScreenLink.begin() } }
        if ScreenLink.marked { ScreenLink.send(.began) }
    }

    override func broadcastFinished() {
        work.sync { ear = nil; waits = false; spare = nil; ScreenLink.clear() }
        ScreenLink.send(.ended)
    }

    /// The picture is only ours until this returns, so it is used or copied right here.
    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
        guard sampleBufferType == .video, let frame = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let turned = CMGetAttachment(sampleBuffer, key: RPVideoSampleOrientationKey as CFString, attachmentModeOut: nil) as? NSNumber
        let way = turned.flatMap { CGImagePropertyOrientation(rawValue: $0.uint32Value) } ?? .up
        work.sync { take(frame, way) }
    }

    private func take(_ frame: CVPixelBuffer, _ way: CGImagePropertyOrientation) {
        guard !paused, let session = ScreenLink.session else { spare = nil; waits = false; return }
        let gone = now - last
        if gone >= Self.pause { waits = false; keep(frame, way, session); return }
        guard copy(frame) else { return }
        spareSession = session
        self.way = way
        guard !waits else { return }
        waits = true
        work.asyncAfter(deadline: .now() + (Self.pause - gone)) { [weak self] in self?.late() }
    }
    private func late(asked: Bool = false) {
        guard waits, let spare, asked || now - last >= Self.pause - 0.05 else { return }
        waits = false
        if let spareSession { keep(spare, way, spareSession) }
    }
    /// Wingman was asked about the screen.
    private func hurry() {
        work.async {
            guard self.ear != nil, !self.paused, ScreenLink.marked else { return }
            self.late(asked: true)
            ScreenLink.send(.here)
        }
    }

    private func keep(_ frame: CVPixelBuffer, _ way: CGImagePropertyOrientation, _ session: Data) {
        guard session == ScreenLink.session, let picture = ScreenLink.picture else { return }
        last = now
        autoreleasepool {
            let whole = CIImage(cvPixelBuffer: frame).oriented(way), size = whole.extent.size
            let k = min(1, ScreenLink.side / max(size.width, size.height, 1))
            let small = whole.transformed(by: CGAffineTransform(scaleX: k, y: k), highQualityDownsample: true)
            let quality = CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String)
            guard let jpeg = painter.jpegRepresentation(of: small, colorSpace: colours, options: [quality: 0.6]) else { return }
            guard session == ScreenLink.session else { return }
            // A new one takes the place of the old one in one step. Nobody can read it while the device is locked.
            try? jpeg.write(to: picture, options: [.atomic, .completeFileProtection])
            if session != ScreenLink.session { try? FileManager.default.removeItem(at: picture) }
        }
    }

    /// Into the one spare picture, which is made new only when the screen changes its size.
    private func copy(_ from: CVPixelBuffer) -> Bool {
        let w = CVPixelBufferGetWidth(from), h = CVPixelBufferGetHeight(from), kind = CVPixelBufferGetPixelFormatType(from)
        if let to = spare, CVPixelBufferGetWidth(to) != w || CVPixelBufferGetHeight(to) != h || CVPixelBufferGetPixelFormatType(to) != kind { spare = nil }
        if spare == nil {
            let shared = [kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any]()]
            CVPixelBufferCreate(nil, w, h, kind, shared as CFDictionary, &spare)
        }
        guard let to = spare, CVPixelBufferLockBaseAddress(from, .readOnly) == kCVReturnSuccess else { return false }
        defer { CVPixelBufferUnlockBaseAddress(from, .readOnly) }
        guard CVPixelBufferLockBaseAddress(to, []) == kCVReturnSuccess else { return false }
        defer { CVPixelBufferUnlockBaseAddress(to, []) }
        CVBufferPropagateAttachments(from, to) // what its colours mean
        let planes = CVPixelBufferGetPlaneCount(from)
        guard planes > 0 else {
            return rows(CVPixelBufferGetBaseAddress(from), CVPixelBufferGetBytesPerRow(from), CVPixelBufferGetBaseAddress(to), CVPixelBufferGetBytesPerRow(to), h)
        }
        for p in 0..<planes {
            guard rows(CVPixelBufferGetBaseAddressOfPlane(from, p), CVPixelBufferGetBytesPerRowOfPlane(from, p),
                       CVPixelBufferGetBaseAddressOfPlane(to, p), CVPixelBufferGetBytesPerRowOfPlane(to, p), CVPixelBufferGetHeightOfPlane(from, p)) else { return false }
        }
        return true
    }
    private func rows(_ from: UnsafeMutableRawPointer?, _ a: Int, _ to: UnsafeMutableRawPointer?, _ b: Int, _ count: Int) -> Bool {
        guard let from, let to else { return false }
        if a == b { memcpy(to, from, a * count) } else { for y in 0..<count { memcpy(to + y * b, from + y * a, min(a, b)) } }
        return true
    }
}

// The camera. It shows what is in front of the device, keeps only the newest frame, and tells when something new is held still.
// No sound comes from here, and nothing is kept: a frame leaves this file when somebody asks for a picture.
import AVFoundation
import CoreImage
import ImageIO
import SwiftUI
import UIKit

/// When something new is held up and stands still. It works on a tiny grey picture, ten times a second.
struct Stillness {
    static let wide = 32, high = 24
    private var last: [UInt8] = [], taken: [UInt8] = [], blank: [UInt8] = []
    private var calm: Double?
    /// Something happened since the last picture. True at first, so that what already lies there counts.
    private var moved = true

    /// True once for each new thing.
    mutating func see(_ now: [UInt8], at t: Double) -> Bool {
        defer { last = now }
        guard last.count == now.count else { return false }
        if !taken.isEmpty, Self.apart(taken, now) > 12 { moved = true }
        guard Self.apart(last, now) < 5 else { moved = true; calm = nil; return false }
        let since = calm ?? t
        calm = since
        guard moved, t - since >= 0.35 else { return false }
        moved = false
        if !blank.isEmpty, Self.apart(blank, now) < 4 { return false } // the empty table again
        if !taken.isEmpty, Self.apart(taken, now) < 2.5 { return false } // only wobbled
        taken = now
        return true
    }
    /// The last one showed nothing that belongs on the list, so the same view isn't worth another picture.
    mutating func nothingThere() { blank = taken }
    /// It couldn't be read. Turned or held closer, it counts again; just lying there, it doesn't.
    mutating func unread() { taken = [] }
    /// Look again, also at the same thing.
    mutating func again() { moved = true; calm = nil; taken = [] }

    /// How different two of them are, whatever the light does.
    static func apart(_ a: [UInt8], _ b: [UInt8]) -> Double {
        guard a.count == b.count, !a.isEmpty else { return 255 }
        let n = Double(a.count), ma = Double(a.reduce(0) { $0 + Int($1) }) / n, mb = Double(b.reduce(0) { $0 + Int($1) }) / n
        var sum = 0.0
        for i in 0..<a.count { sum += abs((Double(a[i]) - ma) - (Double(b[i]) - mb)) }
        return sum / n
    }
}

final class Lens: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    struct Problem: LocalizedError { let errorDescription: String?; var settings = false; init(_ text: String, settings: Bool = false) { errorDescription = text; self.settings = settings } }
    let session = AVCaptureSession()
    /// Everything below belongs to this queue, except the turning.
    private let queue = DispatchQueue(label: "wingman.lens", qos: .userInitiated)
    private let out = AVCaptureVideoDataOutput()
    private var newest: CVPixelBuffer?
    /// When it came. In the background iOS takes the camera away, and what was seen before is not what is there now.
    private var newestAt = 0.0
    /// What the last glimpse showed.
    private var glimpsed: [UInt8] = []
    private var still = Stillness(), lookedAt = 0.0, watching = false
    private let ink = CIContext(options: [.cacheIntermediates: false])
    var onStill: (@Sendable () -> Void)?
    private var turn: AVCaptureDevice.RotationCoordinator?
    private var turning: [NSKeyValueObservation] = []

    func start(front: Bool) async throws {
        guard !ScreenLink.covered, await AVCaptureDevice.requestAccess(for: .video) else { throw Problem("Wingman may not use the camera yet.", settings: true) }
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            queue.async {
                guard !ScreenLink.covered else { c.resume(throwing: Problem("Eyes closed.")); return }
                do { try self.build(front); if !self.session.isRunning { self.session.startRunning() }; c.resume() }
                catch { c.resume(throwing: error) }
            }
        }
    }
    func stop() { queue.async { if self.session.isRunning { self.session.stopRunning() }; self.newest = nil; self.watching = false } }

    private func build(_ front: Bool) throws {
        let place: AVCaptureDevice.Position = front ? .front : .back
        if let now = session.inputs.first as? AVCaptureDeviceInput, now.device.position == place { return }
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: place) ?? AVCaptureDevice.default(for: .video) else { throw Problem("There is no camera here.") }
        let input = try AVCaptureDeviceInput(device: device)
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.automaticallyConfiguresApplicationAudioSession = false // the microphone is Voice's
        session.inputs.forEach { session.removeInput($0) }
        guard session.canAddInput(input) else { throw Problem("Another app has the camera.") }
        session.addInput(input)
        if session.outputs.isEmpty {
            out.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
            out.alwaysDiscardsLateVideoFrames = true
            out.setSampleBufferDelegate(self, queue: queue)
            if session.canAddOutput(out) { session.addOutput(out) }
        }
        session.sessionPreset = session.canSetSessionPreset(.hd1920x1080) ? .hd1920x1080 : .high
        // Beside another app, where the iPad can do that.
        if session.isMultitaskingCameraAccessSupported { session.isMultitaskingCameraAccessEnabled = true }
        newest = nil; glimpsed = []
        still.again()
    }

    /// Tell when something new is held still, for a list.
    func watch(_ on: Bool) { queue.async { self.watching = on; self.still.again() } }
    func nothingThere() { queue.async { self.still.nothingThere() } }
    func again() { queue.async { self.still.again() } }
    func unread() { queue.async { self.still.unread() } }

    /// Upright, however the device is held.
    @MainActor func follow(_ layer: AVCaptureVideoPreviewLayer) {
        guard let device = (session.inputs.first as? AVCaptureDeviceInput)?.device, turn?.device != device || turn?.previewLayer !== layer else { return }
        let c = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: layer)
        turn = c
        let seen = { [weak layer] (angle: CGFloat) in if let line = layer?.connection, line.isVideoRotationAngleSupported(angle) { line.videoRotationAngle = angle } }
        let kept = { [weak self] (angle: CGFloat) in _ = self?.queue.async { if let line = self?.out.connection(with: .video), line.isVideoRotationAngleSupported(angle) { line.videoRotationAngle = angle } } }
        seen(c.videoRotationAngleForHorizonLevelPreview); kept(c.videoRotationAngleForHorizonLevelCapture)
        turning = [
            c.observe(\.videoRotationAngleForHorizonLevelPreview, options: .new) { _, v in if let a = v.newValue { DispatchQueue.main.async { seen(a) } } },
            c.observe(\.videoRotationAngleForHorizonLevelCapture, options: .new) { _, v in if let a = v.newValue { kept(a) } },
        ]
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let frame = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        newest = frame; newestAt = CACurrentMediaTime()
        guard watching else { return }
        let t = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
        guard t - lookedAt >= 0.1 || t < lookedAt else { return }
        lookedAt = t
        if let tiny = Self.grey(frame), still.see(tiny, at: t) { onStill?() }
    }
    /// The brightness of 32 by 24 spots.
    private static func grey(_ b: CVPixelBuffer) -> [UInt8]? {
        CVPixelBufferLockBaseAddress(b, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(b, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddressOfPlane(b, 0)?.assumingMemoryBound(to: UInt8.self) else { return nil }
        let w = CVPixelBufferGetWidthOfPlane(b, 0), h = CVPixelBufferGetHeightOfPlane(b, 0), row = CVPixelBufferGetBytesPerRowOfPlane(b, 0)
        let dx = w / Stillness.wide, dy = h / Stillness.high
        guard dx > 3, dy > 3 else { return nil }
        var all: [UInt8] = []
        all.reserveCapacity(Stillness.wide * Stillness.high)
        for y in 0..<Stillness.high {
            for x in 0..<Stillness.wide {
                var sum = 0
                for j in 0..<4 { for i in 0..<4 { sum += Int(base[(y * dy + j * dy / 4) * row + x * dx + i * dx / 4]) } }
                all.append(UInt8(sum / 16))
            }
        }
        return all
    }

    /// The newest frame as a JPEG, as large as a model can use. Nil while there is none.
    func picture(_ most: CGFloat = 1568) async -> Data? {
        await withCheckedContinuation { c in queue.async { c.resume(returning: self.fresh.flatMap { self.jpeg($0, most) }) } }
    }
    private var fresh: CVPixelBuffer? { CACurrentMediaTime() - newestAt < 2 ? newest : nil }
    /// A smaller one for keeping an eye on something. Nil when nothing changed since the last, unless one is due anyway.
    func glimpse(due: Bool) async -> Data? {
        await withCheckedContinuation { c in queue.async {
            guard let now = self.fresh, let tiny = Self.grey(now), due || Stillness.apart(self.glimpsed, tiny) > 3 else { c.resume(returning: nil); return }
            self.glimpsed = tiny
            c.resume(returning: self.jpeg(now, 1024))
        } }
    }
    private func jpeg(_ b: CVPixelBuffer, _ most: CGFloat) -> Data? {
        var image = CIImage(cvPixelBuffer: b)
        let k = min(1, most / max(image.extent.width, image.extent.height))
        if k < 1 { image = image.transformed(by: CGAffineTransform(scaleX: k, y: k)) }
        guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        return ink.jpegRepresentation(of: image, colorSpace: space, options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.82])
    }
}

/// The live picture.
struct LensView: UIViewRepresentable {
    let lens: Lens
    let on: Bool
    /// Goes up when another camera is behind it, so that it is turned upright again.
    let round: Int
    final class Glass: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var pane: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }
    func makeUIView(context: Context) -> Glass {
        let v = Glass()
        v.pane.videoGravity = .resizeAspectFill
        v.pane.session = lens.session
        return v
    }
    func updateUIView(_ v: Glass, context: Context) { if on { lens.follow(v.pane) } }
}

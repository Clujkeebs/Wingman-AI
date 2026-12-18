// The floating bubble: a Picture-in-Picture window that iOS lets float over every app, draggable
// anywhere. It shows status (listening / working / done / needs you), the live transcript and the
// last ack latency. PiP's own play/pause button is the talk/stop button.
// Rendering: SwiftUI view → ImageRenderer → CVPixelBuffer → AVSampleBufferDisplayLayer at ~4 fps.
import AVKit
import SwiftUI
import CoreMedia

struct BubbleFace: View {
    var state: String; var text: String; var ackMs: Double?
    var color: Color { switch state { case "listening": .blue; case "working": .orange; case "needs-you": .red; case "done": .green; default: .gray } }
    var label: String { switch state { case "listening": "Listening"; case "working": "Working"; case "needs-you": "Needs you"; case "done": "Done"; default: "Wingman" } }
    var body: some View {
        HStack(spacing: 14) {
            Circle().fill(color).frame(width: 34, height: 34).shadow(color: color.opacity(0.7), radius: 8)
            VStack(alignment: .leading, spacing: 4) {
                HStack { Text(label).font(.system(size: 22, weight: .semibold)); if let ackMs { Text("\(Int(ackMs)) ms").font(.system(size: 16).monospacedDigit()).foregroundStyle(.secondary) } }
                Text(text.isEmpty ? "Say \"Hey Wingman\"" : text).font(.system(size: 18)).lineLimit(2)
            }
            Spacer(minLength: 0)
        }
        .padding(18).frame(width: 480, height: 135).background(Color.black).foregroundStyle(.white)
    }
}

@MainActor
final class Bubble: NSObject, ObservableObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
    static let shared = Bubble()
    let layer = AVSampleBufferDisplayLayer()
    private var pip: AVPictureInPictureController?
    @Published var active = false
    private var timer: Timer?
    var state = "idle", text = "", ackMs: Double?
    var onTalk: (() -> Void)?
    var onStop: (() -> Void)?

    func setup() {
        guard pip == nil, AVPictureInPictureController.isPictureInPictureSupported() else { return }
        layer.videoGravity = .resizeAspect
        let src = AVPictureInPictureController.ContentSource(sampleBufferDisplayLayer: layer, playbackDelegate: self)
        let c = AVPictureInPictureController(contentSource: src)
        c.delegate = self
        c.canStartPictureInPictureAutomaticallyFromInline = true
        c.requiresLinearPlayback = false
        pip = c
        render()
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in Task { @MainActor in self?.render() } }
    }

    func update(state: String, text: String, ackMs: Double?) { self.state = state; self.text = text; self.ackMs = ackMs; render() }
    func start() { pip?.startPictureInPicture() }
    func stop() { pip?.stopPictureInPicture() }

    private func render() {
        let r = ImageRenderer(content: BubbleFace(state: state, text: text, ackMs: ackMs))
        r.scale = 2
        guard let cg = r.cgImage, let sb = Self.sampleBuffer(from: cg) else { return }
        if layer.status == .failed { layer.flush() }
        layer.enqueue(sb)
    }

    static func sampleBuffer(from image: CGImage) -> CMSampleBuffer? {
        var pb: CVPixelBuffer?
        let attrs = [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true, kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary
        guard CVPixelBufferCreate(kCFAllocatorDefault, image.width, image.height, kCVPixelFormatType_32BGRA, attrs, &pb) == kCVReturnSuccess, let pb else { return nil }
        CVPixelBufferLockBaseAddress(pb, [])
        let ctx = CGContext(data: CVPixelBufferGetBaseAddress(pb), width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(pb), space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        ctx?.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        CVPixelBufferUnlockBaseAddress(pb, [])
        var fmt: CMVideoFormatDescription?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: pb, formatDescriptionOut: &fmt)
        guard let fmt else { return nil }
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
        var sb: CMSampleBuffer?
        CMSampleBufferCreateReadyWithImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: pb, formatDescription: fmt, sampleTiming: &timing, sampleBufferOut: &sb)
        if let sb, let arr = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: true), CFArrayGetCount(arr) > 0 {
            let dict = unsafeBitCast(CFArrayGetValueAtIndex(arr, 0), to: CFMutableDictionary.self)
            CFDictionarySetValue(dict, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(), Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
        }
        return sb
    }

    // PiP play/pause = talk/stop
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, setPlaying playing: Bool) {
        Task { @MainActor in if playing { self.onTalk?() } else { self.onStop?() } }
    }
    nonisolated func pictureInPictureControllerTimeRangeForPlayback(_ c: AVPictureInPictureController) -> CMTimeRange { CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity) }
    nonisolated func pictureInPictureControllerIsPlaybackPaused(_ c: AVPictureInPictureController) -> Bool { false }
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, didTransitionToRenderSize s: CMVideoDimensions) {}
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, skipByInterval i: CMTime) async {}
    nonisolated func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) { Task { @MainActor in self.active = true } }
    nonisolated func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) { Task { @MainActor in self.active = false } }
}

/// Hosts the sample-buffer layer inline (PiP needs it in the view hierarchy to start).
struct BubbleLayerView: UIViewRepresentable {
    func makeUIView(context: Context) -> UIView {
        let v = UIView()
        let l = Bubble.shared.layer
        l.frame = CGRect(x: 0, y: 0, width: 240, height: 68)
        v.layer.addSublayer(l)
        return v
    }
    func updateUIView(_ v: UIView, context: Context) { Bubble.shared.layer.frame = v.bounds }
}

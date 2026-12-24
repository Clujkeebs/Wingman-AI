// The floating bubble: a Picture-in-Picture window that iOS lets float over every app, draggable
// anywhere. It shows what Wingman is doing and the live transcript. Its one button follows the real state:
// paused while idle, so it offers play (talk), and playing while Wingman listens, works or speaks, so it
// offers pause (stop that).
// Rendering: UIKit drawing, CVPixelBuffer, AVSampleBufferDisplayLayer. A frame is drawn only when something
// changed, plus a slow repeat so iOS keeps showing it.
import AVKit
import SwiftUI
import CoreMedia
import os

/// What the bubble shows. Plain drawing, because it also has to work while Wingman is behind another app.
struct BubbleFace: Equatable {
    static let size = CGSize(width: 480, height: 135)
    var state = "idle", text = "", hint = ""

    var color: UIColor { switch state { case "listening": .systemBlue; case "working": .systemOrange; case "needs-you": .systemRed; case "done": .systemGreen; default: .systemGray } }
    var label: String { switch state { case "listening": "Listening"; case "working": "Working"; case "speaking": "Speaking"; case "needs-you": "Needs you"; case "done": "Done"; default: "Wingman" } }
    /// Idle shows only how to talk. An answer keeps the hint beside its title.
    var line: String { state == "idle" || text.isEmpty ? (busy ? text : hint) : text }
    var busy: Bool { ["listening", "working", "speaking"].contains(state) }

    static func hint(wake: Bool, canTalk: Bool) -> String {
        if !canTalk { return "Open Wingman to talk" }
        return wake ? "Say “Hey Wingman”" : "Tap play to talk"
    }

    @MainActor func image() -> CGImage? {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        format.opaque = true
        format.preferredRange = .standard
        let picture = UIGraphicsImageRenderer(size: BubbleFace.size, format: format).image { context in
            UIColor.black.setFill()
            context.fill(CGRect(origin: .zero, size: BubbleFace.size))
            color.setFill()
            UIBezierPath(ovalIn: CGRect(x: 18, y: 50, width: 34, height: 34)).fill()
            let paragraph = NSMutableParagraphStyle()
            paragraph.lineBreakMode = .byWordWrapping
            let title = NSAttributedString(string: label, attributes: [.font: UIFont.systemFont(ofSize: 24, weight: .semibold), .foregroundColor: UIColor.white])
            title.draw(at: CGPoint(x: 68, y: 18))
            if !busy && line != hint {
                let side = NSAttributedString(string: hint, attributes: [.font: UIFont.systemFont(ofSize: 16), .foregroundColor: UIColor.lightGray])
                side.draw(at: CGPoint(x: 68 + title.size().width + 12, y: 25))
            }
            let body = NSAttributedString(string: line, attributes: [.font: UIFont.systemFont(ofSize: 21), .foregroundColor: UIColor.white, .paragraphStyle: paragraph])
            body.draw(with: CGRect(x: 68, y: 54, width: 394, height: 66), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], context: nil)
        }
        return picture.cgImage
    }
}

/// The view whose own layer is the video layer Picture in Picture floats.
final class BubbleHost: UIView {
    override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
    var display: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }
}

@MainActor
final class Bubble: NSObject, ObservableObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
    static let shared = Bubble()
    let host = BubbleHost(frame: CGRect(x: 0, y: 0, width: 240, height: 68))
    var layer: AVSampleBufferDisplayLayer { host.display }
    private var pip: AVPictureInPictureController?
    /// Floating right now.
    @Published var active = false
    /// Your setting: show it by itself when you leave Wingman.
    @Published var bubbleEnabled = UserDefaults.standard.object(forKey: "bubbleEnabled") as? Bool ?? true {
        didSet {
            guard oldValue != bubbleEnabled else { return }
            UserDefaults.standard.set(bubbleEnabled, forKey: "bubbleEnabled")
            pip?.canStartPictureInPictureAutomaticallyFromInline = bubbleEnabled
            if bubbleEnabled { setup() } else { problem = ""; pip?.stopPictureInPicture(); Voice.shared.keepAlive(false) }
        }
    }
    /// iOS says it could be opened now.
    @Published private(set) var possible = false
    /// Why it did not open, in plain words.
    @Published private(set) var problem = ""
    private var watch: NSKeyValueObservation?
    private var timer: Timer?
    private var picture: CGImage?
    private var face = BubbleFace()
    private var drawn: BubbleFace?
    private var closing = false
    var state = "idle", text = ""
    var speaking = false
    var hint = BubbleFace.hint(wake: false, canTalk: false)
    var onTalk: (() -> Void)?
    var onStop: (() -> Void)?
    /// iOS asks for this outside the main actor.
    private nonisolated let paused = OSAllocatedUnfairLock(initialState: false)

    /// Call while Wingman is in front. The sound has to be open before the controller is made, or iOS never allows it.
    func setup() {
        guard bubbleEnabled, !Fixture.on else { return }
        guard AVPictureInPictureController.isPictureInPictureSupported() else { problem = "This device can’t show a floating bubble."; return }
        Voice.shared.keepAlive(true)
        openSound()
        guard pip == nil else { return }
        layer.videoGravity = .resizeAspect
        render()
        let src = AVPictureInPictureController.ContentSource(sampleBufferDisplayLayer: layer, playbackDelegate: self)
        let c = AVPictureInPictureController(contentSource: src)
        c.delegate = self
        c.canStartPictureInPictureAutomaticallyFromInline = bubbleEnabled
        c.requiresLinearPlayback = true // no skip buttons: there is nothing to skip
        pip = c
        watch = c.observe(\.isPictureInPicturePossible, options: [.initial, .new]) { [weak self] _, change in
            let now = change.newValue ?? false
            Task { @MainActor in self?.possible = now }
        }
        timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in Task { @MainActor in self?.show() } }
    }

    /// Picture in Picture needs a playback session. One that is already open for the microphone or an answer is fine.
    private func openSound() {
        let s = AVAudioSession.sharedInstance()
        guard s.category != .playAndRecord, s.category != .playback else { return }
        do {
            try s.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try s.setActive(true)
        } catch { problem = "Another app is using the sound, so the bubble can’t open yet." }
    }

    /// `ackMs` is no longer shown: it was not the wait you feel.
    func update(state: String, text: String, ackMs: Double?) {
        self.state = state
        self.text = text
        render()
        refreshButton()
    }

    /// Turn it on and show it now.
    func start() {
        problem = ""
        bubbleEnabled = true
        setup()
        guard pip != nil else { return }
        Task {
            for _ in 0..<20 where !possible { try? await Task.sleep(for: .milliseconds(100)) }
            guard !active, bubbleEnabled else { return }
            guard possible, let pip else { problem = "iPadOS won’t open the bubble right now. Go to Wingman’s first screen and try again."; return }
            pip.startPictureInPicture()
        }
    }

    /// Turn it off.
    func stop() {
        bubbleEnabled = false // this also closes it
    }

    /// Wingman went behind another app. If the bubble did not come up, it is no reason to stay awake.
    func leftFront() {
        Task {
            try? await Task.sleep(for: .seconds(6))
            if !active, UIApplication.shared.applicationState == .background { Voice.shared.keepAlive(false) }
        }
    }

    private func render() {
        let shown = speaking && state != "listening" ? "speaking" : state
        face = BubbleFace(state: shown, text: String(text.prefix(160)), hint: hint)
        guard face != drawn else { return }
        guard let new = face.image() else { return }
        picture = new
        drawn = face
        show()
    }

    private func show() {
        guard let picture, let sb = Self.sampleBuffer(from: picture) else { return }
        if layer.status == .failed || layer.requiresFlushToResumeDecoding { layer.flush() }
        layer.enqueue(sb)
    }

    /// Until it floats it counts as playing, because iOS only floats something that plays.
    static func isPaused(floating: Bool, busy: Bool) -> Bool { floating && !busy }

    private func refreshButton(always: Bool = false) {
        let now = Self.isPaused(floating: active, busy: face.busy)
        let before = paused.withLock { value -> Bool in let old = value; value = now; return old }
        if always || before != now { pip?.invalidatePlaybackState() }
    }

    private func tapped(play: Bool) {
        guard active else { return }
        // Only a tap that changes something: iOS also sends its own calls.
        if play && !face.busy { onTalk?() } else if !play && face.busy {
            // Closing the bubble may pause it first. That is not a request to stop the job, so look again in a moment.
            Task {
                try? await Task.sleep(for: .milliseconds(300))
                if active, !closing, face.busy { onStop?() }
            }
        }
        refreshButton(always: true)
    }

    private func floating(_ on: Bool) {
        active = on
        closing = false
        if on { problem = "" }
        // Closed over another app: nothing left to stay awake for on its account.
        if !on && UIApplication.shared.applicationState == .background { Voice.shared.keepAlive(false) }
        refreshButton(always: true)
    }

    private func failed(_ why: String) {
        active = false
        problem = "The bubble didn’t open: " + why
        refreshButton(always: true)
    }

    static func sampleBuffer(from image: CGImage) -> CMSampleBuffer? {
        var pb: CVPixelBuffer?
        let attrs: [CFString: Any] = [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true, kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()]
        guard CVPixelBufferCreate(kCFAllocatorDefault, image.width, image.height, kCVPixelFormatType_32BGRA, attrs as CFDictionary, &pb) == kCVReturnSuccess, let pb else { return nil }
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
        Task { @MainActor in self.tapped(play: playing) }
    }
    nonisolated func pictureInPictureControllerTimeRangeForPlayback(_ c: AVPictureInPictureController) -> CMTimeRange { CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity) }
    nonisolated func pictureInPictureControllerIsPlaybackPaused(_ c: AVPictureInPictureController) -> Bool { paused.withLock { $0 } }
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, didTransitionToRenderSize s: CMVideoDimensions) {}
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, skipByInterval i: CMTime) async {}
    nonisolated func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) { Task { @MainActor in self.floating(true) } }
    nonisolated func pictureInPictureControllerWillStopPictureInPicture(_ c: AVPictureInPictureController) { Task { @MainActor in self.closing = true } }
    nonisolated func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) { Task { @MainActor in self.floating(false) } }
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
        let why = error.localizedDescription
        Task { @MainActor in self.failed(why) }
    }
    /// Tapped to come back: Wingman's own window is already the right place.
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void) {
        completionHandler(true)
    }
}

/// Hosts the sample-buffer layer inline (PiP needs it in the view hierarchy to start).
struct BubbleLayerView: UIViewRepresentable {
    func makeUIView(context: Context) -> UIView {
        let v = UIView()
        place(in: v)
        return v
    }
    func updateUIView(_ v: UIView, context: Context) {
        // Another window may have taken it. Take it back once that window is gone.
        if Bubble.shared.host.superview == nil || Bubble.shared.host.window == nil { place(in: v) }
    }
    private func place(in v: UIView) {
        let host = Bubble.shared.host
        host.frame = v.bounds.isEmpty ? CGRect(x: 0, y: 0, width: 240, height: 68) : v.bounds
        host.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        v.addSubview(host)
    }
}

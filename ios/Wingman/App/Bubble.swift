// The floating bubble: a Picture in Picture window that iOS lets float over every app, draggable anywhere.
// It shows what Wingman is doing, where it acts on the screen, and when it needs you. It uses the kind made for
// video calls, which has no play, pause or skip buttons. A tap on it opens Wingman, and while Wingman works in
// another app that tap is Stop: iOS lets no other button float over other apps. If iOS will
// not open that kind twice in a row, the player kind is used instead until the next version.
// Rendering: UIKit drawing, CVPixelBuffer, AVSampleBufferDisplayLayer. A frame is drawn only when something
// changed, plus a slow repeat so iOS keeps showing it.
import AVKit
import SwiftUI
import CoreMedia

/// What the bubble shows. Plain drawing, because it also has to work while Wingman is behind another app.
struct BubbleFace: Equatable {
    static let size = CGSize(width: 360, height: 132)

    /// Where Wingman acts: 0...1 of the screen, and the screen's width divided by its height.
    struct Map: Equatable { var x: CGFloat, y: CGFloat, aspect: CGFloat, pressed = false, boxes: [Aim.Box] = [] }

    /// Everything the bubble knows at one moment.
    struct Now {
        var state = "idle", live = "", request = "", confirm: String?, heard = "", answer = "", status = ""
        var speaking = false, micOff = false
        var level: Float = 0
        /// Seconds since the state changed.
        var age: TimeInterval = 0
        var map: Map?
        /// This job works in the apps on this device, so a tap may end it.
        var acting = false
        var beat = 0
    }

    var mood = Mood.idle
    var title = "Ready", detail = ""
    /// Loudness in steps, so equal frames are not drawn again.
    var level = 0
    /// Where the wing is in its flight, 0..<16.
    var beat = 0
    var map: Map?
    /// A tap stops the work in hand.
    var stops = false

    static func make(_ now: Now) -> BubbleFace {
        let answer = first(now.answer)
        if let confirm = now.confirm { return BubbleFace(mood: .waiting, title: "Needs your OK", detail: line(confirm)) }
        if now.state == "listening" {
            return BubbleFace(mood: .listening, title: now.heard.isEmpty ? "Listening" : words(now.heard).suffix(60).joined(separator: " "), level: Int((min(max(now.level, 0), 1) * 8).rounded()))
        }
        if now.state == "working" {
            return BubbleFace(mood: .working, title: now.live.isEmpty ? "Working" : line(now.live), detail: line(now.request), beat: now.beat, map: now.map, stops: now.acting)
        }
        if now.speaking, !answer.isEmpty { return BubbleFace(title: answer, detail: line(now.request)) }
        if now.state == "needs-you", now.age < 20 { return BubbleFace(mood: .error, title: now.status.isEmpty ? "Something went wrong" : first(now.status), detail: line(now.request)) }
        if now.state == "done", now.age < 6 { return BubbleFace(mood: .done, title: answer.isEmpty ? "Done" : answer, detail: line(now.request)) }
        return now.micOff ? BubbleFace(mood: .paused, title: "Mic off") : BubbleFace()
    }

    /// The first sentence, and the next one too after a bare "Sent." or "Done."
    static func first(_ text: String) -> String {
        let all = SpeechText.sentences(Speech.plain(text))
        return line(all.prefix((all.first?.count ?? 0) < 12 ? 2 : 1).joined(separator: " "))
    }
    private static func words(_ s: String) -> [Substring] { s.split(whereSeparator: \.isWhitespace) }
    private static func line(_ s: String) -> String { words(s).prefix(60).joined(separator: " ") }

    // MARK: Drawing

    private static func hex(_ v: UInt32) -> UIColor { UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1) }
    static let page = hex(0x18181B)
    private static let accent = hex(0x7C97FF), quiet = hex(0xA0A0A8)

    /// The disc behind the two wings.
    private var disc: UIColor {
        switch mood {
        case .waiting: return Self.hex(0xF08A00)
        case .error: return Self.hex(0xE3365A)
        case .paused: return Self.hex(0x4A4A52)
        default: return Self.hex(Wings.blue)
        }
    }
    private var glyph: String? {
        switch mood {
        case .waiting: return "questionmark"
        case .error: return "exclamationmark"
        case .done: return "checkmark"
        case .paused: return "mic.slash.fill"
        default: return nil
        }
    }

    /// The outline of the screen: its real shape, never larger than its corner of the bubble.
    static func outline(_ aspect: CGFloat) -> CGSize {
        let a = min(max(aspect, 0.4), 2.5), height = min(100, 112 / a)
        return CGSize(width: height * a, height: height)
    }
    /// A point of the screen inside that outline. Points outside the screen stay on its edge.
    static func place(_ map: Map, in r: CGRect) -> CGPoint {
        CGPoint(x: r.minX + min(max(map.x, 0), 1) * r.width, y: r.minY + min(max(map.y, 0), 1) * r.height)
    }

    /// Drawn at the size the window really has.
    @MainActor func image(_ size: CGSize = BubbleFace.size) -> CGImage? {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        format.opaque = true
        format.preferredRange = .standard
        let k = min(size.width / Self.size.width, size.height / Self.size.height)
        guard k > 0 else { return nil }
        let w = size.width / k, h = size.height / k
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            let c = context.cgContext
            Self.page.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            c.scaleBy(x: k, y: k)
            drawMark(middle: CGPoint(x: 46, y: h / 2))
            var right = w - 18
            if let map {
                let box = Self.outline(map.aspect)
                let r = CGRect(x: w - 16 - box.width, y: (h - box.height) / 2, width: box.width, height: box.height)
                drawMap(c, map, in: r)
                right = r.minX - 14
            }
            drawText(CGRect(x: 86, y: 0, width: max(40, right - 86), height: h))
        }.cgImage
    }

    @MainActor private func shape(_ r: CGRect) -> UIBezierPath { UIBezierPath(cgPath: Wing().path(in: r).cgPath) }

    /// The same face as in the app: two wings on a disc, rings with your voice, a turning ring while it works.
    @MainActor private func drawMark(middle: CGPoint) {
        let side: CGFloat = mood == .listening ? 38 : 48
        func circle(_ r: CGFloat) -> UIBezierPath { UIBezierPath(arcCenter: middle, radius: r, startAngle: 0, endAngle: 2 * .pi, clockwise: true) }
        if mood == .listening {
            for n in [2, 1] {
                UIColor.white.withAlphaComponent(n == 1 ? 0.30 : 0.16).setFill()
                circle(side / 2 * (1 + CGFloat(n) * (0.16 + CGFloat(level) / 8 * 0.16))).fill()
            }
        }
        disc.setFill(); circle(side / 2).fill()
        let box = CGRect(x: middle.x - side / 2, y: middle.y - side / 2, width: side, height: side)
        for (path, color) in Wings.leaves(in: box) { (mood == .waiting ? .white : color).setFill(); UIBezierPath(cgPath: path.cgPath).fill() }
        if mood == .working {
            let from = CGFloat(beat) / 16 * 2 * .pi, ring = side / 2 + 6
            UIColor.white.withAlphaComponent(0.25).setStroke()
            let track = circle(ring); track.lineWidth = 3; track.stroke()
            UIColor.white.setStroke()
            let arc = UIBezierPath(arcCenter: middle, radius: ring, startAngle: from, endAngle: from + 1.9, clockwise: true)
            arc.lineWidth = 3; arc.lineCapStyle = .round; arc.stroke()
        }
        if let glyph, let mark = UIImage(systemName: glyph, withConfiguration: UIImage.SymbolConfiguration(pointSize: 11, weight: .heavy))?.withTintColor(disc, renderingMode: .alwaysOriginal) {
            let at = CGPoint(x: middle.x + side * 0.36, y: middle.y - side * 0.36)
            UIColor.white.setFill(); UIBezierPath(arcCenter: at, radius: 10, startAngle: 0, endAngle: 2 * .pi, clockwise: true).fill()
            mark.draw(at: CGPoint(x: at.x - mark.size.width / 2, y: at.y - mark.size.height / 2))
        }
    }

    @MainActor private func drawMap(_ c: CGContext, _ map: Map, in r: CGRect) {
        let screen = UIBezierPath(roundedRect: r, cornerRadius: 9)
        Self.hex(0x26262B).setFill(); screen.fill()
        c.saveGState()
        screen.addClip()
        for kind in [1, 2, 0] {
            for b in map.boxes where b.kind == kind {
                var f = CGRect(x: r.minX + b.frame.minX * r.width, y: r.minY + b.frame.minY * r.height, width: b.frame.width * r.width, height: b.frame.height * r.height)
                if kind == 0 { f = f.insetBy(dx: 0, dy: f.height * 0.25) }
                (kind == 1 ? Self.hex(0x3A3A42) : Self.quiet.withAlphaComponent(kind == 0 ? 0.4 : 0.22)).setFill()
                UIBezierPath(roundedRect: f, cornerRadius: min(2.5, min(f.width, f.height) / 2)).fill()
            }
        }
        c.restoreGState()
        UIColor.white.withAlphaComponent(0.28).setStroke(); screen.lineWidth = 1.5; screen.stroke()
        let p = Self.place(map, in: r)
        c.saveGState()
        screen.addClip()
        if map.pressed {
            let spot = UIBezierPath(arcCenter: p, radius: 12, startAngle: 0, endAngle: 2 * .pi, clockwise: true)
            Self.accent.withAlphaComponent(0.3).setFill(); spot.fill()
            Self.accent.setStroke(); spot.lineWidth = 2; spot.stroke()
        }
        c.restoreGState()
        // The wing's nose, at 4 of 28, is the exact spot.
        let side: CGFloat = map.pressed ? 19 : 22
        let pointer = shape(CGRect(x: p.x - side / 7, y: p.y - side / 7, width: side, height: side))
        Self.accent.setFill(); pointer.fill()
        UIColor.white.setStroke(); pointer.lineWidth = 1.6; pointer.lineJoinStyle = .round; pointer.stroke()
    }

    @MainActor private func drawText(_ r: CGRect) {
        let big = UIFont.systemFont(ofSize: map == nil ? 21 : 19, weight: .semibold), small = UIFont.systemFont(ofSize: 15)
        let wrap = NSMutableParagraphStyle()
        wrap.lineBreakMode = .byWordWrapping
        let options: NSStringDrawingOptions = [.usesLineFragmentOrigin, .truncatesLastVisibleLine]
        func styled(_ s: String, _ font: UIFont, _ color: UIColor) -> NSAttributedString {
            NSAttributedString(string: s, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: wrap])
        }
        func lines(_ s: NSAttributedString, _ font: UIFont) -> Int {
            let full = s.boundingRect(with: CGSize(width: r.width, height: 10_000), options: .usesLineFragmentOrigin, context: nil).height
            return max(1, Int((full / font.lineHeight).rounded()))
        }
        // While you talk, the newest words matter: drop the oldest ones.
        var top = styled(title, big, .white)
        if mood == .listening {
            var words = title.split(separator: " ")
            while lines(top, big) > 3, words.count > 1 { words.removeFirst(); top = styled("…" + words.joined(separator: " "), big, .white) }
        }
        let rows = min(lines(top, big), mood == .listening ? 3 : 2)
        if stops { return drawStop(r, top, CGFloat(rows) * big.lineHeight, options) }
        let below = styled(detail, small, mood == .waiting ? UIColor.white.withAlphaComponent(0.85) : Self.quiet)
        // A request for your OK gets the room to say what it is.
        let more = detail.isEmpty ? 0 : min(lines(below, small), mood == .waiting ? 3 : 1)
        let topHeight = ceil(CGFloat(rows) * big.lineHeight) + 1, moreHeight = more == 0 ? 0 : ceil(CGFloat(more) * small.lineHeight) + 1
        let gap: CGFloat = more == 0 ? 0 : 4
        var y = r.midY - (topHeight + gap + moreHeight) / 2
        top.draw(with: CGRect(x: r.minX, y: y, width: r.width, height: topHeight), options: options, context: nil)
        y += topHeight + gap
        if more > 0 { below.draw(with: CGRect(x: r.minX, y: y, width: r.width, height: moreHeight), options: options, context: nil) }
    }
}

extension BubbleFace {
    /// What it does now, and how to end it.
    @MainActor private func drawStop(_ r: CGRect, _ top: NSAttributedString, _ height: CGFloat, _ options: NSStringDrawingOptions) {
        let word = NSAttributedString(string: "Tap to stop", attributes: [.font: UIFont.systemFont(ofSize: 17, weight: .bold), .foregroundColor: Self.page])
        let size = word.size(), pill = CGSize(width: min(r.width, ceil(size.width) + 28), height: 36), all = ceil(height) + 1 + 8 + pill.height
        var y = r.midY - all / 2
        top.draw(with: CGRect(x: r.minX, y: y, width: r.width, height: ceil(height) + 1), options: options, context: nil)
        y += ceil(height) + 9
        UIColor.white.setFill()
        UIBezierPath(roundedRect: CGRect(x: r.minX, y: y, width: pill.width, height: pill.height), cornerRadius: pill.height / 2).fill()
        word.draw(at: CGPoint(x: r.minX + 14, y: y + (pill.height - size.height) / 2))
    }
}

/// The view whose own layer is the video layer Picture in Picture floats.
final class BubbleHost: UIView {
    override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
    var display: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }
}

/// What floats in the video-call kind. iOS gives it no touches: a tap opens Wingman.
final class BubbleContent: AVPictureInPictureVideoCallViewController {
    let host = BubbleHost(frame: .zero)
    var onLayout: ((CGSize) -> Void)?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = BubbleFace.page
        host.display.videoGravity = .resizeAspectFill
        host.frame = view.bounds
        host.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host)
    }
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        onLayout?(view.bounds.size)
    }
}

@MainActor
final class Bubble: NSObject, ObservableObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
    static let shared = Bubble()
    enum Kind { case call, player }

    /// Floating right now.
    @Published var active = false
    /// Session only. Ignore old auto-start preferences, even on upgrades.
    @Published private(set) var bubbleEnabled = false {
        didSet {
            guard oldValue != bubbleEnabled else { return }
            if bubbleEnabled { setup(); return }
            pip?.canStartPictureInPictureAutomaticallyFromInline = false
            problem = ""
            if active { pip?.stopPictureInPicture() } else { takeDown() } // floating(false) does the rest
            Voice.shared.keepAlive(false)
        }
    }
    /// iOS says it could be opened now.
    @Published private(set) var possible = false
    /// Why it did not open, in plain words.
    @Published private(set) var problem = ""

    private var pip: AVPictureInPictureController?
    private var kind = Kind.call
    private var watch: NSKeyValueObservation?
    private var timer: Timer?
    private var front: NSObjectProtocol?

    /// The spot in Wingman's window that the bubble grows out of.
    private let source = UIView()
    private let probes = NSHashTable<UIView>.weakObjects()
    private lazy var content = BubbleContent()
    private lazy var player = BubbleHost(frame: CGRect(origin: .zero, size: BubbleFace.size))
    private var layer: AVSampleBufferDisplayLayer { kind == .call ? content.host.display : player.display }

    /// The brain asked to keep it out of the way until its job ends.
    private var hidden = false
    private var floated = false
    private var trips = 0
    private var opener = ""

    private var state = "idle", text = ""
    private var changed = Date()
    private var picture: CGImage?
    private var drawn: BubbleFace?
    private var drawSize = BubbleFace.size
    private var frames: Task<Void, Never>?
    private var beat = 0
    private var target: BubbleFace.Map?
    private var from = CGPoint(x: 0.5, y: 0.5)
    private var aimedAt = Date.distantPast
    private var movedAt = Date.distantPast

    // MARK: Which kind

    /// How often in a row it did not come up after you left. A new version starts over.
    private var misses: Int {
        get { UserDefaults.standard.string(forKey: "bubbleMissBuild") == Self.build ? UserDefaults.standard.integer(forKey: "bubbleMisses") : 0 }
        set { UserDefaults.standard.set(newValue, forKey: "bubbleMisses"); UserDefaults.standard.set(Self.build, forKey: "bubbleMissBuild") }
    }
    private static var build: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "" }
    static func kind(misses: Int) -> Kind { misses >= 2 ? .player : .call }

    // MARK: Getting ready

    /// A window of Wingman appeared: its spot can be used.
    func add(_ probe: UIView) { probes.add(probe); anchor() }

    /// Keeps the spot in a window that is really on screen. The one it was in may have been closed.
    func anchor() {
        guard !Fixture.on else { return }
        place()
        if Wiring.booted, SharedConfig.configured { setup() }
    }

    private func place() {
        guard !active else { return } // never move it while floating
        if let window = source.window, window.windowScene?.activationState == .foregroundActive { return }
        let windows = probes.allObjects.compactMap { $0.window }
        guard let window = windows.first(where: { $0.windowScene?.activationState == .foregroundActive }) ?? windows.first, window !== source.window else { return }
        source.isUserInteractionEnabled = false
        source.accessibilityElementsHidden = true
        source.backgroundColor = .clear
        source.frame = CGRect(x: window.bounds.midX - 80, y: window.safeAreaInsets.top + 20, width: 160, height: 59)
        source.autoresizingMask = [.flexibleLeftMargin, .flexibleRightMargin, .flexibleBottomMargin]
        lay(in: window)
    }

    /// The call kind starts from a clear view on top. The player kind has a picture, so it sits behind the page.
    private func lay(in window: UIWindow) {
        if kind == .call { window.addSubview(source) } else { window.insertSubview(source, at: 0) }
    }

    /// Call while Wingman is in front. The sound has to be open before the controller is made, or iOS never allows it.
    func setup() {
        guard bubbleEnabled, !Fixture.on else { return }
        guard AVPictureInPictureController.isPictureInPictureSupported() else { problem = "This device can’t show a floating bubble."; return }
        if front == nil {
            front = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
                Task { @MainActor in self?.cameToFront() }
            }
        }
        Voice.shared.keepAlive(true)
        openSound()
        let wanted = Self.kind(misses: misses)
        if pip != nil, kind != wanted, !active { takeDown() }
        guard pip == nil else { return }
        kind = wanted
        place()
        guard let window = source.window else { return } // anchor() comes back here
        lay(in: window)
        let made: AVPictureInPictureController
        if kind == .call {
            player.removeFromSuperview()
            content.preferredContentSize = BubbleFace.size
            content.loadViewIfNeeded()
            content.onLayout = { [weak self] in self?.resized($0) }
            made = AVPictureInPictureController(contentSource: .init(activeVideoCallSourceView: source, contentViewController: content))
        } else {
            drawSize = BubbleFace.size
            player.frame = source.bounds
            player.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            player.display.videoGravity = .resizeAspect
            source.addSubview(player)
            made = AVPictureInPictureController(contentSource: .init(sampleBufferDisplayLayer: player.display, playbackDelegate: self))
            made.requiresLinearPlayback = true // no skip buttons: there is nothing to skip
        }
        drawn = nil
        render()
        made.delegate = self
        made.canStartPictureInPictureAutomaticallyFromInline = !hidden
        pip = made
        watch = made.observe(\.isPictureInPicturePossible, options: [.initial, .new]) { [weak self] _, change in
            let now = change.newValue ?? false
            Task { @MainActor in self?.possible = now }
        }
        timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in Task { @MainActor in self?.place(); self?.render(); self?.show() } }
    }

    private func takeDown() {
        watch?.invalidate(); watch = nil
        timer?.invalidate(); timer = nil
        pip?.contentSource = nil
        pip = nil
        possible = false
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

    // MARK: Opening and closing

    /// In front the call has its own corner. Prepare PiP only for this call's trip outside.
    func prepareCall() {
        hidden = false
        closing = false
        problem = ""
        bubbleEnabled = true
    }

    /// Turn it off.
    func stop() {
        bubbleEnabled = false // this also closes it
    }

    /// Wingman is about to open another app. The bubble can only be started from the front, so do it first.
    /// Behind another app this does nothing.
    func leaving() {
        guard bubbleEnabled, !hidden, !active, possible, UIApplication.shared.applicationState != .background else { return }
        opener = "leaving"
        pip?.startPictureInPicture()
    }

    /// The brain moves it out of the way when it covers what Wingman has to tap, and gives it back afterwards.
    func show(_ on: Bool) {
        guard bubbleEnabled else { return }
        hidden = !on
        closing = !on
        pip?.canStartPictureInPictureAutomaticallyFromInline = on
        if !on { pip?.stopPictureInPicture() }
    }

    /// You tapped it, rather than us closing it.
    private func tapped() {
        let brain = Brain.shared
        if !brain.pressing.isEmpty { brain.showApproval = true; return }
        // Wingman's own finger is coming down right now and hit this window. The brain sees that, moves the window away and goes on.
        if let aim = brain.aim, !aim.pressed || Date().timeIntervalSince(brain.pressedAt) < 0.6 { return }
        if !closing, acting { Haptics.tick(); brain.stop() }
    }
    private var closing = false
    /// The request that acted in an app here. Looking something up for you is not ended by coming back.
    private var actedFor: String?
    /// Work that had waited for the helper has no open request of yours. Then the pointer itself says that it is going on.
    private var acting: Bool { actedFor.map { id in Brain.shared.requests.contains { $0.running && $0.id == id } } ?? (Date().timeIntervalSince(aimedAt) < 6) }

    private func cameToFront() {
        // A tap says so itself, a moment later. Only then is it closed from here.
        if active { Task { try? await Task.sleep(for: .milliseconds(400)); if active, UIApplication.shared.applicationState == .active { closing = true; pip?.stopPictureInPicture() } } }
        // The brain gives it back when its job ends. If that word was lost, no job is running any more.
        if hidden, !Brain.shared.requests.contains(where: { !$0.finished }) { show(true) }
        anchor()
    }

    /// Wingman went behind another app. If the bubble did not come up, it is no reason to stay awake.
    func leftFront() {
        trips += 1
        let trip = trips, expected = bubbleEnabled && !hidden && pip != nil
        floated = active
        Task {
            try? await Task.sleep(for: .seconds(14))
            guard trip == trips, !active, UIApplication.shared.applicationState == .background else { return }
            // A locked screen shows no bubble either. That is not a miss.
            if expected, bubbleEnabled, !floated, UIApplication.shared.isProtectedDataAvailable {
                misses = min(misses + 1, 2)
                problem = "Picture in Picture didn’t open. Check Settings → General → Picture in Picture."
                Diary.note("bubble", "did not open")
            }
            Voice.shared.keepAlive(false)
        }
    }

    private func floating(_ on: Bool) {
        if on && !bubbleEnabled { pip?.stopPictureInPicture(); return }
        let closedOutside = active && !on && !closing && bubbleEnabled && UIApplication.shared.applicationState == .background
        active = on
        closing = false
        if on {
            problem = ""
            floated = true
            if kind == .call { misses = 0 }
            Diary.note("bubble", "open " + (opener.isEmpty ? "by itself" : opener))
        } else {
            Diary.note("bubble", "closed")
            if closedOutside, let call = LiveCall.shared.started {
                // The system may stop PiP just before bringing Wingman to the front.
                Task {
                    try? await Task.sleep(for: .milliseconds(750))
                    if !active, !hidden, LiveCall.shared.started == call, UIApplication.shared.applicationState == .background {
                        LiveCall.shared.end()
                    }
                }
            }
            if !bubbleEnabled { takeDown() }
            // Closed over another app: nothing left to stay awake for on its account.
            if UIApplication.shared.applicationState == .background { Voice.shared.keepAlive(false) }
        }
        opener = ""
        drawn = nil
        render()
    }

    private func failed(_ why: String) {
        active = false
        opener = ""
        Diary.note("bubble", "failed")
        if kind == .player { problem = "The bubble didn’t open: " + why }
    }

    // MARK: Drawing

    /// `text` is what you are saying. The rest comes from the brain. `ackMs` is no longer shown.
    func update(state: String, text: String, ackMs: Double?) {
        if state != self.state { changed = Date() }
        self.state = state
        self.text = text
        render()
    }

    private func resized(_ s: CGSize) {
        let new = CGSize(width: s.width.rounded(), height: s.height.rounded())
        guard new.width > 40, new.height > 20, new != drawSize else { return }
        drawSize = new
        drawn = nil
        render()
    }

    /// Follows the brain's pointer, and keeps the last spot a moment so the words do not jump about.
    private func follow(_ now: Date) -> BubbleFace.Map? {
        if let aim = Brain.shared.aim {
            actedFor = Brain.shared.aimedFor
            let next = BubbleFace.Map(x: aim.x, y: aim.y, aspect: aim.aspect, pressed: aim.pressed, boxes: aim.boxes)
            if let old = target, old.x != next.x || old.y != next.y { from = spot(old, now); movedAt = now }
            else if target == nil { from = CGPoint(x: 0.5, y: 0.5); movedAt = now }
            target = next
            aimedAt = now
        } else { target?.pressed = false }
        guard acting, now.timeIntervalSince(aimedAt) < 6, var map = target else { target = nil; return nil }
        let at = spot(map, now)
        map.x = at.x; map.y = at.y
        return map
    }
    private func spot(_ map: BubbleFace.Map, _ now: Date) -> CGPoint {
        let t = CGFloat(UIAccessibility.isReduceMotionEnabled ? 1 : min(1, max(0, now.timeIntervalSince(movedAt) / 0.18)))
        let ease = 1 - (1 - t) * (1 - t)
        return CGPoint(x: from.x + (map.x - from.x) * ease, y: from.y + (map.y - from.y) * ease)
    }

    private func render() {
        guard bubbleEnabled, !Fixture.on else { return }
        let brain = Brain.shared, voice = Voice.shared, now = Date()
        let map = follow(now), state = acting && brain.pressing.isEmpty && self.state != "listening" ? "working" : self.state
        let request = brain.requests.first { !$0.finished && !$0.uncertain } ?? (state == "done" || voice.speaking ? brain.requests.first { $0.finished } : nil)
        var face = BubbleFace.make(.init(
            state: state, live: brain.liveLine, request: request?.here.hasPrefix("Screen") == true ? "Shared screen" : request?.text ?? "", confirm: brain.pressing.first?.text, heard: text,
            answer: brain.lastSay, status: brain.statusText, speaking: voice.speaking,
            micOff: !voice.canTalkFromBackground, level: voice.level, age: now.timeIntervalSince(changed), map: map, acting: acting, beat: beat))
        if face.mood == .idle || face.mood == .paused {
            face.title = LiveCall.shared.name + (voice.canTalkFromBackground ? " · Listening" : " · Mic off")
            face.detail = ScreenLink.covered ? "Eyes closed" : ScreenShare.shared.on ? "Screen sharing on" : "Screen sharing off"
        }
        if face != drawn, let new = face.image(drawSize) {
            picture = new
            drawn = face
            show()
        }
        if frames == nil, moving { play() }
    }

    /// Only what really moves gets frames, and only while it floats.
    private var moving: Bool { active && (drawn?.mood == .listening || drawn?.mood == .working) }

    private func play() {
        frames = Task { [weak self] in
            while let self, self.moving {
                let gliding = Date().timeIntervalSince(self.movedAt) < 0.25
                try? await Task.sleep(for: .milliseconds(gliding ? 33 : 125))
                if !gliding, !UIAccessibility.isReduceMotionEnabled { self.beat = (self.beat + 1) % 16 }
                self.render()
            }
            self?.frames = nil
        }
    }

    private func show() {
        guard let picture, let sb = Self.sampleBuffer(from: picture) else { return }
        if layer.status == .failed || layer.requiresFlushToResumeDecoding { layer.flush() }
        layer.enqueue(sb)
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

    // MARK: What iOS asks and tells

    /// Only the player kind asks these. It never counts as paused, so you never have to press play.
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, setPlaying playing: Bool) {
        Task { @MainActor in self.pip?.invalidatePlaybackState() }
    }
    nonisolated func pictureInPictureControllerTimeRangeForPlayback(_ c: AVPictureInPictureController) -> CMTimeRange { CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity) }
    nonisolated func pictureInPictureControllerIsPlaybackPaused(_ c: AVPictureInPictureController) -> Bool { false }
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, didTransitionToRenderSize s: CMVideoDimensions) {}
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, skipByInterval i: CMTime) async {}

    nonisolated func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) { Task { @MainActor in self.floating(true) } }
    nonisolated func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) { Task { @MainActor in self.floating(false) } }
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
        let why = error.localizedDescription
        Task { @MainActor in self.failed(why) }
    }
    /// Tapped to come back. What waits for your yes is there; what was running stops.
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void) {
        Task { @MainActor in self.tapped(); self.closing = true }
        completionHandler(true)
    }
}

/// Goes behind the first screen of each window, so the bubble knows which windows there are.
struct BubbleAnchor: UIViewRepresentable {
    final class Probe: UIView {
        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window != nil { Task { @MainActor in Bubble.shared.add(self) } }
        }
    }
    func makeUIView(context: Context) -> Probe {
        let v = Probe()
        v.isUserInteractionEnabled = false
        return v
    }
    func updateUIView(_ v: Probe, context: Context) {}
}

/// Every state of the bubble side by side, for the screenshots.
struct BubbleGallery: View {
    private static let task = "Draft a message to Matt that I’m running late"
    private static let faces: [BubbleFace.Now] = [
        .init(),
        .init(state: "listening", heard: "Go to my texts with Matt and tell him", level: 0.6),
        .init(state: "working", live: "Finding Matt", request: task, beat: 3),
        .init(state: "working", live: "Writing a draft", request: task, beat: 6),
        .init(state: "working", live: "Checking the address", request: task, beat: 10),
        .init(state: "working", confirm: "Send “Running 10 minutes late, sorry” to Matt?"),
        .init(state: "done", request: task, answer: "Your draft is ready."),
        .init(state: "needs-you", request: task, status: "Which Matt did you mean?"),
        .init(micOff: true),
    ]
    var body: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 300, maximum: 360), spacing: 16)], spacing: 16) {
                ForEach(Self.faces.indices, id: \.self) { i in
                    if let picture = BubbleFace.make(Self.faces[i]).image() {
                        Image(decorative: picture, scale: 2).resizable().aspectRatio(contentMode: .fit).clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                    }
                }
            }
            .padding(24)
        }
        .background(Palette.page)
    }
}

// "Turn it down", "make the screen brighter", "pause the music": Wingman does these itself, so nothing takes over your screen. What it
// answers is what the device has afterwards, never what was asked for.
import AVFoundation
import MediaPlayer
import UIKit

@MainActor
enum Dials {
    /// iOS changes the volume for an app only through its own slider.
    private static let knob = MPVolumeView(frame: CGRect(x: -2000, y: -2000, width: 160, height: 40))
    /// How loud it was before "mute".
    private static var before: Double?

    static func turn(_ what: String, _ a: [String: Any]) async throws -> Any {
        let to = (a["to"] as? NSNumber)?.doubleValue
        let by = (a["by"] as? NSNumber)?.doubleValue ?? 0
        switch what {
        case "sound": return await Voice.shared.others(play: a["play"] as? Bool ?? false)
        case "brightness":
            guard let screen = window?.windowScene?.screen, UIApplication.shared.applicationState != .background else {
                throw DeviceTools.Problem("iOS lets me change the brightness only while Wingman is open.")
            }
            screen.brightness = CGFloat(aim(from: Double(screen.brightness), to: to, by: by))
            return Double(screen.brightness)
        case "light":
            guard let lamp = AVCaptureDevice.default(for: .video), lamp.hasTorch else { throw DeviceTools.Problem("This device has no flashlight.") }
            guard UIApplication.shared.applicationState == .active else { throw DeviceTools.Problem("iOS lets me use the flashlight only while Wingman is open.") }
            try lamp.lockForConfiguration()
            defer { lamp.unlockForConfiguration() }
            lamp.torchMode = a["on"] as? Bool == false ? .off : .on
            return lamp.torchMode == .on
        case "voice": return voice(a)
        case "volume": return try await volume(to: to, by: by, mute: a["mute"] as? Bool)
        default: throw DeviceTools.Problem("This version of Wingman can’t do that yet.")
        }
    }
    /// How Wingman itself speaks: its voice, its speed, and when it does. What comes back is what it has now.
    private static func voice(_ a: [String: Any]) -> [String: Any] {
        let d = UserDefaults.standard
        if let id = a["voice"] as? String, !id.isEmpty, id.count <= 120 {
            d.set("puck", forKey: "speechVoice")
            d.set(id, forKey: "serverVoice")
        }
        if let pace = (a["pace"] as? NSNumber)?.intValue { d.set(min(130, max(75, pace)), forKey: Speech.paceKey) }
        if let when = (a["speak"] as? String).flatMap(Speech.When.init(rawValue:)) {
            d.set(when.rawValue, forKey: "speakWhen")
            if when == .never { Voice.shared.stopSpeaking() }
        }
        let now = ServerVoice.chosen ? d.string(forKey: "serverVoice") ?? VoiceNames.usual : "device"
        return ["voice": now, "pace": Speech.pace, "speak": Speech.When.current.rawValue]
    }
    nonisolated static func aim(from now: Double, to: Double?, by: Double) -> Double { min(1, max(0, to ?? now + by)) }

    private static func volume(to: Double?, by: Double, mute: Bool?) async throws -> Double {
        let session = AVAudioSession.sharedInstance()
        let now = Double(session.outputVolume)
        var want = aim(from: now, to: to, by: by)
        if mute == true {
            if now > 0 { before = now }
            want = 0
        } else if mute == false {
            want = now > 0 ? now : before ?? 0.4
        }
        if knob.superview == nil { window?.addSubview(knob) }
        knob.isAccessibilityElement = false
        knob.accessibilityElementsHidden = true
        try? await Task.sleep(for: .milliseconds(60)) // the slider comes a moment later
        guard let slider = knob.subviews.compactMap({ $0 as? UISlider }).first else { throw stuck }
        slider.setValue(Float(want), animated: false)
        slider.sendActions(for: .valueChanged)
        for _ in 0..<8 {
            try? await Task.sleep(for: .milliseconds(50))
            if abs(Double(session.outputVolume) - want) < 0.05 { return want }
        }
        guard abs(Double(session.outputVolume) - now) > 0.01 else { throw stuck }
        return Double(session.outputVolume)
    }
    private static var stuck: DeviceTools.Problem { DeviceTools.Problem("iOS didn’t let me change the volume just now. The buttons on the side do it.") }
    private static var window: UIWindow? {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    }
}

// Three small helpers Voice owns: the voice that runs on your own brain, the silent sound that keeps Wingman
// awake behind other apps, and the short tone that says it heard you. None of them touches the microphone.
import Foundation
import AVFoundation

enum ServerVoice {
    enum Route { case server, device, text }
    static func route(selected: Bool, privateReply: Bool, connected: Bool) -> Route {
        guard selected else { return .device }
        return !privateReply && connected ? .server : .text
    }
    static let patience: TimeInterval = 15
    /// The most characters to ask for at once. A longer piece takes the brain more time than `patience` allows.
    static let longest = 160

    /// "puck" (the default) is the brain's voice. "device" is the Apple voice.
    static var chosen: Bool { (UserDefaults.standard.string(forKey: "speechVoice") ?? "puck") != "device" }

    /// An unpaired first launch can use a device voice. Keep an explicit server choice
    /// even when the user disconnects, so it cannot silently change speakers.
    static func usesDevice(alone: Bool, selection: String?) -> Bool {
        selection == "device" || (alone && selection == nil)
    }

    static var voice: String { UserDefaults.standard.string(forKey: "serverVoice") ?? VoiceNames.usual }
    /// One of your own service comes at its own speed, so the player makes it faster or slower.
    static var stretch: Float { voice.hasPrefix("own:") ? Float(Speech.pace) / 100 : 1 }

    /// One sentence as a WAV, or nil when the brain cannot give one.
    static func fetch(_ text: String) async -> Data? {
        guard SharedConfig.configured, let url = URL(string: SharedConfig.brainURL + "/v1/speech"),
              let body = try? JSONSerialization.data(withJSONObject: ["text": text, "voice": VoiceMix.paced(voice, Speech.pace), "exact": true] as [String: Any]) else { return nil }
        var req = URLRequest(url: url, timeoutInterval: 15)
        req.httpMethod = "POST"
        req.setValue("Bearer \(SharedConfig.token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = body
        guard let (data, response) = try? await URLSession.shared.data(for: req),
              (response as? HTTPURLResponse)?.statusCode == 200, isWave(data) else { return nil }
        return data
    }

    static func isWave(_ data: Data) -> Bool { data.count > 44 && data.prefix(4) == Data("RIFF".utf8) }
}

/// Plays silence on a loop. iOS suspends an app that makes no sound, and that would cut the link to this device.
@MainActor
final class SilentLoop {
    private var engine: AVAudioEngine?
    private var node: AVAudioPlayerNode?

    var running: Bool { engine?.isRunning == true && node?.isPlaying == true }

    /// Always a fresh engine: an old one may still belong to a sound device that is gone.
    func start() throws {
        guard !running else { return }
        stop()
        guard let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1),
              let silence = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 44_100) else { throw URLError(.cannotDecodeRawData) }
        silence.frameLength = 44_100
        if let samples = silence.floatChannelData?[0] { for i in 0..<44_100 { samples[i] = 0 } }
        let e = AVAudioEngine(), n = AVAudioPlayerNode()
        e.attach(n)
        e.connect(n, to: e.mainMixerNode, format: format)
        e.prepare()
        try e.start()
        n.scheduleBuffer(silence, at: nil, options: .loops, completionHandler: nil)
        n.play()
        engine = e
        node = n
    }

    func stop() {
        node?.stop()
        engine?.stop()
        node = nil
        engine = nil
    }
}

/// A short soft tone: Wingman heard its name while another app was in front, where it cannot tap your hand.
@MainActor
enum Chime {
    private static var player: AVAudioPlayer?

    static func play() {
        player = try? AVAudioPlayer(data: wave)
        player?.play()
    }

    /// 60 ms at 880 Hz, fading in and out, as a 16-bit mono WAV.
    nonisolated static let wave: Data = {
        let rate = 22_050, count = rate * 60 / 1000
        var out = Data()
        func put<T: FixedWidthInteger>(_ n: T) { withUnsafeBytes(of: n.littleEndian) { out.append(contentsOf: $0) } }
        out += Data("RIFF".utf8); put(UInt32(36 + count * 2)); out += Data("WAVEfmt ".utf8)
        put(UInt32(16)); put(UInt16(1)); put(UInt16(1)); put(UInt32(rate)); put(UInt32(rate * 2)); put(UInt16(2)); put(UInt16(16))
        out += Data("data".utf8); put(UInt32(count * 2))
        for i in 0..<count {
            let t = Double(i) / Double(count)
            put(Int16(sin(Double(i) * 2 * .pi * 880 / Double(rate)) * sin(t * .pi) * 5000))
        }
        return out
    }()
}

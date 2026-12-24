// Two small helpers Voice owns: the voice that runs on your own brain, and the silent sound that keeps
// Wingman awake behind other apps. Neither one touches the microphone.
import Foundation
import AVFoundation

enum ServerVoice {
    /// How long to wait for a sentence before saying it with the Apple voice instead.
    static let patience: TimeInterval = 4
    /// The most characters to ask for at once. A longer piece takes the brain more time than `patience` allows.
    static let longest = 160

    /// "puck" (the default) is the brain's voice. "device" is the Apple voice.
    static var chosen: Bool { (UserDefaults.standard.string(forKey: "speechVoice") ?? "puck") != "device" }

    /// One sentence as a WAV, or nil when the brain cannot give one.
    static func fetch(_ text: String) async -> Data? {
        guard SharedConfig.configured, let url = URL(string: SharedConfig.brainURL + "/v1/speech"),
              let body = try? JSONSerialization.data(withJSONObject: ["text": text, "voice": "am_puck"]) else { return nil }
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

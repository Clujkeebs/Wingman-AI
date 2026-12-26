// The voice that speaks: Wingman's own, one you mix yourself, one of your own service, or the ones on this device.
import AVFoundation
import SwiftUI

/// Two voices in one. It is written the way the server reads it.
struct VoiceMix: Equatable {
    var a = "am_puck", b = "af_heart", share = 30.0, speed = 100.0
    var id: String { "mix:\(a)+\(b):\(Int(share)):\(Int(speed))" }
    init() {}
    /// The voice to ask the server for when it should talk faster or slower. A voice of your own service has its own speed.
    static func paced(_ id: String, _ pace: Int) -> String {
        guard pace != 100, !id.hasPrefix("own:") else { return id }
        var mix = VoiceMix(id) ?? VoiceMix()
        if !id.hasPrefix("mix:") { mix.a = id; mix.b = id; mix.share = 0 }
        mix.speed = min(140, max(70, (mix.speed * Double(pace) / 100).rounded()))
        return mix.id
    }
    init?(_ id: String) {
        guard let m = id.wholeMatch(of: /mix:([a-z]{2}_[a-z]+)\+([a-z]{2}_[a-z]+):(\d{1,3}):(\d{2,3})/), let share = Double(m.3), let speed = Double(m.4) else { return nil }
        a = String(m.1); b = String(m.2); self.share = share; self.speed = speed
    }
}
enum VoiceNames {
    static let usual = "am_puck"
    /// "am_puck" is Puck, a mix is "Your mix", a voice of your own service has its saved name.
    static func title(_ id: String) -> String {
        if id.hasPrefix("mix:") { return "Your mix" }
        if id.hasPrefix("own:") { return UserDefaults.standard.string(forKey: "serverVoiceName") ?? "Your own" }
        return id.split(separator: "_").last.map { $0.prefix(1).uppercased() + $0.dropFirst() } ?? id
    }
}

struct VoicePicker: View {
    struct Choice: Identifiable, Equatable { let id: String, name: String, about: String }
    struct Shelf: Identifiable, Equatable { let id: Int, name: String, voices: [Choice] }
    @AppStorage("voiceId") private var device = ""
    @AppStorage("speechVoice") private var source: String?
    @AppStorage("serverVoice") private var chosen = VoiceNames.usual
    @State private var server: [Choice] = []
    @State private var own: [Shelf] = []
    @State private var problem = ""
    @State private var find = ""
    @ObservedObject private var playback = Voice.shared
    private func matches(_ text: String) -> Bool { find.isEmpty || text.localizedCaseInsensitiveContains(find) }

    var body: some View {
        Listing {
            Section {
                LabeledContent("Selected", value: local ? Speech.voice()?.name ?? "Unavailable" : VoiceNames.title(chosen))
                Button(playback.speaking ? "Stop preview" : "Hear selected voice") {
                    if playback.speaking { playback.stopSpeaking() } else { Self.hear() }
                }
                if !playback.speechProblem.isEmpty { Text(playback.speechProblem).font(.footnote).foregroundStyle(Palette.bad) }
            }
            if !Alone.on { made }
            onDevice
            if !problem.isEmpty { Text(problem).font(.callout).foregroundStyle(Palette.bad) }
        }
        .titled("Voice")
        .searchable(text: $find, prompt: "Search voices")
        .task { await load() }
    }
    /// Those that a server speaks with.
    @ViewBuilder private var made: some View {
        if matches("Puck default make your own") { usual }
        ForEach(own) { shelf in
            if matches(shelf.name) || shelf.voices.contains(where: { matches($0.name) }) { service(shelf) }
        }
        Section("More voices") { ForEach(server.filter { $0.id != VoiceNames.usual && matches($0.name + " " + $0.about) }) { v in row(v.name, detail: v.about, on: speaks(v.id)) { use(v.id) } } }
    }
    private func speaks(_ id: String) -> Bool { source != "device" && chosen == id }
    private var local: Bool { ServerVoice.usesDevice(alone: Alone.on, selection: source) }
    private var mixed: Bool { source != "device" && chosen.hasPrefix("mix:") }

    private var usual: some View {
        Section {
            row("Puck", detail: "Default", on: speaks(VoiceNames.usual)) { use(VoiceNames.usual) }
            NavigationLink { VoiceMaker(voices: server) } label: {
                HStack { Text("Make your own"); Spacer(); if mixed { Image(systemName: "checkmark").foregroundStyle(Palette.signal) } }
            }
            .disabled(server.isEmpty)
        } footer: { Footnote("Made by your Wingman server, at no cost. If unavailable, replies stay on screen.") }
    }
    private func service(_ shelf: Shelf) -> some View {
        Section {
            ForEach(shelf.voices.filter { matches(shelf.name) || matches($0.name) }) { v in ownRow(v, shelf) }
        } header: { Text(shelf.name) } footer: { Footnote("Your voices there, cloned ones too. Every spoken answer uses your \(shelf.name) credits.") }
    }
    private func ownRow(_ v: Choice, _ shelf: Shelf) -> some View {
        let id = "own:\(shelf.id):\(v.id)"
        return row(v.name, detail: "", on: speaks(id)) { UserDefaults.standard.set(v.name, forKey: "serverVoiceName"); use(id) }
    }
    private var onDevice: some View {
        Section {
            if find.isEmpty { row("Best available", detail: device.isEmpty ? Speech.voice()?.name ?? "" : "", on: local && device.isEmpty) { useDevice("") } }
            ForEach(Speech.voices.filter { matches($0.name + " " + $0.language) }, id: \.identifier) { voice in deviceRow(voice) }
        } header: { Text("On this device") } footer: {
            Footnote("For a natural voice, download a Premium or Enhanced one in the Settings app: Accessibility, Read & Speak (or Spoken Content), Voices.")
        }
    }
    private func deviceRow(_ voice: AVSpeechSynthesisVoice) -> some View {
        let id = voice.identifier, grade: String
        switch voice.quality { case .premium: grade = "Premium"; case .enhanced: grade = "Enhanced"; default: grade = "Basic" }
        return row(voice.name, detail: grade, on: local && device == id) { useDevice(id) }
    }
    private func load() async {
        guard !Fixture.on, SharedConfig.configured else { return }
        do {
            let r = try await SharedConfig.get("/v1/voices") as? [String: Any]
            func choice(_ v: [String: Any]) -> Choice? { (v["id"] as? String).map { Choice(id: $0, name: v["name"] as? String ?? $0, about: v["about"] as? String ?? "") } }
            server = (r?["voices"] as? [[String: Any]] ?? []).compactMap(choice)
            own = (r?["own"] as? [[String: Any]] ?? []).compactMap { s in (s["ai"] as? Int).map { Shelf(id: $0, name: s["name"] as? String ?? "", voices: (s["voices"] as? [[String: Any]] ?? []).compactMap(choice)) } }.filter { !$0.voices.isEmpty }
            problem = ""
        } catch { problem = error.localizedDescription }
    }
    private func use(_ id: String) { source = "puck"; chosen = id; Self.hear() }
    private func useDevice(_ id: String) {
        source = "device"; device = id
        if id.isEmpty { UserDefaults.standard.removeObject(forKey: "voiceId") }
        Self.hear()
    }
    @MainActor static func hear() { Voice.shared.preview() }
    private func row(_ name: String, detail: String, on: Bool, pick: @escaping () -> Void) -> some View {
        Button(action: pick) {
            HStack {
                Text(name)
                Spacer()
                Text(detail).font(.footnote).foregroundStyle(Palette.ink2)
                if on { Image(systemName: "checkmark").foregroundStyle(Palette.signal) }
            }
        }
        .foregroundStyle(.primary)
    }
}

/// Mix two voices until it sounds like yours.
struct VoiceMaker: View {
    let voices: [VoicePicker.Choice]
    @AppStorage("speechVoice") private var source = "puck"
    @AppStorage("serverVoice") private var chosen = VoiceNames.usual
    @State private var mix = VoiceMix()
    private func name(_ id: String) -> String { voices.first { $0.id == id }?.name ?? VoiceNames.title(id) }
    var body: some View {
        Listing {
            Section {
                Picker("First voice", selection: $mix.a) { ForEach(voices) { Text($0.name).tag($0.id) } }
                Picker("Second voice", selection: $mix.b) { ForEach(voices) { Text($0.name).tag($0.id) } }
                VStack(alignment: .leading, spacing: 4) {
                    Slider(value: $mix.share, in: 0...100, step: 5).accessibilityLabel("Mix").accessibilityValue("\(Int(mix.share)) percent \(name(mix.b))")
                    HStack { Text(name(mix.a)); Spacer(); Text(name(mix.b)) }.font(.footnote).foregroundStyle(Palette.ink2)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Slider(value: $mix.speed, in: 75...130, step: 5).accessibilityLabel("Speed").accessibilityValue("\(Int(mix.speed)) percent")
                    HStack { Text("Slower"); Spacer(); Text("Faster") }.font(.footnote).foregroundStyle(Palette.ink2)
                }
            }
            Section {
                Button("Hear it and use it") { source = "puck"; chosen = mix.id; VoicePicker.hear() }
                if chosen == mix.id, source != "device" { Text("This is Wingman’s voice now.").font(.callout).foregroundStyle(Palette.ink2) }
            }
        }
        .titled("Make your own")
        .onAppear { if let saved = VoiceMix(chosen) { mix = saved } }
    }
}

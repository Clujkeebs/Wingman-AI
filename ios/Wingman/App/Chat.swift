// Answers with real formatting, how they are read out, and hands-free talk.
import SwiftUI
import AVFoundation

// MARK: - Formatting

/// Block-level markdown: headings, lists, quotes, code and tables. Inline styles go through Rich.
enum Block: Equatable {
    case text(String), heading(String), item(marker: String, text: String, depth: Int), quote(String), code(String), rule

    static func parse(_ source: String) -> [Block] {
        var out: [Block] = [], paragraph: [String] = [], code: [String]?
        func flush() {
            if !paragraph.isEmpty { out.append(.text(paragraph.joined(separator: "\n"))); paragraph = [] }
        }
        for raw in source.components(separatedBy: "\n") {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("```") {
                if let open = code { out.append(.code(open.joined(separator: "\n"))); code = nil } else { flush(); code = [] }
                continue
            }
            if code != nil { code?.append(raw); continue }
            if line.isEmpty { flush(); continue }
            let depth = min(3, raw.prefix(while: { $0 == " " }).count / 2)
            if let heading = line.firstMatch(of: /^#{1,6}\s+(.+)$/) { flush(); out.append(.heading(String(heading.1))) }
            else if line.wholeMatch(of: /[-*_]{3,}/) != nil { flush(); out.append(.rule) }
            else if let bullet = line.firstMatch(of: /^[-*•]\s+(.+)$/) { flush(); out.append(.item(marker: "•", text: String(bullet.1), depth: depth)) }
            else if let number = line.firstMatch(of: /^(\d{1,3})[.)]\s+(.+)$/) { flush(); out.append(.item(marker: number.1 + ".", text: String(number.2), depth: depth)) }
            else if line.hasPrefix("> ") { flush(); out.append(.quote(String(line.dropFirst(2)))) }
            else if line.hasPrefix("|") {
                flush()
                // Tables keep their columns as aligned plain rows; the separator row carries nothing.
                if line.wholeMatch(of: /[|\s:\-]+/) == nil {
                    let cells = line.split(separator: "|").map { $0.trimmingCharacters(in: .whitespaces) }
                    out.append(.item(marker: "", text: cells.joined(separator: "  ·  "), depth: 0))
                }
            }
            else { paragraph.append(line) }
        }
        if let open = code { out.append(.code(open.joined(separator: "\n"))) }
        flush()
        return out
    }
}

struct Formatted: View {
    let source: String
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(Block.parse(source).enumerated()), id: \.offset) { _, block in
                switch block {
                case .text(let text): Text(Rich.text(text)).fixedSize(horizontal: false, vertical: true)
                case .heading(let text): Text(Rich.text(text)).font(.headline).padding(.top, 8).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                case .item(let marker, let text, let depth):
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        if !marker.isEmpty { Text(marker).foregroundStyle(Palette.ink2).monospacedDigit().frame(minWidth: 20, alignment: .leading) }
                        Text(Rich.text(text)).fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.leading, CGFloat(depth) * 16)
                case .quote(let text):
                    Text(Rich.text(text)).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true).padding(.leading, 12)
                        .overlay(alignment: .leading) { Capsule().fill(Palette.line).frame(width: 3) }
                case .code(let text):
                    ScrollView(.horizontal, showsIndicators: false) { Text(text).font(.callout.monospaced()).padding(12) }
                        .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.small, style: .continuous))
                case .rule: Divider()
                }
            }
        }
        .font(.body).lineSpacing(2).tint(Palette.signal).textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Speech

enum Speech {
    /// When answers are read out. Out of the box: only when you asked out loud.
    enum When: String, CaseIterable, Identifiable {
        case spoke, always, never
        var id: String { rawValue }
        var title: String { self == .spoke ? "When I talk to it" : self == .always ? "Always" : "Never" }
        func allows(spoken: Bool) -> Bool { self == .always || (self == .spoke && spoken) }
        static var current: When { When(rawValue: UserDefaults.standard.string(forKey: "speakWhen") ?? "") ?? .spoke }
    }

    /// What a person would read out: no markup, no addresses.
    static func plain(_ s: String) -> String {
        s.replacing(/\[([^\]]+)\]\([^)]+\)/) { String($0.1) }
            .replacing(/```[\s\S]*?```/, with: "")
            .replacing(/https?:\/\/\S+/, with: "the link")
            .replacing(/(?m)^\s*(#{1,6}|[-*•>])\s+/, with: "")
            .replacing(/[*`|]/, with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// What to say for an answer: every one, instant commands and failures included. Nil when there is nothing to add.
    static func reply(_ say: String) -> String? {
        let text = short(say)
        return text.isEmpty || text == "On it." ? nil : text
    }

    /// Whole sentences up to about 30 seconds of speech, then a pointer to the screen.
    static func short(_ s: String, limit: Int = 420) -> String {
        let text = plain(s)
        guard text.count > limit else { return text }
        var out = ""
        text.enumerateSubstrings(in: text.startIndex..., options: .bySentences) { sentence, _, _, stop in
            guard let sentence, out.count + sentence.count <= limit else { stop = true; return }
            out += sentence
        }
        if out.isEmpty { out = String(text.prefix(limit)) + "." }
        return out.trimmingCharacters(in: .whitespacesAndNewlines) + " The rest is on your screen."
    }

    static var voices: [AVSpeechSynthesisVoice] {
        AVSpeechSynthesisVoice.speechVoices()
            .filter { $0.language.hasPrefix("en") && !$0.voiceTraits.contains(.isNoveltyVoice) }
            .sorted { ($0.quality.rawValue, $1.name) > ($1.quality.rawValue, $0.name) }
    }

    /// Your pick, else the most natural voice on this device.
    static func voice() -> AVSpeechSynthesisVoice? {
        if let id = UserDefaults.standard.string(forKey: "voiceId"), let chosen = AVSpeechSynthesisVoice(identifier: id) { return chosen }
        let best = voices.first { $0.language == "en-US" && $0.quality != .default }
        return best ?? AVSpeechSynthesisVoice(language: "en-US")
    }
}

struct VoicePicker: View {
    @AppStorage("voiceId") private var chosen = ""
    @AppStorage("speechVoice") private var source = "puck"
    private var all: [AVSpeechSynthesisVoice] { Speech.voices }
    var body: some View {
        Listing {
            Section { row("Puck", detail: "Default", id: Self.puck) } footer: { Footnote("Made by your Wingman server. If it is slow or away, the iPad voice speaks instead.") }
            Section {
                row("Best available", detail: Speech.voice()?.name ?? "", id: "")
                ForEach(all, id: \.identifier) { voice in
                    row(voice.name, detail: voice.quality == .premium ? "Premium" : voice.quality == .enhanced ? "Enhanced" : "Basic", id: voice.identifier)
                }
            } header: { Text("On this device") } footer: {
                Footnote("For a natural voice, download a Premium or Enhanced one in the Settings app: Accessibility, Read & Speak (or Spoken Content), Voices.")
            }
        }
        .navigationTitle("Voice").navigationBarTitleDisplayMode(.inline)
    }
    private static let puck = "puck"
    private var current: String { source == "device" ? chosen : Self.puck }
    private func pick(_ id: String) {
        source = id == Self.puck ? "puck" : "device"
        if id == Self.puck { return }
        chosen = id
        if id.isEmpty { UserDefaults.standard.removeObject(forKey: "voiceId") }
    }
    private func row(_ name: String, detail: String, id: String) -> some View {
        Button {
            pick(id)
            Voice.shared.stopSpeaking()
            Voice.shared.say("Hi, I’m Wingman. What do you need?")
        } label: {
            HStack {
                Text(name)
                Spacer()
                Text(detail).font(.footnote).foregroundStyle(Palette.ink2)
                if current == id { Image(systemName: "checkmark").foregroundStyle(Palette.signal) }
            }
        }
        .foregroundStyle(.primary)
    }
}

// MARK: - Talk mode

/// Hands-free: say it, hear the answer, keep going. It listens again after each answer until you go quiet.
struct TalkView: View {
    var close: () -> Void
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @State private var spot: Aim?

    private var latest: Brain.Request? { brain.requests.first }
    private var working: Bool { brain.requests.contains(where: \.running) }
    private var listening: Bool { voice.mode == .command }

    private var mood: Mood {
        if listening { return .listening }
        if !brain.confirms.isEmpty { return .waiting }
        if working { return latest?.steps.isEmpty == false ? .working : .thinking }
        return latest?.failed == true && !voice.speaking ? .error : .idle
    }
    /// The one line under the bird: what you can do now.
    private var hint: String {
        if listening { return voice.transcript.isEmpty ? "Listening" : "Pause when you’re done" }
        if voice.speaking { return "Tap to interrupt" }
        if !voice.problem.isEmpty { return voice.problem }
        if !voice.speechProblem.isEmpty { return voice.speechProblem }
        return "Tap to talk"
    }

    var body: some View {
        GeometryReader { geo in
            let page = Page(width: geo.size.width, height: geo.size.height)
            let small = page.short && working && !listening   // the job needs the room
            ScrollView {
                VStack(spacing: small ? 12 : 24) {
                    Button(action: tap) {
                        VStack(spacing: small ? 4 : 24) {
                            Companion(mood: mood, level: voice.level, size: small ? 40 : page.short ? 64 : 96).padding(.top, small ? 0 : page.short ? 12 : 48)
                            Text(hint).font(.subheadline).foregroundStyle(Palette.ink2).multilineTextAlignment(.center)
                        }
                        .frame(maxWidth: .infinity).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).accessibilityLabel(hint)
                    if listening, !voice.transcript.isEmpty {
                        Text(voice.transcript).font(.title3.weight(.semibold)).multilineTextAlignment(.center).frame(maxWidth: .infinity)
                    } else if let latest, working || !latest.answer.isEmpty {
                        VStack(alignment: .leading, spacing: 16) {
                            Text(latest.text).font(.title3.weight(.semibold)).lineLimit(3)
                            JobProgress(request: latest, page: page, aim: spot, resting: brain.aim == nil, waiting: !brain.confirms.isEmpty)
                            if !latest.answer.isEmpty { Formatted(source: latest.answer) }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    } else if !listening {
                        Text("What do you need?").font(.title2.weight(.semibold))
                    }
                }
                .padding(.bottom, 24).modifier(Column(page: page))
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                HStack {
                    Spacer()
                    Button(action: close) { Image(systemName: "xmark").font(.body.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                        .buttonStyle(.plain).accessibilityLabel("Close hands-free talk").padding(.trailing, -12)
                }
                .modifier(Column(page: page)).background(Palette.page)
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if AttentionStrip.needed(brain) { AttentionStrip(brain: brain, page: page).padding(.top, 8).padding(.bottom, 12).modifier(Column(page: page)).background(Palette.page) }
            }
        }
        .foregroundStyle(Palette.ink).background { Palette.page.ignoresSafeArea() }.tint(Palette.signal)
        .onAppear {
            guard !Fixture.on else { return }
            voice.talkMode = true
            if !listening { voice.talk() }
        }
        .onDisappear {
            guard !Fixture.on else { return }
            voice.talkMode = false
            voice.cancelCommand(); voice.stopSpeaking()
        }
        .onChange(of: brain.aim, initial: true) { _, now in if let now { spot = now } }
        .onChange(of: latest?.id) { _, _ in spot = nil }
        .onChange(of: voice.speaking) { was, now in if was && !now { resume() } }
        .onChange(of: working) { was, now in if was && !now { resume(after: 0.6) } }
    }

    private func tap() {
        guard !Fixture.on else { return }
        Haptics.tick()
        if voice.speaking { voice.stopSpeaking(); return } // speaking → false starts listening again
        voice.talk()
    }

    private func resume(after delay: Double = 0.25) {
        Task {
            try? await Task.sleep(for: .seconds(delay))
            guard voice.talkMode, !voice.speaking, voice.mode != .command, !working, brain.confirms.isEmpty else { return }
            voice.talk()
        }
    }
}

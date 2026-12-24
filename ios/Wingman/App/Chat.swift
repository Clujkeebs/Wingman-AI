// The conversation: what you said, what Wingman answered (with real formatting), and hands-free talk.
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
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(Block.parse(source).enumerated()), id: \.offset) { _, block in
                switch block {
                case .text(let text): Text(Rich.text(text)).fixedSize(horizontal: false, vertical: true)
                case .heading(let text): Text(Rich.text(text)).font(.headline).fontWidth(.expanded).padding(.top, 4)
                case .item(let marker, let text, let depth):
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        if !marker.isEmpty { Text(marker).foregroundStyle(.secondary).monospacedDigit() }
                        Text(Rich.text(text)).fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.leading, CGFloat(depth) * 18)
                case .quote(let text):
                    Text(Rich.text(text)).foregroundStyle(.secondary).padding(.leading, 12)
                        .overlay(alignment: .leading) { Rectangle().fill(Palette.signal).frame(width: 3) }
                case .code(let text):
                    ScrollView(.horizontal, showsIndicators: false) { Text(text).font(.callout.monospaced()).padding(12) }
                        .plate()
                case .rule: Divider()
                }
            }
        }
        .textSelection(.enabled)
    }
}

// MARK: - One exchange

struct Exchange: View {
    let request: Brain.Request
    let edit: () -> Void
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            // Your words head the entry, like a log. It is a record of work, not a chat window.
            Text(request.text).font(.title3.weight(.semibold)).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                .contextMenu { Button("Edit and ask again", systemImage: "pencil", action: edit) }
            if !request.reply.isEmpty { Formatted(source: request.reply) }
            if !request.finished {
                HStack(spacing: 10) {
                    if request.uncertain { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange) }
                    else { Dial(mood: .working, size: 22) }
                    Text(request.progress).font(.callout).foregroundStyle(request.uncertain ? Color.orange : Color.secondary)
                        .contentTransition(.opacity)
                }
            } else { actions }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var actions: some View {
        HStack(spacing: 18) {
            if request.failed {
                Button("Try again", systemImage: "arrow.clockwise", action: edit).labelStyle(.titleAndIcon).foregroundStyle(.orange)
            }
            Button(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc") {
                UIPasteboard.general.string = request.reply
                copied = true
                Task { try? await Task.sleep(for: .seconds(1.5)); copied = false }
            }
            Button("Read aloud", systemImage: "speaker.wave.2") { Voice.shared.stopSpeaking(); Voice.shared.say(Speech.plain(request.reply)) }
            ShareLink(item: request.reply) { Label("Share", systemImage: "square.and.arrow.up") }
            if request.codex { Text("ChatGPT").font(.caption) }
        }
        .labelStyle(.iconOnly).buttonStyle(.plain).font(.subheadline).foregroundStyle(.secondary)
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
    private var all: [AVSpeechSynthesisVoice] { Speech.voices }
    var body: some View {
        List {
            Section {
                row("Best available", detail: Speech.voice()?.name ?? "", id: "")
                ForEach(all, id: \.identifier) { voice in
                    row(voice.name, detail: voice.quality == .premium ? "Premium" : voice.quality == .enhanced ? "Enhanced" : "Basic", id: voice.identifier)
                }
            } footer: {
                Text("For a natural voice, download a Premium or Enhanced one in the Settings app: Accessibility, Read & Speak (or Spoken Content), Voices.")
            }
        }
        .navigationTitle("Voice").navigationBarTitleDisplayMode(.inline)
    }
    private func row(_ name: String, detail: String, id: String) -> some View {
        Button {
            chosen = id
            if id.isEmpty { UserDefaults.standard.removeObject(forKey: "voiceId") }
            Voice.shared.stopSpeaking()
            Voice.shared.say("Hi, I’m Wingman. What do you need?")
        } label: {
            HStack {
                Text(name)
                Spacer()
                Text(detail).font(.footnote).foregroundStyle(.secondary)
                if chosen == id { Image(systemName: "checkmark").foregroundStyle(Palette.signal) }
            }
        }
        .foregroundStyle(.primary)
    }
}

// MARK: - Talk mode

/// Hands-free: say it, hear the answer, keep going. It listens again after each answer until you go quiet.
struct TalkView: View {
    @EnvironmentObject var brain: Brain
    @EnvironmentObject var voice: Voice
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var latest: Brain.Request? { brain.requests.first }
    private var working: Bool { brain.requests.contains { !$0.finished && !$0.uncertain } }
    private var listening: Bool { voice.mode == .command }

    private var mood: Mood {
        if listening { return .listening }
        if working { return .working }
        return brain.confirms.isEmpty ? .idle : .attention
    }
    private var caption: String {
        if listening { return voice.transcript.isEmpty ? "Listening" : "Pause when you’re done" }
        if voice.speaking { return "Tap to interrupt" }
        if working { return latest?.progress ?? "Working" }
        if !voice.problem.isEmpty { return voice.problem }
        if !voice.speechProblem.isEmpty { return voice.speechProblem }
        return "Tap to talk"
    }
    private var words: String {
        if listening { return voice.transcript.isEmpty ? "What do you need?" : voice.transcript }
        if let latest, !latest.reply.isEmpty { return Speech.plain(latest.reply) }
        return latest?.text ?? "What do you need?"
    }

    var body: some View {
        GeometryReader { geo in
            let short = geo.size.height < 640
            ZStack(alignment: .top) {
                Button { tap() } label: {
                    Horizon(mood: mood, level: voice.level, line: 0.6, symbol: min(1.9, max(0.9, geo.size.width / 440))).contentShape(Rectangle())
                }
                .buttonStyle(.plain).ignoresSafeArea().accessibilityLabel(caption)
                VStack(alignment: .leading, spacing: 0) {
                    ScrollView {
                        Text(words).font(.system(size: words.count > 160 ? 22 : short ? 28 : 38, weight: .bold)).fontWidth(.expanded)
                            .foregroundStyle(.white.opacity(listening && voice.transcript.isEmpty ? 0.75 : 1))
                            .frame(maxWidth: 820, alignment: .leading).frame(maxWidth: .infinity, alignment: .leading)
                            .animation(reduceMotion ? nil : .smooth, value: words)
                    }
                    .scrollBounceBehavior(.basedOnSize).allowsHitTesting(words.count > 160)
                    .padding(.trailing, 56).frame(height: geo.size.height * 0.6 - 70, alignment: .top)
                    Spacer(minLength: 0)
                    VStack(spacing: 14) {
                        Text(caption).font(.title3.weight(.semibold)).multilineTextAlignment(.center).allowsHitTesting(false)
                        ScrollView {
                            VStack(spacing: 12) {
                                ForEach(brain.confirms) { c in
                                    Decision(kind: "Approve this?", text: c.text, detail: c.because.joined(separator: " "), yes: "Approve", no: "Decline") {
                                        brain.answer(c, true)
                                    } decline: { brain.answer(c, false) }
                                }
                            }
                        }
                        .scrollBounceBehavior(.basedOnSize).allowsHitTesting(!brain.confirms.isEmpty)
                    }
                    .frame(maxWidth: .infinity).frame(height: geo.size.height * 0.4 - 64).ground()
                }
                .padding(.horizontal, 24).padding(.vertical, 12)
                HStack {
                    Spacer()
                    Button { dismiss() } label: { Image(systemName: "xmark").font(.body.weight(.bold)).foregroundStyle(.white).frame(width: 44, height: 44).background(.black.opacity(0.3), in: Circle()) }
                        .buttonStyle(.plain).accessibilityLabel("Close talk mode")
                }
                .padding(.horizontal, 16).padding(.top, 8)
            }
        }
        .background(Palette.zenith).tint(.white)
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

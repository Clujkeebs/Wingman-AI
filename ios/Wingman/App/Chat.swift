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
                case .heading(let text): Text(Rich.text(text)).font(.headline).padding(.top, 4)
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
                        .background(Palette.raised, in: RoundedRectangle(cornerRadius: 10))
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
    @State var open = false
    let edit: () -> Void
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Button { withAnimation(Spring.snappy) { open.toggle() } } label: {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Image(systemName: request.uncertain ? "questionmark" : request.failed ? "exclamationmark" : "checkmark").font(.system(size: 11, weight: .bold))
                        .foregroundStyle(request.failed || request.uncertain ? Palette.bad : Palette.good).frame(width: 16)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(request.text).font(.headline).foregroundStyle(Palette.ink).lineLimit(open ? nil : 2)
                        if !open { Text(request.reply.isEmpty ? request.progress : Speech.plain(request.reply)).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(1) }
                    }
                    .multilineTextAlignment(.leading)
                    Spacer(minLength: 8)
                    if let ended = request.ended { Text(RunCard<EmptyView>.seconds(ended.timeIntervalSince(request.started))).font(.subheadline.monospacedDigit()).foregroundStyle(Palette.ink2).fixedSize() }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityHint(open ? "Hides the answer" : "Shows the answer")
            if open {
                Formatted(source: request.reply.isEmpty ? request.progress : request.reply)
                if !request.uncertain { actions }
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).plate()
    }

    private var actions: some View {
        HStack(spacing: 18) {
            if request.failed {
                Button("Try again", systemImage: "arrow.clockwise") { Brain.shared.say(request.text, codex: request.codex) }.labelStyle(.titleAndIcon).foregroundStyle(.orange)
            }
            Button("Edit and ask again", systemImage: "pencil", action: edit)
            Button(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc") {
                UIPasteboard.general.string = request.reply
                copied = true
                Task { try? await Task.sleep(for: .seconds(1.5)); copied = false }
            }
            Button("Read aloud", systemImage: "speaker.wave.2") { Voice.shared.stopSpeaking(); Voice.shared.say(Speech.plain(request.reply)) }
            ShareLink(item: request.reply) { Label("Share", systemImage: "square.and.arrow.up") }
            if request.codex { Text("ChatGPT").font(.caption) }
        }
        .labelStyle(.iconOnly).buttonStyle(.plain).font(.body).foregroundStyle(Palette.ink2)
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
        List {
            Section { row("Puck", detail: "Default", id: Self.puck) } footer: { Text("Made by your Wingman server. If it is slow or away, the iPad voice speaks instead.") }
            Section {
                row("Best available", detail: Speech.voice()?.name ?? "", id: "")
                ForEach(all, id: \.identifier) { voice in
                    row(voice.name, detail: voice.quality == .premium ? "Premium" : voice.quality == .enhanced ? "Enhanced" : "Basic", id: voice.identifier)
                }
            } header: { Text("On this device") } footer: {
                Text("For a natural voice, download a Premium or Enhanced one in the Settings app: Accessibility, Read & Speak (or Spoken Content), Voices.")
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
                Text(detail).font(.footnote).foregroundStyle(.secondary)
                if current == id { Image(systemName: "checkmark").foregroundStyle(Palette.signal) }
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
        if !brain.confirms.isEmpty { return .waiting }
        if working { return (latest?.steps.count ?? 0) > 1 ? .working : .thinking }
        return latest?.failed == true && !voice.speaking ? .error : .idle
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
        if working { return "On it." }
        if let latest, !latest.reply.isEmpty { return Speech.plain(latest.reply) }
        return "What do you need?"
    }

    var body: some View {
        GeometryReader { geo in
            let short = geo.size.height < 700
            VStack(spacing: 0) {
                HStack {
                    Spacer()
                    Button { dismiss() } label: { Image(systemName: "xmark").font(.body.weight(.semibold)).foregroundStyle(Palette.ink).frame(width: 44, height: 44).background(Palette.raised.opacity(0.8), in: Circle()) }
                        .buttonStyle(.plain).accessibilityLabel("Close talk mode")
                }
                .padding(.horizontal, 16).padding(.top, 8)
                Button { tap() } label: {
                    VStack(spacing: short ? 26 : 44) {
                        Companion(mood: mood, level: voice.level, size: short ? 96 : 150).padding(.top, short ? 20 : 60)
                        Text(caption).font(.headline).padding(.horizontal, 18).padding(.vertical, 10)
                            .background(Palette.raised.opacity(0.85), in: Capsule()).multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity).padding(.bottom, 24).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityLabel(caption)
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        Text(words).font(.system(size: words.count > 160 ? 20 : 28, weight: .semibold))
                            .foregroundStyle(listening && voice.transcript.isEmpty ? Palette.ink2 : Palette.ink)
                            .frame(maxWidth: .infinity, alignment: .leading).animation(reduceMotion ? nil : Spring.soft, value: words)
                        if working, let latest {
                            RunCard(title: latest.text, started: latest.started, steps: latest.steps, waiting: !brain.confirms.isEmpty, stop: { brain.stop() })
                        }
                        ForEach(brain.confirms) { c in
                            Decision(kind: "Approve this?", text: c.text, detail: c.because.joined(separator: " "), yes: "Approve", no: "Decline") {
                                brain.answer(c, true)
                            } decline: { brain.answer(c, false) }
                        }
                    }
                    .padding(24).frame(maxWidth: 680).frame(maxWidth: .infinity)
                }
                .scrollBounceBehavior(.basedOnSize)
                .background(Palette.page).clipShape(UnevenRoundedRectangle(topLeadingRadius: 24, topTrailingRadius: 24, style: .continuous))
                .ignoresSafeArea(.container, edges: .bottom)
            }
        }
        .foregroundStyle(Palette.ink).background { Sky() }.tint(Palette.signal)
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

// Answers with real formatting, and how they are read out.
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
    /// Who may be named in it, with their colours. Then "@Scout" and "@you" stand out.
    var names: [String: Kin]?
    private func rich(_ text: String) -> AttributedString { names.map { Mentions.tinted(Rich.text(text), $0) } ?? Rich.text(text) }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(Block.parse(source).enumerated()), id: \.offset) { _, block in
                switch block {
                case .text(let text): Text(rich(text)).fixedSize(horizontal: false, vertical: true)
                case .heading(let text): Text(rich(text)).font(.body.weight(.medium)).padding(.top, 8).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                case .item(let marker, let text, let depth):
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        if !marker.isEmpty { Text(marker).foregroundStyle(Palette.ink2).monospacedDigit().frame(minWidth: 20, alignment: .leading) }
                        Text(rich(text)).fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.leading, CGFloat(depth) * 16)
                case .quote(let text):
                    Text(rich(text)).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true).padding(.leading, 12)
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

    static let paceKey = "speechPace"
    /// How fast it talks, in percent of its usual speed.
    static var pace: Int { min(130, max(75, UserDefaults.standard.object(forKey: paceKey) as? Int ?? 100)) }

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

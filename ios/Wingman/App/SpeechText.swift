// The words side of speech, with no audio in it so it can be tested: cutting an answer into sentences
// while it streams, keeping track of what was already said, and putting together what you say.
import Foundation

/// Collects streamed text and hands back each sentence once it is certain the sentence has ended.
struct SentenceFeed {
    private var buffer = ""
    private static let shortForms: Set<String> = ["mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc", "eg", "ie", "approx"]

    /// Adds a piece and returns the sentences it completed, as they were written.
    mutating func add(_ piece: String) -> [String] {
        buffer += piece
        let chars = Array(buffer)
        var out: [String] = [], start = 0, i = 0, inCode = false
        while i < chars.count {
            if i + 2 < chars.count, chars[i] == "`", chars[i + 1] == "`", chars[i + 2] == "`" {
                inCode.toggle()
                i += 3
                continue
            }
            if !inCode, SentenceFeed.ends(chars, at: i, from: start) {
                let sentence = String(chars[start...i]).trimmingCharacters(in: .whitespacesAndNewlines)
                if !sentence.isEmpty { out.append(sentence) }
                start = i + 1
            }
            i += 1
        }
        buffer = String(chars[start...])
        return out
    }

    /// Whatever is left when the text is over.
    mutating func rest() -> String {
        let left = buffer.trimmingCharacters(in: .whitespacesAndNewlines)
        buffer = ""
        return left
    }

    mutating func clear() { buffer = "" }

    private static func ends(_ c: [Character], at i: Int, from start: Int) -> Bool {
        if c[i].isNewline { return true }
        // A mark counts only once a space follows it, so "3.5" and "example.com" stay whole.
        guard i + 1 < c.count, c[i + 1].isWhitespace else { return false }
        var mark = i
        while mark > start, "\"”’')*_".contains(c[mark]) { mark -= 1 }
        guard ".!?…".contains(c[mark]) else { return false }
        guard c[mark] == "." else { return true }
        var word = ""
        var j = mark - 1
        while j >= start, !c[j].isWhitespace { word.insert(c[j], at: word.startIndex); j -= 1 }
        let plain = word.lowercased().filter { $0.isLetter || $0.isNumber }
        if shortForms.contains(plain) { return false }
        // "1." opens a list line, and "J." is an initial.
        let opens = c[start..<max(start, j + 1)].allSatisfy { $0.isWhitespace }
        if opens, !plain.isEmpty, plain.allSatisfy({ $0.isNumber }) { return false }
        return !(word.count == 1 && plain != "i" && word.first?.isLetter == true && word.first?.isUppercase == true)
    }
}

enum SpeechText {
    static func sentences(_ text: String) -> [String] {
        var feed = SentenceFeed()
        let whole = feed.add(text)
        let rest = feed.rest()
        return rest.isEmpty ? whole : whole + [rest]
    }

    /// Sentences short enough to send one at a time (the brain takes at most 600 characters). A very long one is cut between words.
    static func chunks(_ text: String, limit: Int = 400) -> [String] {
        sentences(text).flatMap { sentence -> [String] in
            guard sentence.count > limit else { return [sentence] }
            var out: [String] = [], line = ""
            for word in sentence.split(whereSeparator: \.isWhitespace) {
                var left = String(word)
                while left.count > limit {
                    if !line.isEmpty { out.append(line); line = "" }
                    out.append(String(left.prefix(limit)))
                    left = String(left.dropFirst(limit))
                }
                if !line.isEmpty, line.count + left.count + 1 > limit { out.append(line); line = "" }
                line += line.isEmpty ? left : " " + left
            }
            if !line.isEmpty { out.append(line) }
            return out
        }
    }
}

/// What has been read out of one answer, so the finished answer never repeats it.
struct AnswerSpeech {
    static let limit = 420
    static let more = "The rest is on your screen."
    private var feed = SentenceFeed()
    private var said: Set<String> = []
    private var count = 0
    private var full = false

    private static func key(_ s: String) -> String { s.lowercased().filter { $0.isLetter || $0.isNumber } }

    /// Text known to be the answer, as it arrives. Returns what to say now.
    mutating func stream(_ piece: String) -> [String] { feed.add(piece).flatMap { take($0) } }

    /// The brain went back to work: text it was in the middle of was not the answer.
    mutating func workStarted() { feed.clear() }

    /// A line the brain asked to be spoken by itself.
    mutating func alreadySaid(_ line: String) { for s in SpeechText.sentences(line) { said.insert(AnswerSpeech.key(s)) } }

    /// The finished answer. Returns only what has not been said yet.
    mutating func finish(_ say: String) -> [String] {
        feed.clear()
        if said.isEmpty, !full { return Speech.reply(say).map { [$0] } ?? [] }
        guard Speech.reply(say) != nil else { return [] }
        return SpeechText.sentences(say).flatMap { take($0) }
    }

    private mutating func take(_ sentence: String) -> [String] {
        let line = Speech.plain(sentence), key = AnswerSpeech.key(line)
        guard !full, !key.isEmpty, !said.contains(key) else { return [] }
        if count > 0, count + line.count > AnswerSpeech.limit { full = true; return [AnswerSpeech.more] }
        said.insert(key)
        count += line.count
        return [line]
    }
}

/// The words of one recognition task. iOS can start its text again after a pause, which used to lose what came before.
struct HeardText {
    private var kept = "", now = "", paused = false
    var text: String { [kept, now].filter { !$0.isEmpty }.joined(separator: " ") }

    /// The recognizer closed the last stretch of speech: these words will not change any more.
    var settled: Bool { paused && !now.isEmpty }

    /// `ended` is true when the recognizer closed a stretch of speech (its result carried speechRecognitionMetadata).
    mutating func take(_ next: String, ended: Bool) {
        guard !next.isEmpty else { paused = paused || ended; return }
        // It went back to the whole text: that is about as long as everything so far.
        if HeardText.repeats(kept, next), HeardText.words(next).count + 1 >= HeardText.words(text).count { kept = "" }
        // After a pause only the same words again are the same stretch. One that merely opens alike is new.
        else if !now.isEmpty, paused ? !HeardText.repeats(now, next) : !HeardText.continues(now, next) && HeardText.shrank(now, next) { kept = text }
        now = next
        paused = ended
    }

    private static func words(_ s: String) -> [Substring] { NameFixer.key(s).split(separator: " ") }

    /// A revision keeps most of its opening words. New speech does not.
    private static func continues(_ old: String, _ new: String) -> Bool {
        let a = words(old).prefix(4), b = words(new).prefix(4)
        return b.count >= a.count && zip(a, b).filter { $0 == $1 }.count * 2 >= a.count
    }

    /// All of the old words again, give or take one in five. "We should go" and "we should wait" only open alike: the last word is there too.
    private static func repeats(_ old: String, _ new: String) -> Bool {
        let a = words(old), b = words(new)
        guard let last = a.last, b.count >= a.count else { return false }
        let same = zip(a, b).filter { $0 == $1 }.count
        guard same * 5 >= a.count * 4 else { return false }
        let from = max(0, a.count - 2), to = min(b.count, a.count + 1), start = last.prefix(3)
        return b[from..<to].contains { w in w == last || (last.count > 3 && w.prefix(3) == start) }
    }

    /// Started again without saying so: a revision never drops from a sentence to a word.
    private static func shrank(_ old: String, _ new: String) -> Bool {
        let a = words(old), b = words(new)
        return a.count >= 4 && b.count * 2 < a.count && a.first != b.first
    }
}

/// One spoken command, from the wake phrase or the Talk button to the end, without the greeting.
/// It stays the same recognition task all the way, so no word is lost and "texts with" still helps to hear "Matt".
struct SpokenCommand {
    private var heard = HeardText()
    /// Said before the microphone was replaced.
    private var before = ""
    /// The words up to and including the wake phrase, once it was heard.
    private var greeting: [Substring]?

    init(after before: String = "") { self.before = before }

    var settled: Bool { heard.settled }
    var text: String { [before, plain(heard.text)].filter { !$0.isEmpty }.joined(separator: " ") }

    mutating func take(_ text: String, ended: Bool) { heard.take(text, ended: ended) }

    /// What follows the wake phrase, or nil while it has not been said.
    mutating func woken() -> String? {
        guard let rest = WakeWords.after(heard.text) else { return nil }
        let all = heard.text.split(separator: " ")
        greeting = Array(all.dropLast(rest.split(separator: " ").count))
        return rest
    }

    /// The same for one of the recognizer's other guesses.
    func plain(_ text: String) -> String {
        guard let greeting else { return WakeWords.strip(text) }
        if let rest = WakeWords.after(text) { return rest }
        // The phrase was rewritten ("hey women open eBay"): drop as many words.
        let words = text.split(separator: " ")
        if let a = greeting.first, let b = words.first, a.lowercased() == b.lowercased() { return words.dropFirst(greeting.count).joined(separator: " ") }
        return WakeWords.strip(text)
    }
}

/// Decides when you have finished a command: a short quiet moment after your voice, longer when the
/// words so far clearly go on. The quiet level follows the room.
struct Endpointer {
    /// After these the sentence is not over: a small word, a sound of thinking, or a verb still waiting for its object.
    static let joining: Set<String> = ["and", "or", "but", "to", "the", "a", "an", "of", "in", "on", "at", "for", "with", "my", "your",
                                       "from", "that", "then", "so", "because", "if", "is", "by", "about", "into", "um", "uh",
                                       "like", "no", "not", "wait", "actually", "okay", "ok", "well", "his", "her", "their", "our", "this", "these",
                                       "open", "go", "show", "find", "search", "text", "send", "call", "tell", "play", "put", "turn", "set", "add",
                                       "take", "get", "make", "check", "ask", "reply", "message", "email", "look", "read", "me", "him", "them", "saying", "says",
                                       "what", "where", "who", "when", "how", "which", "are", "was", "were", "do", "does", "can", "could", "would", "should", "i", "you", "want", "need"]
    private(set) var floor: Float = 0.02
    private var voicedAt: Date?
    private var changedAt: Date?
    private var words = ""

    mutating func begin(_ text: String = "", at now: Date = Date()) {
        words = text
        voicedAt = text.isEmpty ? nil : now
        changedAt = text.isEmpty ? nil : now
    }

    /// One slice of microphone loudness, 0...1. Heard all the time, so the room level is known before you speak.
    mutating func hear(_ loud: Float, at now: Date = Date()) {
        if loud > max(0.06, floor * 2 + 0.03) { voicedAt = now }
        floor += (loud - floor) * (loud < floor ? 0.3 : 0.005)
    }

    /// The words so far. False when nothing changed.
    mutating func heard(_ text: String, at now: Date = Date()) -> Bool {
        guard text != words else { return false }
        words = text
        changedAt = now
        return true
    }

    /// Seconds since your voice was last heard.
    var sinceVoice: TimeInterval { voicedAt.map { Date().timeIntervalSince($0) } ?? 0 }

    /// Nobody has spoken for a moment.
    func quiet(at now: Date = Date()) -> Bool { voicedAt.map { now.timeIntervalSince($0) >= 0.8 } ?? true }

    static func goesOn(_ text: String) -> Bool {
        guard let last = text.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber && $0 != "'" && $0 != "’" }).last else { return false }
        return joining.contains(String(last))
    }

    /// How long a silence ends the sentence. People stop to think for most of a second, and a cut-off command costs far
    /// more than a moment's wait. Only an answer that cannot go on ends sooner.
    static func patience(_ text: String) -> TimeInterval {
        if goesOn(text) { return 1.6 }
        let words = text.lowercased().split(separator: " ").map { $0.trimmingCharacters(in: .punctuationCharacters) }
        if words.count <= 2, let first = words.first, ["yes", "yeah", "yep", "stop", "cancel", "back", "nope"].contains(first) { return 0.5 }
        return 0.85
    }

    static func keepListening(_ text: String, extraPause: TimeInterval) -> Bool {
        patience(text) > 0.5 && (goesOn(text) || extraPause > 0)
    }

    func finished(at now: Date = Date(), extraPause: TimeInterval = 0) -> Bool {
        guard !words.isEmpty, let voicedAt, let changedAt else { return false }
        // The recogniser runs a little behind your voice, so its words must have settled too.
        let base = Endpointer.patience(words)
        let wait = base + (base <= 0.5 ? 0 : extraPause)
        return now.timeIntervalSince(voicedAt) >= wait && now.timeIntervalSince(changedAt) >= 0.3
    }
}

/// Words that cut in while Wingman talks over the speaker. It hears its own voice there, so only a few words count, and only
/// when it is not saying anything that sounds like them.
enum Interruption: Equatable {
    case none, hush, wake

    static func heard(_ text: String, over mine: String) -> Interruption {
        let said = words(mine)
        if WakeWords.after(text) != nil, !said.contains(where: { near($0, "wingman") }) { return .wake }
        let last = words(text).suffix(3)
        for w in ["stop", "quiet", "enough"] where last.contains(w) && !said.contains(where: { near($0, w) }) { return .hush }
        return .none
    }
    private static func words(_ s: String) -> [String] { s.lowercased().split { !$0.isLetter && $0 != "'" && $0 != "’" }.map(String.init) }
    /// The same word but for one letter, or a longer form of it: "shop" and "stopped" could both be heard as "stop".
    static func near(_ a: String, _ b: String) -> Bool {
        if a.hasPrefix(b) { return true }
        let x = Array(a), y = Array(b)
        guard abs(x.count - y.count) <= 1 else { return false }
        var row = Array(0...y.count)
        for i in x.indices {
            var next = [i + 1]
            for j in y.indices { next.append(min(row[j + 1] + 1, next[j] + 1, row[j] + (x[i] == y[j] ? 0 : 1))) }
            row = next
        }
        return row[y.count] <= 1
    }
}

/// What is said in a room, cut into lines while it is still being said: one for each stretch between two pauses, and in a long
/// speech one every few sentences. The recognizer still changes the last words, so those wait in the tail.
struct RoomWords {
    /// Words of the running recognition that already stand in a line.
    private var taken = 0
    /// The last stretch that ended: where it began, and its words. What comes next may stand in its place.
    private var before = 0, last: [Substring] = []
    private(set) var tail = ""
    private static let long = 45, open = 8

    /// `text` is everything this recognition has heard so far, `closed` that a stretch of speech ended. Gives the lines that are done.
    mutating func hear(_ text: String, closed: Bool) -> [String] {
        let all = text.split(whereSeparator: \.isWhitespace)
        if all.count < before { taken = 0; before = 0; last = [] } // a new start
        else if !last.isEmpty {
            // The same words once more, or one of them changed: they stand in their line already. Other words are a new stretch.
            let there = all.dropFirst(before).prefix(last.count), same = zip(there, last).filter { NameFixer.key(String($0)) == NameFixer.key(String($1)) }.count
            if same * 10 < last.count * 7 { taken = before; last = [] } else { taken = min(taken, all.count) }
        } else { taken = min(taken, all.count) }
        let rest = Array(all.dropFirst(taken))
        if closed {
            if !rest.isEmpty { before = taken; last = rest }
            taken = all.count; tail = ""
            return rest.isEmpty ? [] : [rest.joined(separator: " ")]
        }
        guard rest.count > Self.long, let cut = Self.cut(rest) else { tail = rest.joined(separator: " "); return [] }
        taken += cut; before = taken; last = []
        tail = rest.dropFirst(cut).joined(separator: " ")
        return [rest.prefix(cut).joined(separator: " ")]
    }
    /// After the last whole sentence. Without one, only when it gets very long.
    private static func cut(_ words: [Substring]) -> Int? {
        let sure = words.dropLast(open)
        if let end = sure.lastIndex(where: { w in w.last.map { ".!?".contains($0) } ?? false }), end >= 6 { return end + 1 }
        return words.count > long * 2 ? sure.count : nil
    }
    /// The recognition is replaced by a new one: what was heard last counts as it stands.
    mutating func roll() -> String? {
        defer { taken = 0; tail = ""; before = 0; last = [] }
        return tail.isEmpty ? nil : tail
    }
}

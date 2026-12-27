// Fixing a misheard name, on this iPad. A word is changed only where a name belongs ("texts with math"),
// only when it sounds like exactly one name you know, and never in an ordinary sentence. No audio, no network.
import Foundation

/// Rough sounds of an English word. One character per sound; vowels are kept but count for less.
enum Sounds {
    private static let special: [String: String] = [
        "sean": "San", "shawn": "San", "shaun": "San", "shaughn": "San", "siobhan": "SivAn", "shavon": "SivAn", "chivon": "SivAn", "geoff": "jef", "jeff": "jef",
        "john": "jan", "jon": "jan", "stephen": "stivn", "steven": "stivn", "stephan": "stefan", "thomas": "tamas", "michael": "mIkl", "mikael": "mIkl",
        "joaquin": "wakin", "jose": "hozA", "juan": "wan", "jorge": "horhA", "jesus": "hAsus", "javier": "havEA", "xavier": "zAvEr", "guillermo": "gEermo",
        "niamh": "nEv", "aoife": "Efa", "saoirse": "sErSa", "hugh": "hu", "phoebe": "fEbE", "zoe": "zOE", "zoey": "zOE", "chloe": "klOE", "sara": "sera", "sarah": "sera",
        "leigh": "lE", "lee": "lE", "isaac": "Izik", "graham": "gram", "craig": "kreg", "greg": "greg", "caitlin": "kAtlin", "kaitlyn": "kAtlin", "katelyn": "kAtlin", "kaitlin": "kAtlin", "catelyn": "kAtlin",
        "zach": "zak", "zack": "zak", "zac": "zak", "kris": "kris", "chris": "kris", "christopher": "kristafer", "christina": "kristEna", "nicholas": "nikalas", "anthony": "anTanE",
        "one": "wan", "two": "tu", "who": "hu", "know": "nO", "knew": "nu", "new": "nu", "write": "rIt", "right": "rIt", "eight": "At", "ate": "At",
    ]
    private static let long: [Character: String] = ["a": "A", "e": "E", "i": "I", "o": "O", "u": "u", "y": "I"]
    private static let pairs: [(String, String)] = [
        ("tch", "C"), ("sch", "sk"), ("igh", "I"), ("augh", "af"), ("ph", "f"), ("sh", "S"), ("ch", "C"), ("th", "T"), ("ck", "k"), ("wh", "w"), ("qu", "kw"), ("gh", ""), ("ng", "n"), ("dg", "j"),
        ("ce", "sE"), ("ci", "sI"), ("cy", "sI"), ("ge", "je"), ("ai", "A"), ("ay", "A"), ("ei", "A"), ("ey", "E"), ("ee", "E"), ("ea", "E"), ("ie", "E"), ("oa", "O"), ("ow", "O"), ("oo", "u"), ("ou", "u"), ("au", "a"), ("aw", "a"), ("oy", "OE"), ("oi", "OE"),
    ]

    static func plain(_ word: String) -> String {
        word.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US")).lowercased().filter { $0 >= "a" && $0 <= "z" }
    }

    static func of(_ raw: String) -> [Character] {
        var w = plain(raw)
        if let s = special[w] { return Array(s) }
        for (from, to) in [("kn", "n"), ("wr", "r"), ("ps", "s"), ("gn", "n"), ("x", "z")] where w.hasPrefix(from) { w = to + w.dropFirst(from.count) }
        let c = Array(w)
        var out: [Character] = [], i = 0
        // A silent e makes the vowel before it long: "mate" is not "mat".
        let silentE = c.count > 3 && c.last == "e" && !"aeiouy".contains(c[c.count - 2]) && "aeiou".contains(c[c.count - 3])
        while i < c.count {
            if silentE, i == c.count - 1 { break }
            if silentE, i == c.count - 3 { out += Array(long[c[i]] ?? ""); i += 1; continue }
            if i == c.count - 1, c.count > 2, c[i] == "e", !"aeiou".contains(c[i - 1]) { break }
            if i > 0, c[i] == "y", i == c.count - 1 { out.append("E"); i += 1; continue }
            let rest = String(c[i...])
            if let hit = pairs.first(where: { rest.hasPrefix($0.0) }) {
                let vowelNext = hit.0.count == 2 && "cg".contains(hit.0.first!) && "eiy".contains(hit.0.last!)
                if vowelNext { out.append(hit.0.first == "c" ? "s" : "j"); i += 1; continue }
                out += Array(hit.1); i += hit.0.count; continue
            }
            let ch = c[i]
            switch ch {
            case "c", "q": out.append("k")
            case "x": out += ["k", "s"]
            case "y": out.append(i == 0 ? "y" : "i")
            case "h": if i == 0 { out.append("h") }
            default: out.append(ch)
            }
            i += 1
        }
        // Doubled letters are one sound.
        return out.reduce(into: []) { if $0.last != $1 { $0.append($1) } }
    }

    private static let vowels = Set("aeiouAEIO")
    private static let near: [String: Double] = {
        var m: [String: Double] = [:]
        for (a, cost) in [("tT", 0.3), ("dT", 0.4), ("fT", 0.35), ("sT", 0.4), ("pb", 0.3), ("td", 0.3), ("kg", 0.3), ("fv", 0.3), ("sz", 0.2), ("sS", 0.4), ("Cj", 0.3), ("CS", 0.4),
                          ("mn", 0.4), ("lr", 0.6), ("pt", 0.5), ("kt", 0.5), ("pk", 0.5), ("vb", 0.5), ("wv", 0.5)] {
            let p = Array(a); m[String([p[0], p[1]])] = cost; m[String([p[1], p[0]])] = cost
        }
        return m
    }()
    private static func swap(_ a: Character, _ b: Character) -> Double {
        if a == b { return 0 }
        if vowels.contains(a), vowels.contains(b) { return a.lowercased() == b.lowercased() ? 0.3 : 0.4 }
        return near[String([a, b])] ?? 1
    }
    private static func drop(_ a: Character) -> Double { vowels.contains(a) ? 0.5 : a == "h" ? 0.4 : a == "r" ? 0.6 : 0.9 }

    /// 0 when two words sound the same, 1 when they have nothing in common.
    static func distance(_ a: [Character], _ b: [Character]) -> Double {
        guard !a.isEmpty, !b.isEmpty else { return 1 }
        guard swap(a[0], b[0]) <= 0.3 else { return 1 } // the start of a name is rarely misheard
        var row = [0.0]
        for y in b { row.append(row.last! + drop(y)) }
        for x in a {
            var next = [row[0] + drop(x)]
            for (j, y) in b.enumerated() { next.append(min(row[j] + swap(x, y), row[j + 1] + drop(x), next[j] + drop(y))) }
            row = next
        }
        return min(1, row.last! / Double(max(a.count, b.count)))
    }
}

struct NameFix: Equatable { let heard: String; let used: String }

struct NameFixer {
    struct Name { let written: String; let sounds: [[Character]] }
    private var people: [Name] = [], apps: [Name] = []
    private var known: Set<String> = [], knownApps: Set<String> = []
    /// What you corrected: heard (lower case) to meant. Used where a name belongs.
    var learned: [String: String] = [:]
    /// Words you corrected more than once that are not English words. Used anywhere.
    var everywhere: [String: String] = [:]
    /// Changes you undid. Never made again.
    var refused: Set<String> = []
    static let limit = 0.2, margin = 0.08

    /// `says` is how a name sounds when the spelling does not show it (the contact's phonetic field).
    init(people: [(name: String, says: String?)] = [], apps: [String] = []) {
        var seen = Set<String>()
        for p in people {
            let first = p.name.split(separator: " ").first.map(String.init) ?? ""
            // A contact called Matthew is usually called Matt out loud.
            for n in [first, p.name] + (NameFixer.short[first.lowercased()] ?? []) where Sounds.plain(n).count > 1 && seen.insert(n.lowercased()).inserted {
                self.people.append(Name(written: n, sounds: [NameFixer.sounds(n)] + (n == first ? [p.says].compactMap { $0 }.map(NameFixer.sounds) : [])))
                known.insert(NameFixer.key(n))
            }
        }
        for a in apps where seen.insert("app " + a.lowercased()).inserted {
            self.apps.append(Name(written: a, sounds: [NameFixer.sounds(a)]))
            knownApps.insert(NameFixer.key(a))
        }
    }

    private static func sounds(_ s: String) -> [Character] { s.split(separator: " ").flatMap { Sounds.of(String($0)) } }
    static func key(_ s: String) -> String { s.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber }).joined(separator: " ") }

    private static let short: [String: [String]] = [
        "matthew": ["Matt"], "michael": ["Mike"], "christopher": ["Chris"], "daniel": ["Dan", "Danny"], "david": ["Dave"], "joseph": ["Joe"], "joshua": ["Josh"], "nicholas": ["Nick"],
        "anthony": ["Tony"], "benjamin": ["Ben"], "samuel": ["Sam"], "samantha": ["Sam"], "thomas": ["Tom"], "william": ["Will", "Bill"], "robert": ["Rob", "Bob"], "richard": ["Rich", "Rick"],
        "james": ["Jim"], "jonathan": ["Jon"], "zachary": ["Zach"], "alexander": ["Alex"], "alexandra": ["Alex"], "andrew": ["Drew"], "steven": ["Steve"], "stephen": ["Steve"], "timothy": ["Tim"],
        "gregory": ["Greg"], "jeffrey": ["Jeff"], "kenneth": ["Ken"], "ronald": ["Ron"], "edward": ["Ed"], "peter": ["Pete"], "philip": ["Phil"], "phillip": ["Phil"], "patrick": ["Pat"],
        "katherine": ["Kate", "Katie"], "catherine": ["Cathy"], "kathryn": ["Kate"], "jennifer": ["Jen", "Jenny"], "jessica": ["Jess"], "elizabeth": ["Liz", "Beth"], "rebecca": ["Becca", "Becky"],
        "nathaniel": ["Nate"], "nathan": ["Nate"], "maxwell": ["Max"], "lucas": ["Luke"], "jacob": ["Jake"], "susan": ["Sue"], "deborah": ["Deb"], "victoria": ["Vicky"], "margaret": ["Meg"],
    ]
    // Never a misheard name, whatever is in your contacts.
    private static let never: Set<String> = Set("""
        mate buddy bro dude man me him her them us you it this that these those my your his their our the a an some any every all everyone everybody someone somebody anyone nobody
        mom mum dad mommy daddy grandma grandpa back again off out up down in on to from and or but not now later today tonight tomorrow support work home
        school boss wife husband brother sister friend friends family team group people customer service number message messages text texts email one two three
        what when where who whom whose why how which whether with at for if as about is are was more less mine read trash board color four five six seven eight nine ten
        siri alexa google monday tuesday wednesday thursday friday saturday sunday
        """.split(whereSeparator: \.isWhitespace).map(String.init))
    // Common first names. Heard right far more often than not, so only a different spelling of the same sound is changed.
    private static let common: Set<String> = Set("""
        aaron adam alan alex amy andrew anna anthony ashley ben beth bill bob brad brian carl charlie chris dan daniel dave david don ed emily emma eric ethan evan frank gary george grace greg
        hannah harry henry jack jake james jane jason jeff jen jenny jeremy jerry jess jessica jim joe john jon josh julia justin karen kate katie keith kelly ken kevin kim kyle larry laura lauren leo
        liam linda lisa logan lucas lucy luke lynn mark mary matt max megan meg mia michael mike nancy nate nick noah nora oliver olivia pam pat paul pete peter phil rachel ray rob robert ron ross ryan
        sam sara sarah scott sean shane sophie steve steven sue susan ted tim tina todd tom tony tyler victor will zach zack
        """.split(whereSeparator: \.isWhitespace).map(String.init))
    // A name is followed by the end, a mark or one of these. "chat with math tutor" is not a chat with Matt.
    private static let after: Set<String> = Set("""
        and or that about to on in at for saying say says if when where because please then now today tonight tomorrow again back i i'm i’m i'll i’ll im we we're he she they is from with a an the my this
        """.split(whereSeparator: \.isWhitespace).map(String.init))
    // What comes right before a name.
    private static let cues: [Regex<Substring>] = [
        /(?:^|.*\s)(?:texts?|messages?|chats?|convo|conversations?|threads?|dms?|calls?|facetimes?|emails?) (?:with|to)/,
        /(?:^|.*\s)(?:reply|respond|write|text back|get back) to/,
        /(?:^|.*\s)(?:texts?|messages?|emails?|calls?|dms?) from/,
        /(?:^|.*(?:please|can you|could you|then|and|to|wingman|just|okay|ok)\s)(?:text|call|message|facetime|dm|email|imessage|whatsapp|ring|phone|tell|ask|remind)/,
        /(?:^|.*\s)send (?:it|this|that|a text|a message|an email|a dm|a photo|money) to/,
    ]
    private static let openers: [Regex<Substring>] = [/(?:^|.*(?:please|can you|could you|then|and|wingman)\s)(?:open|launch|open up|switch to|go to)/]
    // "send Jeff the address", "tell Matt I'm late": the word after has to fit as well.
    private static let sendTo = /(?:^|.*(?:please|can you|could you|then|and|wingman)\s)send/
    private static let sendAfter: Set<String> = ["the", "a", "an", "my", "this", "that", "it"]

    // The word every cue ends with. Looked at first, so a long dictation stays quick.
    private static let last: Set<String> = ["with", "to", "from", "text", "call", "message", "facetime", "dm", "email", "imessage", "whatsapp", "ring", "phone", "tell", "ask", "remind", "send", "open", "launch", "up"]

    private struct Word { let range: Range<String.Index>; let text: String; let endsHere: Bool }

    private static func words(_ s: String) -> [Word] {
        var out: [Word] = [], i = s.startIndex
        while i < s.endIndex {
            guard s[i].isLetter || s[i].isNumber else { i = s.index(after: i); continue }
            var j = i
            while j < s.endIndex, s[j].isLetter || s[j].isNumber || ((s[j] == "'" || s[j] == "’") && s.index(after: j) < s.endIndex && s[s.index(after: j)].isLetter) { j = s.index(after: j) }
            out.append(Word(range: i..<j, text: String(s[i..<j]), endsHere: j < s.endIndex && ".,!?;:\n".contains(s[j])))
            i = j
        }
        return out
    }

    /// `others` are the recognizer's other guesses. One that is a name you know, in the same place, settles it.
    /// `people` are the names that were used, right or fixed.
    func fix(_ text: String, others: [String] = []) -> (text: String, fixes: [NameFix], people: [String]) {
        var s = text, fixes: [NameFix] = [], named: [String] = [], from = 0
        if !everywhere.isEmpty {
            for word in NameFixer.words(s).reversed() {
                guard let mine = everywhere[NameFixer.key(word.text)], !refused.contains(NameFixer.key(word.text)) else { continue }
                s.replaceSubrange(word.range, with: mine)
                if word.text != mine { fixes.append(NameFix(heard: word.text, used: mine)) }
            }
        }
        while true {
            let w = NameFixer.words(s)
            guard let at = (from..<max(from, w.count)).first(where: { slot(w, $0) != nil }), let kind = slot(w, at) else { return (s, fixes, named) }
            from = at + 1
            guard let hit = best(w, at, kind, others) else { continue }
            if kind == .person { named.append(hit.name.replacing(/['’]s$/, with: "")) }
            let range = w[at].range.lowerBound..<w[at + hit.count - 1].range.upperBound
            let heard = String(s[range])
            guard heard != hit.name else { continue }
            s.replaceSubrange(range, with: hit.name)
            if NameFixer.key(heard) != NameFixer.key(hit.name) { fixes.append(NameFix(heard: heard, used: hit.name)) }
        }
    }

    private enum Kind { case person, app }
    private func slot(_ w: [Word], _ i: Int) -> Kind? {
        guard i > 0, !w[i - 1].endsHere || i == 1, NameFixer.last.contains(w[i - 1].text.lowercased()) else { return nil }
        let before = w[max(0, i - 6)..<i].map { $0.text.lowercased() }.joined(separator: " ")
        if NameFixer.cues.contains(where: { before.wholeMatch(of: $0) != nil }) { return .person }
        if before.wholeMatch(of: NameFixer.sendTo) != nil, i + 1 < w.count, NameFixer.sendAfter.contains(w[i + 1].text.lowercased()) { return .person }
        return NameFixer.openers.contains { before.wholeMatch(of: $0) != nil } ? .app : nil
    }

    private func best(_ w: [Word], _ i: Int, _ kind: Kind, _ others: [String]) -> (name: String, count: Int)? {
        let names = kind == .person ? people : apps, exact = kind == .person ? known : knownApps
        var found: [(name: String, count: Int, d: Double)] = []
        // The longest name you know first, so "matt rivera" is one name.
        for n in [3, 2] where i + n <= w.count {
            let k = NameFixer.key(w[i..<(i + n)].map(\.text).joined(separator: " "))
            if exact.contains(k), let same = names.first(where: { NameFixer.key($0.written) == k }) { return (same.written, n) }
        }
        for n in 1...3 where i + n <= w.count {
            if n > 1, w[i + n - 2].endsHere { break }
            let last = w[i + n - 1]
            var tail = "", span = w[i..<(i + n)].map(\.text)
            if let mark = span[n - 1].lastIndex(where: { $0 == "'" || $0 == "’" }), span[n - 1][mark...].dropFirst().lowercased() == "s" {
                tail = String(span[n - 1][mark...]); span[n - 1] = String(span[n - 1][..<mark])
            }
            let heard = span.joined(separator: " "), k = NameFixer.key(heard)
            if exact.contains(k) { // already a name you know: only its capitals
                let same = names.first { NameFixer.key($0.written) == k }
                return same.map { ($0.written + tail, n) }
            }
            let ends = i + n == w.count || last.endsHere || !tail.isEmpty || (kind == .person && NameFixer.after.contains(w[i + n].text.lowercased()))
            guard ends, !refused.contains(k) else { continue }
            if kind == .person, span.contains(where: { NameFixer.never.contains($0.lowercased()) }) { continue }
            if let mine = learned[k] { return (mine + tail, n) }
            let sound = NameFixer.sounds(heard)
            guard sound.count > 1 else { continue }
            let other = Set(others.compactMap { line -> String? in
                let o = NameFixer.words(line)
                return i < o.count && o.count == w.count ? NameFixer.key(o[i].text) : nil
            })
            for name in names {
                var d = name.sounds.map { Sounds.distance(sound, $0) }.min() ?? 1
                if n == 1, NameFixer.common.contains(k), d > 0.001 { continue }
                if d <= 0.35, other.contains(NameFixer.key(name.written)) { d = min(d, 0.05) }
                if d <= (kind == .app ? 0.15 : NameFixer.limit) { found.append((name.written + tail, n, d)) }
            }
        }
        // Two different names equally close: leave what was heard.
        found.sort { ($0.d, -$0.count) < ($1.d, -$1.count) }
        guard let top = found.first else { return nil }
        if let second = found.dropFirst().first(where: { $0.name != top.name && $0.count == top.count && !$0.name.hasPrefix(top.name + " ") }), second.d - top.d < NameFixer.margin { return nil }
        return (top.name, top.count)
    }

    /// The one thing you changed when you edited what was heard, if it was a misheard word and not a new request.
    static func lesson(heard: String, edited: String) -> (heard: String, meant: String)? {
        let a = words(heard), b = words(edited)
        var p = 0
        while p < min(a.count, b.count), a[p].text.lowercased() == b[p].text.lowercased() { p += 1 }
        var q = 0
        while q < min(a.count, b.count) - p, a[a.count - 1 - q].text.lowercased() == b[b.count - 1 - q].text.lowercased() { q += 1 }
        let old = a[p..<(a.count - q)].map(\.text), new = b[p..<(b.count - q)].map(\.text)
        guard (1...3).contains(old.count), (1...3).contains(new.count), a.count > old.count else { return nil }
        let from = old.joined(separator: " "), to = new.joined(separator: " ")
        guard !never.contains(from.lowercased()), !never.contains(to.lowercased()), Sounds.distance(sounds(from), sounds(to)) <= 0.45 else { return nil }
        return (key(from), to)
    }
}

/// The names to tell the recognizer about before you speak. Apple takes at most 100, of one or two words.
enum Hints {
    static func withTeam(_ names: [String], vocabulary: [String]) -> [String] {
        var seen = Set<String>()
        let team = names.prefix(18).filter { $0.count <= 40 && !$0.contains(where: { $0.isNewline }) }
        let words = ["Hey Wingman", "Wingman", "Winglet", "Winglet Quick", "ChatGPT", "Qwen", "GitHub"] + Array(team) + vocabulary
        return Array(words.filter { !$0.isEmpty && seen.insert($0.lowercased()).inserted }.prefix(100))
    }

    static func list(learned: [String], used: [String], own: [String], people: [String], apps: [String]) -> [String] {
        var out: [String] = [], seen = Set<String>()
        func add(_ words: [String], upTo limit: Int) {
            for w in words where out.count < limit && (1...2).contains(w.split(separator: " ").count) && w.count < 40 && seen.insert(w.lowercased()).inserted { out.append(w) }
        }
        add(["Hey Wingman", "Wingman"] + learned + used + own + people, upTo: 80)
        add(apps, upTo: 100)
        add(people, upTo: 100)
        return out
    }
}

/// "Hey Wingman" in every way it gets written down.
enum WakeWords {
    private static let start = /^[\s,.!?]*(?:(?:hey|hay|hi|he|ok|okay|yo)[\s,.!]+)?wing[\s-]?(?:man|men|mans|mann|mam|mate)\b[\s,.!?:]*/.ignoresCase()
    private static let inside = /\b(?:hey|hay|hi|ok|okay)[\s,.!]+wing[\s-]?(?:man|men|mans|mann|mam|mate)\b[\s,.!?:]*/.ignoresCase()
    /// What was asked, without the greeting. Empty when it was only the greeting.
    static func strip(_ s: String) -> String { String(s.trimmingPrefix(start)).trimmingCharacters(in: .whitespacesAndNewlines) }
    /// What follows the wake phrase, or nil when it was not said. A second one is part of what you asked.
    static func after(_ s: String) -> String? {
        guard let m = s.firstMatch(of: inside) else { return nil }
        return strip(String(s[m.range.upperBound...]))
    }
}

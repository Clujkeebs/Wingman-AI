// The names and words you use, so "Matt" is not written down as "math". Contacts are read on this device and
// never sent or logged: only the finished sentence leaves it. Without them everything still works, and it
// still learns from what you correct.
import Foundation
import UIKit
import Combine
import Contacts

@MainActor
final class Vocabulary: ObservableObject {
    static let shared = Vocabulary()

    struct Lesson: Codable, Identifiable, Equatable {
        let heard: String
        var meant: String
        var count = 1
        var id: String { heard }
    }
    private struct Memory: Codable {
        var lessons: [Lesson] = []
        var refused: Set<String> = []
        /// People you named lately, newest first.
        var used: [String] = []
    }
    /// What it learned from your corrections, newest first.
    @Published private(set) var lessons: [Lesson] = []

    nonisolated static let apps = """
        eBay, YouTube, Messages, Mail, Safari, Notes, Settings, Photos, Discord, Spotify, Instagram, WhatsApp, Telegram, Slack, Gmail, Chrome, Maps, Calendar, Amazon, Netflix,
        Reminders, Music, FaceTime, Files, Camera, Clock, Calculator, Weather, Podcasts, Books, Freeform, Shortcuts, TestFlight, App Store, Facebook, Messenger, TikTok, Snapchat, Reddit, Twitter, LinkedIn,
        Pinterest, Twitch, Signal, Zoom, Notion, Figma, Canva, GitHub, ChatGPT, Claude, Google Maps, Google Drive, Google Docs, Outlook, Dropbox, PayPal, Venmo, Uber, DoorDash, Etsy, Hulu, Disney Plus, SideStore,
        Box, Word, Excel, Wallet, Home, News, Stocks, Contacts, Find My, Chess
        """.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var memory = Memory()
    private var people: [String] = []
    /// The words you added for dictation.
    private var own: [String] = []
    private var fixer = NameFixer(apps: Vocabulary.apps)
    private var phrases: [String]?
    private var last: (text: String, others: [String], result: (text: String, changed: Bool))?
    private var saving: Task<Void, Never>?
    private var rereading: Task<Void, Never>?
    private static let file = URL.applicationSupportDirectory.appendingPathComponent("words.json")

    init() {
        guard !Fixture.on else { return }
        if let data = try? Data(contentsOf: Vocabulary.file), let saved = try? JSONDecoder().decode(Memory.self, from: data) { memory = saved }
        apply()
        NotificationCenter.default.addObserver(forName: .CNContactStoreDidChange, object: nil, queue: nil) { [weak self] _ in
            Task { @MainActor in self?.contactsChanged() }
        }
    }

    // MARK: Using it

    /// Puts right a name that was misheard, only where a name belongs.
    func fix(_ text: String, others: [String]) -> (text: String, changed: Bool) {
        if let last, last.text == text, last.others == others { return last.result }
        let r = fixer.fix(text, others: others)
        let result = (text: r.text, changed: !r.fixes.isEmpty)
        last = (text, others, result)
        if !r.people.isEmpty, memory.used.first != r.people.last {
            memory.used = Array((r.people.reversed() + memory.used.filter { !r.people.contains($0) }).prefix(30))
            phrases = nil
            save()
        }
        return result
    }

    /// What the recognizer should expect to hear.
    func hints() -> [String] {
        if let phrases { return phrases }
        let list = Hints.list(learned: memory.lessons.map(\.meant), used: memory.used, own: own, people: people, apps: Array(Vocabulary.apps.prefix(20)))
        phrases = list
        return list
    }

    // MARK: Learning

    /// You changed what was heard and asked again. `heard` is what the recognizer wrote.
    func learn(heard: String, edited: String) {
        // You typed the very word it changes into a name, so that change was wrong.
        let wrong = Set(fixer.fix(edited).fixes.map { NameFixer.key($0.heard) })
        if !wrong.isEmpty {
            memory.refused.formUnion(wrong)
            memory.lessons.removeAll { wrong.contains($0.heard) }
        } else if let l = NameFixer.lesson(heard: heard, edited: edited) {
            let count = memory.lessons.first { $0.heard == l.heard && $0.meant == l.meant }?.count ?? 0
            memory.refused.remove(l.heard)
            memory.lessons.removeAll { $0.heard == l.heard }
            memory.lessons.insert(Lesson(heard: l.heard, meant: l.meant, count: count + 1), at: 0)
            memory.lessons = Array(memory.lessons.prefix(200))
        } else { return }
        apply()
        save()
    }

    func forgetAll() {
        memory = Memory()
        apply()
        save()
    }

    func forget(_ lesson: Lesson) {
        memory.lessons.removeAll { $0.id == lesson.id }
        apply()
        save()
    }

    /// Hands what was learned to the fixer.
    private func apply() {
        fixer.learned = Dictionary(memory.lessons.map { ($0.heard, $0.meant) }, uniquingKeysWith: { a, _ in a })
        fixer.refused = memory.refused
        fixer.everywhere = Dictionary(memory.lessons.filter { $0.count > 1 && Vocabulary.isNoWord($0.heard) }.map { ($0.heard, $0.meant) }, uniquingKeysWith: { a, _ in a })
        lessons = memory.lessons
        phrases = nil
        last = nil
    }

    /// "otani" is not an English word, so it is safe to change in any sentence. "math" is one.
    private static func isNoWord(_ s: String) -> Bool {
        guard !s.contains(" ") else { return false }
        return UITextChecker().rangeOfMisspelledWord(in: s, range: NSRange(location: 0, length: s.utf16.count), startingAt: 0, wrap: false, language: "en_US").location != NSNotFound
    }

    private func save() {
        guard !Fixture.on else { return }
        saving?.cancel()
        saving = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(1)) } catch { return }
            guard let self, let data = try? JSONEncoder().encode(self.memory) else { return }
            try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
            try? data.write(to: Vocabulary.file, options: .atomic)
        }
    }

    // MARK: Where names come from

    /// iOS has not asked you about contacts yet. Never before the first page is behind you.
    var unasked: Bool { !Fixture.on && SharedConfig.begun && CNContactStore.authorizationStatus(for: .contacts) == .notDetermined }

    /// iOS shows its question once, ever.
    func askForContacts() async {
        guard unasked else { return }
        _ = try? await CNContactStore().requestAccess(for: .contacts)
        await readContacts()
    }

    /// Reads your contacts, if you allowed that, and the words you added for dictation. Never asks.
    func refresh() async {
        guard !Fixture.on else { return }
        if people.isEmpty { await readContacts() } // after that iOS says when they change
        // Listening must not wait for the server.
        Task { await readOwnWords() }
    }

    private func readOwnWords() async {
        guard SharedConfig.configured, let settings = try? await SharedConfig.get("/v1/flow/settings") as? [String: Any],
              let words = settings["dictionary"] as? [String: String] else { return }
        own = words.values.sorted()
        phrases = nil
    }

    /// iOS often says this several times in a row.
    private func contactsChanged() {
        rereading?.cancel()
        rereading = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(2)) } catch { return }
            await self?.readContacts()
        }
    }

    private func readContacts() async {
        let status = CNContactStore.authorizationStatus(for: .contacts)
        guard status == .authorized || status == .limited else { return }
        let read = await Task.detached(priority: .userInitiated) { () -> (firsts: [String], fixer: NameFixer) in
            let names = Vocabulary.names()
            return (names.compactMap { $0.name.split(separator: " ").first.map(String.init) }, NameFixer(people: names, apps: Vocabulary.apps))
        }.value
        people = read.firsts
        fixer = read.fixer
        apply()
    }

    /// Names only. Numbers, addresses and notes are never read.
    nonisolated private static func names() -> [(name: String, says: String?)] {
        let keys = [CNContactGivenNameKey, CNContactFamilyNameKey, CNContactNicknameKey, CNContactPhoneticGivenNameKey] as [CNKeyDescriptor]
        var out: [(name: String, says: String?)] = []
        try? CNContactStore().enumerateContacts(with: CNContactFetchRequest(keysToFetch: keys)) { c, _ in
            if !c.nickname.isEmpty { out.append((c.nickname, nil)) }
            guard !c.givenName.isEmpty else { return }
            out.append(((c.givenName + " " + c.familyName).trimmingCharacters(in: .whitespaces), c.phoneticGivenName.isEmpty ? nil : c.phoneticGivenName))
        }
        return out
    }
}

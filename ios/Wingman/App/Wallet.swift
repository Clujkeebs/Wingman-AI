// Your cards. They stay in this device's own Keychain and need you in front of it: iOS gives one out only after your face, your finger or
// your passcode. A card goes to your server for the one payment you just said yes to, and never otherwise. The security code is not kept
// anywhere: you type it each time. Nothing here writes to a log, to the clipboard or to a file.
import Foundation
import LocalAuthentication
import Security
import UIKit

/// Whether what you typed can be a card at all, before anything is kept.
enum CardCheck {
    static func digits(_ s: String) -> String { String(s.filter { $0.isASCII && $0.isNumber }) }
    /// The last digit of a card is a sum of the others, so one wrong digit shows.
    static func luhn(_ number: String) -> Bool {
        let n = digits(number).compactMap(\.wholeNumberValue)
        guard (12...19).contains(n.count), Set(n).count > 1 else { return false }
        let sum = n.reversed().enumerated().reduce(0) { sum, d in
            let twice = d.offset % 2 == 1 ? d.element * 2 : d.element
            return sum + (twice > 9 ? twice - 9 : twice)
        }
        return sum % 10 == 0
    }
    static func brand(_ number: String) -> String {
        let n = digits(number)
        func first(_ k: Int) -> Int { Int(n.prefix(k)) ?? 0 }
        if n.hasPrefix("4") { return "Visa" }
        if (51...55).contains(first(2)) || (2221...2720).contains(first(4)) { return "Mastercard" }
        if [34, 37].contains(first(2)) { return "American Express" }
        if first(4) == 6011 || (644...649).contains(first(3)) || first(2) == 65 { return "Discover" }
        if (3528...3589).contains(first(4)) { return "JCB" }
        if [36, 38, 39].contains(first(2)) || (300...305).contains(first(3)) { return "Diners Club" }
        if first(2) == 62 { return "UnionPay" }
        return "Card"
    }
    /// "4242 4242 4242 4242", as it stands on the card.
    static func spaced(_ number: String) -> String {
        let n = String(digits(number).prefix(19)), amex = brand(n) == "American Express"
        return n.enumerated().reduce(into: "") { out, d in
            if amex ? [4, 10].contains(d.offset) : d.offset > 0 && d.offset % 4 == 0 { out.append(" ") }
            out.append(d.element)
        }
    }
    enum Expiry: Equatable { case good(month: Int, year: Int), over, wrong }
    /// "09/28", "0928", "9/2028". A card holds until the end of its month.
    static func expiry(_ text: String, now: Date = Date(), calendar: Calendar = Calendar(identifier: .gregorian)) -> Expiry {
        let parts = text.split { !($0.isASCII && $0.isNumber) }.map(String.init)
        let month: Int?, last: String
        if parts.count == 2 { month = Int(parts[0]); last = parts[1] } else if parts.count == 1, [4, 6].contains(parts[0].count) { month = Int(parts[0].prefix(2)); last = String(parts[0].dropFirst(2)) } else { return .wrong }
        guard let month, (1...12).contains(month), [2, 4].contains(last.count), var year = Int(last) else { return .wrong }
        if year < 100 { year += 2000 }
        let today = calendar.dateComponents([.year, .month], from: now)
        guard let thisYear = today.year, let thisMonth = today.month, year <= thisYear + 25 else { return .wrong }
        return year < thisYear || year == thisYear && month < thisMonth ? .over : .good(month: month, year: year)
    }
    /// American Express prints four, the others three.
    static func code(_ text: String, brand: String) -> Bool { digits(text) == text && text.count == (brand == "American Express" ? 4 : 3) }
}

/// What may be shown of a card: enough to know which one it is.
struct KeptCard: Codable, Identifiable, Equatable, Sendable {
    let id: String, brand: String, last4: String, label: String
    var title: String { brand + " •••• " + last4 }
    var row: [String: String] { ["id": id, "brand": brand, "last4": last4, "label": label] }
}

/// The card itself. It has no words of its own, so it can't end up in a message or a log by accident.
struct CardSecret: Codable, Sendable, CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
    let number: String, month: Int, year: Int, name: String, zip: String
    var description: String { "a card" }
    var debugDescription: String { "a card" }
    var customMirror: Mirror { Mirror(self, children: []) }
}

/// One payment somebody wants from you.
struct Payment: Identifiable, Equatable {
    let id = UUID()
    let shop: String, host: String, amount: String, what: String, card: String?, until: Date
}

@MainActor
final class Wallet: ObservableObject {
    static let shared = Wallet()
    typealias Problem = DeviceTools.Problem
    @Published private(set) var cards: [KeptCard] = []
    /// What the sheet asks about right now.
    @Published private(set) var asking: Payment?
    private var answer: CheckedContinuation<[String: String], Error>?
    private var sheet: UIViewController?
    /// The Keychain could be looked into. Right after a restart it can't, and then nobody knows whether there is a card.
    private var looked = false
    static var device: String { UIDevice.current.userInterfaceIdiom == .phone ? "iPhone" : "iPad" }

    private init() {
        guard !Fixture.on, let now = Safe.list() else { return }
        cards = now; looked = true
    }
    /// What could not be read changes nothing: locked is not the same as empty.
    func load() {
        guard !Fixture.on, let now = Safe.list() else { return }
        let was = cards.isEmpty
        cards = now; looked = true
        if was != now.isEmpty { Task { await Brain.shared.hello() } } // the server asks a device that has one
    }
    /// The server may ask this device to pay: a card is kept here, and the server is yours.
    var pays: Bool { !cards.isEmpty && !HomeFeed.shared.guest }

    /// Nil when it is kept, else why not.
    func add(number: String, expiry: String, name: String, zip: String) -> String? {
        let n = CardCheck.digits(number), who = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard CardCheck.luhn(n) else { return "That card number isn’t right. Check the digits." }
        switch CardCheck.expiry(expiry) {
        case .wrong: return "Write the date as it stands on the card, like 09/28."
        case .over: return "That card has run out."
        case .good(let month, let year):
            guard !who.isEmpty else { return "Write the name as it stands on the card." }
            let brand = CardCheck.brand(n), last = String(n.suffix(4))
            let face = KeptCard(id: UUID().uuidString, brand: brand, last4: last, label: brand + " ending in " + last)
            if let why = Safe.keep(CardSecret(number: n, month: month, year: year, name: who, zip: zip.trimmingCharacters(in: .whitespacesAndNewlines)), face) { return why }
            load()
            return nil
        }
    }
    func remove(_ c: KeptCard) {
        guard !Fixture.on else { cards.removeAll { $0.id == c.id }; return }
        Safe.remove(c.id); load()
    }

    // MARK: Paying

    /// What the server asks for. `have` says which cards there are, never their numbers.
    func run(_ a: [String: Any]) async throws -> Any {
        func text(_ key: String) -> String { (a[key] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
        let guest = HomeFeed.shared.guest // somebody else's server: it hears nothing of your cards
        switch text("do") {
        case "have": load(); return guest ? [] : cards.map(\.row)
        case "pay":
            guard !guest else { throw Problem("Cards only work with a server of your own.") }
            load()
            guard looked else { throw Problem("The cards on this \(Self.device) can’t be read right now. Unlock it once and try again. Nothing was paid.") }
            guard !cards.isEmpty else { throw Problem("No card is kept on this \(Self.device).") }
            guard !text("host").isEmpty, !text("amount").isEmpty else { throw Problem("A payment needs the shop’s address and the amount.") }
            guard asking == nil else { throw Problem("Another payment is waiting for a yes on this \(Self.device).") }
            let wish = text("id")
            return try await ask(Payment(shop: String(text("shop").prefix(80)), host: String(text("host").lowercased().prefix(120)), amount: String(text("amount").prefix(40)), what: String(text("what").prefix(300)),
                                         card: cards.contains { $0.id == wish } ? wish : nil, until: Date().addingTimeInterval(300)))
        default: throw Problem("This version of Wingman can’t do that with a card.")
        }
    }
    private static let lostWords = "The connection was gone for a moment, so nothing was paid."
    private var inFront: Bool { UIApplication.shared.applicationState == .active }

    /// Puts the question in front of you and waits for your answer.
    func ask(_ p: Payment) async throws -> [String: String] {
        asking = p
        if !inFront { Notify.shared.finished("Pay \(p.amount)?", "Tap to open Wingman and say yes or no.") }
        while !inFront, Date() < p.until, asking?.id == p.id { try? await Task.sleep(for: .milliseconds(300)) }
        guard asking?.id == p.id else { throw Problem(Self.lostWords) } // it ended while nobody was looking
        guard inFront else { asking = nil; throw Problem("Nobody was there to say yes to the payment.") }
        let late = Task { [weak self] in
            try? await Task.sleep(for: .seconds(max(1, p.until.timeIntervalSinceNow)))
            if !Task.isCancelled { self?.end(p, .failure(Problem("Nobody answered, so nothing was paid."))) }
        }
        let there = Task { [weak self] in await self?.stay(p) }
        defer { late.cancel(); there.cancel() }
        return try await withCheckedThrowingContinuation { c in answer = c }
    }
    /// Keeps the question on the screen until it is answered. It comes again when a page below it was closed and took it along, and when
    /// iOS showed nothing because another page was just on its way.
    private func stay(_ p: Payment) async {
        while !Task.isCancelled, asking?.id == p.id {
            if inFront, !shown, let top = Handing.front { show(p, on: top) }
            try? await Task.sleep(for: .milliseconds(700))
        }
    }
    /// The question is on the screen, or something it opened lies over it, like the pen for signing.
    var shown: Bool {
        var page = sheet
        while let now = page {
            if now.viewIfLoaded?.window != nil { return true }
            page = now.presentedViewController
        }
        return false
    }
    /// The server that asked is out of reach. It has given up on the answer, so a yes from now on would pay nothing.
    func lost() {
        guard let p = asking else { return }
        end(p, .failure(Problem(Self.lostWords)))
        Brain.shared.notice = Self.lostWords
    }
    /// From the topmost page, so nothing else ever lies over the question.
    func show(_ p: Payment, on top: UIViewController) {
        let page = PaySheet.page(p)
        page.modalPresentationStyle = .fullScreen
        sheet = page
        top.present(page, animated: !Fixture.on)
    }
    func refuse(_ p: Payment) { end(p, .failure(Problem("You said no."))) }
    /// Your yes: iOS asks for your face, and only then is the card read. Words when it didn't work and you can try again.
    func agree(_ p: Payment, card: KeptCard, code: String) async -> String? {
        guard asking?.id == p.id else { return "This payment is no longer waiting." }
        switch await Safe.read(card.id, reason: "Pay \(p.amount) at \(p.host)") {
        case .failure(let why): return why.errorDescription
        case .success(let s):
            guard asking?.id == p.id, Date() < p.until else { return "That took too long, so nothing was paid." }
            end(p, .success(["number": s.number, "month": String(format: "%02d", s.month), "year": String(s.year), "code": code, "name": s.name, "zip": s.zip]))
            return nil
        }
    }
    private func end(_ p: Payment, _ result: Result<[String: String], Error>) {
        guard asking?.id == p.id else { return }
        asking = nil
        if let sheet { close(sheet) }
        sheet = nil
        answer?.resume(with: result); answer = nil
    }

    /// Asked of the page below, it closes this one with whatever lies over it. iOS ignores that while a page is still on its way in, so it is
    /// asked again until the page is gone: it has no other way out.
    private func close(_ page: UIViewController) {
        Task {
            for _ in 0..<15 {
                guard let below = page.presentingViewController else { return }
                if !page.isBeingPresented, !page.isBeingDismissed { below.dismiss(animated: true) }
                try? await Task.sleep(for: .milliseconds(200))
            }
        }
    }

    /// For the pictures the build takes. These are nobody's cards.
    func pretend(paying p: Payment) { asking = p; if let top = Handing.front { show(p, on: top) } }
    func pretend() { cards = [KeptCard(id: "1", brand: "Visa", last4: "4242", label: "Visa ending in 4242"), KeptCard(id: "2", brand: "Mastercard", last4: "4444", label: "Mastercard ending in 4444")] }
}

/// The Keychain. Two entries for each card: the card, which iOS opens only for you, and what may be shown of it.
private enum Safe {
    static let secret = "wingman.card", face = "wingman.card.face"
    private static func item(_ service: String, _ id: String? = nil) -> [CFString: Any] {
        var q: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrSynchronizable: false]
        if let id { q[kSecAttrAccount] = id }
        return q
    }
    /// Nil when iOS doesn't let anybody look right now.
    static func list() -> [KeptCard]? {
        var found: CFTypeRef?
        let q = item(face).merging([kSecReturnAttributes: true, kSecMatchLimit: kSecMatchLimitAll]) { $1 }
        let status = SecItemCopyMatching(q as CFDictionary, &found)
        if status == errSecItemNotFound { return [] }
        guard status == errSecSuccess, let rows = found as? [[String: Any]] else { return nil }
        return rows.compactMap { ($0[kSecAttrGeneric as String] as? Data).flatMap { try? JSONDecoder().decode(KeptCard.self, from: $0) } }.sorted { $0.title < $1.title }
    }
    /// Nil when it is kept.
    static func keep(_ card: CardSecret, _ shown: KeptCard) -> String? {
        guard LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil),
              let lock = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, .userPresence, nil) else { return "Set a passcode in the Settings app first. It is what protects your card." }
        guard let data = try? JSONEncoder().encode(card), let look = try? JSONEncoder().encode(shown) else { return "That card couldn’t be kept." }
        let kept = SecItemAdd(item(secret, shown.id).merging([kSecAttrAccessControl: lock, kSecValueData: data]) { $1 } as CFDictionary, nil)
        guard kept == errSecSuccess else { return "iOS didn’t keep that card (\(kept))." }
        // Only what may be shown of it, so that a payment can be asked about while the device lies there locked.
        let seen = SecItemAdd(item(face, shown.id).merging([kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, kSecAttrGeneric: look, kSecValueData: Data()]) { $1 } as CFDictionary, nil)
        guard seen == errSecSuccess else { remove(shown.id); return "iOS didn’t keep that card (\(seen))." }
        return nil
    }
    static func remove(_ id: String) { for service in [secret, face] { SecItemDelete(item(service, id) as CFDictionary) } }
    /// Waits for your face, away from the main thread.
    static func read(_ id: String, reason: String) async -> Result<CardSecret, DeviceTools.Problem> {
        await Task.detached(priority: .userInitiated) { () -> Result<CardSecret, DeviceTools.Problem> in
            let context = LAContext()
            context.localizedReason = reason
            var found: CFTypeRef?
            let q = item(secret, id).merging([kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne, kSecUseAuthenticationContext: context]) { $1 }
            let status = SecItemCopyMatching(q as CFDictionary, &found)
            context.invalidate()
            switch status {
            case errSecSuccess:
                guard let data = found as? Data, let card = try? JSONDecoder().decode(CardSecret.self, from: data) else { return .failure(.init("That card can’t be read any more. Remove it and add it again.")) }
                return .success(card)
            case errSecUserCanceled: return .failure(.init("Nothing was paid. Try again, or say no."))
            case errSecItemNotFound: return .failure(.init("That card is no longer on this device."))
            default: return .failure(.init("iOS didn’t open the card (\(status)). Nothing was paid."))
            }
        }.value
    }
}

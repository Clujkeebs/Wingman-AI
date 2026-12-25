// Settings, "Logins and cards", and the page that asks before a card is used. Logins lie locked on your own server, and no answer of it
// ever has a password in it. Cards are in Wallet.swift. These pages cover themselves the moment Wingman is no longer in front, so the
// picture iOS takes for its app switcher shows nothing of them.
import SwiftUI

private func words(_ v: Any?) -> String { (v as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

struct Login: Identifiable, Equatable {
    /// Always: it signs in there without asking you.
    enum Allow: String, CaseIterable, Identifiable {
        case ask, always
        var id: String { rawValue }
        var title: String { self == .ask ? "Asks each time" : "May use it by itself" }
    }
    let id: String, site: String, label: String, user: String, code: Bool, used: Date?, by: String
    var allow: Allow
    init?(_ row: [String: Any]) {
        guard let id = (row["id"] as? String) ?? (row["id"] as? Int).map(String.init), !words(row["site"]).isEmpty else { return nil }
        self.id = id; site = words(row["site"]); label = words(row["label"]); user = words(row["user"]); code = row["code"] as? Bool ?? false
        used = (row["used"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) }; by = words(row["by"])
        allow = Allow(rawValue: words(row["allow"])) ?? .ask // what this version doesn't know asks you
    }
    var title: String { label.isEmpty ? site : label }
    /// "ebay.com" out of whatever was typed or pasted.
    static func site(_ text: String) -> String {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let host = URL(string: t.contains("://") ? t : "https://" + t)?.host() ?? t
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }
}

@MainActor
final class Logins: ObservableObject {
    static let shared = Logins()
    /// Nil: this server keeps no logins.
    @Published private(set) var list: [Login]?
    @Published var problem = ""
    func take(_ rows: [[String: Any]]) { let now = rows.compactMap(Login.init); if now != list { list = now } }
    func load() async {
        guard !Fixture.on, SharedConfig.configured else { return }
        guard let r = try? await SharedConfig.get("/v1/vault") as? [String: Any], let rows = r["items"] as? [[String: Any]] else { return }
        take(rows)
    }
    /// Nil when it is kept. The password is in this one call and nowhere else.
    func add(site: String, user: String, password: String, code: String) async -> String? {
        var body = ["site": site, "user": user, "password": password]
        if !code.isEmpty { body["code"] = code }
        do { _ = try await SharedConfig.post("/v1/vault", body, timeout: 40); await load(); return nil } catch { return error.localizedDescription }
    }
    func change(_ l: Login, _ body: [String: Any]) async -> String? {
        if let allow = (body["allow"] as? String).flatMap(Login.Allow.init(rawValue:)), let i = list?.firstIndex(where: { $0.id == l.id }) { list?[i].allow = allow }
        guard !Fixture.on else { return nil }
        do { _ = try await SharedConfig.patch("/v1/vault/" + l.id, body); await load(); return nil } catch { await load(); return error.localizedDescription }
    }
    func remove(_ l: Login) async {
        withAnimation(Spring.answer) { list?.removeAll { $0.id == l.id } }
        guard !Fixture.on else { return }
        do { try await SharedConfig.delete("/v1/vault/" + l.id); problem = "" } catch { problem = error.localizedDescription }
        await load()
    }
    func forget() { list = nil; problem = "" }
}

// MARK: - Covered

/// The window a page stands in. The last one is remembered: under a full screen a page has none for a while.
final class CoverWindow {
    weak var scene: UIScene?
    /// Each window tells everybody when it comes and goes. What another one does is no reason to cover this page, or to show it.
    func concerns(_ from: Any?) -> Bool { Self.concerns(scene, from as? UIScene) }
    static func concerns(_ mine: AnyObject?, _ from: AnyObject?) -> Bool { mine == nil || from === mine }
}
private struct WindowFinder: UIViewRepresentable {
    let page: CoverWindow
    final class Probe: UIView {
        var page: CoverWindow?
        override func didMoveToWindow() {
            super.didMoveToWindow()
            if let scene = window?.windowScene { page?.scene = scene }
        }
    }
    func makeUIView(context: Context) -> Probe {
        let view = Probe()
        view.page = page
        view.isUserInteractionEnabled = false
        return view
    }
    func updateUIView(_ view: Probe, context: Context) {}
}

/// Nothing of the page is to be seen while its window is not in front: iOS takes its picture for the app switcher then.
private struct Covered: ViewModifier {
    @State private var away = false
    @State private var page = CoverWindow()
    func body(content: Content) -> some View {
        content
            .background { WindowFinder(page: page) }
            .overlay { if away { ZStack { Palette.page; Mark(size: 72) }.ignoresSafeArea().accessibilityHidden(true) } }
            .onReceive(NotificationCenter.default.publisher(for: UIScene.willDeactivateNotification)) { n in if page.concerns(n.object) { hide(true) } }
            .onReceive(NotificationCenter.default.publisher(for: UIScene.didEnterBackgroundNotification)) { n in if page.concerns(n.object) { hide(true) } }
            .onReceive(NotificationCenter.default.publisher(for: UIScene.didActivateNotification)) { n in if page.concerns(n.object) { hide(false) } }
    }
    private func hide(_ on: Bool) {
        var now = Transaction()
        now.disablesAnimations = true
        withTransaction(now) { away = on }
    }
}
extension View {
    func covered() -> some View { modifier(Covered()) }
}

// MARK: - The page

struct VaultPage: View {
    @ObservedObject private var logins = Logins.shared
    @ObservedObject private var wallet = Wallet.shared
    @ObservedObject private var feed = HomeFeed.shared
    @State private var adding: Adding?
    private enum Adding: String, Identifiable { case login, card; var id: String { rawValue } }

    var body: some View {
        Listing {
            if let list = logins.list { sites(list) }
            cards
            if !logins.problem.isEmpty { Text(logins.problem).font(.callout).foregroundStyle(Palette.bad) }
        }
        .navigationTitle("Logins and cards").titled()
        .covered()
        .task { await logins.load(); wallet.load() }
        .refreshable { await logins.load() }
        .sheet(item: $adding) { what in
            let done = { adding = nil }
            Group { if what == .login { AddLogin(done: done) } else { AddCard(done: done) } }.covered()
        }
    }
    private func sites(_ list: [Login]) -> some View {
        Section {
            ForEach(list) { l in
                NavigationLink { LoginPage(login: l) } label: { LoginRow(login: l) }
                    .swipeActions { Button("Remove", role: .destructive) { Task { await logins.remove(l) } } }
            }
            Button("Add a login") { adding = .login }
        } header: { Text("Logins") } footer: { Footnote("Your agents can sign in with these. They never see them: Wingman types them in, only on that site.") }
    }
    private var cards: some View {
        Section {
            ForEach(wallet.cards) { c in CardRow(card: c) }
            if !feed.guest { Button("Add a card") { adding = .card } }
        } header: { Text("Cards") } footer: { Footnote(feed.guest ? "Cards only work with a server of your own. You are a guest on this one." : "Cards stay on this \(Wallet.device). Each payment asks for your face.") }
    }
}

private struct LoginRow: View {
    let login: Login
    @ObservedObject private var feed = HomeFeed.shared
    private var last: String {
        guard let used = login.used else { return "" }
        let day = Calendar.current.isDateInToday(used) ? "today" : Calendar.current.isDateInYesterday(used) ? "yesterday" : used.formatted(.dateTime.day().month(.abbreviated))
        let who = feed.agents.first { $0.slug == login.by }?.name ?? (login.by.isEmpty ? "Wingman" : login.by)
        return "Last used by \(who), \(day)"
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(login.title).font(.body.weight(.medium))
            Text([login.label.isEmpty ? "" : login.site, login.user].filter { !$0.isEmpty }.joined(separator: ", ")).font(.subheadline).foregroundStyle(Palette.ink2)
            Text([login.allow.title, last].filter { !$0.isEmpty }.joined(separator: ". ")).font(.footnote).foregroundStyle(Palette.ink2)
        }
        .padding(.vertical, 2)
    }
}

private struct CardRow: View {
    let card: KeptCard
    @State private var removing = false
    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "creditcard").foregroundStyle(Palette.ink2).accessibilityHidden(true)
            Text(card.title).font(.body.weight(.medium)).accessibilityLabel("\(card.brand), ending in \(card.last4)")
            Spacer(minLength: 0)
            Button("Remove") { removing = true }.font(.callout).buttonStyle(.plain).foregroundStyle(Palette.bad).frame(minHeight: 44)
        }
        .confirmationDialog("Remove this card?", isPresented: $removing, titleVisibility: .visible) { Button("Remove", role: .destructive) { Wallet.shared.remove(card) } } message: { Text("It is only on this \(Wallet.device), so it is gone then.") }
    }
}

/// One login: whether it asks, a new password, and taking it away. The old password is not here, or anywhere to be read.
private struct LoginPage: View {
    let login: Login
    @ObservedObject private var logins = Logins.shared
    @State private var password = ""
    @State private var said = ""
    @State private var why = ""
    @State private var busy = false
    @Environment(\.dismiss) private var dismiss
    private var now: Login { logins.list?.first { $0.id == login.id } ?? login }
    var body: some View {
        Listing {
            Section {
                LabeledContent("Site", value: now.site)
                LabeledContent("Name", value: now.user)
                if now.code { LabeledContent("One-time code", value: "Wingman fills it in") }
            }
            Section {
                Picker("When an agent wants to sign in", selection: Binding(get: { now.allow }, set: { a in Task { why = await logins.change(now, ["allow": a.rawValue]) ?? "" } })) { ForEach(Login.Allow.allCases) { Text($0.title).tag($0) } }.pickerStyle(.inline).labelsHidden()
            } header: { Text("When an agent wants to sign in") } footer: { Footnote("What it does there, like buying or sending, still asks you.") }
            Section {
                SecureField("New password", text: $password).textContentType(.password)
                Button(busy ? "Saving" : "Save the new password", action: save).disabled(password.isEmpty || busy)
                if !said.isEmpty { Text(said).font(.callout) }
            } header: { Text("It changed?") }
            Section { Button("Remove this login", role: .destructive) { dismiss(); Task { await logins.remove(now) } } }
            if !why.isEmpty { Text(why).font(.callout).foregroundStyle(Palette.bad) }
        }
        .navigationTitle(now.title).titled().covered().onDisappear { password = "" }
    }
    private func save() {
        let new = password
        password = ""; busy = true; said = ""
        Task { why = await logins.change(now, ["password": new]) ?? ""; if why.isEmpty { said = "Saved." }; busy = false }
    }
}

private struct AddLogin: View {
    let done: () -> Void
    @State private var site = ""
    @State private var user = ""
    @State private var password = ""
    @State private var code = ""
    @State private var asks = false
    @State private var why = ""
    @State private var busy = false
    private var ready: Bool { Login.site(site).contains(".") && !user.trimmingCharacters(in: .whitespaces).isEmpty && !password.isEmpty && !busy }
    var body: some View {
        NavigationStack {
            Listing {
                Section {
                    TextField("Site, like ebay.com", text: $site).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    TextField("Name or email", text: $user).textInputAutocapitalization(.never).autocorrectionDisabled().textContentType(.username)
                    SecureField("Password", text: $password).textContentType(.password)
                } footer: { Footnote("It goes to your own server and is locked there. After that nothing shows it again.") }
                Section {
                    Toggle("The site also asks for a code", isOn: $asks)
                    if asks { SecureField("The key it showed for a code app", text: $code).textInputAutocapitalization(.never).autocorrectionDisabled() }
                }
                if !why.isEmpty { Text(why).font(.callout).foregroundStyle(Palette.bad) }
            }
            .navigationTitle("Add a login").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: done) }
                ToolbarItem(placement: .confirmationAction) { Button(busy ? "Saving" : "Save", action: save).disabled(!ready) }
            }
        }
        .tint(Palette.signal).onDisappear(perform: clear)
    }
    private func clear() { password = ""; code = "" }
    /// Both secrets leave the page in the moment they are sent, whether it worked or not.
    private func save() {
        let secret = password, key = asks ? code.trimmingCharacters(in: .whitespacesAndNewlines) : ""
        clear(); busy = true; why = ""
        Task {
            let wrong = await Logins.shared.add(site: Login.site(site), user: user.trimmingCharacters(in: .whitespacesAndNewlines), password: secret, code: key)
            busy = false
            if let wrong { why = wrong + " Type the password again to try once more." } else { Haptics.tick(); done() }
        }
    }
}

private struct AddCard: View {
    let done: () -> Void
    @Environment(\.isSceneCaptured) private var seen
    @State private var number = ""
    @State private var expiry = ""
    @State private var name = ""
    @State private var zip = ""
    @State private var why = ""
    var body: some View {
        NavigationStack {
            Listing {
                Section {
                    // The screen is being shared or recorded: then the card is only dots.
                    if seen { SecureField("Card number", text: $number).keyboardType(.numberPad) }
                    else { TextField("Card number", text: $number).keyboardType(.numberPad).textContentType(.creditCardNumber).onChange(of: number) { _, now in let s = CardCheck.spaced(now); if s != now { number = s } } }
                    if seen { SecureField("Expires, like 09/28", text: $expiry).keyboardType(.numbersAndPunctuation) }
                    else { TextField("Expires, like 09/28", text: $expiry).keyboardType(.numbersAndPunctuation).textContentType(.creditCardExpiration) }
                    TextField("Name on the card", text: $name).textContentType(.creditCardName).textInputAutocapitalization(.words).autocorrectionDisabled()
                    TextField("ZIP or postal code", text: $zip).textContentType(.postalCode).textInputAutocapitalization(.characters).autocorrectionDisabled()
                } footer: { Footnote("It stays in this \(Wallet.device)’s Keychain and never moves to another device. The security code on the back is never kept: you type it for each payment.") }
                if !why.isEmpty { Text(why).font(.callout).foregroundStyle(Palette.bad) }
            }
            .navigationTitle("Add a card").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: done) }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(CardCheck.digits(number).count < 12 || expiry.isEmpty) }
            }
        }
        .tint(Palette.signal).onDisappear(perform: clear)
    }
    private func clear() { number = ""; expiry = ""; name = ""; zip = "" }
    private func save() {
        if let wrong = Wallet.shared.add(number: number, expiry: expiry, name: name, zip: zip) { why = wrong } else { clear(); Haptics.tick(); done() }
    }
}

// MARK: - Paying

/// The whole screen asks: where, how much, what for. Then the code on the back, and your face.
struct PaySheet: View {
    let payment: Payment
    @ObservedObject private var wallet = Wallet.shared
    @State private var chosen: String
    @State private var code = ""
    @State private var why = ""
    @State private var busy = false
    init(payment: Payment) {
        self.payment = payment
        _chosen = State(wrappedValue: payment.card ?? Wallet.shared.cards.first?.id ?? "")
    }
    static func page(_ p: Payment) -> UIViewController { UIHostingController(rootView: PaySheet(payment: p)) }
    private var card: KeptCard? { wallet.cards.first { $0.id == chosen } ?? wallet.cards.first }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Pay this?").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2).accessibilityAddTraits(.isHeader)
                    Text(payment.amount).giant().lineLimit(1).minimumScaleFactor(0.4)
                    Text(payment.shop.isEmpty ? payment.host : payment.shop).headline3().fixedSize(horizontal: false, vertical: true)
                    // The address is what counts. A page can call itself anything.
                    if !payment.shop.isEmpty { Text(payment.host).font(.body.weight(.medium)).foregroundStyle(Palette.ink2).textSelection(.disabled) }
                    if !payment.what.isEmpty { Text(payment.what).font(.body).fixedSize(horizontal: false, vertical: true).padding(.top, 6) }
                }
                if let card { form(card) }
                if !why.isEmpty { Text(why).font(.callout).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
                buttons
                Text("The card goes to your server for this one payment, where Wingman types it in.").font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            .padding(28).frame(maxWidth: 520, alignment: .leading).frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively).defaultScrollAnchor(.center, for: .alignment)
        .foregroundStyle(Palette.ink).tint(Palette.signal).background { Palette.page.ignoresSafeArea() }
        .covered().onDisappear { code = "" }
    }
    private func form(_ card: KeptCard) -> some View {
        VStack(spacing: 0) {
            if wallet.cards.count > 1 {
                Menu {
                    Picker("Card", selection: Binding(get: { card.id }, set: { chosen = $0; code = "" })) { ForEach(wallet.cards) { Text($0.title).tag($0.id) } }
                } label: { line(card, more: true) }
                .buttonStyle(.plain).disabled(busy)
            } else { line(card, more: false) }
            Palette.line.frame(height: 1).padding(.leading, 18)
            SecureField("Security code", text: $code, prompt: Text(card.brand == "American Express" ? "The 4 digits on the front" : "The 3 digits on the back").foregroundStyle(Palette.ink2))
                .keyboardType(.numberPad).textContentType(.creditCardSecurityCode).padding(.horizontal, 18).frame(minHeight: 54)
                .onChange(of: code) { _, now in let n = String(CardCheck.digits(now).prefix(4)); if n != now { code = n } }
        }
        .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
    private func line(_ card: KeptCard, more: Bool) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "creditcard").foregroundStyle(Palette.ink2).accessibilityHidden(true)
            Text(card.title).font(.body.weight(.medium)).foregroundStyle(Palette.ink).accessibilityLabel("\(card.brand), ending in \(card.last4)")
            Spacer(minLength: 0)
            if more { Image(systemName: "chevron.up.chevron.down").font(.caption.weight(.medium)).foregroundStyle(Palette.ink2).accessibilityHidden(true) }
        }
        .padding(.horizontal, 18).frame(minHeight: 54).contentShape(Rectangle())
    }
    private var buttons: some View {
        let ready = card.map { CardCheck.code(code, brand: $0.brand) } ?? false
        return HStack(spacing: 10) {
            Button(action: pay) { big(busy ? "Paying" : "Pay \(payment.amount)", filled: true) }.disabled(!ready || busy).opacity(ready ? 1 : 0.4)
            Button { code = ""; wallet.refuse(payment) } label: { big("No", filled: false) }.disabled(busy)
        }
        .buttonStyle(Pressed())
    }
    private func big(_ text: String, filled: Bool) -> some View {
        Text(text).font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6).foregroundStyle(filled ? Palette.buttonText : Palette.ink).padding(.horizontal, 18)
            .frame(maxWidth: filled ? .infinity : 120, minHeight: 54).background(filled ? Palette.button : Palette.line, in: Capsule()).contentShape(Capsule())
    }
    private func pay() {
        guard let card else { return }
        let typed = code
        busy = true; why = ""
        Task {
            why = await wallet.agree(payment, card: card, code: typed) ?? ""
            busy = false
            if why.isEmpty { code = "" }
        }
    }
}

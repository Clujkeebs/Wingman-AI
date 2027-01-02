// Connections: every account Wingman can use, with its real state. Tapping Connect opens the service's
// own sign-in page and comes straight back here. No keys.
import SwiftUI
import AuthenticationServices

struct Service: Identifiable, Equatable {
    let id: String, name: String, what: String, state: String, how: String, detail: String, removable: Bool
    /// Where it stands in the list, whose account it is, and its picture.
    let group: String, who: String, logo: String
    /// Where to get an account, for whoever has none. It pays Wingman a share, so the note about that is part of it: without one there is no link.
    struct Join: Equatable {
        let url: URL, note: String
        init?(_ row: [String: Any]?) {
            guard let url = (row?["url"] as? String).flatMap({ URL(string: $0) }), url.scheme?.lowercased() == "https", url.host != nil,
                  let note = (row?["note"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !note.isEmpty else { return nil }
            self.url = url; self.note = note
        }
    }
    let join: Join?
    init(id: String, name: String, what: String, state: String, how: String = "page", detail: String = "", removable: Bool = true, group: String = "more", who: String = "", logo: String = "", join: Join? = nil) {
        self.id = id; self.name = name; self.what = what; self.state = state; self.how = how; self.detail = detail; self.removable = removable
        self.group = group; self.who = who; self.logo = logo; self.join = join
    }
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? String, let name = row["name"] as? String, let state = row["state"] as? String else { return nil }
        self.init(id: id, name: name, what: row["what"] as? String ?? "", state: state, how: row["how"] as? String ?? "none",
                  detail: row["detail"] as? String ?? "", removable: row["removable"] as? Bool ?? false,
                  group: row["group"] as? String ?? "more", who: row["who"] as? String ?? "", logo: row["logo"] as? String ?? "", join: Join(row["join"] as? [String: Any]))
    }
}

/// Where a finished sign-in sends you back: wingman://signed-in?name=… or ?error=…
enum SignInReturn: Equatable {
    case connected(String), failed(String)
    init?(_ url: URL) {
        guard url.scheme == "wingman", url.host == "signed-in" else { return nil }
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if let name = items.first(where: { $0.name == "name" })?.value, !name.isEmpty { self = .connected(name) }
        else { self = .failed(items.first(where: { $0.name == "error" })?.value ?? "The sign-in didn’t finish. Try again.") }
    }
}

@MainActor
final class Services: NSObject, ObservableObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = Services()
    @Published var list: [Service] = []
    private var revision = 0
    @Published var loading = false
    @Published var problem = ""
    @Published var busy = ""
    /// The code to type on github.com.
    @Published var code = ""
    /// The page for a mailbox with an app password is open.
    @Published var mailForm = false
    /// What the server found among all the services it can link, and for which words.
    @Published private(set) var found: (words: String, list: [Service]) = ("", [])
    /// How many there are in all. 0: this server doesn't say.
    @Published private(set) var all = 0
    private var page: ASWebAuthenticationSession?
    /// Ends the wait for the page that is open.
    private var answer: (@MainActor (Result<SignInReturn?, Error>) -> Void)?

    var linked: [Service] { list.filter { $0.state == "connected" || $0.state == "broken" } }
    func name(_ id: String) -> String { list.first { $0.id == id }?.name ?? id.capitalized }

    func load() async {
        guard !Fixture.on, SharedConfig.configured else { return }
        revision += 1
        let mine = revision
        loading = true
        defer { if mine == revision { loading = false } }
        do {
            let response = try await SharedConfig.get("/v1/services?v=2")
            guard mine == revision, !Task.isCancelled else { return }
            guard let rows = response as? [[String: Any]] else { throw SharedConfig.APIError.invalid }
            list = rows.compactMap(Service.init)
            problem = ""
        } catch { if mine == revision && !Task.isCancelled { problem = error.localizedDescription } }
    }

    /// From two letters on. A moment after the last key, so that not every letter is a question.
    func seek(_ typed: String) async {
        let words = Self.words(typed)
        guard !Fixture.on, SharedConfig.configured, words.count >= 2 || all == 0 else { return }
        if !words.isEmpty { do { try await Task.sleep(for: .milliseconds(350)) } catch { return } }
        guard let q = words.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return }
        do {
            guard let r = try await SharedConfig.get("/v1/services/find?q=" + q) as? [String: Any] else { throw SharedConfig.APIError.invalid }
            guard !Task.isCancelled else { return }
            take(r, words)
            if !words.isEmpty { problem = "" }
        } catch {
            // An older server has no such list, and then the page is what it was. One that had it says why there is no answer.
            guard all > 0, !Task.isCancelled else { return }
            found = (words, []); problem = error.localizedDescription
        }
    }
    func take(_ r: [String: Any], _ words: String) {
        all = r["all"] as? Int ?? 0
        found = (words, (r["found"] as? [[String: Any]] ?? []).compactMap(Service.init))
    }
    // The built-in sign-in is not a third-party directory entry or an API key.
    static func chatGPTSignIn(_ typed: String) -> Bool {
        let term = typed.lowercased().filter { $0.isLetter || $0.isNumber }
        return ["chatgpt", "chatgptlogin", "chatgptsignin", "signinwithchatgpt", "connectchatgpt", "codex"].contains(term)
    }
    static func words(_ typed: String) -> String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }
    /// What stands there while you type: your own list at once, with its real state, then the rest in the order the server gave. Until the
    /// answer to these words is here, what still fits of the one before.
    static func shown(_ typed: String, mine: [Service], found: (words: String, list: [Service])) -> [Service] {
        let q = words(typed)
        guard !q.isEmpty else { return [] }
        func fits(_ s: Service) -> Bool { s.name.localizedCaseInsensitiveContains(q) || s.what.localizedCaseInsensitiveContains(q) }
        let there = found.words.isEmpty ? [] : found.words == q ? found.list : q.hasPrefix(found.words) ? found.list.filter(fits) : []
        let ids = Set(there.map(\.id)), known = Dictionary(mine.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return mine.filter { fits($0) && !ids.contains($0.id) } + there.map { known[$0.id] ?? $0 }
    }

    func connect(_ s: Service) { Task { await link(s.id) } }

    /// Opens the service's own sign-in page over whatever is on screen. When the server says the account is linked the page
    /// closes by itself: some services end on a page of their own that leads nowhere.
    func link(_ id: String) async {
        guard busy.isEmpty, !Fixture.on else { return }
        if id == "mailbox" { mailForm = true; return }
        busy = id; problem = ""
        defer { busy = "" }
        do {
            let r = try await SharedConfig.post("/v1/oauth/\(id)/start", ["app": true], timeout: 60)
            if let c = r["code"] as? String { await github(c) }
            else if let text = r["url"] as? String, let url = URL(string: text), url.scheme == "https" {
                let eye = Task { await self.watch(id) }
                defer { eye.cancel() }
                if case .failed(let why) = try await open(url) { problem = why }
            }
        } catch { problem = error.localizedDescription }
        let failure = problem
        await load()
        if problem.isEmpty { problem = failure }
        await HomeFeed.shared.load()
        // Closed by you a moment too early, or by itself: what counts is what the server sees.
        if list.first(where: { $0.id == id })?.state == "connected" { problem = ""; Haptics.tick() }
    }
    /// Once the page that is open has gone.
    func later(_ id: String) { Task { try? await Task.sleep(for: .milliseconds(600)); await link(id) } }
    private func watch(_ id: String) async {
        try? await Task.sleep(for: .seconds(4))
        while !Task.isCancelled {
            if let r = try? await SharedConfig.get("/v1/services/" + id) as? [String: Any], r["connected"] as? Bool == true, !Task.isCancelled { finish(id); return }
            try? await Task.sleep(for: .seconds(2.5))
        }
    }
    /// The server said so before the page did.
    func finish(_ id: String) {
        guard busy == id, let answer else { return }
        page?.cancel()
        answer(.success(.connected(id)))
    }

    func disconnect(_ s: Service) {
        busy = s.id
        Task {
            defer { busy = "" }
            do { _ = try await SharedConfig.post("/v1/oauth/\(s.id)/signout") } catch { problem = error.localizedDescription }
            await load()
        }
    }

    private func github(_ c: String) async {
        code = c
        defer { code = "" }
        let deadline = Date().addingTimeInterval(900)
        while Date() < deadline, !Task.isCancelled {
            try? await Task.sleep(for: .seconds(3))
            guard code == c, !Task.isCancelled else { return } // closed by you; the code still works until it expires
            guard let r = try? await SharedConfig.get("/v1/oauth/github/status", timeout: 8) as? [String: Any] else { continue }
            guard code == c else { return }
            if r["connected"] as? Bool == true { return }
            if let why = r["error"] as? String, !why.isEmpty { problem = why; return }
        }
        if code == c { problem = "GitHub sign-in timed out. Tap Connect to get a new code." }
    }

    /// Nil when you closed the page yourself.
    private func open(_ url: URL) async throws -> SignInReturn? {
        try await withCheckedThrowingContinuation { c in
            var answered = false
            @MainActor func answer(_ r: Result<SignInReturn?, Error>) { if !answered { answered = true; self.answer = nil; page = nil; c.resume(with: r) } }
            self.answer = answer
            let s = ASWebAuthenticationSession(url: url, callbackURLScheme: "wingman") { back, error in
                let r: Result<SignInReturn?, Error>
                if let back { r = .success(SignInReturn(back)) }
                else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin { r = .success(nil) }
                else { r = .failure(error ?? SharedConfig.APIError.invalid) }
                Task { @MainActor in answer(r) }
            }
            s.presentationContextProvider = self
            page = s
            if !s.start() { answer(.failure(SharedConfig.APIError.said("The sign-in page couldn’t open. Try again."))) }
        }
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
            return scene?.windows.first(where: \.isKeyWindow) ?? scene?.windows.first ?? ASPresentationAnchor()
        }
    }
}

/// How the list is ordered, and what each part is called.
enum ServiceGroup {
    static let order = ["core", "everyday", "people", "work", "money", "build", "make", "more"]
    static func title(_ id: String) -> String {
        switch id {
        case "core": return "Wingman runs on it"
        case "everyday": return "Every day"
        case "people": return "People and posts"
        case "work": return "Work"
        case "money": return "Money"
        case "build": return "Building"
        case "make": return "Making"
        default: return "Others"
        }
    }
}

struct ServicesView: View {
    @Environment(\.scenePhase) private var phase
    @ObservedObject private var services = Services.shared
    @State private var leaving: Service?
    @State private var q = Fixture.scene == "findapp" ? "max" : ""
    @State private var open: Set<String> = []
    @State private var browse = false
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var assistant = AssistantState.shared
    private var login: Bool { Services.chatGPTSignIn(q) }
    @ViewBuilder private var chatGPT: some View {
        if feed.guest {
            if login { Text("Only your server owner can sign in with ChatGPT.") }
        } else {
            NavigationLink { BrainPage() } label: {
                Label(assistant.connected ? "ChatGPT" : "Sign in with ChatGPT", systemImage: "person.crop.circle")
                    .frame(minHeight: 44)
            }
        }
    }

    private var found: [Service] { Services.shown(q, mine: services.list, found: services.found) }
    /// The server is still being asked for these words.
    private var asking: Bool { let w = Services.words(q); return services.all > 0 && w.count >= 2 && services.found.words != w }
    private var prompt: String { services.all > 0 ? "Search \(services.all.formatted()) apps" : "Find an app" }
    private func rest(_ group: String) -> [Service] { services.list.filter { $0.group == group && ($0.state == "available" || $0.state == "blocked") } }

    var body: some View {
        Listing {
            if !services.problem.isEmpty { Text(services.problem).foregroundStyle(Palette.bad).font(.callout) }
            if services.list.isEmpty && services.loading { HStack(spacing: 12) { ProgressView(); Text("Loading connections…").foregroundStyle(Palette.ink2) } }
            if login {
                Section("Models") { chatGPT }
            } else if !q.isEmpty {
                results
            } else {
                Section("Models") { chatGPT }
                if !services.linked.isEmpty {
                    Section("Your connections") { ForEach(services.linked) { row($0) } }
                }
                SitesSection()
                Section {
                    Button(browse ? "Hide available apps" : "Browse available apps") { browse.toggle() }
                        .frame(minHeight: 44)
                } footer: { Text("Search or browse to connect another app. Available apps have no access until you connect them.") }
                if browse {
                    ForEach(ServiceGroup.order, id: \.self) { g in part(g) }
                }
            }
        }
        .searchable(text: $q, placement: .navigationBarDrawer(displayMode: .always), prompt: prompt)
        .titled("Apps and accounts")
        .task(id: phase) { if phase == .active { await services.load() } }.refreshable { await services.load() }
        .task(id: q) { if !login { await services.seek(q) } }
        .confirmationDialog("Disconnect \(leaving?.name ?? "")?", isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }), titleVisibility: .visible) {
            Button("Disconnect", role: .destructive) { if let s = leaving { services.disconnect(s) } }
        }
    }
    @ViewBuilder private var results: some View {
        let list = found
        ForEach(list) { row($0) }
        if asking { HStack(spacing: 12) { Spinner(); Text("Looking through all of them").foregroundStyle(Palette.ink2) } }
        else if list.isEmpty { Text("No matching apps. Try a different name.").foregroundStyle(Palette.ink2) }
    }
    /// The four best known of each part, and the rest a tap away.
    @ViewBuilder private func part(_ g: String) -> some View {
        let all = rest(g), few = open.contains(g) || all.count < 6
        if !all.isEmpty {
            Section(ServiceGroup.title(g)) {
                ForEach(few ? all : Array(all.prefix(4))) { row($0) }
                if !few {
                    Button { withAnimation(Spring.snappy) { _ = open.insert(g) } } label: {
                        HStack(spacing: 10) {
                            HStack(spacing: -8) { ForEach(all.dropFirst(4).prefix(4)) { s in ServiceMark(service: s, size: 26) } }
                            Text("\(all.count - 4) more").font(.body.weight(.medium)).foregroundStyle(Palette.signal)
                        }
                        .frame(minHeight: 40)
                    }
                    .accessibilityLabel("Show \(all.count - 4) more for \(ServiceGroup.title(g))")
                }
            }
        }
    }

    /// Whose account it is when it works, what is wrong when it does not.
    static func line(_ s: Service) -> String {
        s.state == "connected" ? (s.who.isEmpty ? "Connected" : s.who) : s.detail.isEmpty ? s.what : s.detail
    }

    private func row(_ s: Service) -> some View {
        HStack(spacing: 14) {
            ServiceMark(service: s)
            VStack(alignment: .leading, spacing: 2) {
                Text(s.name).font(.body.weight(.medium))
                Text(Self.line(s)).font(.footnote).foregroundStyle(s.state == "broken" ? Palette.bad : Palette.ink2).fixedSize(horizontal: false, vertical: true)
                JoinLine(service: s)
            }
            Spacer(minLength: 8)
            switch s.state {
            case "connected": Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Palette.good).accessibilityLabel("Working")
            case "broken" where s.how != "none": key(s, "Sign in")
            case "available": key(s, "Connect")
            default: EmptyView()
            }
        }
        .padding(.vertical, 4)
        .swipeActions(allowsFullSwipe: false) { if s.removable, s.state != "available" { Button("Disconnect", role: .destructive) { leaving = s } } }
        .contextMenu { if s.removable, s.state != "available" { Button("Disconnect", systemImage: "minus.circle", role: .destructive) { leaving = s } } }
    }
    private func key(_ s: Service, _ label: String) -> some View {
        Button { Haptics.tick(); services.connect(s) } label: { if services.busy == s.id { Spinner().frame(width: 70, height: 44) } else { QuietLabel(text: label) } }
            .buttonStyle(Pressed()).disabled(!services.busy.isEmpty)
    }
}

/// For whoever has no account there yet. What Wingman gets for it stands right under the link, never somewhere else.
struct JoinLine: View {
    let service: Service
    var body: some View {
        if let join = service.join, service.state == "available" {
            VStack(alignment: .leading, spacing: 1) {
                Link(destination: join.url) { Text("No account yet? Get one").font(.footnote.weight(.medium)).foregroundStyle(Palette.signal).frame(minHeight: 32).contentShape(Rectangle()) }
                    .buttonStyle(.plain).accessibilityHint(join.note)
                Text(join.note).font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// A service's own picture, or its first letter until that is here.
struct ServiceMark: View {
    let service: Service
    var size: CGFloat = 40
    @State private var here = false
    var body: some View {
        ZStack {
            here ? Color.white : Palette.you
            if !here { Text(String(service.name.prefix(1))).font(.system(size: size * 0.42, weight: .bold)).foregroundStyle(Palette.ink2) }
            if !service.logo.isEmpty { WebPicture(address: service.logo, empty: .clear, here: $here).padding(size * 0.14) }
        }
        .frame(width: size, height: size).clipShape(RoundedRectangle(cornerRadius: size * 0.26, style: .continuous)).accessibilityHidden(true)
    }
}

/// The short code GitHub asks for, over whatever page you are on.
struct CodeSheet: View {
    @ObservedObject private var services = Services.shared
    @Environment(\.openURL) private var openURL
    @State private var copied = false
    var body: some View {
        VStack(spacing: 24) {
            Text("Type this code on GitHub").headline3()
            Text(services.code).font(.system(size: 44, weight: .bold, design: .monospaced)).minimumScaleFactor(0.6).lineLimit(1).textSelection(.enabled).privacySensitive()
            Button { UIPasteboard.general.setItems([["public.utf8-plain-text": services.code]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(900)]); copied = true; openURL(URL(string: "https://github.com/login/device")!) } label: { QuietLabel(text: "Copy code and open GitHub", filled: true) }.buttonStyle(Pressed())
            Text(copied ? "Copied. Come back here when GitHub says you’re done." : "Only type it on github.com. This closes by itself when GitHub accepts it.")
                .font(.footnote).foregroundStyle(Palette.ink2).multilineTextAlignment(.center)
        }
        .padding(24).presentationDetents([.medium]).tint(Palette.signal)
    }
}

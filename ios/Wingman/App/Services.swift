// Connections: every account Wingman can use, with its real state. Tapping Connect opens the service's
// own sign-in page and comes straight back here. No keys.
import SwiftUI
import AuthenticationServices

struct Service: Identifiable, Equatable {
    let id: String, name: String, what: String, state: String, how: String, detail: String, removable: Bool
    init(id: String, name: String, what: String, state: String, how: String = "page", detail: String = "", removable: Bool = true) {
        self.id = id; self.name = name; self.what = what; self.state = state; self.how = how; self.detail = detail; self.removable = removable
    }
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? String, let name = row["name"] as? String, let state = row["state"] as? String else { return nil }
        self.init(id: id, name: name, what: row["what"] as? String ?? "", state: state, how: row["how"] as? String ?? "none",
                  detail: row["detail"] as? String ?? "", removable: row["removable"] as? Bool ?? false)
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
    @Published var loading = false
    @Published var problem = ""
    @Published var busy = ""
    /// The code to type on github.com.
    @Published var code = ""
    private var page: ASWebAuthenticationSession?

    var linked: [Service] { list.filter { $0.state == "connected" || $0.state == "broken" } }

    func load() async {
        guard !Fixture.on else { return }
        loading = true
        defer { loading = false }
        do {
            list = (try await SharedConfig.get("/v1/services") as? [[String: Any]] ?? []).compactMap(Service.init)
            problem = ""
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }

    func connect(_ s: Service) {
        guard busy.isEmpty, !Fixture.on else { return }
        busy = s.id
        problem = ""
        Task {
            defer { busy = "" }
            do {
                let r = try await SharedConfig.post("/v1/oauth/\(s.id)/start", ["app": true])
                if let c = r["code"] as? String { await github(c); return }
                if let text = r["url"] as? String, let url = URL(string: text), url.scheme == "https" {
                    switch try await open(url) {
                    case .failed(let why): problem = why
                    case .connected, nil: break
                    }
                }
                await load()
            } catch { problem = error.localizedDescription }
        }
    }

    /// By voice: Wingman is just coming to the front, and iOS shows a sign-in page only there.
    func link(_ id: String) async {
        if list.isEmpty { await load() }
        for _ in 0..<40 {
            if UIApplication.shared.applicationState == .active { break }
            try? await Task.sleep(for: .milliseconds(200))
        }
        try? await Task.sleep(for: .milliseconds(600)) // the page it opens over is still moving
        if let s = list.first(where: { $0.id == id }), s.state != "connected" { connect(s) }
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
        for _ in 0..<300 {
            try? await Task.sleep(for: .seconds(3))
            guard !code.isEmpty else { return } // closed by you; the code still works until it expires
            guard let r = try? await SharedConfig.get("/v1/oauth/github/status") as? [String: Any] else { continue }
            if r["connected"] as? Bool == true { await load(); return }
            if let why = r["error"] as? String, !why.isEmpty { problem = why; return }
        }
    }

    /// Nil when you closed the page yourself.
    private func open(_ url: URL) async throws -> SignInReturn? {
        try await withCheckedThrowingContinuation { c in
            var answered = false
            func answer(_ r: Result<SignInReturn?, Error>) { if !answered { answered = true; c.resume(with: r) } }
            let s = ASWebAuthenticationSession(url: url, callbackURLScheme: "wingman") { back, error in
                if let back { answer(.success(SignInReturn(back))) }
                else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin { answer(.success(nil)) }
                else { answer(.failure(error ?? SharedConfig.APIError.invalid)) }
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

struct ServicesView: View {
    @ObservedObject private var services = Services.shared
    @Environment(\.openURL) private var openURL
    @State private var leaving: Service?
    @State private var copied = false

    private func rows(_ states: String...) -> [Service] { services.list.filter { states.contains($0.state) } }

    var body: some View {
        Listing {
            if !services.problem.isEmpty { Text(services.problem).foregroundStyle(Palette.bad).font(.callout) }
            if services.list.isEmpty && services.loading { HStack(spacing: 12) { ProgressView(); Text("Asking each service").foregroundStyle(Palette.ink2) } }
            if !services.linked.isEmpty {
                Section("In use") {
                    ForEach(services.linked) { s in
                        row(s) {
                            if s.state == "broken" && s.how != "none" { connect(s, "Sign in again") }
                            else if s.state == "connected" { Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Palette.good).accessibilityLabel("Working") }
                        }
                        .swipeActions(allowsFullSwipe: false) { if s.removable { Button("Disconnect", role: .destructive) { leaving = s } } }
                        .contextMenu { if s.removable { Button("Disconnect", systemImage: "minus.circle", role: .destructive) { leaving = s } } }
                    }
                }
            }
            if !rows("available").isEmpty {
                Section {
                    ForEach(rows("available")) { s in row(s) { connect(s, "Connect") } }
                } header: { Text("Sign in to add") } footer: { Footnote("You sign in on the service’s own page. Wingman never sees your password, and asks before anything that spends, sends or deletes.") }
            }
            if !rows("blocked").isEmpty {
                Section("Can’t be added") { ForEach(rows("blocked")) { s in row(s) { EmptyView() } } }
            }
        }
        .navigationTitle("Connections").navigationBarTitleDisplayMode(.inline)
        .task { await services.load() }.refreshable { await services.load() }
        .confirmationDialog("Disconnect \(leaving?.name ?? "")?", isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }), titleVisibility: .visible) {
            Button("Disconnect", role: .destructive) { if let s = leaving { services.disconnect(s) } }
        }
        .sheet(isPresented: Binding(get: { !services.code.isEmpty }, set: { if !$0 { services.code = "" } })) { codeSheet }
    }

    /// Connected is all you need to know when it works. The server's detail says what is wrong when it does not.
    static func line(_ s: Service) -> String {
        s.state == "connected" ? "Connected" : s.detail.isEmpty ? s.what : s.detail
    }

    private func connect(_ s: Service, _ label: String) -> some View {
        Button { services.connect(s) } label: { if services.busy == s.id { ProgressView() } else { Text(label) } }
            .buttonStyle(.bordered).tint(Palette.ink).buttonBorderShape(.capsule).font(.subheadline.weight(.semibold)).disabled(!services.busy.isEmpty)
    }

    private func row<Action: View>(_ s: Service, @ViewBuilder action: () -> Action) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(s.name).font(.body.weight(.medium))
                Text(Self.line(s)).font(.footnote).foregroundStyle(s.state == "broken" ? Palette.bad : Palette.ink2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            action()
        }
        .padding(.vertical, 4)
    }

    private var codeSheet: some View {
        VStack(spacing: 24) {
            Text("Type this code on GitHub").font(.title2.weight(.semibold))
            Text(services.code).font(.system(size: 44, weight: .bold, design: .monospaced)).minimumScaleFactor(0.6).lineLimit(1).textSelection(.enabled).privacySensitive()
            Button { UIPasteboard.general.string = services.code; copied = true; openURL(URL(string: "https://github.com/login/device")!) } label: {
                Text("Copy code and open GitHub").frame(maxWidth: .infinity)
            }.buttonStyle(.borderedProminent).tint(Palette.button).foregroundStyle(.white).controlSize(.large)
            Text(copied ? "Copied. Come back here when GitHub says you’re done." : "Only type it on github.com. This closes by itself when GitHub accepts it.")
                .font(.footnote).foregroundStyle(Palette.ink2).multilineTextAlignment(.center)
        }
        .padding(24).presentationDetents([.medium]).tint(Palette.signal)
    }
}

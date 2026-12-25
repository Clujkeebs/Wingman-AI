// Pages that Wingman and your agents use on this device, out of sight, inside Wingman. Sites know you there once you signed in, and nothing
// takes over your screen. You sign in yourself, in the real page: what you type there goes to that site and nowhere else.
import SwiftUI
import WebKit

@MainActor
final class Pages: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    static let shared = Pages()
    /// A page that waits for you to sign in, or to show that you are human.
    struct Want: Identifiable, Equatable {
        let page: String, agent: String, host: String, why: String
        var id: String { page + host }
    }
    /// The one in front of you now.
    @Published var showing: Want? { didSet { if showing == nil { google = false } } }
    /// You chose to sign in with Google, which may refuse that inside another app.
    @Published private(set) var google = false
    /// What agents wait for, until you open it from their page.
    @Published private(set) var wants: [Want] = []
    /// Where you signed in, newest first.
    @Published private(set) var sites: [String] = UserDefaults.standard.stringArray(forKey: "pageSites") ?? []
    @Published private(set) var open: [String: WKWebView] = [:]
    private var used: [String: Date] = [:]
    private var failed: [String: String] = [:]
    private var sweep: Task<Void, Never>?
    /// What Wingman remembers about a page is kept apart from the page's own code.
    private static let world = WKContentWorld.world(name: "wingman")
    private static let most = 4, idle: TimeInterval = 15 * 60
    private static var size: CGSize { UIDevice.current.userInterfaceIdiom == .pad ? CGSize(width: 1024, height: 768) : CGSize(width: 393, height: 760) }
    /// They stand behind the app: a page that is in no window stops working.
    private lazy var back: UIView = {
        let v = UIView(frame: CGRect(origin: .zero, size: Self.size))
        v.isUserInteractionEnabled = false; v.accessibilityElementsHidden = true; v.clipsToBounds = true
        return v
    }()
    typealias Problem = DeviceTools.Problem

    // MARK: What the server asks for

    func run(_ a: [String: Any]) async throws -> Any {
        let page = a["page"] as? String ?? "", op = a["op"] as? String ?? ""
        guard !page.isEmpty else { throw Problem("Which page?") }
        used[page] = Date()
        if op == "open" { return try await go(page, a["url"] as? String ?? "") }
        guard let view = open[page] else { throw Problem("closed") }
        if op == "close" { close(page); return ["ok": "yes"] }
        if op == "ask" { ask(page, view, agent: a["who"] as? String ?? "", why: a["why"] as? String ?? ""); return ["ok": "yes"] }
        // While you type a password there, nobody else reads the page.
        guard showing?.page != page else { throw Problem("They are signing in there right now. Wait until you hear that they are done.") }
        switch op {
        case "run":
            let said = try await view.callAsyncJavaScript(a["js"] as? String ?? "", arguments: [:], in: nil, contentWorld: Self.world)
            if a["settle"] as? Bool == true { await settle(view, first: 250) }
            return state(view, said as? String)
        case "back":
            view.goBack()
            await settle(view, first: 300)
            return state(view, nil)
        case "shot":
            let set = WKSnapshotConfiguration(); set.snapshotWidth = 900
            guard let jpeg = try await view.takeSnapshot(configuration: set).jpegData(compressionQuality: 0.5) else { throw Problem("The page is busy.") }
            return ["jpeg": jpeg.base64EncodedString()]
        default: throw Problem("This version of Wingman can’t do that yet.")
        }
    }
    private func state(_ v: WKWebView, _ value: String?) -> [String: Any] {
        var s: [String: Any] = ["url": v.url?.absoluteString ?? "", "title": v.title ?? ""]
        if let value { s["value"] = value }
        return s
    }
    private func go(_ page: String, _ address: String) async throws -> [String: Any] {
        guard let url = URL(string: address), Self.may(url) else { throw Problem("That address can’t be opened.") }
        guard showing?.page != page else { throw Problem("They are signing in there right now. Wait until you hear that they are done.") }
        let view = self.view(for: page)
        failed[page] = nil
        view.load(URLRequest(url: url, timeoutInterval: 25))
        await settle(view, first: 400)
        if let why = failed[page] { throw Problem("The page didn’t open: " + why) }
        return state(view, nil)
    }
    /// Until its words stand still, and never for long. Many pages go on loading advertisements for ever, so being done counts only when it comes.
    private func settle(_ view: WKWebView, first: Int) async {
        try? await Task.sleep(for: .milliseconds(first))
        var last = "", same = 0
        for _ in 0..<40 {
            let said = try? await view.callAsyncJavaScript("return document.readyState === 'loading' || !document.body ? '' : String(document.body.innerText.length)", arguments: [:], in: nil, contentWorld: Self.world)
            let now = said as? String ?? ""
            same = !now.isEmpty && now == last ? same + 1 : 0
            last = now
            if same >= 1, !view.isLoading { return }
            if same >= 4, now != "0" { return }
            try? await Task.sleep(for: .milliseconds(300))
        }
    }

    // MARK: The pages

    private func view(for page: String) -> WKWebView {
        if let there = open[page] { return there }
        if open.count >= Self.most, let old = open.keys.filter({ $0 != showing?.page }).min(by: { used[$0] ?? .distantPast < used[$1] ?? .distantPast }) { close(old) }
        let set = WKWebViewConfiguration()
        set.applicationNameForUserAgent = "Version/18.0 Safari/605.1.15 Wingman"
        set.allowsInlineMediaPlayback = true
        set.mediaTypesRequiringUserActionForPlayback = .all // it never makes a sound by itself
        let view = WKWebView(frame: CGRect(origin: .zero, size: Self.size), configuration: set)
        view.navigationDelegate = self; view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = true
        open[page] = view
        hide(view)
        if sweep == nil {
            sweep = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(60))
                    guard let self else { return }
                    for (p, at) in self.used where Date().timeIntervalSince(at) > Self.idle && self.showing?.page != p { self.close(p) }
                    if self.open.isEmpty { self.sweep = nil; return }
                }
            }
        }
        return view
    }
    /// Out of sight again, at its own size.
    func hide(_ view: WKWebView) {
        if back.superview == nil, let window = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first { window.insertSubview(back, at: 0) }
        view.removeFromSuperview()
        view.frame = CGRect(origin: .zero, size: Self.size)
        back.addSubview(view)
    }
    private func close(_ page: String) {
        open[page]?.stopLoading(); open[page]?.removeFromSuperview()
        open[page] = nil; used[page] = nil; failed[page] = nil
        wants.removeAll { $0.page == page }
        if showing?.page == page { showing = nil }
    }
    private func name(of view: WKWebView) -> String? { open.first { $0.value === view }?.key }

    /// Only real addresses on the internet. What stands in your home network is none of its business.
    nonisolated static func may(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme), let host = url.host()?.lowercased(), host.contains(".") || host.contains(":") else { return false }
        if host.hasSuffix(".local") || host.hasSuffix(".internal") || host.hasSuffix(".localhost") || host.contains(":") { return false }
        let parts = host.split(separator: ".").map { Int($0) }
        guard parts.count == 4, parts.allSatisfy({ $0 != nil }) else { return true }
        return !(parts[0] == 10 || parts[0] == 127 || parts[0] == 0 || (parts[0] == 192 && parts[1] == 168) || (parts[0] == 169 && parts[1] == 254) || (parts[0] == 172 && (16...31).contains(parts[1]!)) || (parts[0] == 100 && (64...127).contains(parts[1]!)))
    }

    /// A page that is already here, for the pictures and the tests.
    func put(_ page: String, _ html: String, at address: String) async -> WKWebView {
        let view = self.view(for: page)
        used[page] = Date()
        view.loadHTMLString(html, baseURL: URL(string: address))
        await settle(view, first: 200)
        return view
    }

    // MARK: You sign in

    static func host(_ url: URL?) -> String {
        let h = url?.host()?.lowercased() ?? ""
        return h.hasPrefix("www.") ? String(h.dropFirst(4)) : h
    }
    private func ask(_ page: String, _ view: WKWebView, agent: String, why: String) {
        let want = Want(page: page, agent: agent, host: Self.host(view.url), why: why)
        wants.removeAll { $0.page == page }
        // Wingman asks because you are talking with it. An agent waits until you come to it.
        if agent.isEmpty { showing = want; Notify.shared.finished("Sign in to \(want.host)", "Tap to open Wingman. The page is there.") } else { wants.append(want) }
    }
    func show(_ want: Want) { wants.removeAll { $0 == want }; showing = want }
    /// From Settings: a site you want Wingman to know you on.
    func visit(_ site: String) {
        let text = site.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard let url = URL(string: text.contains("://") ? text : "https://" + text), Self.may(url) else { return }
        view(for: "visit").load(URLRequest(url: url))
        used["visit"] = Date()
        showing = Want(page: "visit", agent: "", host: Self.host(url), why: "")
    }
    /// You are done there. Whoever waited for it goes on by itself.
    func done(_ want: Want) {
        let at = open[want.page].map { Self.host($0.url) } ?? want.host
        showing = nil
        keep([want.host] + sites.filter { $0 != want.host })
        guard want.page != "visit" else { close("visit"); return }
        let said = "I’m signed in at \(at.isEmpty ? want.host : at). Go on."
        if want.agent.isEmpty { Brain.shared.say(said) } else { Task { await AgentChat.open(want.agent).say(said) } }
    }
    func later(_ want: Want) {
        showing = nil
        if want.page == "visit" { close("visit") } else if !want.agent.isEmpty { wants.append(want) }
    }
    private func keep(_ list: [String]) {
        sites = Array(list.prefix(40))
        UserDefaults.standard.set(sites, forKey: "pageSites")
        Brain.shared.tellSites()
    }
    /// Signs you out of a site here: everything it kept goes.
    func forget(_ site: String) {
        keep(sites.filter { $0 != site })
        for (page, view) in open where Self.host(view.url).hasSuffix(site) { close(page) }
        Task {
            let store = WKWebsiteDataStore.default(), kinds = WKWebsiteDataStore.allWebsiteDataTypes()
            let root = site.split(separator: ".").suffix(2).joined(separator: ".")
            let mine = await store.dataRecords(ofTypes: kinds).filter { $0.displayName == site || $0.displayName == root || $0.displayName.hasSuffix("." + root) }
            await store.removeData(ofTypes: kinds, for: mine)
        }
    }
    func forgetAll() {
        for page in Array(open.keys) { close(page) }
        keep([])
        Task { await WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) }
    }

    // MARK: What a page may do

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = navigationAction.request.url else { return .cancel }
        if url.host() == "accounts.google.com", navigationAction.targetFrame?.isMainFrame != false, showing != nil { google = true }
        if url.scheme == "about" || (url.scheme == "blob" || url.scheme == "data") && navigationAction.targetFrame?.isMainFrame == false { return .allow }
        return Self.may(url) && !navigationAction.shouldPerformDownload ? .allow : .cancel
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse) async -> WKNavigationResponsePolicy { navigationResponse.canShowMIMEType ? .allow : .cancel }
    /// A link that opens a new window goes on in the same one.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, Self.may(url) { webView.load(navigationAction.request) }
        return nil
    }
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) { decisionHandler(.deny) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // One page taking the place of another is no failure.
        guard (error as NSError).code != NSURLErrorCancelled, (error as NSError).code != 102, let page = name(of: webView) else { return }
        failed[page] = error.localizedDescription
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { if let page = name(of: webView) { close(page) } }
}

// MARK: - Where you see them

/// The page itself, live: you tap and type in it.
struct PageWindow: UIViewRepresentable {
    let page: String
    @ObservedObject private var pages = Pages.shared
    final class Frame: UIView {
        var shown: WKWebView?
        override func layoutSubviews() { super.layoutSubviews(); if let shown, shown.superview === self { shown.frame = bounds } }
    }
    func makeUIView(context: Context) -> Frame { Frame() }
    func updateUIView(_ frame: Frame, context: Context) {
        guard let view = pages.open[page], frame.shown !== view || view.superview !== frame else { return }
        frame.shown = view
        frame.addSubview(view)
        view.frame = frame.bounds
    }
    static func dismantleUIView(_ frame: Frame, coordinator: ()) {
        if let view = frame.shown, view.superview === frame { Pages.shared.hide(view) }
    }
}

/// The real page of the site, for you to sign in.
struct SignInPage: View {
    let want: Pages.Want
    @ObservedObject private var pages = Pages.shared
    private var who: String { want.agent.isEmpty ? "Wingman" : HomeFeed.shared.agents.first { $0.slug == want.agent }?.name ?? "Your agent" }
    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Sign in to \(want.host)").headline3().lineLimit(1).minimumScaleFactor(0.8).accessibilityAddTraits(.isHeader)
                    Text(want.why.isEmpty ? "Once, and Wingman knows you there." : "\(who) needs it \(want.why)").font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                Button { pages.later(want) } label: { RoundKey(icon: "xmark") }.buttonStyle(Pressed()).accessibilityLabel("Not now")
            }
            .padding(.horizontal, 20).padding(.vertical, 14)
            Rectangle().fill(Palette.line).frame(height: 1)
            if pages.google {
                Text("Google often refuses its sign-in inside other apps. If it does, use your password for \(want.host) instead.").font(.callout).fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 20).padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading).background(Palette.card)
            }
            PageWindow(page: want.page).ignoresSafeArea(.container, edges: .bottom)
        }
        .foregroundStyle(Palette.ink).background { Palette.page.ignoresSafeArea() }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 10) {
                Button { Haptics.tick(); pages.done(want) } label: {
                    Text("Done, I’m in").font(.body.weight(.semibold)).foregroundStyle(Kin.wing.t).frame(maxWidth: 420, minHeight: 52).background(Kin.wing.c, in: Capsule()).contentShape(Capsule())
                }
                .buttonStyle(Pressed())
                Label("What you type goes to \(want.host) only. Wingman never sees your password.", systemImage: "lock.fill").font(.footnote).foregroundStyle(Palette.ink2).multilineTextAlignment(.center)
            }
            .padding(.horizontal, 20).padding(.vertical, 12).frame(maxWidth: .infinity).background { Palette.page.ignoresSafeArea() }
        }
        .ignoresSafeArea(.keyboard, edges: .bottom) // the page itself makes way for the keyboard
        .interactiveDismissDisabled()
    }
}

/// Under an agent's words: it waits for you to sign in somewhere.
struct SignInAsk: View {
    let slug: String
    @ObservedObject private var pages = Pages.shared
    var body: some View {
        ForEach(pages.wants.filter { $0.agent == slug }) { want in
            Button { Haptics.tick(); pages.show(want) } label: { QuietLabel(text: "Sign in to \(want.host)", filled: true) }.buttonStyle(Pressed())
        }
    }
}

/// The page an agent works on here, live and large. You can use it yourself at any time.
struct PageRoom: View {
    let agent: AgentItem, kin: Kin, page: Page
    private var low: Bool { page.height < 460 }
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 1) {
                Text("\(agent.name)’s page").headline3().lineLimit(1).accessibilityAddTraits(.isHeader)
                Text(agent.browserTitle).font(.subheadline).foregroundStyle(kin.roomText2).lineLimit(1)
            }
            PageWindow(page: "agent-" + agent.slug).clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous)).shadow(color: .black.opacity(0.14), radius: 18, y: 8)
        }
        .padding(.horizontal, 24).padding(.top, low ? 14 : Faces.of(agent).art == .awning ? 66 : 30).padding(.bottom, 20)
    }
}

/// In Settings: where Wingman knows you.
struct SitesSection: View {
    @ObservedObject private var pages = Pages.shared
    @State private var typed = ""
    private static let known = [("eBay", "ebay.com"), ("Instagram", "instagram.com"), ("Facebook", "facebook.com"), ("Amazon", "amazon.com"), ("LinkedIn", "linkedin.com")]
    var body: some View {
        Section {
            if pages.sites.isEmpty {
                ForEach(Self.known, id: \.1) { name, site in Button(name) { pages.visit(site) }.foregroundStyle(Palette.ink) }
            }
            ForEach(pages.sites, id: \.self) { site in
                HStack {
                    Text(site)
                    Spacer()
                    Button("Sign out") { withAnimation { pages.forget(site) } }.foregroundStyle(Palette.bad)
                }
            }
            HStack {
                TextField("ebay.com", text: $typed).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).submitLabel(.go).onSubmit(add)
                Button("Sign in", action: add).disabled(!typed.contains("."))
            }
        } header: { Text("Sites") } footer: { Footnote("Sign in once, and Wingman and your agents can use that site as you, out of sight on this device. They ask before they buy, send or delete. Your password goes to the site only.") }
    }
    private func add() { guard typed.contains(".") else { return }; pages.visit(typed); typed = "" }
}

// Getting connected: a link sets the app up in one tap, and the first screen explains the rest.
import SwiftUI

// MARK: - Rich text

enum Rich {
    /// Markdown links and bare URLs become tappable.
    static func text(_ s: String) -> AttributedString {
        var out = (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
        let plain = String(out.characters)
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return out }
        for match in detector.matches(in: plain, range: NSRange(plain.startIndex..., in: plain)) {
            guard let url = match.url, let range = Range(match.range, in: plain) else { continue }
            let start = plain.distance(from: plain.startIndex, to: range.lowerBound)
            let length = plain.distance(from: range.lowerBound, to: range.upperBound)
            let lower = out.characters.index(out.startIndex, offsetBy: start)
            let upper = out.characters.index(lower, offsetBy: length)
            if out[lower..<upper].link == nil { out[lower..<upper].link = url }
        }
        return out
    }
}

// MARK: - Links: wingman://connect?url=…&token=… sets the app up in one tap

struct ConnectLink: Identifiable, Equatable {
    let url: String
    let token: String
    var id: String { url + "#" + String(token.suffix(6)) }
    var host: String { URL(string: url)?.host ?? url }

    init?(_ link: URL) {
        guard link.scheme == "wingman", link.host == "connect",
              let items = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems,
              let url = items.first(where: { $0.name == "url" })?.value, !url.isEmpty,
              let token = items.first(where: { $0.name == "token" })?.value, !token.isEmpty else { return nil }
        self.url = url
        self.token = token
    }
}

@MainActor
final class LinkRouter: ObservableObject {
    static let shared = LinkRouter()
    @Published var pending: ConnectLink?
    @Published var note = ""

    func open(_ url: URL) -> Bool {
        guard let link = ConnectLink(url) else { return false }
        pending = link
        return true
    }

    /// Verifies the brain answers with this key before replacing the working connection.
    func connect(_ link: ConnectLink) async -> Bool {
        do {
            let base = try await SharedConfig.verify(link.url, key: link.token)
            Brain.shared.disconnect()
            Relay.shared.stop()
            SharedConfig.brainURL = base
            SharedConfig.token = link.token
            note = ""
            return true
        } catch {
            note = error.localizedDescription
            return false
        }
    }
}

private struct ConnectPrompt: ViewModifier {
    @ObservedObject var links: LinkRouter
    var connected: () -> Void = {}
    func body(content: Content) -> some View {
        content.alert("Connect to \(links.pending?.host ?? "this brain")?", isPresented: Binding(
            get: { links.pending != nil }, set: { if !$0 { links.pending = nil } })) {
            Button("Connect") {
                guard let link = links.pending else { return }
                Task { if await links.connect(link) { connected() } }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Only connect to a Wingman server you run. It will see what you ask and can control paired devices.")
        }
    }
}

extension View {
    func connectPrompt(_ links: LinkRouter, connected: @escaping () -> Void = {}) -> some View {
        modifier(ConnectPrompt(links: links, connected: connected))
    }
}

// MARK: - First run

struct WelcomeView: View {
    var onDone: () -> Void
    @ObservedObject private var links = LinkRouter.shared
    @State private var url = "https://wingman-brain-production.up.railway.app"
    @State private var token = ""
    @State private var checking = false
    @State private var note = ""
    @FocusState private var focused: Bool

    @State private var byHand = false
    private let kin = Kin.wing

    var body: some View {
        GeometryReader { geo in
            let wide = geo.size.width >= 600, low = geo.size.height < 640
            ScrollView {
                VStack(alignment: .leading, spacing: low ? 24 : 32) {
                    Mark(art: .wings, kin: .wing, size: low ? 72 : 104, state: checking ? .working : .still, behind: kin.room).padding(.bottom, low ? 0 : 12)
                    VStack(alignment: .leading, spacing: 14) {
                        Text("Connect Wingman").giant(wide ? 60 : 44).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                        Text("Open the Wingman page you were sent and tap Connect Wingman. Or copy its link and paste it here.").font(.title3.weight(.medium)).foregroundStyle(kin.roomText2).fixedSize(horizontal: false, vertical: true)
                    }
                    if !note.isEmpty || !links.note.isEmpty { Text(note.isEmpty ? links.note : note).font(.callout.weight(.semibold)).fixedSize(horizontal: false, vertical: true) }
                    key("Paste my Wingman link", action: paste)
                    if byHand { fields } else {
                        Button { withAnimation(Spring.room) { byHand = true } } label: { Text("Enter it by hand").font(.body.weight(.semibold)).foregroundStyle(kin.roomText2).frame(minHeight: 44).contentShape(Rectangle()) }.buttonStyle(.plain)
                    }
                }
                .frame(maxWidth: 620, alignment: .leading).padding(.horizontal, wide ? 72 : 28).padding(.vertical, 48).frame(maxWidth: .infinity, minHeight: geo.size.height, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
        }
        .foregroundStyle(kin.roomText).tint(kin.roomText)
        .background { ZStack { kin.room; RoomArt(art: .wings, kin: kin) }.ignoresSafeArea() }
        .connectPrompt(links, connected: onDone)
    }
    private var fields: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField("", text: $url, prompt: Text("Server address").foregroundStyle(kin.roomText2)).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).modifier(Plate(kin: kin)).accessibilityLabel("Server address")
            SecureField("", text: $token, prompt: Text("Owner key").foregroundStyle(kin.roomText2)).focused($focused).submitLabel(.go).onSubmit(byKey).modifier(Plate(kin: kin)).accessibilityLabel("Owner key")
            key(checking ? "Checking" : "Connect", action: byKey).disabled(checking || token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .transition(.opacity)
    }
    private struct Plate: ViewModifier {
        let kin: Kin
        func body(content: Content) -> some View { content.font(.body.weight(.medium)).padding(.horizontal, 22).frame(minHeight: 56).background(kin.room3, in: Capsule()) }
    }
    private func key(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.title3.weight(.semibold)).foregroundStyle(kin.roomButtonText).padding(.horizontal, 32).frame(minHeight: 60).background(kin.roomButton, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed())
    }
    private func byKey() { connect(ConnectLink(url: url, token: token)) }

    private func paste() {
        let text = (UIPasteboard.general.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if let link = URL(string: text).flatMap({ ConnectLink($0) }) { connect(link); return }
        if !text.isEmpty, !text.contains(" "), !text.contains("://") { token = text; focused = false; note = "Key pasted. Check the address, then tap Connect."; byHand = true; return }
        note = "The clipboard doesn’t hold a Wingman link. Copy it from your Wingman page first."
    }

    private func connect(_ link: ConnectLink?) {
        guard let link else { return }
        checking = true
        note = ""
        Task {
            defer { checking = false }
            if await links.connect(link) { onDone() }
        }
    }
}

extension ConnectLink {
    init?(url: String, token: String) {
        let u = url.trimmingCharacters(in: .whitespacesAndNewlines), t = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !u.isEmpty, !t.isEmpty else { return nil }
        self.url = u
        self.token = t
    }
}

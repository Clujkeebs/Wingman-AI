// Any mailbox: the address, and an app password you make on your provider's own page. AOL, Yahoo, iCloud, Gmail and others,
// or a server of your own. The password goes straight to your server and is never shown again.
import SwiftUI

struct MailForm: View {
    /// What your provider wants from you, as your server knows it.
    struct Guide: Equatable {
        let name: String, how: String, page: URL?, imap: String, smtp: String, known: Bool, no: String
        init(_ r: [String: Any]) {
            name = r["name"] as? String ?? ""; how = r["how"] as? String ?? ""; page = (r["page"] as? String).flatMap { $0.isEmpty ? nil : URL(string: $0) }
            imap = r["imap"] as? String ?? ""; smtp = r["smtp"] as? String ?? ""; known = r["known"] as? Bool ?? false; no = r["no"] as? String ?? ""
        }
    }
    @ObservedObject private var services = Services.shared
    @Environment(\.openURL) private var openURL
    @Environment(\.dismiss) private var dismiss
    @State private var address = ""
    @State private var password = ""
    @State private var imap = ""
    @State private var smtp = ""
    @State private var guide: Guide?
    @State private var problem = ""
    @State private var note = ""
    @State private var busy = false
    @State private var again = 0
    @FocusState private var at: Field?
    private enum Field { case address, password }
    private var whole: Bool { address.range(of: #"^\S+@\S+\.[A-Za-z]{2,}$"#, options: .regularExpression) != nil }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                HStack(alignment: .top) {
                    Text(note.isEmpty ? "Connect your mail" : "Connected").headline1().fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 12)
                    Button { dismiss() } label: { RoundKey(icon: "xmark", size: 44) }.buttonStyle(Pressed()).accessibilityLabel("Close")
                }
                if note.isEmpty { form } else {
                    Text(note).font(.title3.weight(.medium)).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                    Button { dismiss(); Stage.shared.show(.mail) } label: { QuietLabel(text: "Open Mail", filled: true) }.buttonStyle(Pressed())
                }
            }
            .padding(28).frame(maxWidth: 560, alignment: .leading).frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively).background(Palette.room.ignoresSafeArea()).foregroundStyle(Palette.ink).tint(Palette.signal)
        .task(id: address + " \(again)") { await ask() }
        .onAppear { if Fixture.on { address = "sam@aol.example" } else { at = .address } }
        .interactiveDismissDisabled(busy)
    }
    @ViewBuilder private var form: some View {
        Text("I read what comes in and write the answers ahead. Nothing goes out without your tap.").font(.body).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
        plate { TextField("", text: $address, prompt: hint("Your mail address")).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.emailAddress).textContentType(.username).focused($at, equals: .address).submitLabel(.next).onSubmit { at = .password } }
            .accessibilityLabel("Your mail address")
        if let guide, whole {
            if !guide.no.isEmpty {
                Text(guide.no).font(.callout.weight(.medium)).fixedSize(horizontal: false, vertical: true)
                Button { dismiss(); services.later("outlook") } label: { QuietLabel(text: "Connect Outlook", filled: true) }.buttonStyle(Pressed())
            } else { password(guide) }
        }
        if !problem.isEmpty { Text(problem).font(.callout.weight(.semibold)).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
        if guide == nil, whole, !problem.isEmpty { Button { problem = ""; again += 1 } label: { QuietLabel(text: "Try again") }.buttonStyle(Pressed()) }
    }
    @ViewBuilder private func password(_ g: Guide) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(g.how).font(.callout).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            if let page = g.page { Button { openURL(page) } label: { QuietLabel(text: "Open \(g.name)") }.buttonStyle(Pressed()) }
        }
        plate { SecureField("", text: $password, prompt: hint("App password")).textContentType(.password).focused($at, equals: .password).submitLabel(.go).onSubmit(connect) }.accessibilityLabel("App password")
        if !g.known {
            plate { TextField("", text: $imap, prompt: hint(g.imap)).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL) }.accessibilityLabel("Server for reading")
            plate { TextField("", text: $smtp, prompt: hint(g.smtp)).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL) }.accessibilityLabel("Server for sending")
        }
        Button(action: connect) {
            HStack(spacing: 12) { if busy { Spinner(color: Palette.buttonText) }; Text(busy ? "Signing in" : "Connect").font(.title3.weight(.semibold)) }
                .foregroundStyle(Palette.buttonText).padding(.horizontal, 32).frame(minHeight: 58).background(Palette.button, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed()).disabled(busy || password.isEmpty)
    }
    private func hint(_ s: String) -> Text { Text(s).foregroundStyle(Palette.ink2) }
    private func plate<Inside: View>(@ViewBuilder _ field: () -> Inside) -> some View {
        field().font(.body.weight(.medium)).padding(.horizontal, 20).frame(minHeight: 54).background(Palette.raised, in: Capsule())
    }

    /// Asks your server about this address, a moment after you stop typing.
    private func ask() async {
        guard whole else { guide = nil; return }
        if Fixture.on { guide = Guide(["name": "AOL", "how": "Under Account Security, tap Create app password and name it Wingman.", "page": "https://login.aol.com", "known": true]); return }
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled, let q = address.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return }
        do {
            let r = try await SharedConfig.get("/v1/mailbox?address=" + q) as? [String: Any] ?? [:]
            if !Task.isCancelled { withAnimation(Spring.soft) { guide = Guide(r) }; problem = "" }
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
    private func connect() {
        guard !busy, whole, !password.isEmpty, !Fixture.on else { return }
        busy = true; problem = ""; at = nil
        var body: [String: Any] = ["address": address.trimmingCharacters(in: .whitespaces), "password": password]
        if !imap.isEmpty { body["imap"] = imap }
        if !smtp.isEmpty { body["smtp"] = smtp }
        Task {
            defer { busy = false }
            do {
                let r = try await SharedConfig.post("/v1/mailbox", body, timeout: 90)
                password = ""; Haptics.tick()
                note = r["sends"] as? Bool == false ? "I’m reading your mail now. This server isn’t allowed to send mail itself, so finished replies go into your Drafts and you send them from your mail app." : "I’m reading your mail now. The first replies are ready in a few minutes."
                await services.load()
                await HomeFeed.shared.load()
            } catch { problem = error.localizedDescription }
        }
    }
}

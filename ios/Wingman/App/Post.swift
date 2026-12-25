// Mail that is already answered. Each one is a line on what they want and a finished reply in your own way of writing: read it,
// change it, send it. Send waits a few seconds, so it can be taken back. Under it, what was promised by you and to you.
import SwiftUI

struct Letter: Identifiable, Equatable {
    let thread: String, who: String, subject: String, summary: String, draft: String, ask: String, to: String, sending: Bool, at: Date
    var id: String { thread }
    init?(_ r: [String: Any]) {
        guard let thread = r["thread"] as? String, let who = r["who"] as? String else { return nil }
        self.thread = thread; self.who = who
        subject = r["subject"] as? String ?? ""; summary = r["summary"] as? String ?? ""; draft = r["draft"] as? String ?? ""; ask = r["ask"] as? String ?? ""; to = r["to"] as? String ?? ""
        sending = r["state"] as? String == "sending"
        at = (r["at"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } ?? Date()
    }
}

struct Promise: Identifiable, Equatable {
    let id: Int, mine: Bool, who: String, what: String, due: String, quote: String, kept: Bool
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? Int, let what = r["what"] as? String else { return nil }
        self.id = id; self.what = what; mine = r["owes"] as? String == "me"; who = r["who"] as? String ?? ""
        due = r["due"] as? String ?? ""; quote = r["quote"] as? String ?? ""; kept = r["state"] as? String == "open"
    }
    /// "Fri 26 Dec" from "2026-12-26".
    var day: String {
        guard let d = Self.reader.date(from: due) else { return "" }
        return d.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))
    }
    private static let reader: DateFormatter = { let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX"); return f }()
}

@MainActor
final class Post: ObservableObject {
    static let shared = Post()
    @Published var linked = false
    @Published var problem = ""
    @Published var letters: [Letter] = []
    @Published var owed: [Promise] = []
    @Published var looking = false
    /// When a letter that was just sent really goes out.
    @Published var leaves: [String: Date] = [:]
    @Published var busy: Set<String> = []
    /// Your own changes to a draft, not sent yet.
    var edited: [String: String] = [:]

    func load(look: Bool = false) async {
        guard !Fixture.on, SharedConfig.configured else { return }
        if look { looking = true }
        defer { if look { looking = false } }
        do { take(try await SharedConfig.get("/v1/mail" + (look ? "?look=1" : ""), timeout: look ? 120 : 20) as? [String: Any] ?? [:]) }
        catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
    func take(_ r: [String: Any]) {
        guard let rows = r["mails"] as? [[String: Any]] else { return }
        let now = rows.compactMap(Letter.init), due = (r["owed"] as? [[String: Any]] ?? []).compactMap(Promise.init)
        withAnimation(Spring.answer) {
            if now != letters { letters = now }
            if due != owed { owed = due }
        }
        linked = r["linked"] as? Bool ?? linked; problem = r["problem"] as? String ?? ""
        leaves = leaves.filter { l in now.contains { $0.thread == l.key && $0.sending } }
        edited = edited.filter { e in now.contains { $0.thread == e.key } }
    }
    private func ask(_ path: String, _ body: [String: Any] = [:], for thread: String) async {
        guard !Fixture.on else { return }
        busy.insert(thread)
        defer { busy.remove(thread) }
        do {
            let r = try await SharedConfig.post(path, body)
            if let until = r["until"] as? Double { leaves[thread] = Date(timeIntervalSince1970: until / 1000) }
            take(r)
        } catch { Brain.shared.notice = error.localizedDescription; await load() }
    }
    func send(_ l: Letter) {
        Haptics.tick()
        let text = edited[l.thread]
        leaves[l.thread] = Date().addingTimeInterval(8)
        Task { await ask("/v1/mail/\(l.thread)/send", text.map { ["text": $0] } ?? [:], for: l.thread) }
    }
    func back(_ l: Letter) { Haptics.tick(); leaves[l.thread] = nil; Task { await ask("/v1/mail/\(l.thread)/back", for: l.thread) } }
    /// In your words: "yes, but at one", or the fact that was missing.
    func change(_ l: Letter, _ say: String) { edited[l.thread] = nil; Task { await ask("/v1/mail/\(l.thread)/change", ["say": say], for: l.thread) } }
    func done(_ l: Letter) { Haptics.tick(); withAnimation(Spring.answer) { letters.removeAll { $0.thread == l.thread } }; Task { await ask("/v1/mail/\(l.thread)/done", for: l.thread) } }
    func settle(_ p: Promise, _ how: String) { Haptics.tick(); if how != "keep" { withAnimation(Spring.answer) { owed.removeAll { $0.id == p.id } } }; Task { await ask("/v1/owed/\(p.id)/\(how)", for: "owed\(p.id)") } }
}

// MARK: - The room

struct MailRoom: View {
    let page: Page
    @ObservedObject private var post = Post.shared
    @State private var open: String?

    var body: some View {
        CornerPage(title: "Mail", page: page) {
            Button { Task { await post.load(look: true) } } label: { RoundKey(icon: "arrow.clockwise", busy: post.looking) }.buttonStyle(Pressed()).disabled(post.looking).accessibilityLabel("Look for new mail")
        } content: {
            if !post.problem.isEmpty { Text(post.problem).font(.callout).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
            if !post.linked, !Fixture.on { link }
            else if post.letters.isEmpty { Text(post.looking ? "Reading your mail" : "Nobody is waiting for an answer.").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2) }
            VStack(alignment: .leading, spacing: 12) {
                ForEach(post.letters) { l in
                    LetterBlock(letter: l, open: (open ?? post.letters.first?.thread) == l.thread) { withAnimation(Spring.answer) { open = l.thread } }
                }
            }
            promises("You promised", post.owed.filter(\.mine))
            promises("Promised to you", post.owed.filter { !$0.mine })
        }
        .task { await post.load() }
    }
    private var link: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("I read what comes in, write the answers the way you write, and you tap Send. Nothing goes out without that tap.").font(.title3.weight(.medium)).fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 10) {
                Button { Stage.shared.connect("gmail") } label: { QuietLabel(text: "Connect Gmail", filled: true) }
                Button { Stage.shared.connect("mailbox") } label: { QuietLabel(text: "Other mail") }
            }
            .buttonStyle(Pressed())
        }
    }
    @ViewBuilder private func promises(_ title: String, _ list: [Promise]) -> some View {
        if !list.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).headline3().padding(.bottom, 4).accessibilityAddTraits(.isHeader)
                ForEach(list) { p in PromiseRow(promise: p) }
            }
            .padding(.top, 8)
        }
    }
}

struct PromiseRow: View {
    let promise: Promise
    @ObservedObject private var post = Post.shared
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Button { post.settle(promise, "done") } label: { TickMark(on: false).frame(width: 44, height: 44).contentShape(Rectangle()) }.buttonStyle(.plain).padding(.leading, -10).padding(.top, -4).accessibilityLabel("Done: \(promise.what)")
            VStack(alignment: .leading, spacing: 2) {
                Text(promise.what).font(.body.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                Text([promise.who, promise.day].filter { !$0.isEmpty }.joined(separator: ", ")).font(.subheadline).foregroundStyle(Palette.ink2)
                if !promise.quote.isEmpty { Text("“\(promise.quote)”").font(.footnote).foregroundStyle(Palette.ink2).lineLimit(2) }
            }
            .padding(.top, 6)
            Spacer(minLength: 0)
            if !promise.kept { Button { post.settle(promise, "keep") } label: { QuietLabel(text: "Remind me") }.buttonStyle(Pressed()) }
        }
        .contextMenu { Button("Not a promise", systemImage: "xmark") { post.settle(promise, "drop") } }
    }
}

/// One letter, on white paper. Folded it is a line.
struct LetterBlock: View {
    let letter: Letter
    var open = true
    var unfold: () -> Void = {}
    @ObservedObject private var post = Post.shared
    @State private var text = ""
    @State private var say = ""
    @State private var changing = false
    @FocusState private var writing: Bool
    private var busy: Bool { post.busy.contains(letter.thread) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Button(action: unfold) {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(letter.who).headline3().lineLimit(1)
                        Spacer(minLength: 8)
                        Text(WingmanTalk.moment(letter.at)).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(1)
                    }
                    Text(letter.summary.isEmpty ? letter.subject : letter.summary).font(.callout).foregroundStyle(Palette.ink2).multilineTextAlignment(.leading).lineLimit(open ? nil : 2).fixedSize(horizontal: false, vertical: true)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain).allowsHitTesting(!open)
            if letter.sending || post.leaves[letter.thread] != nil { leaving }
            else if open { if letter.draft.isEmpty { missing } else { reply } }
        }
        .padding(20).frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.raised, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .contextMenu { Button("No reply needed", systemImage: "checkmark") { post.done(letter) } }
        .onChange(of: letter.draft, initial: true) { _, now in if post.edited[letter.thread] == nil { text = now } else { text = post.edited[letter.thread] ?? now } }
        .onChange(of: writing) { _, on in Stage.shared.cornerTyping = on }
    }
    private var reply: some View {
        VStack(alignment: .leading, spacing: 14) {
            TextField("Your reply", text: $text, axis: .vertical).focused($writing).lineLimit(1...16).font(.body).lineSpacing(3)
                .padding(.leading, 16).overlay(alignment: .leading) { Capsule().fill(Palette.accent).frame(width: 3) }
                .onChange(of: text) { _, now in post.edited[letter.thread] = now == letter.draft ? nil : now }
            // A name can say anything. This is where it really goes.
            if !letter.to.isEmpty { Text("Goes to \(letter.to)").font(.footnote).foregroundStyle(Palette.ink2).lineLimit(1).truncationMode(.middle) }
            if changing { sayIt("Say what should be different", "Change it") } else {
                HStack(spacing: 10) {
                    Button { writing = false; post.send(letter) } label: { QuietLabel(text: "Send", filled: true) }.disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    Button { withAnimation(Spring.answer) { changing = true } } label: { QuietLabel(text: "Change it") }.disabled(busy)
                    if busy { Spinner().padding(.leading, 6) }
                }
                .buttonStyle(Pressed())
            }
        }
    }
    private var missing: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !letter.ask.isEmpty { Text(letter.ask).font(.body.weight(.semibold)).fixedSize(horizontal: false, vertical: true) }
            sayIt("A few words are enough", "Write it")
        }
    }
    private func sayIt(_ hint: String, _ button: String) -> some View {
        HStack(alignment: .bottom, spacing: 10) {
            TextField(hint, text: $say, prompt: Text(hint).foregroundStyle(Palette.ink2), axis: .vertical).focused($writing).lineLimit(1...4).submitLabel(.send).padding(.horizontal, 16).padding(.vertical, 11)
                .background(Palette.card, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                .onChange(of: say) { _, t in if t.hasSuffix("\n") { say = String(t.dropLast()); hand() } }
            if say.isEmpty, !busy {
                // Said out loud, it goes to Wingman with the letter it is about.
                Button { writing = false; Stage.shared.listen(for: nil, before: "About my reply to \(letter.who): ") } label: { Image(systemName: "mic.fill").font(.body.weight(.semibold)).foregroundStyle(Palette.buttonText).frame(width: 44, height: 44).background(Palette.button, in: Circle()) }.buttonStyle(Pressed()).accessibilityLabel("Say it")
            } else { Button(action: hand) { QuietLabel(text: busy ? "Writing" : button, filled: true) }.buttonStyle(Pressed()).disabled(busy) }
        }
    }
    private func hand() {
        let t = say.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        say = ""; writing = false
        withAnimation(Spring.answer) { changing = false }
        post.change(letter, t)
    }
    /// The few seconds in which it can be taken back, as a line that runs out.
    private var leaving: some View {
        let end = post.leaves[letter.thread] ?? Date()
        return HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Sending").font(.body.weight(.semibold))
                if end > Date() { ProgressView(timerInterval: end.addingTimeInterval(-8)...end, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() }).tint(Palette.accent) }
            }
            Button { post.back(letter) } label: { QuietLabel(text: "Undo", filled: true) }.buttonStyle(Pressed()).disabled(end < Date())
        }
    }
}

/// The same letter under an answer in the talk.
struct MailCard: View {
    let thread: String
    @ObservedObject private var post = Post.shared
    var body: some View {
        Group {
            if let l = post.letters.first(where: { $0.thread == thread }) { LetterBlock(letter: l) }
            else { Text("That mail is taken care of.").font(.callout).foregroundStyle(Palette.ink2) }
        }
        .task { if !post.letters.contains(where: { $0.thread == thread }) { await post.load() } }
    }
}

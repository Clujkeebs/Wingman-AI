// The people you let onto your server. Each gets a Wingman of their own; you never see what is in it.
import SwiftUI

struct Guest: Identifiable, Equatable {
    let id: Int, name: String, joined: Date?, last: Date?, blocked: Bool
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? Int, let name = r["name"] as? String else { return nil }
        func moment(_ key: String) -> Date? { (r[key] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } }
        self.id = id; self.name = name; joined = moment("joined"); last = moment("last"); blocked = (r["blocked"] as? Int ?? 0) != 0
    }
    func state(_ now: Date) -> String {
        if blocked { return "Paused" }
        guard joined != nil else { return "Invited" }
        guard let last else { return "Joined" }
        return now.timeIntervalSince(last) < 120 ? "Here now" : "Last here " + last.formatted(.relative(presentation: .named))
    }
}

struct PeopleView: View {
    @State private var list: [Guest] = []
    @State private var name = ""
    @State private var link: URL?
    @State private var invited = ""
    @State private var problem = ""
    @State private var leaving: Guest?
    private var clean: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Listing {
            Section {
                HStack {
                    TextField("Their name", text: $name).submitLabel(.done).onSubmit(invite)
                    Button("Invite", action: invite).buttonStyle(.borderless).disabled(clean.isEmpty)
                }
                if let link { ShareLink("Send \(invited) the link", item: link) }
                if !problem.isEmpty { Text(problem).font(.callout).foregroundStyle(Palette.bad) }
            } header: { Text("Invite someone") } footer: { Footnote("The link works once, for two weeks. They need the app too, and bring their own AI. Your plan, accounts, memory and iPad stay yours, and you can’t see theirs.") }
            if !list.isEmpty { Section("On your server") { ForEach(list) { g in row(g) } } }
        }
        .navigationTitle("People").navigationBarTitleDisplayMode(.inline)
        .task { await load() }.refreshable { await load() }
        .confirmationDialog("Remove \(leaving?.name ?? "")?", isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }), titleVisibility: .visible) {
            Button("Remove", role: .destructive) { if let g = leaving { remove(g) } }
        } message: { Text("Everything in their Wingman is deleted for good.") }
    }
    private func row(_ g: Guest) -> some View {
        LabeledContent(g.name, value: g.state(Date())).swipeActions(allowsFullSwipe: false) {
            Button("Remove", role: .destructive) { leaving = g }
            if g.joined != nil { Button(g.blocked ? "Resume" : "Pause") { run { try await SharedConfig.post("/v1/people/\(g.id)", ["blocked": !g.blocked]) } } }
        }
    }
    private func invite() {
        let who = clean
        guard !who.isEmpty else { return }
        run {
            let r = try await SharedConfig.post("/v1/people", ["name": who])
            link = (r["link"] as? String).flatMap { URL(string: $0) }; invited = who; name = ""
            return r
        }
    }
    private func remove(_ g: Guest) { leaving = nil; Task { do { try await SharedConfig.delete("/v1/people/\(g.id)"); await load() } catch { problem = error.localizedDescription } } }
    private func load() async { guard !Fixture.on else { return }; await take { try await SharedConfig.get("/v1/people") as? [String: Any] ?? [:] } }
    private func run(_ ask: @escaping () async throws -> [String: Any]) { Task { await take(ask) } }
    private func take(_ ask: () async throws -> [String: Any]) async {
        do { let r = try await ask(); list = (r["list"] as? [[String: Any]] ?? []).compactMap(Guest.init); problem = "" } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
}

/// For someone who was invited: their own data, and leaving.
struct MyAccountView: View {
    @State private var sure = false
    @State private var problem = ""
    var body: some View {
        Listing {
            Section {
                Button("Delete my Wingman", role: .destructive) { sure = true }
                if !problem.isEmpty { Text(problem).font(.callout).foregroundStyle(Palette.bad) }
            } footer: { Footnote("Your Wingman runs on the server of the person who invited you, separate from theirs. Deleting it removes your conversations, memory, agents, keys and sign-ins there at once.") }
        }
        .navigationTitle("My account").navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("Delete everything?", isPresented: $sure, titleVisibility: .visible) { Button("Delete", role: .destructive, action: leave) } message: { Text("This can’t be undone.") }
    }
    private func leave() {
        Task {
            do {
                try await SharedConfig.delete("/v1/me")
                Brain.shared.disconnect(); Relay.shared.stop(); Brain.shared.forgetAll()
                SharedConfig.token = ""
            } catch { problem = error.localizedDescription }
        }
    }
}

/// Nothing can answer yet: the first thing to set up.
struct FirstAiCard: View {
    var add: () -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Give Wingman a brain").font(.headline)
            Text("Add an AI you have a key for, like Claude, OpenAI or Gemini, or get a model that runs right here for free.").font(.subheadline).foregroundStyle(Palette.ink2)
            Button(action: add) { Text("Choose one").font(.headline).foregroundStyle(.white).frame(maxWidth: .infinity, minHeight: 44).background(Palette.button, in: Capsule()).contentShape(Capsule()) }.buttonStyle(.plain)
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).plate()
    }
}

// Wingman on your Mac or PC, in a browser. A computer comes in with the six digits it shows, said to Wingman or typed here, and goes
// again from here.
import SwiftUI

struct ComputerItem: Identifiable, Equatable {
    let id: Int, name: String, last: Date?
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? Int, let name = r["name"] as? String else { return nil }
        self.id = id; self.name = name
        last = (r["last"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
    }
    func state(_ now: Date) -> String {
        guard let last else { return "Signed in" }
        // The server notes it once an hour, so anything newer is now.
        return now.timeIntervalSince(last) < 3700 ? "In use" : "Last here " + last.formatted(.relative(presentation: .named))
    }
    /// Six digits, however they were typed.
    static func code(_ typed: String) -> String? {
        let digits = typed.filter { $0.isASCII && $0.isNumber }
        return digits.count == 6 ? digits : nil
    }
}

struct ComputersPage: View {
    @State private var list: [ComputerItem] = []
    @State private var page = ""
    @State private var typed = ""
    @State private var problem = ""
    @State private var busy = false

    var body: some View {
        Listing {
            Section {
                HStack {
                    TextField("Six digits", text: $typed).keyboardType(.numberPad).textContentType(.oneTimeCode).submitLabel(.done).onSubmit(connect)
                    Button("Connect", action: connect).buttonStyle(.borderless).disabled(busy || ComputerItem.code(typed) == nil)
                }
                if !problem.isEmpty { Text(problem).font(.callout).foregroundStyle(Palette.bad) }
            } header: { Text("Connect a computer") } footer: { Footnote(how) }
            if !list.isEmpty { Section("Signed in") { ForEach(list) { c in row(c) } } }
        }
        .navigationTitle("Computers").titled()
        .task { await take { try await SharedConfig.get("/v1/doors") as? [String: Any] ?? [:] } }
    }
    private var how: String {
        let at = page.isEmpty ? "your server’s address with /app" : page
        return "Open \(at) in a browser on your Mac or PC. It shows six digits. Type them here, or say “connect my computer” and the digits."
    }
    private func row(_ c: ComputerItem) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(c.name)
                Text(c.state(Date())).font(.footnote).foregroundStyle(Palette.ink2)
            }
            Spacer(minLength: 8)
            Button("Sign out") { out(c) }.buttonStyle(.borderless).accessibilityLabel("Sign out \(c.name)")
        }
    }
    private func connect() {
        guard !busy, let code = ComputerItem.code(typed) else { return }
        busy = true
        Task {
            await take { try await SharedConfig.post("/v1/doors", ["code": code]) }
            if problem.isEmpty { typed = ""; Haptics.tick() }
            busy = false
        }
    }
    private func out(_ c: ComputerItem) {
        Task {
            do { try await SharedConfig.delete("/v1/doors/\(c.id)"); list.removeAll { $0.id == c.id }; problem = "" } catch { problem = error.localizedDescription }
        }
    }
    private func take(_ ask: () async throws -> [String: Any]) async {
        guard !Fixture.on else { return }
        do {
            let r = try await ask()
            list = (r["list"] as? [[String: Any]] ?? []).compactMap(ComputerItem.init)
            page = (r["page"] as? String ?? "").replacing("https://", with: "")
            problem = ""
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
}

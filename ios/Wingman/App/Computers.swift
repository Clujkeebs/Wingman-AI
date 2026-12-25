// Wingman on your Mac or PC, in a browser. A computer comes in with the six digits it shows, said to Wingman or typed here, and goes
// again from here.
import SwiftUI

struct ComputerItem: Identifiable, Equatable {
    let id: Int, name: String, last: Date?
    /// The small program there, which lets Wingman use the computer itself. On: it is there right now.
    let helper: Bool, on: Bool
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? Int, let name = r["name"] as? String else { return nil }
        self.id = id; self.name = name
        helper = r["helper"] as? Bool ?? false; on = r["on"] as? Bool ?? false
        last = (r["last"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
    }
    func state(_ now: Date) -> String {
        if helper { return on ? "Wingman can use it" : "Wingman can use it when it’s on" }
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
            if !list.isEmpty {
                Section { ForEach(list) { c in row(c) } } header: { Text("Signed in") } footer: { Footnote(uses) }
            }
        }
        .navigationTitle("Computers").titled()
        .task { await take { try await SharedConfig.get("/v1/doors") as? [String: Any] ?? [:] } }
    }
    private var how: String {
        let at = page.isEmpty ? "your server’s address with /app" : page
        return "Open \(at) in a browser on your Mac or PC. It shows six digits. Type them here, or say “connect my computer” and the digits."
    }
    private var uses: String {
        list.contains(where: \.helper) ? "Say “open Figma on my computer”, “send me the invoice PDF from my computer”, “click Export in Figma on my computer” or “lock my computer at 11”."
            : "Wingman can also use the computer itself: open things, find files, send them here. Set that up on the computer, under Settings, Computers."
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
        if Fixture.on { list = Fixture.computers.compactMap(ComputerItem.init); page = "your-server.example/app"; return }
        do {
            let r = try await ask()
            list = (r["list"] as? [[String: Any]] ?? []).compactMap(ComputerItem.init)
            page = (r["page"] as? String ?? "").replacing("https://", with: "")
            problem = ""
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
}

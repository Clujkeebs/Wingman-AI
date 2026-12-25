// Tact is what holds Wingman together: who you are, what you asked every AI for, and what is still open. Without it Wingman has
// nobody to work for, so signing in is the first page. Signed in, it has a room of its own.
import SwiftUI

struct TactAsk: Identifiable, Equatable {
    let id: String, text: String, detail: String, project: String
    /// Only you can do it.
    let yours: Bool
}
struct TactJob: Identifiable, Equatable { let id: String, goal: String, project: String, at: Date? }
struct TactMemo: Identifiable, Equatable { let id: String, row: Int?, text: String, kind: String }

@MainActor
final class TactDesk: ObservableObject {
    static let shared = TactDesk()
    /// Wingman waits for the sign-in and does nothing before it.
    @Published var needed = false
    @Published var linked = false
    /// Tact's own words when the plan is used up.
    @Published var limited = ""
    @Published var plan = ""
    @Published var yours: [TactAsk] = []
    @Published var open: [TactAsk] = []
    @Published var jobs: [TactJob] = []
    @Published var memos: [TactMemo] = []
    @Published var problem = ""
    @Published var busy = ""
    @Published var fresh = false
    /// For the first screen, before the room was opened.
    @Published var count = 0

    /// The few numbers /v1/home brings.
    func brief(_ r: [String: Any]?) {
        guard let r else { return } // an older server
        let must = r["needed"] as? Bool ?? false, on = r["linked"] as? Bool ?? false
        let n = (r["open"] as? Int ?? 0) + (r["yours"] as? Int ?? 0) + (r["jobs"] as? Int ?? 0), full = r["limited"] as? String ?? ""
        if needed != must { withAnimation(Spring.room) { needed = must } }
        if linked != on { linked = on }
        if count != n { count = n }
        if limited != full { limited = full }
    }
    func load(fresh now: Bool = false) async {
        guard !Fixture.on, SharedConfig.configured else { return }
        if now { fresh = true }
        defer { if now { fresh = false } }
        do { take(try await SharedConfig.get("/v1/tact" + (now ? "?fresh=1" : ""), timeout: 60) as? [String: Any] ?? [:]); problem = "" }
        catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
    func take(_ r: [String: Any]) {
        guard r["linked"] != nil else { return }
        func rows(_ k: String) -> [[String: Any]] { r[k] as? [[String: Any]] ?? [] }
        func word(_ d: [String: Any], _ k: String) -> String { d[k] as? String ?? "" }
        func ask(_ d: [String: Any], _ mine: Bool) -> TactAsk? { word(d, "id").isEmpty ? nil : TactAsk(id: word(d, "id"), text: word(d, "ask"), detail: word(d, "needs"), project: word(d, "project"), yours: mine) }
        withAnimation(Spring.answer) {
            linked = r["linked"] as? Bool ?? false; limited = word(r, "limited")
            yours = rows("owed").map { TactAsk(id: word($0, "id"), text: word($0, "what"), detail: [word($0, "why"), word($0, "how")].filter { !$0.isEmpty }.joined(separator: " "), project: "", yours: true) } + rows("waiting").compactMap { ask($0, true) }
            open = rows("open").compactMap { ask($0, false) }
            jobs = rows("jobs").map { TactJob(id: word($0, "name"), goal: word($0, "goal"), project: word($0, "project"), at: try? Date(word($0, "saved_at"), strategy: .iso8601)) }
            memos = rows("memories").map { TactMemo(id: word($0, "id"), row: $0["id"] as? Int, text: word($0, "text"), kind: word($0, "kind")) }.enumerated().map { i, m in TactMemo(id: m.row.map(String.init) ?? "n\(i)", row: m.row, text: m.text, kind: m.kind) }
        }
        if let u = r["usage"] as? [String: Any] {
            let left = u["remaining"] as? Int ?? 0
            plan = u["unlimited"] as? Bool == true ? "" : "\(left) of \(u["limit"] as? Int ?? 0) left this month"
        }
    }
    private func run(_ id: String, _ work: @escaping () async throws -> Void) {
        guard busy.isEmpty, !Fixture.on else { return }
        busy = id; problem = ""
        Task { defer { busy = "" }; do { try await work() } catch { problem = error.localizedDescription } }
    }
    /// Another AI stopped here. A helper goes on from that point.
    func take(ask: TactAsk) { run(ask.id) { [self] in try await goOn(["ask": ask.id]) } }
    func take(job: TactJob) { run(job.id) { [self] in try await goOn(["job": job.id]) } }
    private func goOn(_ body: [String: Any]) async throws {
        let r = try await SharedConfig.post("/v1/tact/take", body)
        await HomeFeed.shared.load()
        if let slug = r["agent"] as? String { Stage.shared.go(.agent(slug)) }
    }
    func settle(_ a: TactAsk, _ how: String) {
        Haptics.tick()
        run(a.id) { [self] in
            withAnimation(Spring.answer) { yours.removeAll { $0.id == a.id }; open.removeAll { $0.id == a.id } }
            do { take(try await SharedConfig.post("/v1/tact/settle", ["id": a.id, "how": how])) } catch { await load(); throw error }
        }
    }
    func keep(_ text: String) { run("keep") { [self] in take(try await SharedConfig.post("/v1/tact/keep", ["text": text])) } }
    func forget(_ m: TactMemo) {
        guard let row = m.row else { return }
        withAnimation(Spring.answer) { memos.removeAll { $0.id == m.id } }
        run(m.id) { [self] in try await SharedConfig.delete("/v1/memory/\(row)"); await load() }
    }
}

// MARK: - The door

/// The first page until you are signed in. One thing to do, and what it is for.
struct TactDoor: View {
    let page: Page
    @ObservedObject private var services = Services.shared
    private var busy: Bool { services.busy == "tact" }
    var body: some View {
        let kin = Kin.wing, low = page.height < 640
        ScrollView {
            VStack(alignment: .leading, spacing: low ? 24 : 36) {
                Mark(art: .wings, kin: .wing, size: low ? 72 : 104, behind: kin.room).padding(.bottom, low ? 0 : 12)
                VStack(alignment: .leading, spacing: 14) {
                    Text("Sign in with Tact").giant(page.width < 500 ? 44 : 60).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                    Text("Tact remembers who you are, what you’re building and what you asked for, across every AI you use. Wingman works from it, so it knows you from the first minute.").font(.title3.weight(.medium)).foregroundStyle(kin.roomText2).fixedSize(horizontal: false, vertical: true)
                }
                if !services.problem.isEmpty { Text(services.problem).font(.callout.weight(.semibold)).fixedSize(horizontal: false, vertical: true) }
                Button { Haptics.tick(); Task { await services.link("tact") } } label: {
                    HStack(spacing: 12) {
                        if busy { Spinner(color: kin.roomButtonText) }
                        Text(busy ? "Opening Tact" : "Sign in").font(.title3.weight(.semibold))
                    }
                    .foregroundStyle(kin.roomButtonText).padding(.horizontal, 36).frame(minHeight: 62).background(kin.roomButton, in: Capsule()).contentShape(Capsule())
                }
                .buttonStyle(Pressed()).disabled(busy)
                Text("No account yet? The same page makes you one.").font(.subheadline).foregroundStyle(kin.roomText2)
            }
            .frame(maxWidth: 620, alignment: .leading).padding(.horizontal, page.wide ? 72 : 28).padding(.vertical, 48).frame(maxWidth: .infinity, minHeight: page.height, alignment: .leading)
        }
        .scrollBounceBehavior(.basedOnSize).foregroundStyle(kin.roomText)
        .background { ZStack { kin.room; RoomArt(art: .wings, kin: kin) }.ignoresSafeArea() }
    }
}

// MARK: - Its room

struct TactRoom: View {
    let page: Page
    @ObservedObject private var desk = TactDesk.shared
    @State private var fact = ""
    @State private var all = false
    @FocusState private var writing: Bool

    var body: some View {
        CornerPage(title: "Tact", page: page) {
            Button { Task { await desk.load(fresh: true) } } label: { RoundKey(icon: "arrow.clockwise", busy: desk.fresh) }.buttonStyle(Pressed()).disabled(desk.fresh).accessibilityLabel("Ask Tact again")
        } content: {
            if !desk.problem.isEmpty { Text(desk.problem).font(.callout).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
            if !desk.limited.isEmpty { Text(Rich.text(desk.limited)).font(.callout).padding(18).frame(maxWidth: .infinity, alignment: .leading).background(Palette.raised, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)) }
            if !desk.yours.isEmpty { part("Only you can do", desk.yours) }
            if !desk.open.isEmpty { part("Still open", desk.open) }
            if !desk.jobs.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    heading("Left by your other AIs")
                    ForEach(desk.jobs) { j in
                        row(j.goal.isEmpty ? j.id : j.goal, [j.project, j.at.map { WingmanTalk.moment($0) } ?? ""].filter { !$0.isEmpty }.joined(separator: ", ")) { goOn(j.id) { desk.take(job: j) } }
                    }
                }
            }
            if desk.yours.isEmpty, desk.open.isEmpty, desk.jobs.isEmpty { Text("Nothing is open. What you ask any of your AIs for and doesn’t get finished shows up here.").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
            known
            if !desk.plan.isEmpty { Text(desk.plan).font(.footnote).foregroundStyle(Palette.ink2) }
        }
        .task { await desk.load() }
    }
    private func heading(_ s: String) -> some View { Text(s).headline3().padding(.bottom, 6).accessibilityAddTraits(.isHeader) }
    private func part(_ title: String, _ list: [TactAsk]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            heading(title)
            ForEach(list) { a in
                row(a.text, [a.detail, a.project].filter { !$0.isEmpty }.joined(separator: ", ")) {
                    if a.yours { Button { desk.settle(a, "done") } label: { QuietLabel(text: "Done") }.buttonStyle(Pressed()).disabled(!desk.busy.isEmpty) } else { goOn(a.id) { desk.take(ask: a) } }
                }
                .contextMenu {
                    Button("It is done", systemImage: "checkmark") { desk.settle(a, "done") }
                    if a.yours { Button("Give it to an agent", systemImage: "arrow.right.circle") { desk.take(ask: a) } }
                    Button("Not any more", systemImage: "xmark") { desk.settle(a, "dropped") }
                }
            }
        }
    }
    private func goOn(_ id: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { QuietLabel(text: desk.busy == id ? "Starting" : "Go on", filled: true) }.buttonStyle(Pressed()).disabled(!desk.busy.isEmpty)
    }
    private func row<B: View>(_ title: String, _ under: String, @ViewBuilder button: () -> B) -> some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.body.weight(.semibold)).lineLimit(4).fixedSize(horizontal: false, vertical: true)
                if !under.isEmpty { Text(under).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(3) }
            }
            .padding(.top, 10)
            Spacer(minLength: 8)
            button()
        }
        .padding(.vertical, 8).contentShape(Rectangle()).overlay(alignment: .bottom) { Rectangle().fill(Palette.line).frame(height: 1) }
    }
    private var known: some View {
        VStack(alignment: .leading, spacing: 0) {
            heading("What it knows about you")
            HStack(alignment: .bottom, spacing: 10) {
                TextField("Remember that I…", text: $fact, prompt: Text("Remember that I…").foregroundStyle(Palette.ink2), axis: .vertical).focused($writing).lineLimit(1...4).padding(.horizontal, 16).padding(.vertical, 11).background(Palette.raised, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                Button { let t = fact.trimmingCharacters(in: .whitespacesAndNewlines); fact = ""; writing = false; desk.keep(t) } label: { QuietLabel(text: desk.busy == "keep" ? "Saving" : "Save", filled: true) }.buttonStyle(Pressed()).disabled(fact.trimmingCharacters(in: .whitespacesAndNewlines).count < 3 || !desk.busy.isEmpty)
            }
            .padding(.bottom, 8)
            ForEach(all ? desk.memos : Array(desk.memos.prefix(8))) { m in
                Text(m.text).font(.body).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).padding(.vertical, 6).contentShape(Rectangle())
                    .overlay(alignment: .bottom) { Rectangle().fill(Palette.line).frame(height: 1) }
                    .contextMenu { if m.row != nil { Button("Forget it", systemImage: "trash", role: .destructive) { desk.forget(m) } } }
            }
            if desk.memos.count > 8, !all { Button("Show all \(desk.memos.count)") { withAnimation(Spring.answer) { all = true } }.font(.callout.weight(.semibold)).foregroundStyle(Palette.signal).buttonStyle(.plain).frame(minHeight: 44) }
        }
        .onChange(of: writing) { _, on in Stage.shared.cornerTyping = on }
    }
}

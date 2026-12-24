// Locking in: a stretch of time for one thing. The server keeps the time and holds back small news; this is what you see.
import SwiftUI

struct LockState: Equatable {
    var on = false, goal = "", watching = false
    var started = Date.distantPast, until = Date.distantPast
    var rest: Date?
    var slips = 0, streak = 0
    var today: TimeInterval = 0

    init() {}
    init?(_ row: [String: Any]?) {
        guard let row, let on = row["on"] as? Bool else { return nil }
        func moment(_ key: String) -> Date? { (row[key] as? Double).flatMap { $0 > 0 ? Date(timeIntervalSince1970: $0 / 1000) : nil } }
        self.on = on
        goal = row["goal"] as? String ?? ""
        watching = row["watching"] as? Bool ?? false
        started = moment("started") ?? .distantPast; until = moment("until") ?? .distantPast; rest = moment("rest")
        slips = row["slips"] as? Int ?? 0; streak = row["streak"] as? Int ?? 0
        today = (row["today"] as? Double ?? 0) / 1000
    }
    func resting(_ now: Date) -> Bool { rest.map { $0 > now } ?? false }
    /// How much of it is done, 0 to 1.
    func done(_ now: Date) -> Double {
        let all = until.timeIntervalSince(started)
        return all > 0 ? min(max(now.timeIntervalSince(started) / all, 0), 1) : 0
    }
    /// "2 h 10 min", "45 min".
    static func words(_ t: TimeInterval) -> String {
        let m = Int((t / 60).rounded())
        return m < 60 ? "\(m) min" : m % 60 == 0 ? "\(m / 60) h" : "\(m / 60) h \(m % 60) min"
    }
    /// What you have to show for it. Nothing is said about a day without any.
    var record: String {
        var parts: [String] = []
        if today >= 60 { parts.append(Self.words(today) + " today") }
        if streak > 1 { parts.append("\(streak) days in a row") }
        return parts.joined(separator: ", ")
    }
}

@MainActor
enum LockWork {
    static func send(_ what: String, minutes: Int? = nil, goal: String? = nil) {
        Haptics.tick()
        guard !Fixture.on else { return }
        var body: [String: Any] = ["do": what]
        if let minutes { body["minutes"] = minutes }
        if let goal { body["goal"] = goal }
        Task {
            do { if let now = LockState(try await SharedConfig.post("/v1/lock", body)) { withAnimation(Spring.soft) { HomeFeed.shared.lock = now } } }
            catch { Brain.shared.notice = "That didn’t reach Wingman. " + error.localizedDescription }
        }
    }
}

/// The time left as a ring that empties. In a break it stands still.
struct LockRing: View {
    let lock: LockState
    var width: CGFloat = 12
    var body: some View {
        TimelineView(.animation(minimumInterval: 1, paused: Fixture.on)) { context in
            RingArc(left: 1 - lock.done(Fixture.now ?? context.date), resting: lock.resting(Fixture.now ?? context.date), width: width)
        }
        .accessibilityHidden(true)
    }
}
private struct RingArc: View {
    let left: Double, resting: Bool, width: CGFloat
    private var colors: [Color] { resting ? [Palette.hold, Palette.hold] : [Palette.accentHi, Palette.accentDeep] }
    var body: some View {
        ZStack {
            Circle().stroke(Palette.line, lineWidth: width)
            Circle().trim(from: 0, to: left)
                .stroke(LinearGradient(colors: colors, startPoint: .top, endPoint: .bottom), style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
        .padding(width / 2)
    }
}

/// The time itself, counting down.
struct LockClock: View {
    let lock: LockState
    var body: some View {
        let now = Fixture.now ?? Date(), end = lock.resting(now) ? lock.rest ?? now : lock.until
        if Fixture.on { Text(LockState.words(end.timeIntervalSince(now))).monospacedDigit() }
        else { Text(timerInterval: now...max(now, end), countsDown: true).monospacedDigit() }
    }
}

/// On Home while you are locked in. Tap it for the quiet full screen.
struct LockCard: View {
    let lock: LockState
    var open: () -> Void
    private var resting: Bool { lock.resting(Fixture.now ?? Date()) }
    var body: some View {
        Button(action: open) {
            HStack(spacing: 16) {
                LockRing(lock: lock, width: 6).frame(width: 52, height: 52)
                VStack(alignment: .leading, spacing: 2) {
                    Text(resting ? "On a break" : lock.goal.isEmpty ? "Locked in" : lock.goal).font(.headline).lineLimit(2).multilineTextAlignment(.leading)
                    HStack(spacing: 4) { LockClock(lock: lock); Text("left") }.font(.subheadline).foregroundStyle(Palette.ink2)
                }
                Spacer(minLength: 0)
                Image(systemName: "arrow.up.left.and.arrow.down.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2).accessibilityHidden(true)
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle()).plate()
        }
        .buttonStyle(.plain).accessibilityHint("Opens the session")
    }
}

/// Nothing but the time and the one thing. Also where a session starts.
struct LockView: View {
    var close: () -> Void
    @ObservedObject private var feed = HomeFeed.shared
    @State private var goal = ""
    @State private var minutes = 50
    @FocusState private var typing: Bool
    private var lock: LockState { feed.lock }

    var body: some View {
        GeometryReader { geo in
            let page = Page(width: geo.size.width, height: geo.size.height)
            VStack(spacing: 0) {
                HStack {
                    Spacer()
                    Button(action: close) { Image(systemName: "xmark").font(.body.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                        .buttonStyle(.plain).accessibilityLabel("Close")
                }
                ScrollView {
                    Group { if lock.on { session(page) } else { start(page) } }
                        .frame(maxWidth: .infinity, minHeight: max(0, geo.size.height - 44 - 24))
                }
                .scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
            }
            .padding(.horizontal, page.gutter).padding(.bottom, 24)
        }
        .foregroundStyle(Palette.ink).background { Palette.page.ignoresSafeArea() }.tint(Palette.signal)
    }

    private func session(_ page: Page) -> some View {
        let resting = lock.resting(Fixture.now ?? Date()), size = min(page.width - 32, page.height - 300, 340)
        return VStack(spacing: 32) {
            ZStack {
                LockRing(lock: lock, width: 14)
                VStack(spacing: 4) {
                    LockClock(lock: lock).font(.system(size: 56, weight: .semibold, design: .rounded)).lineLimit(1).minimumScaleFactor(0.5)
                    Text(resting ? "of your break" : "left").font(.headline).foregroundStyle(Palette.ink2)
                }
                .padding(36)
            }
            .frame(width: max(180, size), height: max(180, size))
            VStack(spacing: 8) {
                Text(lock.goal.isEmpty ? "Locked in" : lock.goal).font(.title2.weight(.semibold)).multilineTextAlignment(.center)
                Text(notes).font(.subheadline).foregroundStyle(Palette.ink2).multilineTextAlignment(.center)
            }
            HStack(spacing: 8) {
                if !resting { action("5 min break") { LockWork.send("break", minutes: 5) } }
                action("10 min more") { LockWork.send("more", minutes: 10) }
                action("End") { LockWork.send("end") }
            }
        }
        .padding(.vertical, 16)
    }
    private var notes: String {
        let waits = "Small news waits until you’re done."
        let watch = lock.watching ? " Wingman speaks up when an app pulls you away." : ""
        return waits + watch + (lock.record.isEmpty ? "" : "\n" + lock.record)
    }
    private func action(_ title: String, _ run: @escaping () -> Void) -> some View {
        Button(action: run) { Text(title).font(.subheadline.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8).padding(.horizontal, 16).frame(minHeight: 44).background(Palette.card, in: Capsule()).contentShape(Capsule()) }
            .buttonStyle(.plain)
    }

    private func start(_ page: Page) -> some View {
        VStack(spacing: 24) {
            Text("What’s the one thing?").font(.title.weight(.semibold)).multilineTextAlignment(.center)
            TextField("Finish my essay", text: $goal).font(.title3).multilineTextAlignment(.center).focused($typing).submitLabel(.go).onSubmit(begin)
                .padding(.horizontal, 16).frame(minHeight: 52).background(Palette.card, in: Capsule())
            HStack(spacing: 8) { ForEach([25, 50, 90], id: \.self) { length($0) } }
            Button(action: begin) { Text("Lock in").font(.headline).foregroundStyle(.white).frame(maxWidth: .infinity, minHeight: 52).background(Palette.button, in: Capsule()).contentShape(Capsule()) }.buttonStyle(.plain)
            Text("Or just say “lock in for 50 minutes on my essay”." + (lock.record.isEmpty ? "" : "\n" + lock.record)).font(.footnote).foregroundStyle(Palette.ink2).multilineTextAlignment(.center)
        }
        .frame(maxWidth: 420).padding(.vertical, 16)
    }
    private func length(_ n: Int) -> some View {
        Button { minutes = n; Haptics.tick() } label: {
            Text("\(n) min").font(.subheadline.weight(.semibold)).foregroundStyle(minutes == n ? Color.white : Palette.ink).padding(.horizontal, 16).frame(minHeight: 44)
                .background(minutes == n ? Palette.button : Palette.card, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(.plain).accessibilityAddTraits(minutes == n ? .isSelected : [])
    }
    private func begin() { typing = false; LockWork.send("start", minutes: minutes, goal: goal.trimmingCharacters(in: .whitespacesAndNewlines)) }
}

/// Which apps count as a distraction, besides the usual ones.
struct LockApps: View {
    @State private var watch: [String] = []
    @State private var fine: [String] = []
    @State private var typed = ""
    @State private var problem = ""
    var body: some View {
        Listing {
            Section {
                ForEach(watch, id: \.self) { app in Text(app).swipeActions { Button("Remove", role: .destructive) { watch.removeAll { $0 == app }; save() } } }
                HStack {
                    TextField("App name", text: $typed).submitLabel(.done).onSubmit { add(&watch) }
                    Button("Watch") { add(&watch) }.disabled(name.isEmpty)
                    Button("Allow") { add(&fine) }.disabled(name.isEmpty)
                }
                .buttonStyle(.borderless)
            } header: { Text("Also watch") } footer: { Footnote("YouTube, TikTok, Instagram, X, Reddit, Netflix and others like them are watched already. An app you name in your goal is never in the way.") }
            if !fine.isEmpty {
                Section("Always fine") { ForEach(fine, id: \.self) { app in Text(app).swipeActions { Button("Remove", role: .destructive) { fine.removeAll { $0 == app }; save() } } } }
            }
            Section { } footer: { Footnote("The first time, Wingman only tells you. If you stay, or come back a third time, it takes you out of the app. This works while Wingman can use your apps.") }
            if !problem.isEmpty { Text(problem).foregroundStyle(Palette.bad) }
        }
        .navigationTitle("Locking in").navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }
    private var name: String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }
    private func add(_ list: inout [String]) { let n = name; guard !n.isEmpty else { return }; watch.removeAll { $0 == n }; fine.removeAll { $0 == n }; list.append(n); typed = ""; save() }
    private func load() async {
        guard !Fixture.on else { return }
        do { take(try await SharedConfig.get("/v1/lock") as? [String: Any]) } catch { problem = error.localizedDescription }
    }
    private func take(_ row: [String: Any]?) { let apps = row?["apps"] as? [String: Any]; watch = apps?["watch"] as? [String] ?? []; fine = apps?["fine"] as? [String] ?? []; problem = "" }
    private func save() {
        guard !Fixture.on else { return }
        let body: [String: Any] = ["do": "apps", "watch": watch, "fine": fine]
        Task { do { take(try await SharedConfig.post("/v1/lock", body)) } catch { problem = error.localizedDescription } }
    }
}

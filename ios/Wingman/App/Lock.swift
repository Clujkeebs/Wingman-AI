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
        if let goal { body["goal"] = String(goal.prefix(120)) }
        HomeFeed.shared.lockProblem = ""
        Task {
            do { if let now = LockState(try await SharedConfig.post("/v1/lock", body)) { withAnimation(Spring.soft) { HomeFeed.shared.lock = now } } }
            catch { HomeFeed.shared.lockProblem = "That didn’t reach Wingman. " + error.localizedDescription }
        }
    }
}

/// The time left as a disc that shrinks. In a break it stands still.
struct LockPie: View {
    let lock: LockState
    let left: Color, gone: Color
    var body: some View {
        TimelineView(.animation(minimumInterval: 1, paused: Fixture.on)) { context in
            let now = Fixture.now ?? context.date
            ZStack {
                Circle().fill(gone)
                Slice(part: CGFloat(1 - lock.done(now))).fill(left).opacity(lock.resting(now) ? 0.6 : 1)
            }
        }
        .accessibilityHidden(true)
    }
}
/// A slice that starts at the top and ends there when everything is over.
struct Slice: Shape {
    var part: CGFloat
    var animatableData: CGFloat { get { part } set { part = newValue } }
    func path(in r: CGRect) -> Path {
        let side = min(r.width, r.height), mid = CGPoint(x: r.midX, y: r.midY)
        guard part < 0.9995 else { return Path(ellipseIn: CGRect(x: mid.x - side / 2, y: mid.y - side / 2, width: side, height: side)) }
        var p = Path()
        p.move(to: mid)
        p.addArc(center: mid, radius: side / 2, startAngle: .degrees(270 - 360 * Double(part)), endAngle: .degrees(270), clockwise: false)
        p.closeSubpath()
        return p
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

/// The whole window is one thing: what you do, and the time left as a disc you can read from across the room.
struct LockRoom: View {
    let page: Page
    @EnvironmentObject var voice: Voice
    @EnvironmentObject var brain: Brain
    @ObservedObject private var feed = HomeFeed.shared
    @State private var goal = ""
    @State private var minutes = 50
    @FocusState private var typing: Bool
    private var lock: LockState { feed.lock }
    private var now: Date { Fixture.now ?? Date() }
    private var across: Bool { page.width > page.height && page.width >= 620 }
    private var listening: Bool { voice.mode == .command }

    var body: some View {
        let side = across ? min(page.height - 72, page.width * 0.44) : min(page.width - 2 * page.gutter, page.height * 0.42)
        let layout = across ? AnyLayout(HStackLayout(alignment: .center, spacing: 32)) : AnyLayout(VStackLayout(alignment: .center, spacing: 28))
        VStack(alignment: .leading, spacing: 0) {
            Button { Stage.shared.go(.wingman) } label: {
                Label(lock.on ? "Back to Wingman" : "Not now", systemImage: "chevron.left").font(.body.weight(.semibold)).padding(.trailing, 12).frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).foregroundStyle(Palette.ink2)
            layout {
                if !across { disc(max(140, side)).frame(maxWidth: .infinity) }
                Group { if listening { heard } else if lock.on { session } else { start } }.frame(maxWidth: across ? .infinity : 560, maxHeight: .infinity, alignment: across ? .leading : .topLeading)
                if across { disc(max(180, side)) }
            }
            .frame(maxHeight: .infinity)
        }
        .padding(.horizontal, across ? 40 : page.gutter).padding(.top, 20).padding(.bottom, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity).foregroundStyle(Palette.ink)
        .background { Palette.page.ignoresSafeArea() }
    }

    private func disc(_ side: CGFloat) -> some View {
        ZStack {
            if lock.on { LockPie(lock: lock, left: Palette.accent, gone: Palette.you) }
            else { Circle().fill(Palette.you); Slice(part: CGFloat(minutes) / 90).fill(Palette.accent).animation(Spring.room, value: minutes) }
        }
        .frame(width: side, height: side)
    }
    private var heard: some View { Text(voice.transcript.isEmpty ? "I’m listening" : voice.transcript).giant(across ? 52 : 36).fixedSize(horizontal: false, vertical: true) }

    private var session: some View {
        let resting = lock.resting(now)
        return ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Text(resting ? "On a break" : lock.goal.isEmpty ? "Locked in" : lock.goal).giant(across ? 60 : 40).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) { LockClock(lock: lock); Text(resting ? "of it left" : "left, until " + lock.until.formatted(date: .omitted, time: .shortened)) }.font(.title2.weight(.semibold))
                    Text(note).font(.callout).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                }
                HStack(spacing: 10) {
                    main("I’m done") { LockWork.send("end"); Stage.shared.go(.wingman) }
                    if resting { side("Back to it") { LockWork.send("resume") } } else { side("Break") { LockWork.send("break", minutes: 5) } }
                    side("10 more") { LockWork.send("more", minutes: 10) }
                }
                trouble
                talk
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize).defaultScrollAnchor(across ? .center : .top)
    }
    /// One quiet line: what is held back, and what it did for you.
    private var note: String {
        let held = feed.notices.filter { !$0.seen && !$0.sent }.count
        let waits = held == 0 ? "Small news waits until you’re done." : held == 1 ? "One thing is waiting. It isn’t urgent." : "\(held) things are waiting. None is urgent."
        return waits + (lock.record.isEmpty ? "" : " " + lock.record + ".")
    }

    private var start: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Text("What’s the one thing?").giant(across ? 56 : 38).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                TextField("", text: $goal, prompt: Text("Finish my essay").foregroundStyle(Palette.ink2)).font(.title2.weight(.semibold)).focused($typing).submitLabel(.go).onSubmit(begin)
                    .padding(.horizontal, 22).frame(minHeight: 60).background(Palette.you, in: Capsule()).accessibilityLabel("Your one thing")
                HStack(spacing: 10) { ForEach([25, 50, 90], id: \.self) { length($0) } }
                main("Lock in", wide: true, begin)
                trouble
                Text("You can also just say “lock in for 50 minutes on my essay, no Instagram”." + (lock.record.isEmpty ? "" : " " + lock.record + ".")).font(.callout).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: across ? 520 : .infinity, alignment: .leading)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize).defaultScrollAnchor(across ? .center : .top).scrollDismissesKeyboard(.interactively)
    }
    @ViewBuilder private var trouble: some View { if !feed.lockProblem.isEmpty { Text(feed.lockProblem).font(.callout) } }
    private var talk: some View {
        Button { listening ? voice.talk() : Stage.shared.listen(for: nil) } label: {
            HStack(spacing: 14) { Bars(level: voice.level, live: listening, color: Palette.ink); Text("Talk to Wingman").font(.body.weight(.semibold)) }
                .padding(.horizontal, 22).frame(minHeight: 56).background(Palette.you, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed()).padding(.top, 12)
    }
    private func main(_ title: String, wide: Bool = false, _ run: @escaping () -> Void) -> some View {
        Button(action: run) {
            Text(title).font(.title3.weight(.semibold)).lineLimit(1).foregroundStyle(Palette.buttonText).padding(.horizontal, 26).frame(maxWidth: wide ? .infinity : nil, minHeight: 58).background(Palette.button, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed())
    }
    private func side(_ title: String, _ run: @escaping () -> Void) -> some View {
        Button(action: run) { Text(title).font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8).padding(.horizontal, 20).frame(minHeight: 58).background(Palette.you, in: Capsule()).contentShape(Capsule()) }.buttonStyle(Pressed())
    }
    private func length(_ n: Int) -> some View {
        Button { minutes = n; Haptics.tick() } label: {
            Text("\(n) min").font(.body.weight(.semibold)).foregroundStyle(minutes == n ? Palette.buttonText : Palette.ink).padding(.horizontal, 20).frame(minHeight: 48).background(minutes == n ? Palette.button : Palette.you, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(Pressed()).accessibilityAddTraits(minutes == n ? .isSelected : [])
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
                    TextField("App name", text: $typed).submitLabel(.done).onSubmit { add(watched: true) }
                    Button("Watch") { add(watched: true) }.disabled(name.isEmpty)
                    Button("Allow") { add(watched: false) }.disabled(name.isEmpty)
                }
                .buttonStyle(.borderless)
            } header: { Text("Also watch") } footer: { Footnote("YouTube, TikTok, Instagram, X, Reddit, Netflix and others like them are watched already. An app you name in your goal is never in the way.") }
            if !fine.isEmpty {
                Section("Always fine") { ForEach(fine, id: \.self) { app in Text(app).swipeActions { Button("Remove", role: .destructive) { fine.removeAll { $0 == app }; save() } } } }
            }
            Section { } footer: {
                if DeviceControl.shared.taps { Footnote("The first time, Wingman only tells you. If you stay, or come back a third time, it takes you out of the app. For this Wingman has to see which app is in front, so it uses your screen while a session runs that names an app to stay out of.") }
                else { Footnote("Wingman can’t see here which app is in front. It keeps the time and holds small news back.") }
            }
            if !problem.isEmpty { Text(problem).foregroundStyle(Palette.bad) }
        }
        .navigationTitle("Locking in").titled()
        .task { await load() }
    }
    private var name: String { typed.trimmingCharacters(in: .whitespacesAndNewlines) }
    private func add(watched: Bool) {
        let n = name
        guard !n.isEmpty else { return }
        var yes = watch.filter { $0 != n }, no = fine.filter { $0 != n }
        if watched { yes.append(n) } else { no.append(n) }
        watch = yes; fine = no; typed = ""
        save()
    }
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

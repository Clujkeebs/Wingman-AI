// What an agent is locked in on, the list it works along, the tables it keeps, and how it has been doing. Each part stays out while
// there is nothing in it, or while the server doesn't know it.
import SwiftUI

private func moment(_ v: Any?) -> Date? { (v as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) } }
private func words(_ v: Any?) -> String { (v as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

/// Only choices advertised by this server. The ID can select advice, never a tool.
struct MissionSkill: Identifiable, Equatable {
    let id: String, title: String, detail: String
    static func catalog(_ value: Any?) -> [MissionSkill] {
        var seen: Set<String> = ["auto", "off"]
        return ((value as? [[String: Any]]) ?? []).prefix(40).compactMap { row in
            let key = words(row["id"]), title = words(row["title"]), detail = words(row["detail"])
            guard !key.isEmpty, key.utf8.count <= 32, key.utf8.allSatisfy({ (97...122).contains($0) }),
                  !title.isEmpty, title.count <= 60, !detail.isEmpty, detail.count <= 400,
                  seen.insert(key).inserted else { return nil }
            return MissionSkill(id: key, title: title, detail: detail)
        }
    }

    static func day(from start: Date) -> Date { start.addingTimeInterval(86_400) }

    static func request(_ what: String, until: Date?, launch: Bool, review: Bool, method: String,
                        available: [MissionSkill], ref: UUID? = nil) -> [String: Any]? {
        let text = what.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.count >= 4, text.utf16.count <= 600 else { return nil }
        var body: [String: Any] = ["what": text]
        if method != "auto" {
            guard !available.isEmpty, method == "off" || available.contains(where: { $0.id == method }) else { return nil }
            body["method"] = method
        }
        if let ref { body["ref"] = ref.uuidString.lowercased() }
        if launch { body["launch"] = true }
        if review { body["review"] = true }
        if let until { body["until"] = until.ISO8601Format() }
        return body
    }
}


/// The one thing it goes on with by itself, round after round.
struct AgentGoal: Equatable {
    enum State: String { case on, done, stuck, over }
    let ref: UUID?
    let delivered: [String]
    let method: String?
    let what: String, state: State, said: String, runs: Int, most: Int, since: Date?, until: Date?, ended: Date?
    init?(_ row: [String: Any]?) {
        guard let row, let state = State(rawValue: words(row["state"])), !words(row["what"]).isEmpty else { return nil }
        ref = (row["ref"] as? String).flatMap { UUID(uuidString: $0) }
        if row["ref"] != nil && ref == nil { return nil }
        delivered = (row["evidence"] as? [[String: Any]] ?? []).compactMap {
            $0["readAtClose"] as? Bool == true ? $0["name"] as? String : nil
        }
        method = row["method"] as? String
        self.state = state; what = words(row["what"]); said = words(row["said"])
        runs = row["runs"] as? Int ?? 0; most = row["most"] as? Int ?? 0
        since = moment(row["since"]); until = moment(row["until"]); ended = moment(row["ended"])
    }
    func stopSuffix(ifCurrent now: AgentGoal?) -> String? {
        guard let now, state == .on, now.state == .on, ref == now.ref,
              since == now.since, what == now.what else { return nil }
        return ref.map { "/goal/" + $0.uuidString.lowercased() } ?? "/goal"
    }
    /// "Round 3 of 12, until 9:00 PM". `runs` counts those that are over.
    func line(now: Date = Date()) -> String {
        let round = most > 0 ? "Round \(min(runs + 1, most)) of \(most)" : ""
        return [round, until.map { (round.isEmpty ? "Until " : "until ") + AgentItem.said($0, now: now) } ?? ""].filter { !$0.isEmpty }.joined(separator: ", ")
    }
    /// How it ended, for a day.
    func end(now: Date = Date()) -> String? {
        guard state != .on, let ended, now.timeIntervalSince(ended) < 86_400 else { return nil }
        let how = state == .done ? (delivered.isEmpty ? "Agent report" : "File checked at delivery (" + delivered.joined(separator: ", ") + ")") : state == .stuck ? "Got stuck" : "Ended"
        return said.isEmpty ? how + ": " + what : how + ": " + said
    }
}

/// One part of its list. Nothing counts as done without what shows it.
struct GoalItem: Identifiable, Equatable {
    enum State: String { case open, done, dropped }
    let id: Int, what: String, state: State, proof: String
    init?(_ row: [String: Any]) {
        guard let id = row["id"] as? Int, !words(row["what"]).isEmpty else { return nil }
        self.id = id; what = words(row["what"]); state = State(rawValue: words(row["state"])) ?? .open; proof = words(row["proof"])
    }
    /// What is open comes first, what it gave up last.
    static func sorted(_ list: [GoalItem]) -> [GoalItem] { [State.open, .done, .dropped].flatMap { s in list.filter { $0.state == s } } }
}

struct AgentTable: Identifiable, Equatable {
    let name: String, rows: Int, last: String
    var id: String { name }
    init?(_ row: [String: Any]) {
        guard !words(row["name"]).isEmpty else { return nil }
        name = words(row["name"]); rows = row["rows"] as? Int ?? 0
        last = words(row["last"])
    }
    var line: String { [rows == 1 ? "1 row" : "\(rows) rows", last].filter { !$0.isEmpty }.joined(separator: ", ") }
}

/// The last month in numbers.
struct AgentHow: Equatable {
    let days: Int, runs: Int, done: Int, fixed: Int
    init?(_ row: [String: Any]?) {
        guard let row, let runs = row["runs"] as? Int, runs > 0 else { return nil }
        self.runs = runs; days = row["days"] as? Int ?? 30; done = row["done"] as? Int ?? 0; fixed = row["fixed"] as? Int ?? 0
    }
    var line: String { "\(runs) \(runs == 1 ? "run" : "runs") in \(days) days, \(done) done" + (fixed > 0 ? ", you put \(fixed) right" : "") }
}

/// The rows of one table, oldest first.
struct TableData: Equatable {
    enum Cell: Equatable {
        case none, number(Double), yes(Bool), words(String)
        init(_ v: Any?) {
            // A yes in JSON is a number to Foundation too; only its type tells them apart.
            if let n = v as? NSNumber { self = ["c", "B"].contains(String(cString: n.objCType)) ? .yes(n.boolValue) : .number(n.doubleValue) }
            else if let s = v as? String, !s.isEmpty { self = .words(s) } else { self = .none }
        }
        var number: Double? { if case .number(let n) = self { return n } else { return nil } }
        var text: String {
            switch self {
            case .none: return ""
            case .yes(let on): return on ? "Yes" : "No"
            case .words(let s): return s
            // A year is not two thousand and twenty-six things.
            case .number(let n): return n.formatted(.number.precision(.fractionLength(0...2)).grouping(abs(n) >= 10_000 ? .automatic : .never))
            }
        }
    }
    struct Row: Equatable { let at: Date?, cells: [Cell] }
    let columns: [String], total: Int, rows: [Row]
    init?(_ r: [String: Any]?) {
        guard let r, let columns = r["columns"] as? [String], !columns.isEmpty, let list = r["rows"] as? [[String: Any]] else { return nil }
        self.columns = columns
        rows = list.map { one in
            let cells = (one["cells"] as? [Any] ?? []).map { Cell($0) }
            return Row(at: moment(one["at"]), cells: (0..<columns.count).map { $0 < cells.count ? cells[$0] : .none })
        }
        total = max(rows.count, r["total"] as? Int ?? 0)
    }
    /// The columns a chart can be drawn from.
    var numbers: [Int] {
        columns.indices.filter { c in
            let there = rows.map { $0.cells[c] }.filter { $0 != .none }
            return there.count > 3 && there.allSatisfy { $0.number != nil }
        }
    }
    /// Each row was written at its own time, so time is what they stand along.
    var timed: Bool { let minutes = rows.compactMap { $0.at.map { Int($0.timeIntervalSince1970 / 60) } }; return minutes.count == rows.count && Set(minutes).count == rows.count }
    /// A name for every row that nothing else has, else nil: two points on one name would lie over each other.
    func names(calendar: Calendar = .current) -> [String]? {
        if timed {
            let days = Set(rows.compactMap { $0.at.map { calendar.startOfDay(for: $0) } }).count == rows.count
            let all = rows.compactMap { $0.at?.formatted(days ? .dateTime.day().month(.abbreviated) : .dateTime.day().month(.abbreviated).hour().minute()) }
            return Set(all).count == rows.count ? all : nil
        }
        return columns.indices.lazy.map { c in rows.map { $0.cells[c].text } }.first { all in !all.contains("") && Set(all).count == all.count && !all.allSatisfy { Double($0) != nil } }
    }
    /// One column as a line. Things that only have names stand side by side instead.
    func line(_ c: Int) -> (bars: Bool, series: ShownCard.Series)? {
        guard numbers.contains(c), let names = names() else { return nil }
        let points = zip(names, rows).compactMap { name, row in row.cells[c].number.map { ShownCard.Point(x: name, y: $0) } }
        let dates = timed || names.allSatisfy { $0.first?.isNumber == true }
        guard points.count > 3, dates || points.count <= 12 else { return nil }
        return (!dates, ShownCard.Series(name: columns[c], points: points))
    }
}

extension AgentChat {
    func lockIn(_ what: String, until: Date?, launch: Bool = false, review: Bool = false, method: String = "auto", requestID: UUID) async -> String? {
        guard isCurrentBook, !Task.isCancelled else { return "Open this agent again before starting a mission." }
        guard goal?.state != .on else { return "This agent already has a mission." }
        let ref = supportsMissionReceipt ? requestID : nil
        guard let body = MissionSkill.request(what, until: until, launch: launch, review: review, method: method, available: missionSkills, ref: ref)
        else { return "Check the mission length and select an available skill." }
        guard !Fixture.on else { return nil }
        do {
            let response = try await SharedConfig.post(path + "/goal", body, timeout: 60)
            guard isCurrentBook, !Task.isCancelled else { return "Check the original agent for mission status." }
            guard let now = AgentGoal(response["goal"] as? [String: Any]), ref == nil || now.ref == ref else { throw SharedConfig.APIError.invalid }
            goal = now
            await HomeFeed.shared.load()
            return nil
        } catch {
            guard isCurrentBook, !Task.isCancelled else { return "Check the original agent for mission status." }
            await load()
            return "Start unconfirmed. Check this agent before trying again. " + error.localizedDescription
        }
    }
    func letGo(_ expected: AgentGoal) async -> String? {
        guard let suffix = expected.stopSuffix(ifCurrent: goal) else { return "This mission changed. Review the current mission before stopping it." }
        guard isCurrentBook, !Task.isCancelled else { return "Open this agent again before stopping a mission." }
        if Fixture.on { goal = nil; return nil }
        return await run {
            try await SharedConfig.delete(path + suffix)
            guard isCurrentBook, !Task.isCancelled else { return }
            await load()
            guard isCurrentBook, !Task.isCancelled else { return }
            await HomeFeed.shared.load()
        }
    }
    private func place(_ t: AgentTable) -> String { path + "/data/" + (t.name.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "") }
    func rows(of t: AgentTable) async throws -> TableData {
        if Fixture.on, let sample = TableData(Fixture.table) { return sample }
        guard let data = TableData(try await SharedConfig.get(place(t) + "?n=200") as? [String: Any]) else { throw SharedConfig.APIError.invalid }
        return data
    }
    /// All of it, as a file any spreadsheet opens.
    func file(of t: AgentTable) async throws -> URL {
        let data = try await SharedConfig.bytes(place(t) + ".csv"), name = t.name.replacing("/", with: "-")
        let dir = URL.cachesDirectory.appending(path: "tables")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let to = dir.appending(path: name + ".csv")
        try data.write(to: to, options: [.atomic, .completeFileProtection])
        return to
    }
    func remove(_ t: AgentTable) async -> String? {
        withAnimation(Spring.answer) { tables.removeAll { $0.id == t.id } }
        guard !Fixture.on else { return nil }
        return await run { try await SharedConfig.delete(place(t)) }
    }
}

// MARK: - Locked in

/// The goal in hand with its list, else how the last one ended, else one quiet line to begin one.
struct GoalPart: View {
    let agent: AgentItem
    @ObservedObject var chat: AgentChat
    @State private var starting = false
    @State private var leaving = false
    @State private var stopTarget: AgentGoal?
    @Environment(\.accessibilityReduceMotion) private var reduced
    var body: some View {
        if let goal = chat.goal, goal.state == .on { card(goal) } else {
            VStack(alignment: .leading, spacing: 4) {
                if let end = chat.goal?.end() { Text(end).font(.callout).foregroundStyle(chat.goal?.state == .stuck ? Palette.holdText : Palette.ink).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 16) }
                if chat.locks { if starting { GoalField(chat: chat) { withAnimation(reduced || Fixture.on ? nil : Spring.answer) { starting = false } } } else { begin } }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !chat.items.isEmpty { PanelCard(title: "Its list") { list } }
        }
    }
    private var begin: some View {
        Button { Haptics.tick(); withAnimation(reduced || Fixture.on ? nil : Spring.answer) { starting = true } } label: {
            Label("Start a mission", systemImage: "target").font(.callout.weight(.medium)).foregroundStyle(Palette.signal).padding(.horizontal, 16).frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityHint("\(agent.name) works in rounds with a time limit")
    }
    private func card(_ goal: AgentGoal) -> some View {
        PanelCard(title: "Mission") {
            VStack(alignment: .leading, spacing: 4) {
                Text(goal.what).headline3().fixedSize(horizontal: false, vertical: true)
                Text(goal.line(now: Fixture.now ?? Date())).font(.subheadline).foregroundStyle(Palette.ink2)
                if let id = goal.method, let used = chat.missionSkills.first(where: { $0.id == id }) {
                    Label(used.title, systemImage: "checklist").font(.callout).foregroundStyle(Palette.ink2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(16)
            if !chat.items.isEmpty { RowLine(); list }
            RowLine()
            Button { stopTarget = goal; leaving = true } label: { Text("Stop mission").font(.callout.weight(.medium)).foregroundStyle(Palette.signal).padding(.horizontal, 16).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle()) }
                .buttonStyle(.plain)
                .confirmationDialog("Stop mission?", isPresented: $leaving, titleVisibility: .visible, presenting: stopTarget) { target in
                    Button("Stop mission", role: .destructive) { Task { await chat.tell(chat.letGo(target)) } }
                } message: { _ in Text("Stop this mission for \(agent.name). Completed actions stay in place.") }
        }
    }
    private var list: some View {
        VStack(alignment: .leading, spacing: 0) { ForEach(GoalItem.sorted(chat.items)) { ItemRow(item: $0) } }.padding(.vertical, 6)
    }
}

private struct ItemRow: View {
    let item: GoalItem
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: item.state == .done ? "checkmark.circle.fill" : item.state == .dropped ? "minus.circle" : "circle").font(.body).foregroundStyle(item.state == .done ? Palette.good : Palette.ink2).frame(width: 24, height: 22).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(item.what).font(.callout).strikethrough(item.state == .dropped).foregroundStyle(item.state == .dropped ? Palette.ink2 : Palette.ink)
                if item.state != .open, !item.proof.isEmpty { Text(item.proof).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(3) }
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16).padding(.vertical, 6).accessibilityElement(children: .combine)
        .accessibilityValue(item.state == .done ? "Done" : item.state == .dropped ? "Left out" : "Open")
    }
}

/// What it should get done, and how long it may go on.
private struct GoalField: View {
    @ObservedObject var chat: AgentChat
    let done: () -> Void
    @State private var text = ""
    @State private var until: Date?
    @State private var launch = false
    @State private var review = false
    @State private var method = "auto"
    @State private var requestID = UUID()
    @State private var picking = false
    @State private var busy = false
    @State private var why = ""
    @FocusState private var typing: Bool
    private var clean: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    var body: some View {
        PanelCard(title: "New mission") {
            TextField("What it should get done", text: $text, prompt: Text("What should it get done?").foregroundStyle(Palette.ink2), axis: .vertical).lineLimit(1...5).focused($typing).padding(16)
            RowLine()
            if !chat.missionSkills.isEmpty { skillPicker; RowLine() }
            options
            RowLine()
            time
            Text("Up to \(launch ? 24 : 12) rounds. Work can finish early or pause for approval. The deadline limits new rounds.")
                .font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 16).padding(.bottom, 12)
            if clean.utf16.count > 600 {
                Text("Shorten the mission to fit the 600-character limit. Emoji may count twice.").foregroundStyle(Palette.bad).padding(.horizontal, 16)
            }
            if picking { DatePicker("Until", selection: Binding(get: { until ?? Date().addingTimeInterval(7200) }, set: { until = $0 }), in: Date().addingTimeInterval(300)...).font(.callout).padding(.horizontal, 16).padding(.bottom, 10) }
            RowLine()
            HStack(spacing: 8) {
                Button(action: send) { QuietLabel(text: busy ? "Starting" : "Start mission", filled: true) }.disabled(clean.count < 4 || clean.utf16.count > 600 || busy)
                Button(action: done) { QuietLabel(text: "Cancel") }
                Spacer(minLength: 0)
            }
            .buttonStyle(Pressed()).padding(12)
            if !why.isEmpty { Text(why).font(.footnote).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.bottom, 12) }
        }
        .disabled(busy)
        .onAppear { typing = true }
    }
    private var skillPicker: some View {
        VStack(alignment: .leading, spacing: 6) {
            Picker("Mission skill", selection: $method) {
                Text("Automatic").tag("auto")
                Text("None").tag("off")
                ForEach(chat.missionSkills) { item in Text(item.title).tag(item.id) }
            }
            .pickerStyle(.menu).frame(minHeight: 44)
            let chosen = chat.missionSkills.first { $0.id == method }
            Text(chosen?.detail ?? (method == "off" ? "Skip the mission skill." : "Match one skill to the mission when it starts. Skills never change permissions."))
                .font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 16).padding(.bottom, 12)
    }
    private var options: some View {
        DisclosureGroup("Plan and approvals") {
            VStack(alignment: .leading, spacing: 12) {
                Toggle("Launch an app", isOn: $launch)
                if launch {
                    Text("Track eight steps from the brief and build to testing, search, social posts, ads and outreach. Drafts stay separate from published work.")
                        .foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                }
                Toggle("Review actions", isOn: $review)
                Text(review ? "Ask me again for sensitive actions during this goal, even where I gave permission earlier." : "Use this agent’s usual permissions. Spending still needs my OK.")
                    .foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.top, 10)
        }
        .font(.callout).tint(Palette.accent).padding(16)
    }
    private var time: some View {
        Menu {
            Button("Up to 48 hours") { until = nil; picking = false }
            Button("Up to 24 hours") { until = MissionSkill.day(from: Date()); picking = false }
            Button("Up to an hour") { until = Date().addingTimeInterval(3600); picking = false }
            ForEach(Self.times(Date()), id: \.self) { t in Button("Until " + AgentItem.said(t)) { until = t; picking = false } }
            Button("Pick a time") { until = until ?? Date().addingTimeInterval(7200); picking = true }
        } label: {
            HStack(spacing: 8) {
                Text(until.map { "Until " + AgentItem.said($0) } ?? "Up to 48 hours").font(.callout).foregroundStyle(Palette.ink)
                Spacer(minLength: 0)
                Image(systemName: "chevron.up.chevron.down").font(.caption.weight(.medium)).foregroundStyle(Palette.ink2).accessibilityHidden(true)
            }
            .padding(.horizontal, 16).frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel("How long")
    }
    /// This evening, while there is some of the day left, and tomorrow morning.
    private static func times(_ now: Date) -> [Date] {
        let day = Calendar.current, evening = day.date(bySettingHour: 21, minute: 0, second: 0, of: now)
        let morning = day.date(byAdding: .day, value: 1, to: now).flatMap { day.date(bySettingHour: 8, minute: 0, second: 0, of: $0) }
        return [evening, morning].compactMap { $0 }.filter { $0.timeIntervalSince(now) > 5400 }
    }
    private func send() {
        guard !busy else { return }
        busy = true; why = ""; typing = false
        Task { [clean, until, launch, review, method, requestID] in
            let wrong = await chat.lockIn(clean, until: until, launch: launch, review: review, method: method, requestID: requestID)
            busy = false
            if let wrong { why = wrong } else { Haptics.tick(); done() }
        }
    }
}

// MARK: - Its tables

struct TablesPart: View {
    @ObservedObject var chat: AgentChat
    let open: (AgentTable) -> Void
    var body: some View {
        PanelCard(title: "Its tables") {
            ForEach(chat.tables) { t in
                Button { open(t) } label: {
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(t.name).font(.body.weight(.medium)).lineLimit(1)
                            Text(t.line).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right").font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2).accessibilityHidden(true)
                    }
                    .padding(.horizontal, 16).padding(.vertical, 8).frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                if t.id != chat.tables.last?.id { RowLine() }
            }
        }
    }
}

/// One table, large: its numbers as a line, and the rows with the newest on top.
struct TableSheet: View {
    @ObservedObject var chat: AgentChat
    let table: AgentTable, done: () -> Void
    @State private var data: TableData?
    @State private var column: Int?
    @State private var file: URL?
    @State private var why = ""
    @State private var all = false
    @State private var removing = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if let data { chart(data); grid(data) } else if why.isEmpty { ProgressView().frame(maxWidth: .infinity, minHeight: 200) }
                    if !why.isEmpty { Text(why).font(.callout).foregroundStyle(Palette.bad) }
                    if data != nil { foot }
                }
                .padding(20).frame(maxWidth: .infinity, alignment: .leading)
            }
            .background { Palette.page.ignoresSafeArea() }
            .titled(table.name)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", action: done) } }
        }
        .tint(Palette.signal).task { await load() }
    }
    private func load() async {
        do { data = try await chat.rows(of: table) } catch { why = error.localizedDescription; return }
        guard !Fixture.on else { return }
        file = try? await chat.file(of: table)
    }
    @ViewBuilder private func chart(_ d: TableData) -> some View {
        let able = d.numbers, now = column ?? able.last
        if let now, let line = d.line(now) {
            VStack(alignment: .leading, spacing: 8) {
                if able.count > 1 {
                    Picker("What to draw", selection: Binding(get: { now }, set: { column = $0 })) { ForEach(able, id: \.self) { Text(d.columns[$0]).tag($0) } }.pickerStyle(.menu).labelsHidden().padding(.leading, -12)
                } else { Text(d.columns[now]).font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2) }
                ChartCard(bars: line.bars, unit: "", series: [line.series])
            }
        }
    }
    @ViewBuilder private func grid(_ d: TableData) -> some View {
        let newest = Array(d.rows.reversed()), shown = all ? newest : Array(newest.prefix(40))
        let rows = shown.map { r in (d.timed ? [Self.when(r.at)] : []) + r.cells.map(\.text) }
        TableCard(columns: (d.timed ? ["When"] : []) + d.columns, rows: rows)
        if newest.count > 40, !all { Button("Show \(newest.count) rows") { all = true }.font(.callout.weight(.medium)).buttonStyle(.plain).foregroundStyle(Palette.signal).frame(minHeight: 44) }
        if d.total > d.rows.count { Text("The newest \(d.rows.count) of \(d.total). The file has all of them.").font(.footnote).foregroundStyle(Palette.ink2) }
    }
    private static func when(_ at: Date?) -> String { at.map { Calendar.current.isDateInToday($0) ? $0.formatted(date: .omitted, time: .shortened) : $0.formatted(.dateTime.day().month(.abbreviated)) } ?? "" }
    private var foot: some View {
        HStack(spacing: 8) {
            if let file { ShareLink(item: file) { QuietLabel(text: "Take as a file") } }
            Button { removing = true } label: { QuietLabel(text: "Remove") }
                .confirmationDialog("Remove “\(table.name)”?", isPresented: $removing, titleVisibility: .visible) {
                    Button("Remove", role: .destructive) { done(); Task { await chat.tell(chat.remove(table)) } }
                } message: { Text("All \(table.rows) rows go. This can’t be undone.") }
        }
        .buttonStyle(Pressed())
    }
}

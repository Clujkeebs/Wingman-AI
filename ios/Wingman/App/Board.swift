// Who does what, at one glance: what each agent is on, how far it is, what blocks it, and what comes next. Beside the talk with
// Wingman in a wide window, else a sheet. Looking never disturbs: nothing here sends an agent anything.
import QuickLook
import SwiftUI

private func moment(_ v: Any?) -> Date? { (v as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) } }
private func words(_ v: Any?) -> String { (v as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

struct BoardRow: Identifiable, Equatable {
    enum State: String { case blocked, running, queued, failed, done, paused, idle }
    struct Paper: Identifiable, Equatable { let id: Int, name: String }
    let slug: String, name: String, bird: Bird?, state: State
    /// What it is on, or was on last. The step it does this moment.
    let task: String, now: String
    /// From its own list, when it has one.
    let done: Int, all: Int
    /// What blocks it, and the question that would unblock it.
    let needs: String, ask: String
    let next: String, said: String, saidAt: Date?
    let files: [Paper]
    /// Your messages it reads when it is done with this.
    let waiting: Int
    let locked: Bool, since: Date?
    var id: String { slug }
    /// It needs you. One that asked and goes on with other work does too.
    var held: Bool { state == .blocked || state == .running && !needs.isEmpty }

    init?(_ row: [String: Any]) {
        guard let slug = row["slug"] as? String, let name = row["name"] as? String else { return nil }
        self.slug = slug; self.name = name; bird = Bird(row["bird"])
        state = State(rawValue: words(row["state"])) ?? .idle // a word this version doesn't know is nothing to act on
        task = words(row["task"]); now = words(row["now"])
        let far = row["progress"] as? [String: Any]
        all = max(0, far?["all"] as? Int ?? 0); done = min(all, max(0, far?["done"] as? Int ?? 0))
        needs = words(row["needs"]); ask = words(row["ask"]); next = words(row["next"])
        let last = row["last"] as? [String: Any]
        said = words(last?["text"]); saidAt = moment(last?["at"])
        files = (row["files"] as? [[String: Any]] ?? []).compactMap { f in
            guard let id = f["id"] as? Int, let name = f["name"] as? String else { return nil }
            return Paper(id: id, name: name)
        }
        waiting = row["waiting"] as? Int ?? 0; locked = row["locked"] as? Bool ?? false; since = moment(row["since"])
    }
    /// "2 working, 1 needs you". Empty when nobody is at it.
    static func sum(_ rows: [BoardRow]) -> String {
        let held = rows.filter(\.held).count, busy = rows.filter { $0.state == .running && !$0.held }.count
        let parts = [busy == 0 ? "" : "\(busy) working", held == 0 ? "" : held == 1 ? "1 needs you" : "\(held) need you"]
        return parts.filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

@MainActor
final class Board: ObservableObject {
    static let shared = Board()
    /// Blocked first, as the server sorts them. Empty from a server that has no board.
    @Published private(set) var rows: [BoardRow] = []
    private var looked = Date.distantPast
    private var later: Task<Void, Never>?
    /// Those with something to say. The others are folded away.
    var live: [BoardRow] { rows.filter { $0.state != .idle } }
    var quiet: [BoardRow] { rows.filter { $0.state == .idle } }

    func take(_ list: [[String: Any]]) {
        let now = list.compactMap(BoardRow.init)
        if now != rows { withAnimation(Spring.answer) { rows = now } }
    }
    func load() async {
        guard !Fixture.on, SharedConfig.configured else { return }
        looked = Date()
        guard let r = try? await SharedConfig.get("/v1/board") as? [String: Any], let list = r["rows"] as? [[String: Any]] else { return }
        take(list)
    }
    /// Something changed. However much does, it looks once a second at most.
    func soon() {
        guard later == nil else { return }
        let wait = max(0.2, 1 - Date().timeIntervalSince(looked))
        later = Task { [weak self] in
            try? await Task.sleep(for: .seconds(wait))
            self?.later = nil
            await self?.load()
        }
    }
    func forget() { rows = [] }
}

// MARK: - On the page

/// The board beside the talk.
struct BoardRoom: View {
    @ObservedObject private var stage = Stage.shared
    var body: some View {
        ScrollView {
            BoardList().padding(.horizontal, 20).padding(.top, 26).padding(.bottom, 32).frame(maxWidth: 560).frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
        .overlay(alignment: .topTrailing) {
            Button { withAnimation(Spring.room) { stage.board = false } } label: { RoundKey(icon: "xmark", size: 44) }.buttonStyle(Pressed()).padding(14).accessibilityLabel("Close the board")
        }
        .foregroundStyle(Palette.ink)
    }
}

/// The same over the talk, where there is no place beside it. Here a question can be answered too: the talk is behind it.
struct BoardSheet: View {
    @ObservedObject private var stage = Stage.shared
    var body: some View {
        ScrollView { BoardList(answers: true).padding(.horizontal, 20).padding(.top, 26).padding(.bottom, 32) }
            .scrollIndicators(.hidden)
            .overlay(alignment: .topTrailing) { Button { stage.who = false } label: { RoundKey(icon: "xmark", size: 44) }.buttonStyle(Pressed()).padding(14).accessibilityLabel("Close") }
            .foregroundStyle(Palette.ink).tint(Palette.signal).background { Palette.room.ignoresSafeArea() }
            .presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
    }
}

struct BoardList: View {
    var answers = false
    @ObservedObject private var board = Board.shared
    @ObservedObject private var usage = Usage.shared
    @State private var all = false
    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("Who does what").headline2().lineLimit(1).minimumScaleFactor(0.7).padding(.trailing, 52).accessibilityAddTraits(.isHeader)
            if board.live.isEmpty { Text("Nobody is at work right now.").font(.callout).foregroundStyle(Palette.ink2) } else { rows }
            if !board.quiet.isEmpty { quiet }
            if let now = usage.now, now.day != nil || now.week != nil { UsageBars(info: now, short: true).padding(.horizontal, 16) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task { await board.load(); await usage.load() }
    }
    private var rows: some View {
        PanelCard {
            ForEach(board.live) { r in
                BoardLine(row: r, answers: answers)
                if r.id != board.live.last?.id { RowLine() }
            }
        }
    }
    private var quiet: some View {
        VStack(alignment: .leading, spacing: 4) {
            Button { withAnimation(Spring.answer) { all.toggle() } } label: {
                HStack(spacing: 8) {
                    Text(board.live.isEmpty ? "\(board.quiet.count) with nothing to do" : "\(board.quiet.count) more, nothing to do").font(.callout)
                    Image(systemName: "chevron.down").font(.caption.weight(.semibold)).rotationEffect(.degrees(all ? 180 : 0)).accessibilityHidden(true)
                }
                .foregroundStyle(Palette.ink2).padding(.horizontal, 16).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityHint(all ? "Folds them away" : "Shows who")
            if all { PanelCard { ForEach(board.quiet) { r in QuietRow(row: r); if r.id != board.quiet.last?.id { RowLine() } } } }
        }
    }
}

/// Opens that agent, and puts the sheet away.
@MainActor private func visit(_ slug: String) { Stage.shared.who = false; Stage.shared.go(.agent(slug)) }

private struct BoardFace: View {
    let row: BoardRow, size: CGFloat
    @ObservedObject private var feed = HomeFeed.shared
    var body: some View {
        Group {
            if let a = feed.agents.first(where: { $0.slug == row.slug }) { AgentFace(agent: a, size: size, behind: Palette.raised) }
            else if let bird = row.bird { BirdView(bird: bird, size: size) }
            else { Mark(size: size) }
        }
        .frame(width: size + 4, height: size + 4)
    }
}

private struct QuietRow: View {
    let row: BoardRow
    var body: some View {
        Button { visit(row.slug) } label: {
            HStack(spacing: 12) {
                BoardFace(row: row, size: 30)
                VStack(alignment: .leading, spacing: 1) {
                    Text(row.name).font(.callout.weight(.medium)).lineLimit(1)
                    if !row.next.isEmpty { Text(row.next).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(2).multilineTextAlignment(.leading) }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 14).padding(.vertical, 6).frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// One agent on the board.
struct BoardLine: View {
    let row: BoardRow
    var answers = false
    @EnvironmentObject private var brain: Brain
    @ObservedObject private var feed = HomeFeed.shared
    @State private var shown: URL?

    /// The step in hand. The live one of this device is quicker than the board.
    private var doing: String {
        if let agent = feed.agents.first(where: { $0.slug == row.slug }), agent.working, agent.run != nil {
            return Self.flat(brain.activity(agent) ?? "Working on server")
        }
        return Self.flat(OwnerStep.shown(row.now) ?? "")
    }
    private static func flat(_ s: String) -> String { Doing.flat(Speech.plain(s)) }
    private var ask: PendingConfirm? { answers && !row.ask.isEmpty ? brain.confirms.first { $0.id == row.ask } : nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button { visit(row.slug) } label: { label }.buttonStyle(.plain).accessibilityHint("Opens \(row.name)")
            if let ask { choice(ask).padding(.leading, 56) }
            if !row.files.isEmpty { papers.padding(.leading, 56) }
        }
        .padding(.horizontal, 14).padding(.vertical, 14).quickLookPreview($shown)
    }
    private var label: some View {
        HStack(alignment: .top, spacing: 12) {
            BoardFace(row: row, size: 40)
            VStack(alignment: .leading, spacing: 3) {
                head
                if !row.task.isEmpty { Text(Self.flat(row.task)).font(.callout).lineLimit(2) }
                if !line.isEmpty { Text(line).font(.subheadline).foregroundStyle(tone).lineLimit(row.state == .blocked ? 4 : 2).contentTransition(.opacity) }
                if row.held, row.state == .running { Text(Self.flat(row.needs)).font(.subheadline).foregroundStyle(Palette.holdText).lineLimit(4) }
                if row.all > 0 { far.padding(.top, 3) }
                ForEach(foot, id: \.self) { Text($0).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(2) }
            }
            .multilineTextAlignment(.leading)
        }
        .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
    }
    private var head: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(row.name).font(.body.weight(.medium)).lineLimit(1)
            if row.locked { Image(systemName: "lock.fill").font(.caption2).foregroundStyle(Palette.ink2).accessibilityLabel("Locked in") }
            Spacer(minLength: 6)
            state.font(.footnote.weight(.medium)).foregroundStyle(row.state == .blocked ? Palette.holdText : row.state == .failed ? Palette.bad : Palette.ink2).lineLimit(1).fixedSize()
        }
    }
    @ViewBuilder private var state: some View {
        switch row.state {
        case .blocked: Text("Needs you")
        case .running: TimelineView(.periodic(from: .now, by: 30)) { _ in Text(Doing.spell(row.since).isEmpty ? "Working" : Doing.spell(row.since)).monospacedDigit() }
        case .queued: Text("Up next")
        case .failed: Text("Stopped")
        case .done: Text(row.saidAt.map(Self.clock) ?? "Done")
        case .paused: Text("Paused")
        case .idle: EmptyView()
        }
    }
    private static func clock(_ at: Date) -> String {
        Calendar.current.isDateInToday(at) ? at.formatted(date: .omitted, time: .shortened) : at.formatted(.dateTime.day().month(.abbreviated))
    }
    /// The one thing worth knowing about it now: what blocks it, the step in hand, or what came of it.
    private var line: String {
        switch row.state {
        case .blocked: return Self.flat(row.needs.isEmpty ? "Waits for your answer" : row.needs)
        case .running: return doing
        case .queued: return "Starts when there is a place free"
        case .failed: return Self.flat(row.needs.isEmpty ? row.said : row.needs) // why it stopped
        case .done: return Self.flat(row.said)
        case .paused, .idle: return ""
        }
    }
    private var tone: Color { row.state == .blocked ? Palette.holdText : row.state == .done ? Palette.ink : Palette.ink2 }
    private var far: some View {
        HStack(spacing: 10) {
            ProgressView(value: Double(row.done), total: Double(row.all)).tint(Palette.accent).frame(maxWidth: 180).accessibilityHidden(true)
            Text("\(row.done) of \(row.all)").font(.footnote.monospacedDigit()).foregroundStyle(Palette.ink2).fixedSize()
        }
    }
    private var foot: [String] {
        let letters = row.waiting == 0 ? "" : row.waiting == 1 ? "Reads your message when it’s done with this" : "Reads your \(row.waiting) messages when it’s done with this"
        let next = Self.flat(row.next)
        return [next.prefix(1).uppercased() + next.dropFirst(), letters].filter { !$0.isEmpty }
    }
    private func choice(_ c: PendingConfirm) -> some View {
        HStack(spacing: 8) {
            Button { Haptics.tick(); withAnimation(Spring.answer) { brain.answer(c, true) } } label: { QuietLabel(text: Answer.yes(c.plain), filled: true) }
            Button { Haptics.tick(); withAnimation(Spring.answer) { brain.answer(c, false) } } label: { QuietLabel(text: "Not yet") }
        }
        .buttonStyle(Pressed())
    }
    /// The newest two it made.
    private var papers: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(row.files.prefix(2)) { f in
                Button { open(f) } label: {
                    HStack(spacing: 8) { Image(systemName: "doc.fill").font(.caption).foregroundStyle(Palette.ink2); Text(f.name).font(.footnote.weight(.medium)).lineLimit(1).truncationMode(.middle) }
                        .frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityLabel("Open \(f.name)")
            }
        }
        .padding(.vertical, -8)
    }
    private func open(_ f: BoardRow.Paper) {
        guard let file = ShelfFile(["id": f.id, "name": f.name]) else { return }
        Task { shown = await Shelf.shared.local(file) }
    }
}

/// "2 working, 1 needs you", above the talk where the board isn't beside it. Not there while nobody is at it.
struct BoardStrip: View {
    let open: () -> Void
    @ObservedObject private var board = Board.shared
    var body: some View {
        let sum = BoardRow.sum(board.rows)
        if !sum.isEmpty {
            Button(action: open) {
                HStack(spacing: 10) {
                    HStack(spacing: -8) { ForEach(board.live.prefix(3)) { BoardFace(row: $0, size: 24) } }.accessibilityHidden(true)
                    Text(sum).font(.subheadline.weight(.medium)).contentTransition(.opacity)
                    Image(systemName: "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(Palette.ink2).accessibilityHidden(true)
                }
                .padding(.horizontal, 14).frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(Pressed()).accessibilityHint("Shows who does what")
            .frame(maxWidth: .infinity).background { Palette.page.ignoresSafeArea(edges: .top) }
        }
    }
}

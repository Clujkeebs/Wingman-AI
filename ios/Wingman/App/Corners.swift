// Your things: everything Wingman and your agents made or keep for you, on one page behind one button. What you open fills the room
// beside the talk, and the arrow leads back.
import SwiftUI

enum Corner: Hashable { case day, things, today, mail, mini(String), files, tact, notes, note(String), looks(String), eyes, online }

/// A round key in a room.
struct RoundKey: View {
    let icon: String
    var busy = false
    var size: CGFloat = 48
    var body: some View {
        Group { if busy { Spinner(color: Palette.ink2) } else { Image(systemName: icon).font(.body.weight(.medium)).foregroundStyle(Palette.ink) } }
            .frame(width: size, height: size).background(Palette.line, in: Circle()).contentShape(Circle())
    }
}

/// One corner: the way back, its name, what it can do, and what is in it.
struct CornerPage<Actions: View, Content: View>: View {
    let title: String, page: Page
    var back = Corner.things
    @ViewBuilder let actions: () -> Actions
    @ViewBuilder let content: () -> Content
    private var low: Bool { page.height < 460 }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: low ? 16 : 24) {
                HStack(spacing: 14) {
                    Button { Stage.shared.show(back) } label: { RoundKey(icon: back == .day ? "xmark" : "chevron.left") }.buttonStyle(Pressed()).accessibilityLabel(back == .day ? "Close" : "Back")
                    if !title.isEmpty { Text(title).headline2().lineLimit(1).accessibilityAddTraits(.isHeader) }
                    Spacer(minLength: 0)
                    actions()
                }
                content()
            }
            .padding(.horizontal, page.wide ? 28 : 20).padding(.top, low ? 14 : 26).padding(.bottom, 32).frame(maxWidth: 720, alignment: .leading).frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
    }
}

struct CornerRoom: View {
    let corner: Corner, page: Page
    var body: some View { if Alone.on, !Alone.has(corner) { NeedsServer() } else { room } }
    @ViewBuilder private var room: some View {
        switch corner {
        case .things: ThingsRoom(page: page)
        case .today: TodayRoom(page: page)
        case .mail: MailRoom(page: page)
        case .mini(let slug): MiniRoom(slug: slug, page: page).id(slug)
        case .files: FilesRoom(page: page)
        case .tact: TactRoom(page: page)
        case .notes: NotesRoom(page: page)
        case .eyes: EyesRoom(page: page)
        case .looks(let id): LooksRoom(id: id, page: page).id(id)
        case .note(let id): NotePage(id: id, page: page).id(id)
        case .online: OnlineRoom(page: page)
        case .day: EmptyView()
        }
    }
}

/// Everything that is yours, one line each. What there is none of stays out, except what starts something.
struct ThingsRoom: View {
    let page: Page
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var apps = MiniApps.shared
    @ObservedObject private var shelf = Shelf.shared
    @ObservedObject private var notes = Notes.shared
    @ObservedObject private var today = TodayFeed.shared
    @ObservedObject private var online = Online.shared
    @Environment(\.dynamicTypeSize) private var type
    private var next: String {
        let rings = feed.reminders.filter { $0.kind != "lock" }.count
        if let first = today.items.first { return first.title + (first.when(Fixture.now ?? Date()).isEmpty ? "" : ", " + first.when(Fixture.now ?? Date())) }
        return rings == 0 ? "" : rings == 1 ? "1 reminder" : "\(rings) reminders"
    }

    var body: some View {
        CornerPage(title: "My things", page: page, back: .day) { EmptyView() } content: {
            VStack(alignment: .leading, spacing: 26) {
                VStack(spacing: 0) {
                    line("calendar", "Today", next, .today)
                    if feed.mail > 0 { line("envelope.fill", "Replies", feed.mail == 1 ? "1 waits for you" : "\(feed.mail) wait for you", .mail) }
                    if !shelf.files.isEmpty { line("tray.full.fill", "Files", shelf.files.count == 1 ? shelf.files[0].name : "\(shelf.files.count)", .files) }
                    if !online.list.isEmpty { line("globe", "Online", online.list.count == 1 ? online.list[0].name : "\(online.list.count)", .online) }
                    line("waveform", "Notes", notes.list.isEmpty ? "Wingman listens and writes along" : notes.list.count == 1 ? notes.list[0].title : "\(notes.list.count)", .notes)
                    DisclosureGroup("More tools") {
                        line("camera.fill", "Camera", "Show Wingman something", .eyes)
                        row("timer", "Focus", feed.lock.on ? "In session" : "Start a session") { Stage.shared.go(.lock) }
                        line("arrow.triangle.branch", "Tact", "Shared context", .tact)
                    }.padding(.vertical, 10)
                }
                if !apps.list.isEmpty {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("Small apps").headline3().accessibilityAddTraits(.isHeader)
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 138, maximum: 260), spacing: 12)], alignment: .leading, spacing: 12) { ForEach(apps.list) { MiniTile(mini: $0) } }
                    }
                }
            }
        }
        .task { await shelf.load(); await online.load(); await notes.load(); await today.load() }
    }
    private func line(_ icon: String, _ text: String, _ detail: String, _ to: Corner) -> some View { row(icon, text, detail) { Stage.shared.show(to) } }
    private func row(_ icon: String, _ text: String, _ detail: String, go: @escaping () -> Void) -> some View {
        // Side by side, and one above the other when the letters are large.
        let place = type.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2)) : AnyLayout(HStackLayout(spacing: 8))
        return Button(action: go) {
            HStack(spacing: 16) {
                Image(systemName: icon).font(.body.weight(.medium)).foregroundStyle(Palette.signal).frame(width: 28)
                place {
                    Text(text).font(.body.weight(.medium)).lineLimit(2).layoutPriority(1)
                    if !type.isAccessibilitySize { Spacer(minLength: 0) }
                    Text(detail).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2)
            }
            .frame(minHeight: 46).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

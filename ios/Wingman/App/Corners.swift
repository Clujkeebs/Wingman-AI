// The corners of your own room: the mail that waits, your small apps, files, and Tact. Each fills the room, the talk stays
// beside it, and the arrow leads back to the day.
import SwiftUI

enum Corner: Hashable { case day, mail, mini(String), files, tact, notes, note(String), looks(String), eyes }

/// A round key in a room.
struct RoundKey: View {
    let icon: String
    var busy = false
    var size: CGFloat = 48
    var body: some View {
        Group { if busy { Spinner(color: Palette.ink2) } else { Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(Palette.ink) } }
            .frame(width: size, height: size).background(Palette.line, in: Circle()).contentShape(Circle())
    }
}

/// One corner: the way back, its name, what it can do, and what is in it.
struct CornerPage<Actions: View, Content: View>: View {
    let title: String, page: Page
    var back = Corner.day
    @ViewBuilder let actions: () -> Actions
    @ViewBuilder let content: () -> Content
    private var low: Bool { page.height < 460 }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: low ? 16 : 24) {
                HStack(spacing: 14) {
                    Button { Stage.shared.show(back) } label: { RoundKey(icon: "chevron.left") }.buttonStyle(Pressed()).accessibilityLabel(back == .day ? "Back to your day" : "Back")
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
    var body: some View {
        switch corner {
        case .mail: MailRoom(page: page)
        case .mini(let slug): MiniRoom(slug: slug, page: page).id(slug)
        case .files: FilesRoom(page: page)
        case .tact: TactRoom(page: page)
        case .notes: NotesRoom(page: page)
        case .eyes: EyesRoom(page: page)
        case .looks(let id): LooksRoom(id: id, page: page).id(id)
        case .note(let id): NotePage(id: id, page: page).id(id)
        case .day: EmptyView()
        }
    }
}

/// Under the day: what waits in the mail, what your other AIs left, your small apps and the files. Only what there is.
struct DayCorners: View {
    /// The room is low: apps stand side by side.
    var low = false
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var apps = MiniApps.shared
    @ObservedObject private var desk = TactDesk.shared
    @ObservedObject private var shelf = Shelf.shared
    @ObservedObject private var notes = Notes.shared

    var body: some View {
        let any = feed.mail > 0 || desk.count > 0 || !shelf.files.isEmpty || !notes.list.isEmpty
        VStack(alignment: .leading, spacing: 18) {
            if any {
                VStack(spacing: 0) {
                    if feed.mail > 0 { line("envelope.fill", feed.mail == 1 ? "1 reply is waiting" : "\(feed.mail) replies are waiting", .mail) }
                    if desk.count > 0 { line("arrow.triangle.branch", desk.count == 1 ? "1 thing is still open" : "\(desk.count) things are still open", .tact) }
                    if let n = notes.list.first { line("waveform", notes.list.count == 1 ? n.title : "\(notes.list.count) notes", notes.list.count == 1 ? .note(n.id) : .notes) }
                    if !shelf.files.isEmpty { line("tray.full.fill", shelf.files.count == 1 ? shelf.files[0].name : "\(shelf.files.count) files for you", .files) }
                }
            }
            if !apps.list.isEmpty {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 138, maximum: 260), spacing: 12)], alignment: .leading, spacing: 12) { ForEach(apps.list) { MiniTile(mini: $0) } }
            }
        }
    }
    private func line(_ icon: String, _ text: String, _ to: Corner) -> some View {
        Button { Stage.shared.show(to) } label: {
            HStack(spacing: 16) {
                Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(Palette.signal).frame(width: 26)
                Text(text).font(.body.weight(.semibold)).lineLimit(1).contentTransition(.numericText())
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.footnote.weight(.bold)).foregroundStyle(Palette.ink2)
            }
            .frame(minHeight: 52).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

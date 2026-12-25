// What came with the last update, shown once on your day. Each line starts the thing it is about, and the cross puts it away.
import SwiftUI

struct NewsItem: Identifiable {
    let icon: String, title: String, under: String
    let go: @MainActor () -> Void
    var id: String { icon }
}

@MainActor
enum News {
    nonisolated static let key = "newsSeen"
    /// Goes up when the list below has something new.
    nonisolated static let number = 1
    static let list = [
        NewsItem(icon: "camera.fill", title: "Show me something", under: "“What am I holding?” Or hold up your cards, and the list writes itself.") { Stage.shared.show(.eyes) },
        NewsItem(icon: "waveform", title: "Take notes", under: "I listen to a meeting or a class. After it you get the short version and the to-dos.") { Stage.shared.show(.notes) },
        NewsItem(icon: "square.on.square", title: "Three versions to pick from", under: "A flyer, a page, a sign or a post, finished in about a minute.") { Stage.shared.edit("Make me three versions of ") },
    ]
}

struct NewsCard: View {
    @AppStorage(News.key) private var seen = 0
    var body: some View {
        if Fixture.on ? Fixture.scene == "news" : seen < News.number {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text("New").headline3().accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 0)
                    Button { Haptics.tick(); withAnimation(Spring.answer) { seen = News.number } } label: { Image(systemName: "xmark").font(.footnote.weight(.bold)).foregroundStyle(Palette.ink2).frame(width: 44, height: 44).contentShape(Rectangle()) }
                        .accessibilityLabel("Put this away").padding(.trailing, -14)
                }
                ForEach(News.list) { n in
                    Button { Haptics.tick(); n.go() } label: {
                        HStack(alignment: .top, spacing: 14) {
                            Image(systemName: n.icon).font(.body.weight(.semibold)).foregroundStyle(Palette.signal).frame(width: 26).padding(.top, 2)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(n.title).font(.body.weight(.semibold))
                                Text(n.under).font(.subheadline).foregroundStyle(Palette.ink2)
                            }
                            .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                            Spacer(minLength: 0)
                        }
                        .padding(.vertical, 10).contentShape(Rectangle())
                    }
                }
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 12)
            .background(Palette.raised, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
            .transition(.opacity)
        }
    }
}

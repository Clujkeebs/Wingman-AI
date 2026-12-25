// Notes on the page: the list, the one that is being written right now, and a finished one with what follows from it.
import SwiftUI

struct NotesRoom: View {
    let page: Page
    @ObservedObject private var notes = Notes.shared
    var body: some View {
        CornerPage(title: "Notes", page: page) {
            if notes.live == nil { NotesKey() }
        } content: {
            if !notes.problem.isEmpty { Text(notes.problem).font(.callout).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
            if let l = notes.live { LiveLine(live: l) }
            if notes.list.isEmpty, notes.live == nil { none }
            VStack(spacing: 0) {
                ForEach(notes.list.filter { $0.id != notes.live?.id }) { n in
                    Button { Stage.shared.show(.note(n.id)) } label: { NoteRow(note: n) }.buttonStyle(.plain)
                }
            }
        }
        .task { await notes.bring(); await notes.load() }
    }
    private var none: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("In a meeting or a class, say “take notes”. I write along, and after it you get the short version, what was decided and what there is to do.").font(.title3.weight(.medium)).fixedSize(horizontal: false, vertical: true)
            Button { NotesKey.start() } label: { QuietLabel(text: "Take notes now", filled: true) }.buttonStyle(Pressed())
            Text("A recording works too: share it with Wingman.").font(.callout).foregroundStyle(Palette.ink2)
        }
    }
}

struct NotesKey: View {
    static func start() { Task { do { try await Notes.shared.start() } catch { Brain.shared.notice = error.localizedDescription } } }
    var body: some View { Button { Self.start() } label: { RoundKey(icon: "waveform") }.buttonStyle(Pressed()).accessibilityLabel("Take notes now") }
}

private struct NoteRow: View {
    let note: Note
    private var under: String { note.state == "ready" ? note.gist : NoteWork.line(note) }
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(note.title).font(.body.weight(.semibold)).lineLimit(2)
            Text(note.when).font(.subheadline).foregroundStyle(Palette.ink2)
            if !under.isEmpty { Text(under).font(.callout).foregroundStyle(Palette.ink2).lineLimit(2).padding(.top, 2) }
        }
        .multilineTextAlignment(.leading).padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
    }
}

/// "Taking notes", with the time, wherever it has to be seen.
struct LiveLine: View {
    let live: Notes.Live
    var body: some View {
        Button { Stage.shared.show(.note(live.id)) } label: {
            HStack(spacing: 16) {
                RoomWave(on: !live.paused && !live.deaf).frame(width: 26)
                VStack(alignment: .leading, spacing: 1) {
                    Text(live.deaf ? "I can’t hear the room" : live.paused ? "Notes paused" : "Taking notes").font(.title3.weight(.semibold))
                    RoomClock(live: live).font(.subheadline).foregroundStyle(Palette.ink2)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16).padding(.vertical, 12).background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

private struct RoomWave: View {
    let on: Bool
    @Environment(\.accessibilityReduceMotion) private var still
    var body: some View {
        Image(systemName: on ? "waveform" : "pause.fill").font(.title3.weight(.semibold)).foregroundStyle(Palette.signal)
            .symbolEffect(.variableColor.iterative, isActive: on && !still && !Fixture.on).accessibilityHidden(true)
    }
}
private struct RoomClock: View {
    let live: Notes.Live
    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { c in
            let s = Int(live.secs(Fixture.now ?? c.date))
            Text(s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)).monospacedDigit()
        }
    }
}

// MARK: - One of them

struct NotePage: View {
    let id: String, page: Page
    @ObservedObject private var notes = Notes.shared
    var body: some View {
        if let l = notes.live, l.id == id { LivePage(live: l, page: page) } else { FinishedPage(id: id, page: page) }
    }
}

/// While it listens: the words as they come, and Done.
struct LivePage: View {
    let live: Notes.Live, page: Page
    @ObservedObject private var ear = Notes.shared.ear
    @State private var ending = false
    private var low: Bool { page.height < 460 }
    private var side: CGFloat { page.wide ? 28 : 20 }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            head.padding(.horizontal, side).padding(.top, low ? 14 : 26).padding(.bottom, 12)
            words
            foot.padding(.horizontal, side).padding(.vertical, low ? 12 : 20)
        }
        .frame(maxWidth: 720, maxHeight: .infinity, alignment: .leading).frame(maxWidth: .infinity)
    }
    private var head: some View {
        HStack(spacing: 14) {
            Button { Stage.shared.show(.day) } label: { RoundKey(icon: "chevron.left") }.buttonStyle(Pressed()).accessibilityLabel("Back. I go on taking notes.")
            VStack(alignment: .leading, spacing: 0) {
                Text(live.title.isEmpty ? "Taking notes" : live.title).headline3().lineLimit(1).accessibilityAddTraits(.isHeader)
                HStack(spacing: 8) { RoomWave(on: !live.paused && !live.deaf); RoomClock(live: live).font(.body.weight(.semibold)).foregroundStyle(Palette.ink2) }
            }
            Spacer(minLength: 0)
        }
    }
    private var words: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if ear.lines.isEmpty, ear.tail.isEmpty {
                    Text("I’m listening. Put the iPad where it hears everybody.").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2)
                }
                // Enough to read back a few minutes. All of it is in the finished notes.
                ForEach(Array(ear.lines.enumerated().suffix(40)), id: \.offset) { i, l in
                    Text(l.text).font(.title3).foregroundStyle(i > ear.lines.count - 3 ? Palette.ink : Palette.ink2).fixedSize(horizontal: false, vertical: true)
                }
                if !ear.tail.isEmpty { Text(ear.tail).font(.title2.weight(.semibold)).fixedSize(horizontal: false, vertical: true) }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, side).padding(.vertical, 12)
        }
        .defaultScrollAnchor(.bottom).scrollIndicators(.hidden).frame(maxHeight: .infinity)
    }
    private var foot: some View {
        VStack(alignment: .leading, spacing: 14) {
            if !live.silent.isEmpty, !live.paused { Text(live.silent).font(.callout.weight(.semibold)).foregroundStyle(Palette.holdText).fixedSize(horizontal: false, vertical: true) }
            if live.deaf { Text("Another app has the microphone. What was said until then is safe.").font(.callout).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
            else if !low { Text("Only the words are kept, never the sound. Tell the others that you’re taking notes.").font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
            HStack(spacing: 10) {
                Button { ending = true; Task { await Notes.shared.finish() } } label: { QuietLabel(text: ending ? "One moment" : "Done", filled: true) }.disabled(ending)
                Button { toggle() } label: { QuietLabel(text: live.paused || live.deaf ? "Go on" : "Pause") }.disabled(ending)
            }
            .buttonStyle(Pressed())
        }
    }
    private func toggle() {
        if live.deaf { Notes.shared.pause() }
        guard live.paused || live.deaf else { Notes.shared.pause(); return }
        Task { do { try await Notes.shared.resume() } catch { Brain.shared.notice = error.localizedDescription } }
    }
}

/// What it is waiting for, in one line.
enum NoteWork {
    static func line(_ n: Note) -> String {
        switch n.state {
        case "hearing": return n.secs > 0 ? "Writing down the recording, \(max(1, n.secs / 60)) minutes so far" : "Writing down the recording"
        case "writing": return "Writing the short version"
        case "held": return n.why
        default: return n.state == "on" ? "Another device is taking these notes" : ""
        }
    }
}

struct FinishedPage: View {
    let id: String, page: Page
    @ObservedObject private var notes = Notes.shared
    @ObservedObject private var desk = TactDesk.shared
    @State private var every = false
    @State private var naming = false
    @State private var name = ""
    private var waiting: String { notes.problem.isEmpty ? Notes.safe : notes.problem }
    private var note: Note? { notes.whole[id] ?? notes.list.first { $0.id == id } }

    var body: some View {
        CornerPage(title: "", page: page, back: .notes) {
            if let n = note { menu(n) }
        } content: {
            if let n = note { all(n) } else { Text(notes.busy.contains(id) ? "Sending the words to your server" : notes.waits(id) ? waiting : "These notes are gone.").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2) }
        }
        .task(id: id) {
            await notes.open(id)
            // It comes by itself. This is for when the link is down just then.
            while !Task.isCancelled, !Fixture.on, let n = notes.whole[id], n.state != "ready" {
                do { try await Task.sleep(for: .seconds(8)) } catch { return }
                await notes.open(id)
            }
        }
        .alert("What should it be called?", isPresented: $naming) {
            TextField("Name", text: $name)
            Button("Save") { let t = name.trimmingCharacters(in: .whitespacesAndNewlines); if !t.isEmpty { notes.rename(id, t) } }
            Button("Cancel", role: .cancel) {}
        }
    }
    private func menu(_ n: Note) -> some View {
        HStack(spacing: 10) {
            ShareLink(item: n.shared) { RoundKey(icon: "square.and.arrow.up") }.buttonStyle(Pressed()).accessibilityLabel("Send these notes to someone")
            Menu {
                Button("Rename", systemImage: "pencil") { name = n.title; naming = true }
                if desk.linked, !n.gist.isEmpty { Button("Keep in Tact", systemImage: "arrow.triangle.branch") { notes.keep(n) } }
                Button("Write it again", systemImage: "arrow.clockwise") { notes.again(n.id) }
                Button("Delete", systemImage: "trash", role: .destructive) { notes.drop(n.id) }
            } label: { RoundKey(icon: "ellipsis") }
            .accessibilityLabel("More")
        }
    }
    @ViewBuilder private func all(_ n: Note) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(n.title).headline2().fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
            Text(n.when).font(.subheadline).foregroundStyle(Palette.ink2)
        }
        if n.state != "ready" { state(n) } else if !n.why.isEmpty { Text(n.why).font(.callout).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
        if !n.gist.isEmpty { Text(n.gist).font(.title3.weight(.medium)).lineSpacing(3).fixedSize(horizontal: false, vertical: true) }
        if !n.tasks.isEmpty { jobs(n) }
        list("Decided", n.decided)
        list("What matters", n.points)
        list("Still open", n.open)
        if !n.lines.isEmpty {
            Button { Stage.shared.edit("What did we say about ") } label: { QuietLabel(text: "Ask about it") }.buttonStyle(Pressed())
            transcript(n)
        }
    }
    private func state(_ n: Note) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                if n.state != "held", n.state != "on" { Spinner() }
                Text(n.state == "on" && notes.waits(n.id) ? waiting : NoteWork.line(n)).font(.body.weight(.medium)).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
            }
            if n.state == "held" { Button { notes.again(n.id) } label: { QuietLabel(text: "Try again", filled: true) }.buttonStyle(Pressed()) }
        }
    }
    private func jobs(_ n: Note) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("To do").headline3().padding(.bottom, 4).accessibilityAddTraits(.isHeader)
            ForEach(n.tasks) { t in NoteTaskRow(note: n, task: t, first: t.id == n.tasks.first { $0.state == "open" }?.id) }
        }
    }
    @ViewBuilder private func list(_ title: String, _ all: [String]) -> some View {
        if !all.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text(title).headline3().accessibilityAddTraits(.isHeader)
                ForEach(all, id: \.self) { one in
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Circle().fill(Palette.signal).frame(width: 6, height: 6).alignmentGuide(.firstTextBaseline) { d in d[.bottom] + 4 }.accessibilityHidden(true)
                        Text(one).font(.body).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
    }
    private func transcript(_ n: Note) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Button { Haptics.tick(); withAnimation(Spring.answer) { every.toggle() } } label: {
                HStack(spacing: 8) {
                    Text("Every word").headline3()
                    Image(systemName: "chevron.down").font(.footnote.weight(.bold)).foregroundStyle(Palette.ink2).rotationEffect(.degrees(every ? 180 : 0))
                }
                .frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityHint(every ? "Hides it" : "Shows what was said, with the time")
            if every {
                LazyVStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(n.lines.enumerated()), id: \.offset) { _, l in
                        HStack(alignment: .firstTextBaseline, spacing: 14) {
                            Text(l.clock).font(.footnote.monospacedDigit()).foregroundStyle(Palette.ink2).frame(minWidth: 40, alignment: .trailing)
                            Text(l.text).font(.body).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
        }
    }
}

/// Something somebody said they would do. The first one shows what can be done with it, the others open with a tap.
struct NoteTaskRow: View {
    let note: Note, task: NoteTask, first: Bool
    @ObservedObject private var notes = Notes.shared
    @ObservedObject private var feed = HomeFeed.shared
    @State private var tapped: Bool?
    private var shown: Bool { task.state == "open" && (tapped ?? first) }
    private var where_: String {
        switch task.state {
        case "added": return "In your Reminders"
        case "handed": return feed.agents.first { $0.slug == task.agent }.map { "\($0.name) has it" } ?? "Handed over"
        default: return ""
        }
    }
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Button { notes.tick(note, task) } label: { TickMark(on: task.state == "done").frame(width: 44, height: 44).contentShape(Rectangle()) }
                .buttonStyle(.plain).padding(.leading, -10).padding(.top, -8).accessibilityLabel(task.state == "done" ? "Open again: \(task.what)" : "Done: \(task.what)")
            VStack(alignment: .leading, spacing: 3) {
                Text(task.what).font(.body.weight(.semibold)).strikethrough(task.state == "done", color: Palette.ink2).foregroundStyle(task.state == "done" ? Palette.ink2 : Palette.ink)
                if !task.under.isEmpty { Text(task.under).font(.subheadline).foregroundStyle(Palette.ink2) }
                if !where_.isEmpty { Text(where_).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.signal) }
                if shown {
                    if !task.quote.isEmpty { Text("“\(task.quote)”").font(.callout).foregroundStyle(Palette.ink2).padding(.top, 2) }
                    HStack(spacing: 8) {
                        Button { notes.remind(note, task) } label: { QuietLabel(text: "Remind me", filled: true) }
                        Button { notes.hand(note, task) } label: { QuietLabel(text: "Hand it over") }
                    }
                    .buttonStyle(Pressed()).padding(.top, 8).disabled(notes.busy.contains("\(note.id)tasks/\(task.id)/hand"))
                }
            }
            .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(.vertical, shown ? 14 : 8).padding(.horizontal, shown ? 14 : 0)
        .background(shown ? Palette.raised : .clear, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).padding(.horizontal, shown ? -14 : 0)
        .contentShape(Rectangle())
        .onTapGesture {
            if task.state == "handed", feed.has(task.agent) { Stage.shared.go(.agent(task.agent)); return }
            guard task.state == "open" else { return }
            withAnimation(Spring.answer) { tapped = !shown }
        }
    }
}

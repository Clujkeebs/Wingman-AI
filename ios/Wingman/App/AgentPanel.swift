// An agent up close: its bird, its job, what it does by itself, what it keeps in mind, what it may use, and its computer. Beside the
// talk in a wide window, over it in a small one.
import SwiftUI

enum AgentPart: String, CaseIterable, Identifiable {
    case details, computer, more
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
}

struct AgentPanel: View {
    let slug: String, page: Page
    /// It lies over the talk, so its browser may stand behind it already.
    var sheet = false
    let close: () -> Void
    @ObservedObject private var feed = HomeFeed.shared
    @ObservedObject private var chat: AgentChat
    @State private var open: Open? = Fixture.scene == "birds" ? .bird : Fixture.scene == "table" ? AgentTable(["name": "Prices", "rows": 9]).map { .table($0) } : nil
    enum Open: Identifiable {
        case bird, job, lessons, routine(Routine), note(AgentNote), table(AgentTable)
        var id: String {
            switch self {
            case .bird: return "bird"
            case .job: return "job"
            case .lessons: return "lessons"
            case .routine(let r): return "r" + r.id
            case .note(let n): return "n\(n.id)"
            case .table(let t): return "t" + t.id
            }
        }
    }
    init(slug: String, page: Page, sheet: Bool = false, close: @escaping () -> Void) {
        self.slug = slug; self.page = page; self.sheet = sheet; self.close = close
        chat = AgentChat.open(slug)
    }
    private var agent: AgentItem? { feed.agents.first { $0.slug == slug } ?? chat.agent }
    /// While there is something to see, its computer comes first.
    private func part(_ a: AgentItem) -> AgentPart {
        chat.part ?? (!sheet && a.browserURL != nil && (!a.browserClosed || a.waiting) ? .computer : .details)
    }

    var body: some View {
        ScrollView {
            if let agent {
                VStack(spacing: 20) {
                    head(agent)
                    pills(agent)
                    content(agent)
                    if !chat.trouble.isEmpty { Text(chat.trouble).font(.callout).foregroundStyle(Palette.bad).frame(maxWidth: .infinity, alignment: .leading) }
                }
                .padding(.horizontal, 20).padding(.top, 20).padding(.bottom, 32).frame(maxWidth: 620).frame(maxWidth: .infinity)
            } else { ProgressView().frame(maxWidth: .infinity, minHeight: 240) }
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
        .overlay(alignment: .topTrailing) { Button(action: close) { RoundKey(icon: "xmark", size: 44) }.buttonStyle(Pressed()).padding(14).accessibilityLabel("Close the details") }
        .foregroundStyle(Palette.ink)
        .sheet(item: $open) { opened($0) }
    }

    private func head(_ a: AgentItem) -> some View {
        VStack(spacing: 6) {
            Button { if !a.own { open = .bird } } label: { AgentFace(agent: a, size: 92, behind: Palette.room).frame(width: 110, height: 100).contentShape(Rectangle()) }
                .buttonStyle(Pressed()).disabled(a.own).accessibilityLabel(a.own ? a.name : "Change the look of \(a.name)")
            if !a.own { Button("Customize animal") { open = .bird }.frame(minHeight: 44) }
            Text(a.name).headline2().lineLimit(2).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
            Button { open = .job } label: { Text(a.job).font(.callout).foregroundStyle(Palette.ink2).lineLimit(a.own ? 6 : 2).multilineTextAlignment(.center).frame(maxWidth: 420).contentShape(Rectangle()) }
                .buttonStyle(.plain).disabled(a.own).accessibilityHint(a.own ? "" : "Shows its whole job, to change it")
        }
        .frame(maxWidth: .infinity)
    }
    private func pills(_ a: AgentItem) -> some View {
        let now = part(a)
        return HStack(spacing: 4) {
            ForEach(AgentPart.allCases) { p in
                Button { Haptics.tick(); withAnimation(Spring.snappy) { chat.part = p } } label: {
                    Text(p.title).font(.subheadline.weight(.medium)).lineLimit(1).minimumScaleFactor(0.7).foregroundStyle(p == now ? Palette.ink : Palette.ink2).padding(.horizontal, 16).frame(minHeight: 36)
                        .background(p == now ? Palette.line : .clear, in: Capsule()).frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityAddTraits(p == now ? .isSelected : [])
            }
        }
    }
    @ViewBuilder private func content(_ a: AgentItem) -> some View {
        switch part(a) {
        case .details: AgentDetails(agent: a, chat: chat, open: $open)
        case .computer: AgentComputer(agent: a, width: min(page.width, 620) - 40, sheet: sheet)
        case .more: AgentMore(agent: a, chat: chat, open: $open)
        }
    }
    @ViewBuilder private func opened(_ what: Open) -> some View {
        let done = { open = nil }
        switch what {
        case .bird: if let agent { BirdPicker(chat: chat, agent: agent, done: done) }
        case .job: AgentEditor(chat: chat, done: done)
        case .lessons: NavigationStack { LessonsView(who: slug, name: agent?.name ?? "it").toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", action: done) } } }
        case .routine(let r): RoutineSheet(chat: chat, routine: r, done: done)
        case .note(let n): NoteSheet(chat: chat, note: n, done: done)
        case .table(let t): TableSheet(chat: chat, table: t, done: done)
        }
    }
}

// MARK: - Its parts

/// A quiet white card with rows, and its name above it.
struct PanelCard<Content: View>: View {
    var title = ""
    @ViewBuilder let content: () -> Content
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !title.isEmpty { Text(title).font(.footnote.weight(.medium)).foregroundStyle(Palette.ink2).padding(.leading, 16).accessibilityAddTraits(.isHeader) }
            VStack(spacing: 0) { content() }
                .frame(maxWidth: .infinity, alignment: .leading).background(Palette.raised, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        }
    }
}

/// The hairline between two rows of a card.
struct RowLine: View { var body: some View { Palette.line.frame(height: 1).padding(.leading, 16) } }

/// One field with its button, under the rows it adds to. What goes wrong stands under it, and your words stay in it.
struct AddField: View {
    let hint: String, label: String
    var starters: [String] = []
    let add: (String) async -> String?
    @State private var text = ""
    @State private var busy = false
    @State private var why = ""
    private var clean: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .bottom, spacing: 8) {
                TextField(hint, text: $text, prompt: Text(hint).foregroundStyle(Palette.ink2), axis: .vertical).font(.callout).lineLimit(1...4).submitLabel(.done).onSubmit(send)
                    .padding(.vertical, 11).padding(.leading, 16)
                Button(action: send) {
                    Group { if busy { Spinner(color: Palette.buttonText) } else { Image(systemName: "plus").font(.callout.weight(.medium)) } }
                        .foregroundStyle(clean.isEmpty ? Palette.ink2 : Palette.buttonText).frame(width: 32, height: 32).background(clean.isEmpty ? Palette.line : Palette.button, in: Circle()).frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .buttonStyle(Pressed()).disabled(clean.isEmpty || busy).accessibilityLabel(label)
            }
            if !starters.isEmpty && clean.isEmpty {
                Menu {
                    ForEach(starters, id: \.self) { sentence in
                        Button(sentence) { text = sentence; why = "" }
                    }
                } label: { Label("Start with an example", systemImage: "sparkles") }
                .font(.callout).padding(.horizontal, 16).padding(.bottom, 12)
            }
            if !why.isEmpty { Text(why).font(.footnote).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 16).padding(.bottom, 10) }
        }
    }
    private func send() {
        let said = clean
        guard !said.isEmpty, !busy else { return }
        busy = true; why = ""
        Task {
            let wrong = await add(said)
            busy = false
            if let wrong { why = wrong } else { text = ""; Haptics.tick() }
        }
    }
}

/// What it does by itself, what it keeps in mind, and which of your apps it may use.
struct AgentDetails: View {
    let agent: AgentItem
    @ObservedObject var chat: AgentChat
    @Binding var open: AgentPanel.Open?
    @State private var all = false

    var body: some View {
        VStack(spacing: 24) {
            if chat.locks || !chat.items.isEmpty { GoalPart(agent: agent, chat: chat) }
            if let routines = chat.routines { list(routines) }
            if !chat.tables.isEmpty { TablesPart(chat: chat) { open = .table($0) } }
            if let notes = chat.notes { list(notes) }
            if !chat.apps.isEmpty { apps }
            if !chat.computers.isEmpty || chat.fileComputer != 0 { computerFiles }
            if let how = chat.how { Text(how.line).font(.footnote).foregroundStyle(Palette.ink2).multilineTextAlignment(.center).frame(maxWidth: .infinity) }
            if chat.routines == nil, chat.notes == nil { Text("Tell \(agent.name) in the talk when it should work and what to keep in mind.").font(.callout).foregroundStyle(Palette.ink2).multilineTextAlignment(.center) }
        }
    }
    private var examples: [String] {
        var lines = ["When a new email arrives, draft a reply if one is needed", "Check my calendar every Monday at 9"]
        for other in HomeFeed.shared.agents where other.slug != agent.slug && !other.own {
            lines.append("When \(other.name) finishes, review the result and flag anything missing")
        }
        return lines
    }
    private func list(_ routines: [Routine]) -> some View {
        PanelCard(title: "Routines") {
            ForEach(routines) { r in
                RoutineRow(routine: r, set: { on in Task { await chat.tell(chat.set(r, ["on": on])) } }, open: { open = .routine(r) })
                RowLine()
            }
            AddField(hint: "Add a routine: check prices every Monday at 9", label: "Add this routine", starters: examples) { await chat.add(routine: $0) }
        }
    }
    private func list(_ notes: [AgentNote]) -> some View {
        PanelCard(title: "What it remembers") {
            ForEach(all ? notes : Array(notes.prefix(6))) { n in
                Button { open = .note(n) } label: { NoteRow(note: n) }.buttonStyle(.plain).accessibilityHint("Change it or let it be forgotten")
                    .contextMenu { Button("Forget it", systemImage: "trash", role: .destructive) { forget(n) } }
                RowLine()
            }
            if notes.count > 6, !all {
                Button { withAnimation(Spring.answer) { all = true } } label: { Text("Show all \(notes.count)").font(.callout.weight(.medium)).foregroundStyle(Palette.signal).padding(.horizontal, 16).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle()) }.buttonStyle(.plain)
                RowLine()
            }
            AddField(hint: "Tell \(agent.name) something to remember", label: "Keep this in mind") { await chat.add(note: $0) }
        }
    }
    private func forget(_ n: AgentNote) { Task { await chat.tell(chat.remove(n)) } }
    private var computerFiles: some View {
        PanelCard(title: "Computer files") {
            Picker("Use", selection: Binding(get: { chat.fileComputer }, set: { id in
                Task { await chat.assignComputer(id) }
            })) {
                Text("Automatic").tag(0)
                ForEach(chat.computers) { c in
                    Text(c.name + (c.on ? "" : " · Offline")).tag(c.id)
                }
                if chat.fileComputer != 0 && !chat.computers.contains(where: { $0.id == chat.fileComputer }) {
                    Text("Disconnected").tag(chat.fileComputer)
                }
            }
            .pickerStyle(.menu).disabled(chat.assigning)
            Text(chat.fileComputer == 0 ? "Automatic can use a recently active computer. Choose a paired computer or VM to limit file access to it." : "Only this computer for file requests, even if it goes offline. Code still runs on your server. Changing computers resets file permissions.")
                .font(.footnote).foregroundStyle(Palette.ink2)
        }
    }
    private var apps: some View {
        PanelCard(title: "Apps it may use") {
            ForEach(chat.apps) { app in
                AppRow(app: app) { use in Task { await chat.tell(chat.allow(app, use)) } }
                if app.id != chat.apps.last?.id { RowLine() }
            }
        }
    }
}

private struct RoutineRow: View {
    let routine: Routine
    let set: (Bool) -> Void, open: () -> Void
    var body: some View {
        HStack(spacing: 12) {
            Button(action: open) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(routine.title).font(.body.weight(.medium)).lineLimit(2)
                    Text(routine.on ? routine.when : "Off").font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(2)
                }
                .multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityHint("What it does, when it runs next, and how to change it")
            Toggle(routine.title, isOn: Binding(get: { routine.on }, set: { set($0) })).labelsHidden().tint(Palette.accent)
        }
        .padding(.horizontal, 16).padding(.vertical, 8)
    }
}

private struct NoteRow: View {
    let note: AgentNote
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(note.text).font(.callout).lineLimit(4).fixedSize(horizontal: false, vertical: true)
            if !note.line.isEmpty { Text(note.line).font(.footnote).foregroundStyle(Palette.ink2) }
        }
        .multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 8).contentShape(Rectangle())
    }
}

private struct AppRow: View {
    let app: AgentApp
    let set: (AgentApp.Use) -> Void
    var body: some View {
        Menu {
            Picker(app.name, selection: Binding(get: { app.use }, set: { set($0) })) { ForEach(AgentApp.Use.allCases) { Text($0.title).tag($0) } }
        } label: {
            HStack(spacing: 8) {
                Text(app.name).font(.body.weight(.medium)).foregroundStyle(Palette.ink)
                Spacer(minLength: 0)
                Text(app.use.title).font(.callout).foregroundStyle(Palette.ink2)
                Image(systemName: "chevron.up.chevron.down").font(.caption.weight(.medium)).foregroundStyle(Palette.ink2).accessibilityHidden(true)
            }
            .padding(.horizontal, 16).frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Its browser on the land, and what it made.
struct AgentComputer: View {
    let agent: AgentItem, width: CGFloat, sheet: Bool
    @ObservedObject private var shelf = Shelf.shared
    private var files: [ShelfFile] { shelf.files.filter { $0.from == agent.name } }
    var body: some View {
        VStack(spacing: 24) {
            if agent.browserURL == nil { quiet("Its browser is closed. It opens one when the job needs it, and you can watch it here.") }
            // A page of this iPad is there only once: over the talk it is the one behind this.
            else if sheet, agent.onPad { quiet("The page it works on is on this device, above your talk with it.") }
            else { AgentWindow(agent: agent, width: width - 32).padding(16).frame(maxWidth: .infinity).background { Land() }.clipShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous)) }
            if !files.isEmpty {
                PanelCard(title: "Files it made") {
                    ForEach(files) { f in FileRow(file: f).padding(.horizontal, 12); if f.id != files.last?.id { RowLine() } }
                }
            }
        }
        .task { await shelf.load() }
    }
    private func quiet(_ text: String) -> some View {
        Text(text).font(.callout).foregroundStyle(Palette.ink2).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 12)
    }
}

/// Everything that is rarely needed: which AI, what it may do, teaching, pausing, copying, removing.
struct AgentMore: View {
    let agent: AgentItem
    @ObservedObject var chat: AgentChat
    @Binding var open: AgentPanel.Open?
    @ObservedObject private var ais = OwnAis.shared
    @State private var removing = false
    @State private var copying = false
    @State private var trustSends = false
    private var able: [OwnAi] { ais.list.filter(\.agents) }

    var body: some View {
        VStack(spacing: 20) {
            PanelCard {
                if !agent.own { thinks; RowLine() }
                may
            }
            PanelCard {
                row("What you taught it", "Rules it follows, and answers you made right", "graduationcap") { open = .lessons }
                if !agent.own { RowLine(); row("Change its name or job", "", "pencil") { open = .job } }
                if let code = agent.page { RowLine(); Link(destination: code) { label("Its code on GitHub", "", "chevron.left.forwardslash.chevron.right") } }
            }
            PanelCard {
                row(agent.paused ? "Wake it up" : "Pause it", agent.paused ? agent.pause : "It does nothing until you wake it", agent.paused ? "play" : "pause") { change(["paused": !agent.paused]) }
                if !agent.own, !agent.code { RowLine(); row(copying ? "Making a copy" : "Make a copy", "The same job, look and memory, with a new talk", "plus.square.on.square", copy).disabled(copying) }
                RowLine()
                row("Remove it", "", "trash", red: true) { removing = true }
            }
        }
        .confirmationDialog("Remove \(agent.name)?", isPresented: $removing, titleVisibility: .visible) {
            Button("Remove", role: .destructive) { Task { await chat.remove() } }
        } message: { Text(agent.code ? "It stops working. What it already saved on GitHub stays there." : "It stops working and leaves your list.") }
        .task { if ais.presets.isEmpty { await ais.load() } }
    }
    private func change(_ what: [String: Any]) { Task { if !(await chat.change(what)) { chat.trouble = chat.problem } } }
    private func copy() { copying = true; Task { await chat.tell(chat.copy()); copying = false } }

    private var agentChoice: String {
        if let id = agent.aiId {
            if id == 0 { return "Prefer Claude if connected" }
            guard let ai = able.first(where: { $0.id == id }), ai.ok, !ai.model.isEmpty else { return "Model unavailable" }
            return ai.displayModel
        }
        if !agent.ai.isEmpty { return agent.ai }
        if ais.auto?.on == true { return "Automatic by task" }
        return able.first(where: { $0.id == ais.roles["agents"] && $0.ok })?.displayModel ?? "No preferred agent model"
    }
    private var thinks: some View {
        Menu {
            Button("Use shared agent settings") { runOn(nil) }
            Button("Prefer Claude if connected") { runOn(0) }
            ForEach(able.filter { $0.ok && !$0.model.isEmpty }) { ai in Button(ai.displayModel) { runOn(ai.id) } }
        } label: { label("AI for the next run", agentChoice, "cpu", end: "chevron.up.chevron.down") }
        .buttonStyle(.plain)
    }
    private func runOn(_ id: Int?) { change(["ai": id.map { $0 as Any } ?? NSNull()]) }
    @ViewBuilder private var may: some View {
        if agent.free {
            row("Reset permissions", "Allowed now: " + agent.permissions.joined(separator: ", "), "hand.raised") {
                change(["may": [String]()])
            }
        } else {
            row("Allow messages without asking", "For just one service, choose Always when I ask there. Payments still need your OK.", "hand.raised") {
                trustSends = true
            }
            .confirmationDialog("Let \(agent.name) send messages without asking?", isPresented: $trustSends, titleVisibility: .visible) {
                Button("Allow across connected accounts") { change(["may": ["send"]]) }
                Button("Keep asking", role: .cancel) {}
            } message: { Text("This includes messages sent while you’re away. Reset permissions here at any time.") }
        }
    }
    private func row(_ title: String, _ detail: String, _ icon: String, red: Bool = false, _ act: @escaping () -> Void) -> some View {
        Button { Haptics.tick(); act() } label: { label(title, detail, icon, end: nil, red: red) }.buttonStyle(.plain)
    }
    private func label(_ title: String, _ detail: String, _ icon: String, end: String? = nil, red: Bool = false) -> some View {
        HStack(spacing: 14) {
            Image(systemName: icon).font(.body.weight(.medium)).foregroundStyle(red ? Palette.bad : Palette.ink2).frame(width: 26).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.body.weight(.medium)).foregroundStyle(red ? Palette.bad : Palette.ink)
                if !detail.isEmpty { Text(detail).font(.subheadline).foregroundStyle(Palette.ink2) }
            }
            .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if let end { Image(systemName: end).font(.caption.weight(.medium)).foregroundStyle(Palette.ink2).accessibilityHidden(true) }
        }
        .padding(.horizontal, 16).padding(.vertical, 8).frame(minHeight: 44).contentShape(Rectangle())
    }
}

// MARK: - What opens over it

extension BirdShape {
    var title: String { self == .pip ? "Songbird" : rawValue.replacingOccurrences(of: "([a-z])([A-Z])", with: "$1 $2", options: .regularExpression).capitalized }
}

/// Another bird, or another colour. It shows at once.
struct BirdPicker: View {
    @ObservedObject var chat: AgentChat
    let agent: AgentItem, done: () -> Void
    @State private var query = ""
    @State private var bird: Bird
    @State private var saving = false
    @State private var issue = ""
    @Environment(\.accessibilityReduceMotion) private var reduced
    init(chat: AgentChat, agent: AgentItem, done: @escaping () -> Void) {
        self.chat = chat; self.agent = agent; self.done = done
        _bird = State(wrappedValue: Faces.of(agent))
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    BirdView(bird: bird, size: 128, behind: Palette.room, preview: true)
                        .id(bird.shape).transition(.opacity)
                        .padding(.top, 8)
                        .animation(reduced || Fixture.on ? nil : .easeOut(duration: 0.16), value: bird.shape)
                    if !issue.isEmpty { Text(issue).font(.callout).foregroundStyle(Palette.bad) }
                    Text(bird.shape.title).headline3()
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 52), spacing: 10)], spacing: 10) { ForEach(BirdColour.allCases, id: \.self) { colour($0) } }
                    if chat.supportsAnimalStyle {
                        VStack(spacing: 4) {
                            Picker("Accent", selection: $bird.accent) {
                                Text("Match body").tag(nil as BirdColour?)
                                ForEach(BirdColour.allCases, id: \.self) { colour in
                                    Text(colour.rawValue.capitalized).tag(Optional(colour))
                                }
                            }
                            .frame(minHeight: 44)
                            Picker("Motion while working", selection: $bird.motion) {
                                ForEach(AnimalMotion.allCases, id: \.self) { pace in
                                    Text(pace.rawValue.capitalized).tag(pace)
                                }
                            }
                            .frame(minHeight: 44)
                            if reduced { Text("Reduce Motion keeps the preview still.").font(.footnote) }
                        }
                        .pickerStyle(.menu)
                    }
                    TextField("Search \(BirdShape.allCases.count) animals", text: $query).textFieldStyle(.roundedBorder)
                    if matches.isEmpty { Text("No match. Try fox, whale or tiger.") }
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: 10)], spacing: 10) { ForEach(matches, id: \.self) { shape($0) } }
                }
                .padding(20).frame(maxWidth: 520).frame(maxWidth: .infinity)
            }
            .background(Palette.room).titled(agent.name)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: done) }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "Saving…" : "Done") {
                        guard !saving else { return }
                        saving = true; issue = ""
                        Task { [bird] in
                            let problem = await chat.wear(bird)
                            saving = false
                            if let problem { issue = problem } else { done() }
                        }
                    }
                }
            }
            .disabled(saving)
        }
        .interactiveDismissDisabled(saving)
        .tint(Palette.signal)
    }
    private var matches: [BirdShape] {
        BirdShape.allCases.filter { query.isEmpty || $0.title.localizedCaseInsensitiveContains(query) }
    }
    private func shape(_ s: BirdShape) -> some View {
        let on = bird.shape == s
        return Button { Haptics.tick(); bird.shape = s } label: {
            VStack {
                BirdView(bird: Bird(s, bird.colour), size: 50, behind: Palette.raised)
                Text(s.title).font(.caption).multilineTextAlignment(.center)
            }.frame(maxWidth: .infinity, minHeight: 84).background(Palette.raised, in: RoundedRectangle(cornerRadius: Radius.window, style: .continuous))
                .overlay { RoundedRectangle(cornerRadius: Radius.window, style: .continuous).strokeBorder(Palette.ink, lineWidth: on ? 2 : 0) }
        }
        .buttonStyle(Pressed()).accessibilityLabel(s.title).accessibilityAddTraits(on ? .isSelected : [])
    }
    private func colour(_ c: BirdColour) -> some View {
        let on = bird.colour == c
        return Button { Haptics.tick(); bird.colour = c } label: {
            Circle().fill(Color(hex: c.hex.body)).frame(width: 34, height: 34).padding(5).overlay { Circle().strokeBorder(Palette.ink, lineWidth: on ? 2 : 0) }.frame(minWidth: 48, minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(Pressed()).accessibilityLabel(c.rawValue.capitalized).accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// What a routine does and when, to change, to run now, or to remove.
struct RoutineSheet: View {
    @ObservedObject var chat: AgentChat
    let routine: Routine, done: () -> Void
    @State private var title: String
    @State private var task: String
    @State private var hours: Hours?
    @State private var busy = false
    @State private var why = ""
    @State private var told = false
    init(chat: AgentChat, routine: Routine, done: @escaping () -> Void) {
        self.chat = chat; self.routine = routine; self.done = done
        _title = State(wrappedValue: routine.title); _task = State(wrappedValue: routine.task); _hours = State(wrappedValue: Hours(routine.schedule))
    }
    /// Only what you changed.
    private var change: [String: Any] {
        var out: [String: Any] = [:]
        let name = title.trimmingCharacters(in: .whitespacesAndNewlines), does = task.trimmingCharacters(in: .whitespacesAndNewlines)
        if !name.isEmpty, name != routine.title { out["title"] = name }
        if !does.isEmpty, does != routine.task { out["task"] = does }
        if let hours, hours != Hours(routine.schedule) { out["schedule"] = hours.text }
        return out
    }
    var body: some View {
        NavigationStack {
            Listing {
                Section("Name") { TextField("Name", text: $title) }
                Section("What it does") { TextField("What it does", text: $task, axis: .vertical).lineLimit(2...10) }
                when
                Section {
                    Button(told ? "It’s on it" : "Run it now") { run { told = true; return await chat.start(routine) } }.disabled(busy || told)
                    Button("Remove it", role: .destructive) { done(); Task { await chat.tell(chat.remove(routine)) } }
                } footer: { if let last = routine.last { Footnote("Last run: " + WingmanTalk.moment(last)) } }
                if !why.isEmpty { Text(why).foregroundStyle(Palette.bad) }
            }
            .titled(routine.title)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: done) }
                ToolbarItem(placement: .confirmationAction) { Button("Save") { let now = change; run { let wrong = await chat.set(routine, now); if wrong == nil { done() }; return wrong } }.disabled(busy || change.isEmpty) }
            }
        }
        .tint(Palette.signal)
    }
    private var when: some View {
        Section {
            if let now = hours {
                Picker("Days", selection: Binding(get: { now.days }, set: { hours?.days = $0 })) {
                    Text("Every day").tag(Hours.Days.every)
                    Text("Weekdays").tag(Hours.Days.work)
                    ForEach(Hours.names, id: \.0) { short, name in Text(name).tag(Hours.Days.one(short)) }
                }
                DatePicker("Time", selection: clock(now), displayedComponents: .hourAndMinute)
            } else { Text(routine.when) }
        } header: { Text("When") } footer: { footer }
    }
    @ViewBuilder private var footer: some View {
        if hours == nil { Footnote("To change this, just tell it in the talk.") } else if routine.on, let next = routine.next { Footnote("Next: " + AgentItem.spell(next)) }
    }
    private func clock(_ now: Hours) -> Binding<Date> {
        Binding {
            Calendar.current.date(bySettingHour: now.hour, minute: now.minute, second: 0, of: Date()) ?? Date()
        } set: { at in
            let part = Calendar.current.dateComponents([.hour, .minute], from: at)
            hours?.hour = part.hour ?? now.hour; hours?.minute = part.minute ?? now.minute
        }
    }
    private func run(_ work: @escaping () async -> String?) {
        busy = true; why = ""
        Task { if let wrong = await work() { why = wrong; told = false }; busy = false }
    }
}

/// One thing it keeps in mind, to put right or to let go.
struct NoteSheet: View {
    @ObservedObject var chat: AgentChat
    let note: AgentNote, done: () -> Void
    @State private var text: String
    @State private var why = ""
    @State private var busy = false
    init(chat: AgentChat, note: AgentNote, done: @escaping () -> Void) {
        self.chat = chat; self.note = note; self.done = done
        _text = State(wrappedValue: note.text)
    }
    private var clean: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    var body: some View {
        NavigationStack {
            Listing {
                Section { TextField("What to remember", text: $text, axis: .vertical).lineLimit(2...10) } footer: { Footnote(note.line) }
                Section { Button("Forget it", role: .destructive) { done(); Task { await chat.tell(chat.remove(note)) } } }
                if !why.isEmpty { Text(why).foregroundStyle(Palette.bad) }
            }
            .titled("It remembers")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: done) }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(busy || clean.isEmpty || clean == note.text) }
            }
        }
        .tint(Palette.signal).presentationDetents([.medium, .large])
    }
    private func save() {
        busy = true
        Task { if let wrong = await chat.set(note, clean) { why = wrong } else { done() }; busy = false }
    }
}

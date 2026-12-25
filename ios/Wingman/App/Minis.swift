// Small apps you asked for in a sentence: what an entry is made of, how it is listed and what is added up came from Wingman; the
// app draws it and keeps nothing. Under My things each shows its numbers, and opened it can be filled in by hand or by voice.
import SwiftUI
import UniformTypeIdentifiers
import WidgetKit

struct Mini: Identifiable, Equatable {
    enum Value: Equatable {
        case text(String), number(Double), flag(Bool)
        init?(_ v: Any) {
            if let s = v as? String { self = .text(s) }
            else if let n = v as? NSNumber { self = CFGetTypeID(n) == CFBooleanGetTypeID() ? .flag(n.boolValue) : .number(n.doubleValue) }
            else { return nil }
        }
        var any: Any { switch self { case .text(let s): return s; case .number(let n): return n; case .flag(let b): return b } }
        var isTrue: Bool { self == .flag(true) }
    }
    struct Field: Identifiable, Equatable { let key: String, label: String, type: String, options: [String], start: Value?, worked: Bool, need: Bool; var id: String { key } }
    struct Total: Equatable { let label: String, value: Double, money: Bool }
    struct Row: Identifiable, Equatable { let id: Int; var data: [String: Value]; /** Which picture it has, and where the thing is in it. */ var pic = "", box: [Double] = [] }

    let slug: String, title: String, icon: String, color: String, one: String, currency: String, fields: [Field]
    let name: String, under: [String], value: String, done: String, group: String, sort: String, down: Bool
    var totals: [Total], rows: [Row], count: Int, undo: Bool
    var id: String { slug }

    init?(_ r: [String: Any]) {
        guard let slug = r["slug"] as? String, let title = r["title"] as? String, let list = r["fields"] as? [[String: Any]], let show = r["show"] as? [String: Any], let name = show["title"] as? String else { return nil }
        self.slug = slug; self.title = title; self.name = name
        icon = r["icon"] as? String ?? "square.grid.2x2.fill"; color = r["color"] as? String ?? ""; one = r["one"] as? String ?? "entry"; currency = r["currency"] as? String ?? "USD"
        fields = list.compactMap { f in
            guard let key = f["key"] as? String, let type = f["type"] as? String else { return nil }
            return Field(key: key, label: f["label"] as? String ?? key, type: type, options: f["options"] as? [String] ?? [], start: f["start"].flatMap { Value($0) }, worked: f["sum"] is String, need: f["need"] as? Bool ?? false)
        }
        under = show["under"] as? [String] ?? []; value = show["value"] as? String ?? ""; done = show["done"] as? String ?? ""
        group = show["group"] as? String ?? ""; sort = show["sort"] as? String ?? ""; down = show["down"] as? Bool ?? false
        totals = (r["totals"] as? [[String: Any]] ?? []).compactMap { t in
            guard let label = t["label"] as? String, let v = t["value"] as? NSNumber else { return nil }
            return Total(label: label, value: v.doubleValue, money: t["type"] as? String == "money")
        }
        rows = (r["rows"] as? [[String: Any]] ?? []).compactMap { x in
            guard let id = x["id"] as? Int, let data = x["data"] as? [String: Any] else { return nil }
            return Row(id: id, data: data.compactMapValues { Value($0) }, pic: x["pic"] as? String ?? "", box: (x["box"] as? [NSNumber] ?? []).map(\.doubleValue))
        }
        count = r["count"] as? Int ?? rows.count; undo = r["undo"] as? Bool ?? false
    }

    /// Its colour is in its sign. The rest of it is as quiet as everything else.
    var sign: Color {
        let colour: BirdColour
        switch color {
        case "red": colour = .brick
        case "orange": colour = .tangerine
        case "yellow": colour = .sun
        case "green": colour = .leaf
        case "blue": colour = .cobalt
        case "teal": colour = .lagoon
        case "pink": colour = .raspberry
        default: colour = .violet
        }
        return Kin(colour).name
    }
    func field(_ key: String) -> Field? { fields.first { $0.key == key } }

    /// How a value is written: money with its sign, a day as a day.
    func written(_ key: String, _ v: Value?) -> String {
        guard let v, let f = field(key) else { return "" }
        switch v {
        case .flag(let on): return on ? f.label : ""
        case .number(let n): return f.type == "money" ? Self.money(n, currency) : n.formatted(.number.precision(.fractionLength(0...2)))
        case .text(let s):
            guard f.type == "date", let day = Self.days.date(from: s) else { return s }
            return day.formatted(.dateTime.day().month(.abbreviated))
        }
    }
    func written(_ t: Total) -> String { t.money ? Self.money(t.value, currency) : t.value.formatted(.number.precision(.fractionLength(0...2))) }
    static func money(_ n: Double, _ currency: String) -> String { n.formatted(.currency(code: currency).precision(.fractionLength(n == n.rounded() ? 0 : 2))) }
    static let days: DateFormatter = { let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX"); return f }()

    /// In the order the app asks for, in its groups. What is ticked off goes to the end of its group.
    var sorted: [(title: String, rows: [Row])] {
        func key(_ r: Row) -> Value? { sort.isEmpty ? nil : r.data[sort] }
        func before(_ a: Row, _ b: Row) -> Bool {
            let x = a.data[done]?.isTrue == true, y = b.data[done]?.isTrue == true
            if !done.isEmpty, x != y { return !x }
            switch (key(a), key(b)) {
            case (.number(let m), .number(let n)) where m != n: return down ? m > n : m < n
            case (.text(let m), .text(let n)) where m != n: return m.isEmpty ? false : n.isEmpty ? true : down ? m > n : m < n
            default: return a.id > b.id
            }
        }
        let all = rows.sorted(by: before)
        guard !group.isEmpty, let f = field(group) else { return all.isEmpty ? [] : [("", all)] }
        func of(_ r: Row) -> String { let w = written(group, r.data[group]); return w.isEmpty ? "Other" : w }
        let seen = all.map(of).reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
        let order = f.options.filter(seen.contains) + seen.filter { !f.options.contains($0) }
        return order.map { name in (name, all.filter { of($0) == name }) }
    }
}

@MainActor
final class MiniApps: ObservableObject {
    static let shared = MiniApps()
    /// Their numbers, for the first screen.
    @Published var list: [Mini] = []
    /// The ones that were opened, with every entry.
    @Published private(set) var open: [String: Mini] = [:]
    @Published var problem = ""

    func take(list rows: [[String: Any]]) { let now = rows.compactMap(Mini.init); if now != list { withAnimation(Spring.answer) { list = now }; Self.widgets() } }
    /// The one on your Home Screen shows the same numbers a moment later.
    private static func widgets() { if !Fixture.on { WidgetCenter.shared.reloadTimelines(ofKind: "WingmanApps") } }
    func of(_ slug: String) -> Mini? { open[slug] ?? list.first { $0.slug == slug } }
    func put(_ m: Mini) { open[m.slug] = m; if let i = list.firstIndex(where: { $0.slug == m.slug }) { if list[i].totals != m.totals || list[i].count != m.count { Self.widgets() }; list[i] = m } }

    func load(_ slug: String) async {
        guard !Fixture.on else { return }
        do { if let r = try await SharedConfig.get("/v1/minis/" + slug) as? [String: Any], let m = Mini(r) { withAnimation(Spring.answer) { put(m) }; problem = "" } }
        catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
    /// Something changed on the server: the numbers, and the ones that are open.
    func refresh() async { for slug in open.keys { await load(slug) } }

    /// True when it was saved.
    @discardableResult func save(_ m: Mini, _ row: Int?, _ data: [String: Any]) async -> Bool {
        guard !Fixture.on else { return true }
        do {
            let r = try await SharedConfig.post("/v1/minis/\(m.slug)/rows" + (row.map { "/\($0)" } ?? ""), data)
            if let now = Mini(r) { withAnimation(Spring.answer) { put(now) } }
            problem = ""
            return true
        } catch { problem = error.localizedDescription; return false }
    }
    func tick(_ m: Mini, _ row: Mini.Row) {
        Haptics.tick()
        let on = row.data[m.done]?.isTrue != true
        if var now = open[m.slug], let i = now.rows.firstIndex(where: { $0.id == row.id }) { now.rows[i].data[m.done] = .flag(on); withAnimation(Spring.answer) { open[m.slug] = now } }
        Task { if !(await save(m, row.id, [m.done: on])) { await load(m.slug) } }
    }
    func drop(_ m: Mini, _ row: Int) { Task { do { try await SharedConfig.delete("/v1/minis/\(m.slug)/rows/\(row)") } catch { problem = error.localizedDescription }; await load(m.slug) } }
    /// The app without its entries, as a file to send. Whoever opens it in their Wingman gets the same app, empty.
    func seed(_ m: Mini) async -> URL? {
        do {
            let data = Fixture.on ? Data("{}".utf8) : try await SharedConfig.bytes("/v1/minis/\(m.slug)/seed")
            let name = m.title.filter { $0.isLetter || $0.isNumber || $0 == " " || $0 == "-" }
            let to = URL.temporaryDirectory.appending(path: (name.isEmpty ? "App" : name) + ".wingman")
            try data.write(to: to, options: .atomic)
            return to
        } catch { problem = error.localizedDescription; return nil }
    }
    /// One that somebody sent you. You are asked before it is added.
    @Published var offered: Offer?
    struct Offer: Identifiable { let id = UUID(); let title: String; let data: [String: Any] }
    func offer(_ url: URL) -> Bool {
        guard url.isFileURL, url.pathExtension.lowercased() == "wingman" else { return false }
        let open = url.startAccessingSecurityScopedResource()
        defer { if open { url.stopAccessingSecurityScopedResource() } }
        guard let raw = try? Data(contentsOf: url), raw.count < 200_000, let all = try? JSONSerialization.jsonObject(with: raw) as? [String: Any], all["wingman"] != nil, let app = all["app"] as? [String: Any] else {
            Brain.shared.notice = "That file isn’t a Wingman app."
            return true
        }
        offered = Offer(title: app["title"] as? String ?? "App", data: all)
        return true
    }
    func add(_ o: Offer) {
        Task {
            do {
                guard let m = Mini(try await SharedConfig.post("/v1/minis", o.data)) else { throw SharedConfig.APIError.invalid }
                put(m); await HomeFeed.shared.load(); Stage.shared.show(.mini(m.slug))
            } catch { Brain.shared.notice = "I couldn’t add it. " + error.localizedDescription }
        }
    }

    /// An agent looks them up and writes them in, one after the other.
    func prices(_ m: Mini) {
        Haptics.tick()
        Task {
            do { _ = try await SharedConfig.post("/v1/minis/\(m.slug)/prices", timeout: 30); Brain.shared.notice = "I’m looking them up. They fill in one after the other."; await load(m.slug) }
            catch { problem = error.localizedDescription }
        }
    }
    func undo(_ m: Mini) { Task { do { if let now = Mini(try await SharedConfig.post("/v1/minis/\(m.slug)/undo")) { withAnimation(Spring.answer) { put(now) } } } catch { problem = error.localizedDescription } } }
    func remove(_ m: Mini) {
        Task {
            do { try await SharedConfig.delete("/v1/minis/" + m.slug) } catch { Brain.shared.notice = error.localizedDescription; return }
            withAnimation(Spring.answer) { list.removeAll { $0.slug == m.slug }; open[m.slug] = nil }
            Stage.shared.corner = .day
        }
    }
}

// MARK: - Under My things

/// Its sign, its name and the number that matters most.
struct MiniTile: View {
    let mini: Mini
    var body: some View {
        let top = mini.totals.first, shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
        Button { Stage.shared.show(.mini(mini.slug)) } label: {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .top) {
                    Text(mini.title).font(.callout.weight(.medium)).lineLimit(2).multilineTextAlignment(.leading)
                    Spacer(minLength: 6)
                    Image(systemName: SymbolName.real(mini.icon)).font(.body.weight(.semibold)).foregroundStyle(mini.sign)
                }
                Spacer(minLength: 18)
                Text(top.map(mini.written) ?? String(mini.count)).headline2().lineLimit(1).minimumScaleFactor(0.55).contentTransition(.numericText())
                Text(top?.label ?? (mini.count == 1 ? mini.one : mini.one + "s")).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(1)
            }
            .padding(16).frame(maxWidth: .infinity, minHeight: 128, alignment: .leading).foregroundStyle(Palette.ink)
            .background(Palette.raised, in: shape).overlay { shape.strokeBorder(Palette.line) }.contentShape(Rectangle())
        }
        .buttonStyle(Pressed()).accessibilityElement(children: .combine).accessibilityAddTraits(.isButton)
    }
}

/// A name from the server that this iPadOS does not have gets the plain one.
enum SymbolName { static func real(_ name: String) -> String { UIImage(systemName: name) == nil ? "square.grid.2x2.fill" : name } }

/// The same app under the answer that made it.
struct MiniCard: View {
    let slug: String
    @ObservedObject private var apps = MiniApps.shared
    var body: some View {
        Group { if let m = apps.of(slug) { MiniTile(mini: m).frame(maxWidth: 280) } else { Text("That app is gone.").font(.callout).foregroundStyle(Palette.ink2) } }
            .task { if apps.of(slug) == nil { await apps.load(slug) } }
    }
}

// MARK: - Opened

struct MiniRoom: View {
    let slug: String, page: Page
    @ObservedObject private var apps = MiniApps.shared
    /// The entry being written. 0 is a new one.
    @State private var writing: Int?
    @State private var removing = false
    @State private var file: URL?

    var body: some View {
        if let m = apps.of(slug) {
            CornerPage(title: "", page: page) { menu(m) } content: {
                head(m)
                if !apps.problem.isEmpty { Text(apps.problem).font(.callout).foregroundStyle(Palette.bad) }
                if writing == 0 { MiniForm(mini: m, row: nil) { withAnimation(Spring.answer) { writing = nil } } }
                if m.count == 0, writing == nil { Text("Nothing in it yet. Say what happened, like “bought one for 40”, type it in, or hold things up to the camera.").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
                ForEach(m.sorted, id: \.title) { part in
                    VStack(alignment: .leading, spacing: 0) {
                        if !part.title.isEmpty {
                            HStack { Text(part.title).headline3(); Spacer(); Text("\(part.rows.count)").font(.callout.monospacedDigit()).foregroundStyle(Palette.ink2) }.padding(.bottom, 6).accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
                        }
                        ForEach(part.rows) { r in
                            if writing == r.id { MiniForm(mini: m, row: r) { withAnimation(Spring.answer) { writing = nil } }.padding(.vertical, 8) } else { MiniRow(mini: m, row: r) { withAnimation(Spring.answer) { writing = r.id } } }
                        }
                    }
                }
            }
            .task(id: slug) { await apps.load(slug); file = await apps.seed(m) }
            .confirmationDialog("Remove \(m.title) and everything in it?", isPresented: $removing, titleVisibility: .visible) { Button("Remove", role: .destructive) { apps.remove(m) } }
        } else { CornerPage(title: "Gone", page: page) { EmptyView() } content: { Text("That app isn’t there any more.").foregroundStyle(Palette.ink2) } }
    }
    private func head(_ m: Mini) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(alignment: .top) {
                Text(m.title).headline1().lineLimit(2).minimumScaleFactor(0.7).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 12)
                Image(systemName: SymbolName.real(m.icon)).font(.title.weight(.semibold)).foregroundStyle(m.sign).padding(.top, 6)
            }
            if !m.totals.isEmpty {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 112), spacing: 16, alignment: .topLeading)], alignment: .leading, spacing: 16) {
                    ForEach(m.totals, id: \.label) { t in
                        VStack(alignment: .leading, spacing: 0) {
                            Text(m.written(t)).font(.title2.weight(.bold)).lineLimit(1).minimumScaleFactor(0.6).contentTransition(.numericText())
                            Text(t.label).font(.footnote).foregroundStyle(Palette.ink2)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }
            Flow(spacing: 10) {
                Button { Stage.shared.listen(for: nil, before: "In my app \(m.title): ") } label: { key("Say it", "mic.fill", Palette.button, Palette.buttonText) }
                Button { Stage.shared.show(.eyes); Eyes.shared.write(app: m.title) } label: { key("Show it", "camera.fill", Palette.line, Palette.ink) }
                Button { withAnimation(Spring.answer) { writing = 0 } } label: { key("Type it in", "plus", Palette.line, Palette.ink) }
            }
            .buttonStyle(Pressed())
        }
        .padding(24).frame(maxWidth: .infinity, alignment: .leading).background(Palette.raised, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
    private func key(_ text: String, _ icon: String, _ back: Color, _ ink: Color) -> some View {
        Label(text, systemImage: icon).font(.body.weight(.semibold)).lineLimit(1).foregroundStyle(ink).padding(.horizontal, 18).frame(minHeight: 48).background(back, in: Capsule()).contentShape(Capsule())
    }
    private func menu(_ m: Mini) -> some View {
        Menu {
            if m.count > 0 { Button("Find out what they’re worth", systemImage: "tag") { apps.prices(m) } }
            Button("Change how it works", systemImage: "wand.and.stars") { Stage.shared.edit("Change my app \(m.title): ") }
            if let file { ShareLink(item: file, preview: SharePreview(m.title)) { Label("Send this app to someone", systemImage: "square.and.arrow.up") } }
            if m.count > 0 { ShareLink(item: MiniSheet(slug: m.slug, title: m.title), preview: SharePreview(m.title)) { Label("Send it as a spreadsheet", systemImage: "tablecells") } }
            if m.undo { Button("Undo the last change", systemImage: "arrow.uturn.backward") { apps.undo(m) } }
            Divider()
            Button("Remove", systemImage: "trash", role: .destructive) { removing = true }
        } label: { RoundKey(icon: "ellipsis") }
        .accessibilityLabel("More about \(m.title)")
    }
}

/// Every entry as a spreadsheet, fetched the moment you send it, so it is never an old one.
struct MiniSheet: Transferable {
    let slug: String, title: String
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(exportedContentType: .commaSeparatedText) { sheet in
            let data = try await SharedConfig.bytes("/v1/minis/\(sheet.slug)/sheet")
            let name = sheet.title.filter { $0.isLetter || $0.isNumber || $0 == " " || $0 == "-" }
            let to = URL.temporaryDirectory.appending(path: (name.isEmpty ? "List" : name) + ".csv")
            try data.write(to: to, options: .atomic)
            return SentTransferredFile(to)
        }
    }
}

struct MiniRow: View {
    let mini: Mini, row: Mini.Row, edit: () -> Void
    @ObservedObject private var apps = MiniApps.shared
    var body: some View {
        let done = row.data[mini.done]?.isTrue == true
        // A result that is still nothing, such as the profit of something not sold yet, is left out.
        let empty = mini.field(mini.value)?.worked == true && row.data[mini.value] == .number(0)
        let under = mini.under.filter { $0 != mini.group }.map { mini.written($0, row.data[$0]) }.filter { !$0.isEmpty }.joined(separator: ", ")
        HStack(spacing: 14) {
            if !mini.done.isEmpty {
                Button { apps.tick(mini, row) } label: { TickMark(on: done).frame(width: 44, height: 44).contentShape(Rectangle()) }.buttonStyle(.plain).padding(.leading, -10).accessibilityLabel((mini.field(mini.done)?.label ?? "Done") + ", " + mini.written(mini.name, row.data[mini.name])).accessibilityAddTraits(done ? .isSelected : [])
            }
            Button(action: edit) {
                HStack(spacing: 12) {
                    if !row.pic.isEmpty { MiniPicture(slug: mini.slug, row: row).opacity(done ? 0.5 : 1).padding(.vertical, 5) }
                    VStack(alignment: .leading, spacing: 1) {
                        Text(mini.written(mini.name, row.data[mini.name])).font(.body.weight(.semibold)).multilineTextAlignment(.leading).foregroundStyle(done ? Palette.ink2 : Palette.ink)
                        if !under.isEmpty { Text(under).font(.subheadline).foregroundStyle(Palette.ink2).lineLimit(2).multilineTextAlignment(.leading) }
                    }
                    Spacer(minLength: 8)
                    if !mini.value.isEmpty, !empty { Text(mini.written(mini.value, row.data[mini.value])).font(.body.weight(.semibold).monospacedDigit()).foregroundStyle(done ? Palette.ink2 : Palette.ink) }
                }
                .frame(minHeight: 56).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .overlay(alignment: .bottom) { Rectangle().fill(Palette.line).frame(height: 1) }
        .contextMenu { Button("Change", systemImage: "pencil", action: edit); Button("Remove", systemImage: "trash", role: .destructive) { apps.drop(mini, row.id) } }
    }
}

/// Every field that is yours to fill in. What is worked out is left out.
struct MiniForm: View {
    let mini: Mini, row: Mini.Row?, close: () -> Void
    @ObservedObject private var apps = MiniApps.shared
    @State private var said: [String: String] = [:]
    @State private var flags: [String: Bool] = [:]
    @State private var dates: [String: Date] = [:]
    @State private var saving = false
    @FocusState private var at: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let row, !row.pic.isEmpty { MiniPicture(slug: mini.slug, row: row, large: true).frame(maxWidth: .infinity) }
            ForEach(mini.fields.filter { !$0.worked }) { f in line(f) }
            HStack(spacing: 10) {
                Button(action: save) { QuietLabel(text: saving ? "Saving" : row == nil ? "Add it" : "Save", filled: true) }.disabled(saving)
                Button(action: close) { QuietLabel(text: "Cancel") }
                Spacer(minLength: 0)
                if let row { Button { close(); apps.drop(mini, row.id) } label: { RoundKey(icon: "trash", size: 44) }.accessibilityLabel("Remove this \(mini.one)") }
            }
            .buttonStyle(Pressed()).padding(.top, 4)
        }
        .padding(20).background(Palette.raised, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .onAppear(perform: fill).onChange(of: at) { _, now in Stage.shared.cornerTyping = now != nil }.onDisappear { Stage.shared.cornerTyping = false }
    }
    @ViewBuilder private func line(_ f: Mini.Field) -> some View {
        switch f.type {
        case "check": Toggle(f.label, isOn: Binding(get: { flags[f.key] ?? false }, set: { flags[f.key] = $0 })).tint(Palette.accent)
        case "choice":
            HStack {
                Text(f.label)
                Spacer(minLength: 12)
                Picker(f.label, selection: Binding(get: { said[f.key] ?? "" }, set: { said[f.key] = $0 })) {
                    Text("None").tag("")
                    ForEach(f.options, id: \.self) { Text($0).tag($0) }
                }
                .labelsHidden().tint(Palette.signal)
            }
        case "date":
            HStack {
                Text(f.label)
                Spacer(minLength: 12)
                if let day = dates[f.key] {
                    DatePicker(f.label, selection: Binding(get: { day }, set: { dates[f.key] = $0 }), displayedComponents: .date).labelsHidden()
                    Button { dates[f.key] = nil } label: { Image(systemName: "xmark").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 36, height: 44) }.buttonStyle(.plain).accessibilityLabel("No day")
                } else { Button("Set a day") { dates[f.key] = Date() }.font(.body.weight(.semibold)).foregroundStyle(Palette.signal).buttonStyle(.plain).frame(minHeight: 44) }
            }
        default:
            VStack(alignment: .leading, spacing: 4) {
                Text(f.label).font(.subheadline).foregroundStyle(Palette.ink2)
                TextField("", text: Binding(get: { said[f.key] ?? "" }, set: { said[f.key] = $0 }), axis: f.type == "long" ? .vertical : .horizontal).focused($at, equals: f.key)
                    .keyboardType(["money", "number"].contains(f.type) ? .decimalPad : f.type == "link" ? .URL : .default).textInputAutocapitalization(f.type == "link" ? .never : .sentences)
                    .font(.body.weight(.medium)).padding(.horizontal, 14).frame(minHeight: 46).background(Palette.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .accessibilityLabel(f.label)
            }
        }
    }
    private func fill() {
        for f in mini.fields where !f.worked {
            guard let v = row?.data[f.key] ?? (row == nil ? f.start : nil) else { continue }
            switch v {
            case .flag(let b): flags[f.key] = b
            case .number(let n): said[f.key] = n == 0 && row == nil ? "" : n.formatted(.number.grouping(.never).precision(.fractionLength(0...2)))
            case .text(let s): if f.type == "date" { dates[f.key] = s == "today" ? Date() : Mini.days.date(from: s) } else { said[f.key] = s }
            }
        }
    }
    private func save() {
        var data: [String: Any] = [:]
        for f in mini.fields where !f.worked {
            switch f.type {
            case "check": data[f.key] = flags[f.key] ?? false
            case "date": data[f.key] = dates[f.key].map { Mini.days.string(from: $0) } ?? ""
            default: data[f.key] = (said[f.key] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
        if let missing = mini.fields.first(where: { $0.need && !$0.worked && (data[$0.key] as? String) == "" }) { apps.problem = "\(missing.label) is missing."; at = missing.key; return }
        saving = true; at = nil
        Task { defer { saving = false }; if await apps.save(mini, row?.id, data) { close() } }
    }
}

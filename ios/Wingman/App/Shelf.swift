// Files, both ways. What your helpers made lies on a shelf to open and send on. What you give them can be dropped on Wingman
// from any app, opened with it from the share sheet, pasted, or picked, and it goes along with your next words.
import SwiftUI
import PhotosUI
import QuickLook
import UniformTypeIdentifiers

struct ShelfFile: Identifiable, Equatable {
    let id: Int, name: String, type: String, size: Int, from: String, at: Date
    /// An app an agent built: SideStore puts it on this device from here.
    let install: URL?
    init?(_ r: [String: Any]) {
        guard let id = r["id"] as? Int, let name = r["name"] as? String else { return nil }
        self.id = id; self.name = name; type = r["type"] as? String ?? ""; size = r["size"] as? Int ?? 0; from = r["from"] as? String ?? ""
        at = (r["ts"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } ?? Date()
        install = (r["install"] as? String).flatMap { URL(string: $0) }.flatMap { $0.scheme?.lowercased() == "sidestore" ? $0 : nil }
    }
    var icon: String {
        if install != nil { return "app.badge.fill" }
        if type.hasPrefix("image/") { return "photo.fill" }
        if type.hasPrefix("video/") { return "film.fill" }
        if type.hasPrefix("audio/") { return "waveform" }
        if type == "application/pdf" || type.contains("wordprocessing") || type.hasPrefix("text/") { return "doc.text.fill" }
        if type.contains("spreadsheet") || name.hasSuffix(".csv") { return "tablecells.fill" }
        if type.contains("presentation") { return "rectangle.on.rectangle.fill" }
        if type.contains("zip") { return "archivebox.fill" }
        return "doc.fill"
    }
    var line: String { [from, Int64(size).formatted(.byteCount(style: .file))].filter { !$0.isEmpty }.joined(separator: ", ") }
}

@MainActor
final class Shelf: ObservableObject {
    static let shared = Shelf()
    @Published var files: [ShelfFile] = []
    @Published var problem = ""
    @Published var loading: Set<Int> = []

    func load() async {
        guard !Fixture.on, SharedConfig.configured else { return }
        do {
            let now = (try await SharedConfig.get("/v1/files") as? [[String: Any]] ?? []).compactMap(ShelfFile.init)
            if now != files { files = now }
            problem = ""
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
    /// The file itself, kept on this device while iPadOS has room for it.
    func local(_ f: ShelfFile) async -> URL? {
        let dir = URL.cachesDirectory.appending(path: "shelf/\(f.id)"), to = dir.appending(path: f.name)
        if FileManager.default.fileExists(atPath: to.path) { return to }
        guard !Fixture.on else { return nil }
        loading.insert(f.id)
        defer { loading.remove(f.id) }
        do {
            let data = try await SharedConfig.bytes("/v1/files/\(f.id)", timeout: 180)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try data.write(to: to, options: [.atomic, .completeFileProtection])
            return to
        } catch { Brain.shared.notice = "That file didn’t come through. " + error.localizedDescription; return nil }
    }
    func drop(_ f: ShelfFile) {
        withAnimation(Spring.answer) { files.removeAll { $0.id == f.id } }
        guard !Fixture.on else { return }
        try? FileManager.default.removeItem(at: URL.cachesDirectory.appending(path: "shelf/\(f.id)"))
        Task { try? await SharedConfig.delete("/v1/files/\(f.id)"); await load() }
    }
}

struct FilesRoom: View {
    let page: Page
    @ObservedObject private var shelf = Shelf.shared
    var body: some View {
        CornerPage(title: "Files", page: page) { EmptyView() } content: {
            if !shelf.problem.isEmpty { Text(shelf.problem).font(.callout).foregroundStyle(Palette.bad) }
            if shelf.files.isEmpty { Text("What your agents make for you lies here: lists, letters, pictures, pages.").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true) }
            VStack(spacing: 0) { ForEach(shelf.files) { FileRow(file: $0) } }
        }
        .task { await shelf.load() }
    }
}

struct FileRow: View {
    let file: ShelfFile
    @ObservedObject private var shelf = Shelf.shared
    @State private var shown: URL?
    var body: some View {
        if let install = file.install {
            HStack(spacing: 8) {
                row
                Button { Task { await put(install) } } label: { QuietLabel(text: "Install", filled: true) }.buttonStyle(Pressed()).accessibilityLabel("Install \(file.name)")
            }
        } else { row }
    }
    private func put(_ link: URL) async {
        Haptics.tick()
        if !(await UIApplication.shared.open(link)) { Brain.shared.notice = "SideStore isn’t on this device. Its guide: sidestore.io" }
    }
    private var row: some View {
        Button { Task { if let install = file.install { await put(install) } else { shown = await shelf.local(file) } } } label: {
            HStack(spacing: 16) {
                Group { if shelf.loading.contains(file.id) { Spinner(size: 22) } else { Image(systemName: file.icon).font(.title3).foregroundStyle(Palette.signal) } }.frame(width: 44, height: 52).background(Palette.you, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                VStack(alignment: .leading, spacing: 1) {
                    Text(file.name).font(.body.weight(.medium)).lineLimit(2).multilineTextAlignment(.leading)
                    Text(file.line).font(.subheadline).foregroundStyle(Palette.ink2)
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, 8).contentShape(Rectangle())
        }
        .buttonStyle(.plain).quickLookPreview($shown)
        .contextMenu { Button("Remove", systemImage: "trash", role: .destructive) { shelf.drop(file) } }
    }
}

/// A file under the answer it came with.
struct FileCard: View {
    let id: Int
    @ObservedObject private var shelf = Shelf.shared
    var body: some View {
        Group { if let f = shelf.files.first(where: { $0.id == id }) { FileRow(file: f) } else { Text("That file is gone.").font(.callout).foregroundStyle(Palette.ink2) } }
            .task { if !shelf.files.contains(where: { $0.id == id }) { await shelf.load() } }
    }
}

// MARK: - What you give

struct Handed: Identifiable, Equatable {
    enum What: Equatable { case file(Data), link(URL), text(String) }
    let id = UUID()
    let name: String, what: What
    var small: UIImage?
    var icon: String { switch what { case .file: return "doc.fill"; case .link: return "link"; case .text: return "text.quote" } }
    /// A photo or a picture file. A scanned page has a small picture too, but it is a paper.
    var isPicture: Bool { if case .file = what { return small != nil && !name.lowercased().hasSuffix(".pdf") } else { return false } }
    static func == (a: Handed, b: Handed) -> Bool { a.id == b.id }
    static let most = 40 * 1024 * 1024
}

/// What goes along with your next words, for each page on its own.
@MainActor
final class Hand: ObservableObject {
    private static var current: Hand?
    private let owner = DraftBook.shared
    static var shared: Hand {
        if let current, current.owner === DraftBook.shared { return current }
        let hand = Hand()
        current = hand
        return hand
    }
    @Published private(set) var held: [Place: [Handed]] = [:]
    @Published private(set) var sending: Set<Place> = []
    @Published private var reading: [Place: Int] = [:]
    func pending(_ p: Place) -> Bool { sending.contains(p) || reading[p, default: 0] > 0 }
    /// Something is being dragged over the app.
    @Published var over = false

    func reset() { held.removeAll(); sending.removeAll() }
    func of(_ p: Place) -> [Handed] { held[p] ?? [] }
    func add(_ h: Handed, to p: Place) {
        guard of(p).count < 10 else { Brain.shared.notice = "Ten things at once is the most."; return }
        withAnimation(Spring.answer) { held[p, default: []].append(h) }
    }
    func remove(_ h: Handed, from p: Place) { withAnimation(Spring.answer) { held[p]?.removeAll { $0.id == h.id } } }

    /// Dropped or pasted. Reading it takes a moment for a large one.
    func take(_ things: [NSItemProvider], for p: Place) {
        for one in things.prefix(10) {
            reading[p, default: 0] += 1
            Task {
                defer { reading[p, default: 0] -= 1 }
                if let h = await Self.read(one) { add(h, to: p) } else { Brain.shared.notice = "I couldn’t read what you dropped. Files up to 40 MB, pictures, links and text work." }
            }
        }
    }
    func take(_ url: URL, for p: Place) {
        let open = url.startAccessingSecurityScopedResource()
        defer { if open { url.stopAccessingSecurityScopedResource() } }
        guard let h = Self.file(url) else { Brain.shared.notice = "I couldn’t read \(url.lastPathComponent). Files up to 40 MB work."; return }
        add(h, to: p)
    }
    func take(photo: PhotosPickerItem, for p: Place) {
        reading[p, default: 0] += 1
        Task {
            defer { reading[p, default: 0] -= 1 }
            guard let data = try? await photo.loadTransferable(type: Data.self), let small = await Task.detached(priority: .userInitiated, operation: { WingmanPhoto.jpeg(data) }).value else { Brain.shared.notice = "I couldn’t read that photo."; return }
            add(Handed(name: "Photo.jpg", what: .file(small), small: Self.tiny(small)), to: p)
        }
    }

    /// Sends it with your words. False when there is nothing to send along.
    func give(_ words: String, on p: Place, spoken: Bool = false, originalSpeech: String? = nil,
              accepted: @escaping () -> Void = {}) -> Bool {
        let things = of(p)
        let book = owner
        @MainActor func keepVoice() {
            guard book === DraftBook.shared, let originalSpeech else { return }
            Voice.shared.unsent = Voice.Unsent(owner: book, place: p, text: originalSpeech)
        }
        guard owner === DraftBook.shared else { return true }
        guard !pending(p) else { keepVoice(); return true }
        guard !things.isEmpty else { return false }
        if let held = MiniRules.shared.withdrawn(words) { keepVoice(); Brain.shared.notice = held; return true }
        guard !LocalAnswer.on else { keepVoice(); Brain.shared.notice = "Private is on, so files stay on this device."; return true }
        func received() {
            withAnimation(Spring.answer) { held[p]?.removeAll { things.contains($0) } }
            accepted()
        }
        // Pictures for Wingman itself go with your words, like something you hold up. It answers right here.
        if p == .wingman, things.count <= 4, things.allSatisfy(\.isPicture) {
            let files = things.compactMap { if case .file(let d) = $0.what { return d } else { return nil } }
            let generation = VisualPrivacy.shared.generation
            let advice = SharedConfig.useChatGPT, route = OwnAis.shared.sendingRoute
            sending.insert(p)
            Task {
                var reserved = false
                defer {
                    sending.remove(p)
                    if !reserved { keepVoice() }
                }
                guard book === DraftBook.shared, !Task.isCancelled else { return }
                let small = await Task.detached(priority: .userInitiated) { files.compactMap { WingmanPhoto.jpeg($0) } }.value
                guard book === DraftBook.shared else { return }
                guard !Task.isCancelled, of(p) == things, generation == VisualPrivacy.shared.generation,
                      advice == SharedConfig.useChatGPT, route == OwnAis.shared.sendingRoute else {
                    Brain.shared.notice = "Attachments or settings changed. Nothing sent."
                    return
                }
                guard small.count == files.count else { Brain.shared.notice = "I couldn’t read that picture."; return }
                guard !LocalAnswer.on else { Brain.shared.notice = "Private is on. Your pictures are still here."; return }
                guard Brain.shared.submitDraft(words.isEmpty ? "What is this?" : words, original: originalSpeech ?? words,
                                               place: p, spoken: spoken, pictures: small) != nil else { return }
                reserved = true
                received()
            }
            return true
        }
        guard words.count <= 2000 else { keepVoice(); Brain.shared.notice = "Use up to 2,000 characters with files. Your message is still here."; return true }
        let ref = UUID().uuidString
        guard book.begin(ref, place: p, text: originalSpeech ?? words, mode: "Files", attachments: things) else { keepVoice(); return true }
        sending.insert(p)
        Task {
            defer { sending.remove(p) }
            var submitted = false
            do {
                var files: [Int] = [], links: [String] = [], texts: [String] = []
                for t in things {
                    switch t.what {
                    case .file(let data):
                        guard book === DraftBook.shared, !LocalAnswer.on, let id = try await SharedConfig.uploadFromChat("/v1/share/file", data, name: t.name)["id"] as? Int else { throw SharedConfig.APIError.invalid }
                        guard book === DraftBook.shared else { book.hold(ref, rejected: true); return }
                        files.append(id)
                    case .link(let url): links.append(url.absoluteString)
                    case .text(let s): texts.append(s)
                    }
                }
                var body: [String: Any] = ["say": words, "files": files, "ref": ref]
                if case .agent(let slug) = p { body["to"] = slug }
                if let first = links.first { body["link"] = first }
                let rest = (texts + links.dropFirst()).joined(separator: "\n\n")
                guard rest.count <= 40_000 else { throw SharedConfig.APIError.said("The attached text is too long.") }
                guard book === DraftBook.shared, !LocalAnswer.on else { throw SharedConfig.APIError.said("Check the active account and privacy mode.") }
                if !rest.isEmpty { body["text"] = rest }
                submitted = true
                let r = try await SharedConfig.postFromChat("/v1/share", body)
                guard r["agent"] is String || r["notes"] is String else { throw SharedConfig.APIError.invalid }
                guard book === DraftBook.shared else { book.hold(ref); return }
                book.finish(ref)
                received()
                await HomeFeed.shared.load()
                guard book === DraftBook.shared else { return }
                if let id = r["notes"] as? String { await Notes.shared.load(); guard book === DraftBook.shared else { return }; Stage.shared.show(.note(id)); return } // a recording
                if let slug = r["agent"] as? String { Stage.shared.go(.agent(slug)); await AgentChat.open(slug).load() }
            } catch {
                book.hold(ref, rejected: !submitted || DraftBook.rejected(error))
                guard book === DraftBook.shared else { return }
                if submitted && !DraftBook.rejected(error) {
                    // Only the immutable copy can be restored after checking the original receipt.
                    received()
                    Brain.shared.notice = "Delivery unconfirmed. Review the saved message before trying again."
                } else {
                    // Leave any typed words and newer attachments alone. The original files
                    // can be recovered even after the device restarts.
                    held[p]?.removeAll { things.contains($0) }
                    Brain.shared.notice = "Message not sent. Review to restore the files. " + error.localizedDescription
                }
            }
        }
        return true
    }

    private nonisolated static func tiny(_ data: Data) -> UIImage? { UIImage(data: data)?.preparingThumbnail(of: CGSize(width: 96, height: 96)) }
    private nonisolated static func file(_ url: URL, name: String? = nil) -> Handed? {
        guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > 0, size <= Handed.most, let data = try? Data(contentsOf: url) else { return nil }
        let title = name ?? url.lastPathComponent
        return Handed(name: title, what: .file(data), small: tiny(data))
    }
    /// A file or picture as itself, a link as a link, and only then the words of it.
    private nonisolated static func read(_ p: NSItemProvider) async -> Handed? {
        let types = p.registeredTypeIdentifiers.compactMap { UTType($0) }
        let solid = types.first { t in !t.conforms(to: .url) && !t.conforms(to: .plainText) && (t.conforms(to: .image) || t.conforms(to: .pdf) || t.conforms(to: .audiovisualContent) || t.conforms(to: .archive) || t.conforms(to: .compositeContent) || t.conforms(to: .spreadsheet) || t.conforms(to: .presentation)) }
        if let solid, let h = await content(p, solid) { return h }
        if p.canLoadObject(ofClass: URL.self), let url: URL = await object(p) {
            if url.isFileURL { return file(url) }
            if ["http", "https"].contains(url.scheme?.lowercased() ?? "") { return Handed(name: url.host() ?? "Link", what: .link(url)) }
        }
        if p.canLoadObject(ofClass: String.self), let s: String = await object(p), !s.isEmpty { return Handed(name: String(s.prefix(40)), what: .text(String(s.prefix(40_000)))) }
        if let any = types.first(where: { $0.conforms(to: .data) }) { return await content(p, any) }
        return nil
    }
    private nonisolated static func object<T: _ObjectiveCBridgeable>(_ p: NSItemProvider) async -> T? where T._ObjectiveCType: NSItemProviderReading {
        await withCheckedContinuation { c in _ = p.loadObject(ofClass: T.self) { v, _ in c.resume(returning: v) } }
    }
    /// The file is only there inside the callback, so it is read in it.
    private nonisolated static func content(_ p: NSItemProvider, _ type: UTType) async -> Handed? {
        let name = p.suggestedName
        return await withCheckedContinuation { c in
            _ = p.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                guard let url else { c.resume(returning: nil); return }
                let ending = url.pathExtension.isEmpty ? type.preferredFilenameExtension ?? "" : url.pathExtension
                let title = name.map { $0.contains(".") || ending.isEmpty ? $0 : $0 + "." + ending } ?? url.lastPathComponent
                c.resume(returning: file(url, name: title))
            }
        }
    }
}

/// What is in your hand, above the Talk button. Each can be put back.
struct HandLine: View {
    let place: Place
    @ObservedObject private var hand = Hand.shared
    var body: some View {
        let things = hand.of(place)
        if !things.isEmpty {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    if hand.sending.contains(place) { Spinner().padding(.trailing, 4) }
                    ForEach(things) { h in
                        Button { hand.remove(h, from: place) } label: {
                            HStack(spacing: 10) {
                                if let small = h.small { Image(uiImage: small).resizable().scaledToFill().frame(width: 34, height: 34).clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous)) }
                                else { Image(systemName: h.icon).font(.footnote.weight(.medium)).foregroundStyle(Palette.signal) }
                                Text(h.name).font(.footnote.weight(.medium)).lineLimit(1).frame(maxWidth: 180)
                                Image(systemName: "xmark").font(.caption2.weight(.bold)).foregroundStyle(Palette.ink2)
                            }
                            .padding(.leading, h.small == nil ? 14 : 5).padding(.trailing, 14).frame(minHeight: 44).background(Palette.you, in: RoundedRectangle(cornerRadius: 14, style: .continuous)).contentShape(Rectangle())
                        }
                        .buttonStyle(Pressed()).accessibilityLabel("Take away \(h.name)").disabled(hand.sending.contains(place))
                    }
                }
            }
            .scrollIndicators(.hidden)
        }
    }
}

/// Photos, files and what you copied, behind one plus.
struct GiveKey: View {
    let place: Place
    @State private var photos = false
    @State private var files = false
    @State private var learning = false
    @State private var picked: [PhotosPickerItem] = []
    /// A group has no rules of its own.
    private var learns: Bool { if case .agent = place { return true } else { return place == .wingman } }
    private var agent: String? { if case .agent(let slug) = place { return slug } else { return nil } }
    var body: some View {
        Menu {
            Button("Photo", systemImage: "photo") { photos = true }
            Button("File", systemImage: "folder") { files = true }.keyboardShortcut("o", modifiers: [.command, .shift])
            Button("Scan a page", systemImage: "doc.viewfinder") { do { try Paper.shared.open(for: place) } catch { Brain.shared.notice = error.localizedDescription } }
            if place == .wingman {
                Button("Draft templates", systemImage: "square.grid.2x2") { Stage.shared.skills = true }
                Button("Camera", systemImage: "camera") { Stage.shared.show(.eyes) }
                Button("Take notes", systemImage: "waveform") { NotesKey.start() }
            }
            Button("What I copied", systemImage: "doc.on.clipboard") { Hand.shared.take(UIPasteboard.general.itemProviders, for: place) }
            if learns { Button("Learn from a post", systemImage: "lightbulb") { learning = true } }
        } label: { Image(systemName: "plus").font(.title3.weight(.medium)).foregroundStyle(Palette.ink2).frame(width: 44, height: 54).contentShape(Rectangle()) }
        .accessibilityLabel("Add something").help("Add something · ⇧⌘O for a file").hoverEffect(.highlight)
        .sheet(isPresented: $learning) { LearnSheet(agent: agent) { learning = false } }
        .photosPicker(isPresented: $photos, selection: $picked, maxSelectionCount: 5, matching: .images)
        .onChange(of: picked) { _, now in now.forEach { Hand.shared.take(photo: $0, for: place) }; if !now.isEmpty { picked = [] } }
        .fileImporter(isPresented: $files, allowedContentTypes: [.item], allowsMultipleSelection: true) { r in if case .success(let urls) = r { urls.forEach { Hand.shared.take($0, for: place) } } }
    }
}

extension View {
    /// Dragged here from any app, it goes along with what you say next.
    func takesDrops(_ place: Place, over: Binding<Bool>) -> some View {
        onDrop(of: [.item, .url, .plainText, .image], isTargeted: over) { things in
            Hand.shared.take(things, for: place)
            Stage.shared.go(place)
            return !things.isEmpty
        }
    }
}

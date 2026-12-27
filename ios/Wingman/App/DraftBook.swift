import SwiftUI
import CryptoKit

/// A protected recovery copy, never a sender. Only the original request may start work.
@MainActor
final class DraftBook: ObservableObject {
    struct Pending: Codable, Identifiable {
        let id: String
        let place: Place
        let text: String
        let created: Date
        var rejected = false
        var mode: String
        var photos: [Data]
        var parts: [Part]?
    }
    struct Part: Codable {
        let name: String
        var link: URL?
        var text: String?
    }
    private static var book: DraftBook?
    static var shared: DraftBook {
        let key = SharedConfig.brainURL + "\n" + SharedConfig.token + (Fixture.on ? "\nfixture" : "")
        let scope = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        let root = URL.applicationSupportDirectory.appendingPathComponent("MessageDrafts").appendingPathComponent(scope)
        if let current = book, current.directory == root { return current }
        let current = DraftBook(directory: root)
        book = current
        return current
    }
    let directory: URL
    private var file: URL { directory.appendingPathComponent("drafts.plist") }
    var words: [Place: String] {
        didSet {
            guard oldValue != words else { return }
            do { try save(words.filter { !$0.value.isEmpty }, file) }
            catch { problem = "Draft could not be saved on this device." }
        }
    }
    @Published private(set) var problem = ""
    @Published private(set) var visible: [Pending] = []
    private var writing = Set<String>()
    private var selections: [Place: NSRange] = [:]
    func remember(_ range: NSRange, at place: Place) { selections[place] = range }
    func selection(at place: Place, in text: String) -> NSRange {
        let end = (text as NSString).length
        guard let range = selections[place], range.location >= 0, range.location <= end,
              range.length <= end - range.location, Range(range, in: text) != nil else {
            return NSRange(location: end, length: 0)
        }
        return range
    }

    init(directory: URL) {
        self.directory = directory
        let path = directory.appendingPathComponent("drafts.plist")
        words = (try? PropertyListDecoder().decode([Place: String].self, from: Data(contentsOf: path))) ?? [:]
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        visible = files.filter { $0.pathExtension == "turn" }.compactMap {
            try? PropertyListDecoder().decode(Pending.self, from: Data(contentsOf: $0))
        }.sorted { $0.created > $1.created }
    }
    func save<T: Encodable>(_ item: T, _ to: URL) throws {
        var root = directory
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try root.setResourceValues(flags)
        try PropertyListEncoder().encode(item).write(to: to, options: [.atomic, .completeFileProtection])
    }
    private func path(_ id: String) -> URL { directory.appendingPathComponent(id + ".turn") }
    private func folder(_ id: String) -> URL { directory.appendingPathComponent(id + ".files", isDirectory: true) }
    func attachments(_ item: Pending) throws -> [Handed] {
        guard UUID(uuidString: item.id) != nil else { throw SharedConfig.APIError.invalid }
        return try (item.parts ?? []).enumerated().map { i, part in
            if let link = part.link { return Handed(name: part.name, what: .link(link)) }
            if let text = part.text { return Handed(name: part.name, what: .text(text)) }
            let data = try Data(contentsOf: folder(item.id).appendingPathComponent(String(i)), options: .mappedIfSafe)
            let small = UIImage(data: data)?.preparingThumbnail(of: CGSize(width: 96, height: 96))
            return Handed(name: part.name, what: .file(data), small: small)
        }
    }
    func begin(_ id: String, place: Place, text: String, mode: String = "Chat", photos: [Data] = [], attachments: [Handed] = []) -> Bool {
        guard UUID(uuidString: id) != nil, !FileManager.default.fileExists(atPath: path(id).path) else { return false }
        do {
            var parts = [Part]()
            for (i, item) in attachments.enumerated() {
                var part = Part(name: item.name)
                switch item.what {
                case .file(let data):
                    let dir = folder(id)
                    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                    try data.write(to: dir.appendingPathComponent(String(i)), options: [.atomic, .completeFileProtection])
                case .link(let url): part.link = url
                case .text(let text): part.text = text
                }
                parts.append(part)
            }
            try save(Pending(id: id, place: place, text: text, created: Date(), mode: mode, photos: photos, parts: parts), path(id))
            writing.insert(id)
            return true
        } catch { try? FileManager.default.removeItem(at: folder(id)); problem = "Couldn’t save this message. Free up space and try again."; return false }
    }
    func hold(_ id: String, rejected: Bool = false) {
        guard writing.remove(id) != nil, var item = try? PropertyListDecoder().decode(Pending.self, from: Data(contentsOf: path(id))) else { return }
        item.rejected = rejected
        if rejected { try? save(item, path(id)) }
        visible.insert(item, at: 0)
    }
    func finish(_ id: String) {
        guard UUID(uuidString: id) != nil else { return }
        writing.remove(id)
        if visible.contains(where: { $0.id == id }) { visible.removeAll { $0.id == id } }
        try? FileManager.default.removeItem(at: path(id))
        try? FileManager.default.removeItem(at: folder(id))
    }
    static func rejected(_ error: Error) -> Bool {
        if let api = error as? SharedConfig.APIError {
            switch api {
            case .rejected, .serverless: return true
            default: return false
            }
        }
        return (error as? URLError)?.code == .notConnectedToInternet
    }
    func erase() {
        words = [:]; visible = []; writing = []; selections = [:]
        try? FileManager.default.removeItem(at: directory)
    }
}

struct DraftRecovery: View {
    let place: Place
    @Binding var text: String
    @Binding var typing: Bool
    @ObservedObject var book = DraftBook.shared
    @State private var review: DraftBook.Pending?

    var body: some View {
        if !book.problem.isEmpty { Text(book.problem).font(.footnote).foregroundStyle(Palette.bad) }
        if let lost = book.visible.first(where: { $0.place == place }) {
            Button { review = lost } label: {
                Label(lost.rejected ? "Unsent message · Review" : "Delivery unconfirmed · Review", systemImage: "exclamationmark.circle")
                    .font(.subheadline).foregroundStyle(Palette.holdText).frame(minHeight: 44)
            }
            .sheet(item: $review) { item in
                NavigationStack {
                    Form {
                        Section(item.mode) {
                            Text(item.text).textSelection(.enabled)
                            Text(item.created, style: .time).font(.footnote)
                            ForEach(Array((item.parts ?? []).enumerated()), id: \.offset) { _, part in
                                Label(part.name, systemImage: "paperclip")
                            }
                            if !item.photos.isEmpty { Text("\(item.photos.count) attached photos") }
                        }
                        Section {
                            if !item.rejected {
                                Text("Check the conversation first. This request may already have run. Restoring creates a draft only.")
                                Button("Check delivery") {
                                    Task {
                                        if let r = try? await SharedConfig.get("/v1/deliveries/" + item.id) as? [String: Any],
                                           r["received"] as? Bool == true {
                                            guard book === DraftBook.shared else { review = nil; return }
                                            if r["task"] == nil || r["ok"] as? Int == 1 { book.finish(item.id) }
                                            await Brain.shared.recover()
                                            Brain.shared.notice = "Received by the server. Check the conversation for the result."
                                        } else { Brain.shared.notice = "No receipt yet. Nothing was sent again." }
                                        review = nil
                                    }
                                }
                            }
                            Button(item.rejected ? "Restore draft" : "I checked · Restore draft") {
                                guard book.visible.contains(where: { $0.id == item.id }), book === DraftBook.shared else { review = nil; return }
                                guard let files = try? book.attachments(item) else {
                                    Brain.shared.notice = "Couldn’t restore all files. The recovery copy is still here."
                                    review = nil
                                    return
                                }
                                for file in files { Hand.shared.add(file, to: place) }
                                text = item.text
                                for photo in item.photos {
                                    Hand.shared.add(Handed(name: "Photo.jpg", what: .file(photo), small: UIImage(data: photo)?.preparingThumbnail(of: CGSize(width: 96, height: 96))), to: place)
                                }
                                book.words[place] = text
                                typing = true
                                book.finish(item.id)
                                review = nil
                            }.disabled(!text.isEmpty && text != item.text || !Hand.shared.of(place).isEmpty || !item.photos.isEmpty && SharedConfig.useChatGPT)
                            if !text.isEmpty && text != item.text { Text("Keep or clear the current draft before restoring.") }
                            if !item.photos.isEmpty && SharedConfig.useChatGPT { Text("Switch out of ChatGPT advice before restoring the photos.") }
                            Button("Discard recovery copy", role: .destructive) { book.finish(item.id); review = nil }
                        }
                    }.navigationTitle("Review message").toolbar { Button("Close") { review = nil } }
                }
            }
        }
    }
}

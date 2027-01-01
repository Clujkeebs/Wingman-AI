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
    enum Receipt: Equatable {
        case unavailable, missing, received, working, failed, complete

        case blocked(String), snapshot(String)

        static func agent(_ response: [String: Any]?, ref: String) -> Receipt {
            guard let response, response["ref"] as? String == ref else { return .unavailable }
            switch response["kind"] as? String {
            case "received": return .received
            case "blocked":
                guard response["ok"] as? Bool == false, let reason = response["reason"] as? String,
                      reason == "paused" || reason == "worker" || reason == "question" else { return .unavailable }
                return .blocked(reason)
            case "status":
                guard let owner = response["ownerId"] as? Int, owner > 0,
                      let reply = response["replyId"] as? Int, reply > owner,
                      let answer = response["answer"] as? String, !answer.isEmpty else { return .unavailable }
                return .snapshot(answer)
            default: return .unavailable
            }
        }

        var canEditAsNew: Bool {
            switch self {
            case .missing, .failed, .blocked: return true
            default: return false
            }
        }

        init(_ response: [String: Any]?) {
            guard let response, let found = response["received"] as? Bool else { self = .unavailable; return }
            if response["uncertain"] as? Bool == true { self = .unavailable; return }
            guard found else { self = .missing; return }
            guard response["task"] is Int else { self = .received; return }
            guard let ok = response["ok"] as? Int else { self = .working; return }
            self = ok == 1 ? .complete : .failed
        }

        var message: String {
            switch self {
            case .blocked(let reason):
                if reason == "question" { return "The question is still open. Answer it or stop the task before starting more work." }
                return reason == "paused" ? "Nothing started. The agent was paused. Resume it before sending a new request."
                    : "Nothing started. No eligible AI was available. Check this agent’s AI in Details."
            case .snapshot(let answer): return "Status at the time you asked: " + answer
            case .unavailable: return "Couldn’t check delivery. The original is saved."
            case .missing: return "No receipt found yet. Check the conversation before sending anything new."
            case .received: return "Received. Check the destination for the result."
            case .working: return "Received. No final result yet."
            case .failed: return "The server reported a failure. Check what ran before trying again."
            case .complete: return "The server reported success. Check the conversation for the result."
            }
        }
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
        ComposerIntent.selection(selections[place], in: text)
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
    /// A lookup is handled inside its turn. If a later question arrives, don't
    /// put the same lookup back over the editor while its results are visible.
    /// No mutation or replay. Missing results and uncertain deliveries stay reviewable.
    func recoverable(at place: Place, turns: [Brain.Request]) -> [Pending] {
        let scoped = visible.filter { $0.place == place }
        guard place == .wingman, !scoped.isEmpty else { return scoped }
        let inline = Set(turns.compactMap { row -> String? in
            guard row.needsWeb, row.canCheckSources, row.finished, !row.uncertain,
                  !row.here.isEmpty, !row.codex, row.task == nil, row.sight == nil,
                  row.id == turns.first?.id || row.sources?.sources.isEmpty == false else { return nil }
            return row.id
        })
        return scoped.filter { item in
            // Plain local lookups were saved as "Wingman" before they had their own mode.
            !item.rejected || (item.mode != "Wingman" && item.mode != "On-device request") ||
            !item.photos.isEmpty || item.parts?.isEmpty == false || !inline.contains(item.id)
        }
    }

    static func recoveryLabel(_ items: [Pending]) -> String {
        let unsent = items.filter(\.rejected).count
        let unknown = items.count - unsent
        if unknown == 0 { return "\(unsent) unsent" }
        if unsent == 0 { return "\(unknown) unconfirmed" }
        return "\(unsent) unsent · \(unknown) unconfirmed"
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
    @ObservedObject private var brain = Brain.shared
    @State private var review: DraftBook.Pending?
    @State private var checking = false
    @State private var checked: DraftBook.Receipt?

    var body: some View {
        if !book.problem.isEmpty { Text(book.problem).font(.footnote).foregroundStyle(Palette.bad) }
        let saved = book.recoverable(at: place, turns: brain.requests)
        if let lost = saved.first {
            Group {
                if saved.count == 1 {
                    Button { checked = nil; review = lost } label: {
                        Label(lost.rejected ? "Unsent message · Review" : "Delivery unconfirmed · Review", systemImage: "exclamationmark.circle")
                    }
                } else {
                    Menu {
                        ForEach(saved) { item in
                            Button((item.rejected ? "Unsent" : "Unconfirmed") + " · " + item.created.formatted() + " · " + item.mode) {
                                checked = nil
                                review = item
                            }
                        }
                    } label: {
                        Label(DraftBook.recoveryLabel(saved), systemImage: "exclamationmark.circle")
                    }
                }
            }
            .font(.subheadline).foregroundStyle(Palette.holdText).frame(minHeight: 44)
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
                            if item.mode == "On-device request" {
                                Text("No confirmed local result. Work may have been interrupted. Review your draft and check for any changes before sending again.")
                            } else if !item.rejected && item.mode == "Screen guidance" {
                                Text("Screen guidance has no chat receipt. Check the original result before asking again.")
                            } else if !item.rejected {
                                Text("This may already have run. Checking never sends it again.")
                                Button("Check delivery") {
                                    guard !checking, book === DraftBook.shared else { return }
                                    checking = true
                                    Task { @MainActor in
                                        defer { checking = false }
                                        guard book === DraftBook.shared, review?.id == item.id else { return }
                                        if case .agent(let slug) = item.place, item.mode == "Agent" {
                                            guard !LocalAnswer.on else { checked = .unavailable; return }
                                            let row = try? await SharedConfig.readFromChat("/v1/agents/" + slug + "/deliveries/" + item.id)
                                            guard book === DraftBook.shared, review?.id == item.id, !LocalAnswer.on,
                                                  !Task.isCancelled else { return }
                                            checked = DraftBook.Receipt.agent(row, ref: item.id)
                                            return
                                        }
                                        guard !LocalAnswer.on, !Task.isCancelled else { checked = .unavailable; return }
                                        let result = try? await SharedConfig.readChatValue("/v1/deliveries/" + item.id)
                                        guard book === DraftBook.shared, review?.id == item.id, !LocalAnswer.on, !Task.isCancelled else { return }
                                        let status = DraftBook.Receipt(result as? [String: Any])
                                        checked = status
                                        if status == .complete {
                                            if item.place == .wingman {
                                                await Brain.shared.recoverReceipt(item.id)
                                                guard book === DraftBook.shared, review?.id == item.id else { return }
                                            }
                                            await Brain.shared.recover()
                                            guard book === DraftBook.shared, review?.id == item.id else { return }
                                            await Brain.shared.restore()
                                            guard book === DraftBook.shared, review?.id == item.id else { return }
                                            Brain.shared.notice = status.message
                                            review = nil
                                        }
                                    }
                                }.disabled(checking)
                                if let checked { Text(checked.message) }
                            }
                            if !item.photos.isEmpty {
                                Text("Only the text will be copied. Choose the intended model and attach the photo again. The original remains saved.")
                            }
                            if !item.rejected {
                                Text("Editing creates a separate draft. Sending it could repeat the original action.")
                            }
                            Button(item.photos.isEmpty ? "Edit as new draft" : "Edit text only as new draft") {
                                guard book === DraftBook.shared, book.visible.contains(where: { $0.id == item.id }),
                                      text.isEmpty || text == item.text, Hand.shared.of(place).isEmpty else { return }
                                guard let files = try? book.attachments(item) else {
                                    Brain.shared.notice = "Couldn’t restore all files. The recovery copy is still here."
                                    return
                                }
                                for file in files { Hand.shared.add(file, to: place) }
                                text = item.text
                                book.words[place] = text
                                typing = true
                                review = nil
                            }.disabled(checking || (!text.isEmpty && text != item.text) || !Hand.shared.of(place).isEmpty ||
                                       (place == .wingman && Stage.shared.photo != nil) ||
                                       (!item.rejected && item.mode != "On-device request" && item.mode != "Screen guidance" && checked?.canEditAsNew != true))
                            if !text.isEmpty && text != item.text { Text("Keep or clear the current draft before editing.") }
                            Button("Discard recovery copy", role: .destructive) { if book === DraftBook.shared { book.finish(item.id) }; review = nil }.disabled(checking)
                        }
                    }.navigationTitle("Review message").toolbar { Button("Close") { review = nil } }
                }
            }
        }
    }
}

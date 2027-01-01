import Foundation

/// Settings search only. Typing filters the last list on this device. The owner
/// can explicitly search older facts on a server that supports a private lookup.
struct MemoryLookup {
    struct Row: Identifiable {
        let id: String
        let key: Int
        let kind: String
        let body: String
        let revision: String?

        init?(_ data: [String: Any], kind: String) {
            guard let key = data["id"] as? Int, let body = data["body"] as? String else { return nil }
            let revision = (data["revision"] ?? data["key"]) as? String
            self.key = key
            self.kind = kind
            self.id = kind + String(key)
            self.body = body
            self.revision = kind == "fact" && revision?.hasPrefix("personal:") == true ? revision : nil
        }
    }

    struct Page {
        var facts: [Row] = []
        var lessons: [Row] = []
        var limited = false
        var restricted = false

        static func parse(_ data: [String: Any]) -> Page? {
            guard let facts = data["facts"] as? [[String: Any]],
                  let lessons = data["lessons"] as? [[String: Any]] else { return nil }
            return Page(facts: facts.compactMap { Row($0, kind: "fact") },
                        lessons: lessons.compactMap { Row($0, kind: "lesson") },
                        limited: data["limited"] as? Bool == true,
                        restricted: data["restricted"] as? Bool == true)
        }
    }

    struct Request: Equatable {
        let id = UUID()
        let query: String
        var path: String { "/v1/context/find" }
        var payload: [String: String] { ["query": query] }
    }

    private var recent = Page()
    private var canFind = false
    private var result: Page?
    private(set) var pending: Request?
    private(set) var failed = false
    var text = "" {
        didSet { if text != oldValue { invalidate() } }
    }
    var query: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    var visible: Page {
        if let result { return result }
        if query.isEmpty { return recent }
        guard query.utf16.count <= 300 else { return Page() }
        let words = query.split(whereSeparator: { $0.isWhitespace }).map(String.init)
        func matches(_ row: Row) -> Bool {
            words.allSatisfy { row.body.range(of: $0, options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive]) != nil }
        }
        return Page(facts: recent.facts.filter(matches), lessons: recent.lessons.filter(matches))
    }

    var hint: String? {
        if query.isEmpty { return nil }
        if query.utf16.count > 300 { return "Search with up to 300 characters." }
        if result?.restricted == true { return "Search without codes or private details." }
        if result?.limited == true { return "Some items were omitted. Try a narrower search or clear it to see saved preferences." }
        if result != nil || pending != nil { return nil }
        if failed { return "Couldn’t check your server. Showing matches from this list. Press Search to retry." }
        if !canFind { return "Searching only the items in this list. Your server doesn’t offer a wider private search." }
        return "Press Search to include older facts from your Wingman server. This lookup uses no AI provider."
    }

    mutating func invalidate() {
        result = nil
        pending = nil
        failed = false
    }

    mutating func replace(_ page: Page, supportsFind: Bool) {
        invalidate()
        recent = page
        canFind = supportsFind
    }

    mutating func remove(_ row: Row) {
        invalidate()
        recent.facts.removeAll { $0.id == row.id }
        recent.lessons.removeAll { $0.id == row.id }
    }

    mutating func begin() -> Request? {
        guard canFind, !query.isEmpty, query.utf16.count <= 300, pending == nil else { return nil }
        invalidate()
        let request = Request(query: query)
        pending = request
        return request
    }

    mutating func finish(_ request: Request, page: Page?) {
        guard request == pending else { return }
        pending = nil
        failed = page == nil
        result = page
    }
}

import Foundation

struct Item: Codable, Identifiable, Hashable {
    var id = UUID()
    var title: String
    var done = false
    var at = Date()
}

/// What the app remembers. It lies in a file of the app itself and is there again after a restart.
@MainActor
final class Store: ObservableObject {
    @Published var items: [Item] = [] { didSet { save() } }
    private let file = URL.documentsDirectory.appending(path: "items.json")

    init() {
        guard let data = try? Data(contentsOf: file), let kept = try? JSONDecoder().decode([Item].self, from: data) else { return }
        items = kept
    }
    func add(_ title: String) {
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty { items.insert(Item(title: t), at: 0) }
    }
    private func save() { try? JSONEncoder().encode(items).write(to: file, options: .atomic) }
}

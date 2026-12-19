// The Wingman keyboard: Flow in any text field without the runner. Dictate to Wingman in Flow mode
// (the dot, "Hey Wingman", AirPods, the web dot); while this keyboard is up, the cleaned text is inserted
// at the cursor. Recent dictations stay one tap away. Needs Full Access only to reach your own brain.
import UIKit
import SwiftUI

struct FlowItem: Identifiable, Equatable { let id: Int; let ts: Double; let text: String; let typed: Bool }

@MainActor
final class KeyboardModel: ObservableObject {
    @Published var items: [FlowItem] = []
    @Published var status = "Dictate to Wingman in Flow mode"
    @Published var autoInsert = true
    var insert: (String) -> Void = { _ in }
    private var seen = Set<Int>()
    private var since = Date().timeIntervalSince1970 * 1000
    private var timer: Timer?
    private var session = UUID()
    private var loading = false
    private var initialized = false

    func start(hasFullAccess: Bool) {
        stop()
        guard hasFullAccess else { status = "Turn on Allow Full Access for Wingman in Settings"; return }
        guard SharedConfig.configured else { status = "Open Wingman once to connect it to your brain"; return }
        since = Date().timeIntervalSince1970 * 1000
        initialized = false
        seen.removeAll()
        Task { await poll() }
        timer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in Task { @MainActor in await self?.poll() } }
    }
    func stop() {
        session = UUID()
        loading = false
        timer?.invalidate(); timer = nil
    }

    private func poll() async {
        guard timer != nil, !loading else { return }
        let current = session
        loading = true
        let device = SharedConfig.deviceName
        let result = try? await SharedConfig.get("/v1/flow/history?n=8&device=" + device)
        guard current == session else { return }
        loading = false
        guard let rows = result as? [[String: Any]] else { status = "Can't reach your brain"; return }
        let list = rows.compactMap { r -> FlowItem? in
            guard r["device"] as? String == device, let id = r["id"] as? Int, let text = r["text"] as? String else { return nil }
            return FlowItem(id: id, ts: r["ts"] as? Double ?? 0, text: text, typed: (r["inserted"] as? Int ?? 0) == 1)
        }
        items = list
        if !initialized { initialized = true; list.forEach { seen.insert($0.id) }; status = "Ready. Dictate to Wingman in Flow mode"; return }
        // New dictation since the keyboard came up that the runner didn't already type: put it at the cursor.
        for it in list.reversed() where !seen.contains(it.id) {
            seen.insert(it.id)
            if autoInsert, !it.typed, it.ts >= since { insert(it.text); status = "Inserted" }
        }
    }
}

struct KeyboardView: View {
    @ObservedObject var model: KeyboardModel
    let next: () -> Void, space: () -> Void, delete: () -> Void, ret: () -> Void
    let needsGlobe: Bool
    var body: some View {
        VStack(spacing: 6) {
            HStack {
                Circle().fill(.green).frame(width: 10, height: 10)
                Text(model.status).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                Spacer()
                Toggle("Auto", isOn: $model.autoInsert).toggleStyle(.button).font(.footnote)
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(model.items) { it in
                        Button { model.insert(it.text) } label: {
                            Text(it.text).font(.callout).lineLimit(2).frame(maxWidth: 260, alignment: .leading)
                                .padding(.horizontal, 10).padding(.vertical, 8)
                                .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
                        }.buttonStyle(.plain).accessibilityHint("Insert at the cursor")
                    }
                    if model.items.isEmpty { Text("Nothing dictated yet").font(.callout).foregroundStyle(.secondary) }
                }
            }.frame(height: 56)
            HStack(spacing: 8) {
                if needsGlobe { key(Image(systemName: "globe"), "Next keyboard", next) }
                key(Text("space"), "Space", space).frame(maxWidth: .infinity)
                key(Image(systemName: "delete.left"), "Delete", delete)
                key(Image(systemName: "return"), "Return", ret)
            }
        }.padding(8)
    }
    private func key<V: View>(_ label: V, _ name: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            label.frame(minWidth: 44, minHeight: 44).frame(maxWidth: .infinity)
                .background(Color(.systemBackground), in: RoundedRectangle(cornerRadius: 8))
        }.buttonStyle(.plain).accessibilityLabel(name)
    }
}

final class KeyboardViewController: UIInputViewController {
    private let model = KeyboardModel()

    override func viewDidLoad() {
        super.viewDidLoad()
        model.insert = { [weak self] t in self?.textDocumentProxy.insertText(t) }
        let host = UIHostingController(rootView: KeyboardView(
            model: model,
            next: { [weak self] in self?.advanceToNextInputMode() },
            space: { [weak self] in self?.textDocumentProxy.insertText(" ") },
            delete: { [weak self] in self?.textDocumentProxy.deleteBackward() },
            ret: { [weak self] in self?.textDocumentProxy.insertText("\n") },
            needsGlobe: needsInputModeSwitchKey))
        host.view.backgroundColor = .clear
        addChild(host); view.addSubview(host.view); host.didMove(toParent: self)
        host.view.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor), host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            host.view.topAnchor.constraint(equalTo: view.topAnchor), host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            view.heightAnchor.constraint(equalToConstant: 170),
        ])
    }
    override func viewWillAppear(_ animated: Bool) { super.viewWillAppear(animated); model.start(hasFullAccess: hasFullAccess) }
    override func viewWillDisappear(_ animated: Bool) { super.viewWillDisappear(animated); model.stop() }
}

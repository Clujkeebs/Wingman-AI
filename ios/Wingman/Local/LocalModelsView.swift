// The models on this device and on your own computer: get one, pick one, add one.
import SwiftUI

struct LocalModelsView: View {
    @ObservedObject private var models = LocalModels.shared
    @ObservedObject private var home = HomeComputer.shared
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computerFirst = false
    @State private var link = ""
    @State private var adding = false
    @State private var problem = ""

    private var device: String { UIDevice.current.userInterfaceIdiom == .phone ? "iPhone" : "iPad" }

    var body: some View {
        Listing {
            Section {
                ForEach(models.all) { m in row(m) }
            } header: { Text("On this \(device)") } footer: { Footnote("They answer without the internet, and what you ask stays here. They work while Wingman is on the screen.") }
            Section {
                HStack {
                    TextField("Link from huggingface.co", text: $link).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).onSubmit(add)
                    if adding { ProgressView() } else { Button("Add", action: add).disabled(link.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) }
                }
                if !problem.isEmpty { Text(problem).font(.callout).foregroundStyle(Palette.bad) }
            } header: { Text("Add a model") } footer: { Footnote("On Hugging Face, open the model’s files and copy the link of one that ends in .gguf.") }
            computer
        }
        .navigationTitle("On this \(device) and my computer").navigationBarTitleDisplayMode(.inline)
        .task { if home.models.isEmpty { await home.check() } }
    }

    // MARK: On this device

    private func row(_ m: LocalModel) -> some View {
        let state = models.states[m.id] ?? LocalModels.State.none
        let able = models.fits(m), mine = models.current == m
        return HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(m.name).foregroundStyle(able ? Palette.ink : Palette.ink2)
                Text(m.about).font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                Text(able ? facts(m) : "Needs more memory").font(.footnote).foregroundStyle(Palette.ink2)
                if case .loading(let part) = state { ProgressView(value: part).tint(Palette.accent) }
                if case .failed(let why) = state { Text(why).font(.footnote).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true) }
            }
            Spacer(minLength: 8)
            switch state {
            case .none, .failed: if able { button("Get") { models.get(m) }.accessibilityLabel("Get \(m.name)") }
            case .loading: button("Stop") { models.stop(m) }.accessibilityLabel("Stop getting \(m.name)")
            case .checking: ProgressView().accessibilityLabel("Checking the file")
            case .ready:
                if mine { Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Palette.signal).accessibilityLabel("In use") }
                else { button("Use") { models.chosen = m.id }.accessibilityLabel("Use \(m.name)") }
            }
        }
        .swipeActions(allowsFullSwipe: false) {
            if state != .none || models.added.contains(m) { Button("Delete", role: .destructive) { models.remove(m) } }
        }
    }

    private func facts(_ m: LocalModel) -> String {
        [m.maker, ByteCountFormatter.string(fromByteCount: m.bytes, countStyle: .file), m.license].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private func button(_ label: String, _ act: @escaping () -> Void) -> some View {
        Button(label, action: act).buttonStyle(.bordered).tint(Palette.ink).buttonBorderShape(.capsule).font(.subheadline.weight(.semibold))
    }

    private func add() {
        let typed = link
        guard !adding, !typed.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        adding = true; problem = ""
        Task {
            defer { adding = false }
            do { try await models.add(link: typed); link = "" } catch { problem = error.localizedDescription }
        }
    }

    // MARK: On my computer

    private var computer: some View {
        Section {
            HStack {
                TextField("192.168.1.20 or mac.local", text: $home.address).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).onSubmit(look)
                if home.checking { ProgressView() } else { Button("Find", action: look).disabled(home.address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) }
            }
            if !home.problem.isEmpty { Text(home.problem).font(.callout).foregroundStyle(Palette.bad) }
            ForEach(home.models, id: \.self) { name in
                Button { home.model = name } label: {
                    HStack {
                        Text(name)
                        Spacer(minLength: 8)
                        if home.model == name { Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Palette.signal).accessibilityLabel("In use") }
                    }
                }
                .foregroundStyle(Palette.ink)
            }
            // Only a question once there are two to choose from.
            if home.ready, models.ready { Toggle("Use my computer when both are ready", isOn: $computerFirst) }
        } header: { Text("On my computer") } footer: { Footnote("Works with Ollama, LM Studio and llama.cpp on your Wi-Fi. In Ollama’s settings on the computer, turn on “Expose Ollama to the network”.") }
    }

    private func look() { Task { await home.check() } }
}

// The other models on this device, and those on your own computer: get one, pick one, add one. Winglet stands on the page before.
import SwiftUI
import UniformTypeIdentifiers

struct LocalModelsView: View {
    @ObservedObject private var models = LocalModels.shared
    @ObservedObject private var home = HomeComputer.shared
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computerFirst = false
    @State private var link = ""
    @State private var adding = false
    @State private var problem = ""
    @State private var importing = false
    @State private var copying = false
    @State private var status = ""

    var body: some View {
        Listing {
            Section {
                ForEach(models.all.filter { !MiniRules.supports($0.id) }) { ModelRow(model: $0) }
            } header: { Text("On this \(UIDevice.word)") } footer: { Footnote("They answer without the internet, and what you ask stays here. They work while Wingman is on the screen.") }
            Section {
                Button("Import GGUF from Files") { importing = true }.disabled(copying)
                if copying { ProgressView("Copying model…") }
                if !status.isEmpty { Text(status).font(.callout) }
            } header: { Text("Already have a model?") } footer: {
                Footnote("In your other app, export the model to Files first. If it can’t export, download a Qwen model above. Only import trusted GGUF files. Other formats and some architectures won’t run.")
            }
            Section {
                HStack {
                    TextField("Link from huggingface.co", text: $link).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).onSubmit(add)
                    if adding { ProgressView() } else { Button("Add", action: add).disabled(link.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) }
                }
                if !problem.isEmpty { Text(problem).font(.callout).foregroundStyle(Palette.bad) }
            } header: { Text("Add a model") } footer: { Footnote("On Hugging Face, open the model’s files and copy the link of one that ends in .gguf.") }
            computer
        }
        .titled("Models and computers")
        .fileImporter(isPresented: $importing, allowedContentTypes: [UTType(filenameExtension: "gguf") ?? .data]) { result in
            Task {
                copying = true; status = ""
                defer { copying = false }
                do { status = try await models.importFile(result.get()) }
                catch { status = error.localizedDescription }
            }
        }
        .task { if home.models.isEmpty { await home.check() } }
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
                        if home.model == name { Image(systemName: "checkmark").font(.body.weight(.medium)).foregroundStyle(Palette.signal).accessibilityLabel("In use") }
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

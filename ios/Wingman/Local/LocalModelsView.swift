// The other models on this device, and those on your own computer: get one, pick one, add one. Winglet stands on the page before.
import SwiftUI
import UniformTypeIdentifiers

struct LocalModelsView: View {
    @ObservedObject private var models = LocalModels.shared
    @ObservedObject private var home = HomeComputer.shared
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computerFirst = false
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var kept = false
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
            } header: { Text("On this \(UIDevice.word)") } footer: { Footnote("These models run on this device with Wingman open. To use the internet, choose Search online or Check sources in chat and review the terms before sending.") }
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
                TextField("192.168.1.20 or mac.local", text: $home.address).accessibilityLabel("Model server address").textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).onSubmit(look)
                if home.checking { ProgressView() } else { Button("Find", action: look).disabled(home.address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) }
            }
            if !home.problem.isEmpty { Text(home.problem).font(.callout).foregroundStyle(Palette.bad) }
            if !home.models.isEmpty {
                Text("Find checked the list of models. Choose one below to send new chat messages to this computer.").font(.footnote)
            } else if !home.model.isEmpty && !home.checking {
                Text("Saved choice · " + home.model + ". Tap Find to check availability.").font(.footnote)
            }
            ForEach(home.models, id: \.self) { name in
                Button { home.select(name) } label: {
                    HStack {
                        Text("Use " + name)
                        Spacer(minLength: 8)
                        if home.model == name && computerFirst && (kept || Alone.on) { Image(systemName: "checkmark").font(.body.weight(.medium)).foregroundStyle(Palette.signal).accessibilityLabel("In use") }
                    }
                }
                .foregroundStyle(Palette.ink).disabled(home.checking)
            }
            if computerFirst && (kept || Alone.on) {
                Button("Switch to on-device Auto") { LocalAnswer.chooseDevice("") }
            }
        } header: { Text("On my computer") } footer: { Footnote("For Ollama, LM Studio or llama.cpp, use the computer’s Wi-Fi address and port. On this device, localhost means this device. Only connect to a server you trust. No computer? Use an installed model in Your AIs.") }
    }

    private func look() { Task { await home.check() } }
}

// Getting a model, the same wherever it is offered: its size stands on the button, mobile data is asked about once more, and while it loads
// you see how far it is, what it waits for, and Stop.
import SwiftUI

/// What is said about a model on its way.
enum ModelWords {
    static func coming(_ name: String, _ state: LocalModels.State?, _ wait: LocalModels.Wait?) -> String {
        switch state {
        case .loading(let part):
            let far = part < 0.01 ? "" : ", \(Int((min(1, max(0, part)) * 100).rounded()))%"
            switch wait {
            case .wifi: return "\(name) waits for Wi-Fi\(far)"
            case .internet: return "\(name) waits for the internet\(far)"
            case nil: return "\(name) is on its way\(far)"
            }
        case .checking: return "\(name) is here. One last check"
        default: return name
        }
    }
    /// Asked for something only a model can do while there is none.
    static func missing(coming: String?, fits: Bool, device: String) -> String {
        if let coming { return "That takes a model, and \(coming) is still on its way. Ask me again when it’s here." }
        return fits ? "That takes a model, and none is on this device yet. Get Winglet in Settings, Your AIs." : "That takes a model, and this \(device) has too little memory for one."
    }
}

/// Should the talk say that nothing here can think yet? One card at most, and none once it is settled.
enum ThinkNote: Equatable {
    case none, offer, coming, bring
    /// `bare`: the server has no AI. `later`: you said not now. `fits`: this device has the memory for Winglet.
    static func of(bare: Bool, alone: Bool, ready: Bool, coming: Bool, fits: Bool, later: Bool) -> ThinkNote {
        guard bare || alone, !ready else { return .none }
        if coming { return .coming }
        if !fits { return alone ? .none : .bring }
        return alone && later ? .none : .offer
    }
}

extension UIDevice {
    /// "iPad" or "iPhone", for words on the screen.
    static var word: String { current.userInterfaceIdiom == .phone ? "iPhone" : "iPad" }
}

/// The button that gets a model. On mobile data it asks once more, with the size.
struct GetKey<Face: View>: View {
    let model: LocalModel
    @ViewBuilder let face: () -> Face
    @State private var asking = false
    var body: some View {
        Button(action: tapped, label: face)
            .alert("Use mobile data?", isPresented: $asking) {
                Button("Use mobile data") { LocalModels.shared.get(model, mobile: true) }
                Button("Wait for Wi-Fi") { LocalModels.shared.get(model) }
                Button("Cancel", role: .cancel) {}
            } message: { Text("\(model.short) is \(model.size). It can also wait until you’re on Wi-Fi.") }
    }
    private func tapped() {
        Haptics.tick()
        if LocalModels.shared.costly { asking = true } else { LocalModels.shared.get(model) }
    }
}

/// While it waits for Wi-Fi: go on without.
struct MobileKey<Face: View>: View {
    let model: LocalModel
    @ViewBuilder let face: () -> Face
    @State private var asking = false
    var body: some View {
        Button { asking = true } label: { face() }
            .alert("Use mobile data?", isPresented: $asking) {
                Button("Use mobile data") { LocalModels.shared.goMobile(model) }
                Button("Wait for Wi-Fi", role: .cancel) {}
            } message: { Text("\(model.short) is \(model.size).") }
    }
}

/// One model in a list.
struct ModelRow: View {
    let model: LocalModel
    @ObservedObject private var models = LocalModels.shared
    private var state: LocalModels.State { models.states[model.id] ?? LocalModels.State.none }
    @AppStorage(LocalAnswer.onKey, store: SharedConfig.defaults) private var local = false
    @AppStorage(LocalAnswer.computerKey, store: SharedConfig.defaults) private var computer = false
    private var own: Bool { MiniRules.supports(model.id) }

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(model.id == MiniRules.model && state == .ready ? (models.betaOne.map { $0 ? "Winglet Beta 1" : "Winglet Beta 2" } ?? "Winglet") : model.name).foregroundStyle(able ? Palette.ink : Palette.ink2)
                Text(model.about.replacingOccurrences(of: "{device}", with: UIDevice.word)).font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                Text(able ? facts : "This \(UIDevice.word) has too little memory for it.").font(.footnote).foregroundStyle(Palette.ink2)
                progress
                if model.id == MiniRules.model && state == .ready { update }
                if state == .ready {
                    if models.checkingModel == model.id {
                        HStack { ProgressView(); Text("Testing on this device…").font(.footnote) }
                    } else {
                        Button("Test on device", systemImage: "waveform.path.ecg") {
                            Task { await models.testModel(model) }
                        }.buttonStyle(.borderless).font(.footnote.weight(.semibold))
                            .disabled(models.thinking || models.updating)
                            .accessibilityLabel("Test " + model.name + " on this device")
                    }
                    if let result = models.checkResult[model.id] {
                        Text(result).font(.footnote).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            Spacer(minLength: 8)
            if able { side }
        }
        .padding(.vertical, 2)
        .swipeActions(allowsFullSwipe: false) {
            if state != .none || models.added.contains(model) { Button("Delete", role: .destructive) { models.remove(model) } }
        }
    }
    private var update: some View {
        VStack(alignment: .leading, spacing: 6) {
            if models.betaOne == true && !models.updating {
                Button("Update to Beta 2 · 140 MB") { Task { await models.updateWinglet() } }
                    .buttonStyle(.bordered).disabled(models.thinking)
            }
            if !models.updateMessage.isEmpty { Text(models.updateMessage).font(.footnote) }
        }
        .task { await models.inspectVersion() }
    }
    private var able: Bool { models.fits(model) || state == .ready }
    /// Winglet's size stands on its button.
    private var facts: String { own ? model.maker + ", " + model.license : [model.maker, model.size, model.license].filter { !$0.isEmpty }.joined(separator: " · ") }

    @ViewBuilder private var progress: some View {
        switch state {
        case .loading(let part):
            ProgressView(value: part).tint(Palette.accent)
            Text(far(part)).font(.footnote).foregroundStyle(Palette.ink2)
            if models.recovering.contains(model.id) {
                Text("Saving each section. Keep Wingman open.").font(.footnote).foregroundStyle(Palette.ink2)
            } else if models.waits(model) == .wifi { MobileKey(model: model) { Text("Use mobile data").font(.footnote.weight(.medium)).foregroundStyle(Palette.signal).frame(minHeight: 32).contentShape(Rectangle()) }.buttonStyle(.plain) }
        case .checking: Text("One last check").font(.footnote).foregroundStyle(Palette.ink2)
        case .failed(let why):
            Text(why).font(.footnote).foregroundStyle(Palette.bad).fixedSize(horizontal: false, vertical: true)
            if own && able { recovery }
        case .none:
            if own && able { recovery }
        default: EmptyView()
        }
    }
    private var recovery: some View {
        let saved = ModelTransfer.size(model.pieces)
        return Menu {
            Button(saved > 0 ? "Resume on Wi-Fi" : "Download in parts on Wi-Fi") { models.recover(model) }
            Link("Download in Safari instead", destination: model.url)
            Text("Keep Wingman open for sections. For a Safari download, use Import GGUF from Files in the Qwen and import menu.")
        } label: {
            Label(saved > 0 ? "Resume · " + ByteCountFormatter.string(fromByteCount: saved, countStyle: .file) + " saved" : "Download options", systemImage: "arrow.down.circle")
                .font(.subheadline.weight(.medium)).foregroundStyle(Palette.signal).frame(minHeight: 44)
        }.buttonStyle(.borderless)
    }
    private func far(_ part: Double) -> String {
        let done = "\(Int((min(1, max(0, part)) * 100).rounded()))%"
        switch models.waits(model) {
        case .wifi: return done + ", waits for Wi-Fi"
        case .internet: return done + ", waits for the internet"
        case nil: return done
        }
    }
    @ViewBuilder private var side: some View {
        switch state {
        case .none, .failed: GetKey(model: model) { Text(own ? "Get, \(model.size)" : "Get") }.modifier(SmallKey()).accessibilityLabel("Get \(model.name), \(model.size)")
        case .loading: Button("Stop") { models.stop(model) }.modifier(SmallKey()).accessibilityLabel("Stop getting \(model.name)")
        case .checking: ProgressView().accessibilityLabel("Checking the file")
        case .ready:
            if !models.automatic && models.current == model && (local || Alone.on) && !computer { used }
            else {
                Button("Use here") {
                    models.chosen = model.id
                    computer = false
                    local = true
                    SharedConfig.useChatGPT = false
                }.modifier(SmallKey()).accessibilityLabel("Use \(model.name) for local answers")
            }
        }
    }
    private var used: some View {
        HStack(spacing: 6) {
            if own { Text("Ready").font(.subheadline.weight(.medium)).foregroundStyle(Palette.ink) }
            Image(systemName: "checkmark").font(.body.weight(.medium)).foregroundStyle(Palette.signal)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel("Ready and in use")
    }
}

private struct SmallKey: ViewModifier {
    func body(content: Content) -> some View { content.buttonStyle(.bordered).tint(Palette.ink).buttonBorderShape(.capsule).font(.subheadline.weight(.medium)).lineLimit(1).fixedSize() }
}

/// Winglet on a card of its own: what it is and what it weighs, then how far it is. When you got another one instead, that one.
struct MiniOffer: View {
    let title: String, text: String
    /// The other way, beside the button that gets it.
    var other: (name: String, act: () -> Void)?
    var ground = Palette.card
    @ObservedObject private var models = LocalModels.shared
    private var one: LocalModel { models.coming ?? models.suggested }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            switch models.states[one.id] ?? LocalModels.State.none {
            case .none: offer
            case .failed(let why):
                words(one.short, why, Palette.bad)
                HStack(spacing: 10) { get("Try again"); aside }
                if MiniRules.supports(one.id) {
                    Button(ModelTransfer.size(one.pieces) > 0 ? "Resume on Wi-Fi" : "Download in parts on Wi-Fi") { models.recover(one) }
                        .font(.body.weight(.medium)).foregroundStyle(Palette.signal).frame(minHeight: 44)
                }
            case .loading(let part): loading(part)
            case .checking: line(false)
            case .ready: Label("\(one.short) is ready", systemImage: "checkmark").font(.body.weight(.medium))
            }
        }
        .buttonStyle(Pressed())
        .padding(18).frame(maxWidth: .infinity, alignment: .leading).background(ground, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
    @ViewBuilder private var offer: some View {
        words(title, text, Palette.ink2)
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) { get("Get it, \(one.size)"); aside }
            VStack(alignment: .leading, spacing: 10) { get("Get it, \(one.size)"); aside }
        }
    }
    private func words(_ title: String, _ text: String, _ colour: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).headline3()
            Text(text).font(.callout).foregroundStyle(colour)
        }
        .fixedSize(horizontal: false, vertical: true)
    }
    private func get(_ name: String) -> some View { GetKey(model: one) { QuietLabel(text: name, filled: true) } }
    @ViewBuilder private var aside: some View { if let other { Button(action: other.act) { QuietLabel(text: other.name) } } }

    @ViewBuilder private func loading(_ part: Double) -> some View {
        line(true)
        ProgressView(value: part).tint(Palette.accent)
        if models.recovering.contains(one.id) { Text("Keep Wingman open. Each section is saved.").font(.footnote) }
        else if models.waits(one) == .wifi { MobileKey(model: one) { QuietLabel(text: "Use mobile data") } }
    }
    private func line(_ stops: Bool) -> some View {
        HStack(spacing: 12) {
            Text(ModelWords.coming(one.short, models.states[one.id], models.waits(one))).font(.body.weight(.medium)).monospacedDigit().fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if stops { Button { models.stop(one) } label: { QuietLabel(text: "Stop") }.accessibilityLabel("Stop getting \(one.short)") } else { Spinner() }
        }
    }
}

// Everything Wingman needs to use your other apps, in order, with one button to repeat after a restart.
// No computer: the pairing file comes from siboot, the tunnel from WireGuard and Loopback.swift.
import SwiftUI
import UniformTypeIdentifiers

@MainActor
final class DeviceControl: ObservableObject {
    @Published var tunnel = false
    @Published var paired = false
    @Published var mounted = false
    @Published var busy = ""
    @Published var problem = ""
    @Published var progress: Double?
    private var checking = false
    #if WINGMAN_DDI
    private let mounter = DDIMounter()
    private let images = DeveloperDiskImageStore()
    #endif

    var available: Bool {
        #if WINGMAN_DDI
        return true
        #else
        return Fixture.on
        #endif
    }

    /// The tunnel as a file for the WireGuard app.
    static let file: URL? = {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("Loopback.conf")
        return (try? LoopbackServer.config.write(to: url, atomically: true, encoding: .utf8)).map { _ in url }
    }()

    func check() async {
        #if WINGMAN_DDI
        guard !checking else { return }
        checking = true
        defer { checking = false }
        paired = PairingFileStore.exists
        Loopback.shared.start() // false means SideStore or siboot already answers, which works too
        let result = await LocalDevVPN.probeTunnel()
        tunnel = result == .reachable
        if result == .localNetworkDenied { problem = "Turn on Local Network for Wingman in Settings, Privacy & Security." }
        #endif
    }

    func importPairing(_ url: URL) {
        #if WINGMAN_DDI
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        do { try PairingFileStore.importFile(from: url); paired = true; problem = "" }
        catch { problem = error.localizedDescription }
        #endif
    }

    /// One tap: tunnel, image download if missing, mount.
    func turnOn() async {
        #if WINGMAN_DDI
        guard busy.isEmpty else { return }
        problem = ""
        defer { busy = ""; progress = nil; Loopback.shared.stop() }
        busy = "Checking the tunnel…"
        for _ in 0..<10 where !tunnel { await check(); if !tunnel { try? await Task.sleep(for: .seconds(1)) } }
        guard tunnel else { problem = "The tunnel isn’t answering. Turn on Loopback in WireGuard, on Wi-Fi, close SideStore and try again."; return }
        let ticker = Task { while !Task.isCancelled { follow(); try? await Task.sleep(for: .milliseconds(300)) } }
        defer { ticker.cancel() }
        do {
            if !DeveloperDiskImageStore.isComplete { busy = "Downloading Apple’s developer files (once, about 100 MB)…"; try await images.download() }
        } catch { problem = error.localizedDescription; return }
        busy = "Turning on control…"
        await mounter.mount()
        switch mounter.phase {
        case .mounted: mounted = true
        case .failed(let why): problem = why
        default: problem = "That didn’t finish. Try again."
        }
        #endif
    }

    #if WINGMAN_DDI
    private func follow() {
        if images.isDownloading { progress = images.progress }
        else if case .uploading(let fraction) = mounter.phase { progress = fraction }
        else { progress = nil }
    }
    #endif
}

struct DeviceControlView: View {
    @EnvironmentObject private var relay: Relay
    @StateObject private var control = DeviceControl()
    @Environment(\.openURL) private var openURL
    @State private var picking = false
    private var name: String { UIDevice.current.userInterfaceIdiom == .phone ? "iPhone" : "iPad" }

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    Label(relay.runnerUp ? "Wingman can use your apps" : "Let Wingman use your apps",
                          systemImage: relay.runnerUp ? "checkmark.circle.fill" : "hand.tap.fill")
                        .font(.headline).foregroundStyle(relay.runnerUp ? Color.green : Color.primary)
                    Text(relay.runnerUp ? "Try “Open Notes and start a shopping list.”"
                         : "Do the setup once. After a restart, come back and tap Turn on control, then open iCTRL Runner.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    if !relay.runnerUp {
                        Button { Task { await control.turnOn() } } label: {
                            Text(control.busy.isEmpty ? control.mounted ? "Control is on" : "Turn on control" : control.busy)
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent).controlSize(.large)
                        .disabled(!control.busy.isEmpty || !control.paired || control.mounted)
                        if let progress = control.progress { ProgressView(value: progress) }
                        if !control.problem.isEmpty { Text(control.problem).font(.footnote).foregroundStyle(.orange) }
                    }
                }
                .padding(.vertical, 4)
            }
            if control.available && !relay.runnerUp {
                Section("Set up once") {
                    step(1, "Tunnel", done: control.tunnel, "Already on from installing? You’re done. Otherwise save Loopback.conf, then in WireGuard tap +, Create from file, choose it and turn it on. Stay on Wi-Fi.") {
                        if let file = DeviceControl.file { ShareLink(item: file) { Text("Save file") } }
                        Button("Get WireGuard") { openURL(URL(string: "https://apps.apple.com/app/id1441195209")!) }
                    }
                    step(2, "Pairing file", done: control.paired, "In siboot, open Tools, Pairing and export it. Then choose it here: Files, On My \(name), a-Shell, siboot.") {
                        Button(control.paired ? "Replace file" : "Choose file") { picking = true }
                    }
                }
                Section("After each restart") {
                    step(3, "Turn on control", done: control.mounted, "Keep Loopback on and use the button above.") { EmptyView() }
                    step(4, "Open iCTRL Runner", done: false, "Tap its icon on your Home Screen and allow what it asks. Wingman connects by itself.") { EmptyView() }
                }
            } else if !control.available {
                Section { Text("This build doesn’t include on-device control. Install Wingman from the Wingman source.").font(.callout) }
            }
        }
        .navigationTitle("Use my apps").navigationBarTitleDisplayMode(.inline)
        .tint(Palette.ember)
        .fileImporter(isPresented: $picking, allowedContentTypes: [.propertyList, .xml, .data]) { result in
            if case .success(let url) = result { control.importPairing(url) }
        }
        .task {
            while !Task.isCancelled && !Fixture.on {
                if control.busy.isEmpty { await control.check() }
                try? await Task.sleep(for: .seconds(3))
            }
        }
        .onDisappear { if control.busy.isEmpty { Loopback.shared.stop() } }
    }

    private func step<Actions: View>(_ n: Int, _ title: String, done: Bool, _ detail: String, @ViewBuilder actions: () -> Actions) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: done ? "checkmark.circle.fill" : "\(n).circle").font(.title3).foregroundStyle(done ? Color.green : Palette.ember)
            VStack(alignment: .leading, spacing: 8) {
                Text(title).font(.body.weight(.medium))
                Text(detail).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 10) { actions() }.lineLimit(1).fixedSize().buttonStyle(.bordered).controlSize(.small)
            }
        }
        .padding(.vertical, 4)
    }
}

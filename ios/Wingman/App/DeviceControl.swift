// Everything Wingman needs to use your other apps, in order, with one button to repeat after a restart.
// One model for the whole app: leaving the screen, the app or the iPad never starts it over.
import SwiftUI
import UniformTypeIdentifiers

@MainActor
final class DeviceControl: ObservableObject {
    static let shared = DeviceControl()
    @Published var tunnel = false
    @Published var paired = false
    @Published var mounted = false
    @Published var busy = ""
    @Published var problem = ""
    @Published var progress: Double?
    private var checking = false
    /// You asked for control and it is not on yet: carry on by itself next time the app is open.
    private var wanted: Bool {
        get { UserDefaults.standard.bool(forKey: "controlWanted") }
        set { UserDefaults.standard.set(newValue, forKey: "controlWanted") }
    }
    #if WINGMAN_DDI
    private let mounter = DDIMounter()
    #endif
    private var files: DeveloperFiles { .shared }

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
        catch { problem = plain(error.localizedDescription) }
        #endif
    }

    /// Called when the app opens: finish what an earlier tap started.
    func resume() async {
        #if WINGMAN_DDI
        paired = PairingFileStore.exists
        await files.attach()
        if wanted, busy.isEmpty { await turnOn() }
        #endif
    }

    /// One tap: Apple's files if missing, tunnel, mount. Every finished part is kept.
    func turnOn() async {
        #if WINGMAN_DDI
        guard busy.isEmpty, !mounted else { return }
        problem = ""
        wanted = true
        defer { busy = ""; progress = nil; Loopback.shared.stop() }
        let ticker = Task { while !Task.isCancelled { follow(); try? await Task.sleep(for: .milliseconds(300)) } }
        defer { ticker.cancel() }
        if !files.complete {
            busy = "Downloading Apple’s files"
            do { try await files.download() } catch { problem = error.localizedDescription; return }
        }
        busy = "Checking the tunnel"
        for _ in 0..<10 where !tunnel { await check(); if !tunnel { try? await Task.sleep(for: .seconds(1)) } }
        guard PairingFileStore.exists else { problem = "Apple’s files are saved. Now choose your pairing file below."; wanted = false; return }
        guard tunnel else { problem = "Apple’s files are saved, but the tunnel isn’t answering. Turn on Loopback in WireGuard, on Wi-Fi, close SideStore and try again."; wanted = false; return }
        busy = "Turning on control"
        // A quick look at another app must not cut this short.
        var hold = UIBackgroundTaskIdentifier.invalid
        hold = UIApplication.shared.beginBackgroundTask(withName: "Turn on control") { UIApplication.shared.endBackgroundTask(hold); hold = .invalid }
        await mounter.mount()
        if hold != .invalid { UIApplication.shared.endBackgroundTask(hold) }
        wanted = false
        switch mounter.phase {
        case .mounted: mounted = true
        case .failed(let why): problem = plain(why)
        default: problem = "That didn’t finish. Try again."
        }
        #endif
    }

    /// The mounting code was written for another tunnel app. Name the one you have.
    private func plain(_ s: String) -> String {
        s.replacingOccurrences(of: "LocalDevVPN", with: "Loopback in WireGuard").replacingOccurrences(of: "iCTRL", with: "Wingman")
    }

    #if WINGMAN_DDI
    private func follow() {
        if files.running { progress = files.progress }
        else if case .uploading(let fraction) = mounter.phase { progress = fraction }
        else { progress = nil }
    }
    #endif
}

struct DeviceControlView: View {
    @EnvironmentObject private var relay: Relay
    @ObservedObject private var control = DeviceControl.shared
    @ObservedObject private var pairing = Pairing.shared
    @Environment(\.openURL) private var openURL
    @State private var picking = false

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    Text(relay.runnerUp ? "Wingman can use your apps" : control.mounted ? "Now open iCTRL Runner" : "Let Wingman use your apps")
                        .font(.title2.weight(.bold)).fontWidth(.expanded)
                    Text(relay.runnerUp ? "Try “Open Notes and start a shopping list.”"
                         : control.mounted ? "Control is on. Tap iCTRL Runner on your Home Screen and allow what it asks."
                         : "After a restart, come back here, tap the button, then open iCTRL Runner.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    if !relay.runnerUp && !control.mounted {
                        if control.busy.isEmpty {
                            Button { Task { await control.turnOn() } } label: { Text("Turn on control").frame(maxWidth: .infinity) }
                                .buttonStyle(.borderedProminent).controlSize(.large)
                        } else { ControlProgress() }
                        if !control.problem.isEmpty { Text(control.problem).font(.footnote).foregroundStyle(.orange) }
                    }
                }
                .padding(.vertical, 4)
            }
            if relay.runnerUp || pairing.paired || pairing.until != nil { PairSection() }
            if control.available && !relay.runnerUp {
                Section("Set up once") {
                    step(done: control.tunnel, "Tunnel", "Already on from installing? You’re done. Otherwise save Loopback.conf, then in WireGuard tap +, Create from file, choose it and turn it on. Stay on Wi-Fi.") {
                        if let file = DeviceControl.file { ShareLink(item: file) { Text("Save file") } }
                        Button("Get WireGuard") { openURL(URL(string: "https://apps.apple.com/app/id1441195209")!) }
                    }
                    step(done: control.paired, "Pairing file", "The file you exported from iloader on your PC. Look in Files, Downloads. If you installed with siboot instead, export it there under Tools, Pairing.") {
                        Button(control.paired ? "Replace file" : "Choose file") { picking = true }
                    }
                }
            } else if !control.available {
                Section { Text("This build doesn’t include on-device control. Install Wingman from the Wingman source.").font(.callout) }
            }
        }
        .navigationTitle("Use my apps").navigationBarTitleDisplayMode(.inline)
        .tint(Palette.signal)
        .fileImporter(isPresented: $picking, allowedContentTypes: [.propertyList, .xml, .data]) { result in
            if case .success(let url) = result { control.importPairing(url) }
        }
        .task {
            await pairing.check()
            while !Task.isCancelled && !Fixture.on {
                if control.busy.isEmpty { await control.check() }
                try? await Task.sleep(for: .seconds(3))
            }
        }
        .onDisappear { if control.busy.isEmpty { Loopback.shared.stop() } }
    }

    private func step<Actions: View>(done: Bool, _ title: String, _ detail: String, @ViewBuilder actions: () -> Actions) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: done ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(done ? Color.green : Palette.signal)
            VStack(alignment: .leading, spacing: 8) {
                Text(title).font(.body.weight(.medium))
                Text(detail).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 10) { actions() }.lineLimit(1).fixedSize().buttonStyle(.bordered).controlSize(.small)
            }
        }
        .padding(.vertical, 4)
    }
}

/// The same progress wherever you look: this screen or home.
struct ControlProgress: View {
    @ObservedObject private var control = DeviceControl.shared
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(control.busy).font(.subheadline.weight(.medium))
                Spacer()
                if let p = control.progress { Text(p, format: .percent.precision(.fractionLength(0))).font(.subheadline).monospacedDigit() }
            }
            if let p = control.progress { ProgressView(value: p) } else { ProgressView().progressViewStyle(.linear) }
            Text("You can leave this screen or the app. It carries on from here.").font(.footnote).foregroundStyle(.secondary)
        }
    }
}

/// The three links between you, the runner and the brain, each with its own state, and pairing with every
/// step spelled out: the only Allow button is hidden inside a notification.
struct PairSection: View {
    @ObservedObject private var relay = Relay.shared
    @ObservedObject private var brain = Brain.shared
    @ObservedObject private var pairing = Pairing.shared

    var body: some View {
        Section {
            state("Wingman is connected", relay.connected)
            state("iCTRL Runner is answering", relay.runnerUp)
            state("Paired", pairing.paired)
            if let until = pairing.until { allow(until) }
            else if !relay.runnerUp {
                Text("The runner has stopped. Open iCTRLUITests-Runner on your Home Screen, then come back.").font(.callout)
            } else if !pairing.paired {
                Button("Pair") { pairing.start() }.buttonStyle(.borderedProminent).disabled(!brain.connected)
            }
            if !pairing.note.isEmpty { Text(pairing.note).font(.callout) }
        } footer: {
            Text("While Wingman uses other apps, iPadOS may show its own “Automation Running” notice. That is Apple’s safety notice, not ours.")
        }
        .task { while !Task.isCancelled { await pairing.check(); try? await Task.sleep(for: .seconds(5)) } }
    }

    private func state(_ text: String, _ on: Bool) -> some View {
        Label { Text(text) } icon: { Image(systemName: on ? "checkmark.circle.fill" : "circle").foregroundStyle(on ? Color.green : Color.secondary) }
            .accessibilityValue(on ? "Yes" : "No")
    }

    private func allow(_ until: Date) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Now tap Allow").font(.headline)
                Spacer()
                Text(timerInterval: Date()...max(until, Date().addingTimeInterval(1)), countsDown: true).monospacedDigit().foregroundStyle(.secondary)
            }
            // What to look for.
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    Image(systemName: "app.fill").font(.title).foregroundStyle(.secondary)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("iCTRLUITests-Runner").font(.subheadline.weight(.semibold))
                        Text("wingman-brain wants to control this device").font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .padding(12)
                Divider()
                Text("Allow").font(.body.weight(.semibold)).frame(maxWidth: .infinity).padding(10)
            }
            .background(Color(uiColor: .tertiarySystemFill), in: RoundedRectangle(cornerRadius: 14)).accessibilityHidden(true)
            Text("1. Find this notification at the top of the screen, or swipe down from the top edge.\n2. Touch and hold it.\n3. Tap Allow.").font(.callout)
            Text("No notification? In the Settings app open Notifications, iCTRLUITests-Runner, turn on Allow Notifications, then pair again.").font(.footnote).foregroundStyle(.secondary)
        }
        .padding(.vertical, 6)
    }
}

/// Shared, so leaving the screen to find the notification doesn't lose the pairing in progress.
@MainActor
final class Pairing: ObservableObject {
    static let shared = Pairing()
    @Published var paired = false
    @Published var note = ""
    @Published var until: Date?

    func check() async {
        guard !Fixture.on, let list = await Brain.shared.get("/v1/devices") as? [[String: Any]] else { return }
        paired = list.first { $0["name"] as? String == SharedConfig.deviceName }?["paired"] as? Bool == true
    }

    func start() {
        guard until == nil else { return }
        note = ""
        until = Date().addingTimeInterval(60) // the runner refuses after a minute
        Task {
            defer { until = nil }
            do {
                let result = try await SharedConfig.post("/v1/devices/" + SharedConfig.deviceName + "/pair")
                guard result["fingerprint"] is String else { throw SharedConfig.APIError.invalid }
                paired = true
                await Relay.shared.checkRunner()
                note = Relay.shared.runnerUp ? "Ready. Say “Open Notes.”" : "Paired, but the runner has stopped. Open it again. You don’t need to pair again."
            } catch { note = error.localizedDescription }
        }
    }
}

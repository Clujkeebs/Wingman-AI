// Tapping and typing inside your other apps: an extra that is off until you turn it on, because it needs a second app and iPadOS shows
// Apple's notice while that works. Then: everything it needs, in order, with one button to repeat after a restart.
// One model for the whole app: leaving the screen, the app or the iPad never starts it over.
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Asks iOS for a little more time after you switch apps. Never guaranteed.
@MainActor
final class BackgroundHold {
    private var id = UIBackgroundTaskIdentifier.invalid
    init(_ name: String) {
        id = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
            Task { @MainActor in self?.end() }
        }
    }
    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}

@MainActor
final class DeviceControl: ObservableObject {
    static let shared = DeviceControl()
    @Published var tunnel = false
    @Published var paired = false
    @Published var mounted = false
    @Published var busy = ""
    @Published var problem = ""
    @Published var progress: Double?
    /// What to do next, when it is not a problem.
    @Published var note = ""
    private var checking = false
    /// "Let Wingman tap in other apps". Off, nothing here starts the helper or asks for it. A new answer on purpose: whoever had the helper
    /// before this switch was there starts with off as well.
    @Published private(set) var taps = Fixture.on ? ["device", "pair", "screen"].contains(Fixture.scene) : UserDefaults.standard.bool(forKey: "tapsOn")
    var wantsOn: Bool { taps }
    /// Chosen here, and the server doesn't know it yet. Until then it counts here.
    private var untold: Bool {
        get { UserDefaults.standard.bool(forKey: "tapsUntold") }
        set { UserDefaults.standard.set(newValue, forKey: "tapsUntold") }
    }
    /// The server ends the helper through this device. For that it gets through a moment longer after you said no.
    private var ending = Date.distantPast
    var lets: Bool { taps || Date() < ending }
    /// While you want control on, Wingman stays awake behind other apps, or the brain could not reach them.
    func holdLink() { Voice.shared.keepAlive(wantsOn && SharedConfig.configured) }
    /// The server ended the helper because nothing needed it. The next request starts it again.
    @Published var resting = false
    /// You want it on all the time. The server keeps this.
    @Published var keep = false
    /// Start it when Wingman is next in front, if that is before this moment. A request waits two minutes, a tap on Start for as long as it takes.
    private var startBy: Date?
    /// You started it by hand and nothing has opened yet: it waits for you, however long Apple's files take.
    private var tapped = false
    /// You tapped a notification so that it starts, so the talk says when that didn't work. Else only its page in Settings does.
    @Published var told = false
    // Starting it again for a new request of yours, once per outage.
    private var askedAt: Date?
    private var downAt: Date?
    private var tried = false

    /// The runner answers with its own callback, which is only a hint: any page can open that link.
    static let startLink = URL(string: "ictrl://start?callback=wingman%3A%2F%2Frunner")!

    /// Apple's files bring XCTest with them, so its folder shows whether they are mounted (the check iCTRL uses).
    /// Asked each time, because a restart takes them away.
    static var filesMounted: Bool {
        ["/private/preboot/Cryptexes/OS/System/Developer", "/System/Developer", "/Developer"]
            .contains { FileManager.default.fileExists(atPath: $0 + "/Library/Frameworks/XCTest.framework") }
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
        if !mounted && Self.filesMounted { mounted = true }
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

    // MARK: The switch

    func setTaps(_ on: Bool) {
        guard on != taps else { return }
        untold = true
        turn(on)
        Task { await syncTaps() }
    }
    /// The server keeps this too, so that it doesn't plan with something you don't want.
    func syncTaps() async {
        guard untold else { await Prefs.shared.load(); return }
        let mine = taps
        if await Prefs.shared.keep("taps", mine), mine == taps { untold = false }
    }
    /// What the server says, with every answer about the settings.
    func heard(taps on: Bool) { if !untold, on != taps { turn(on) } }

    private func turn(_ on: Bool) {
        taps = on
        UserDefaults.standard.set(on, forKey: "tapsOn")
        holdLink()
        if on { Relay.shared.hurry() } else { turnOff() }
    }
    private func turnOff() {
        startBy = nil; tapped = false; told = false
        Notify.shared.helperBack()
        problem = ""; note = ""
        resting = true; keep = false
        #if WINGMAN_DDI
        if files.running { Task { await files.pause() } }
        #endif
        endHelper()
    }
    /// The server ends the helper, and Apple's notice goes with it.
    private func endHelper() {
        guard !Fixture.on, SharedConfig.configured else { return }
        ending = .now.addingTimeInterval(20)
        Task { _ = try? await SharedConfig.post("/v1/devices/" + SharedConfig.deviceName + "/control", ["keep": false]) }
    }

    /// Called when the app opens: finish what an earlier tap started.
    func resume() async {
        guard taps else { startBy = nil; return }
        #if WINGMAN_DDI
        paired = PairingFileStore.exists
        if !mounted && Self.filesMounted { mounted = true }
        await files.attach()
        #endif
        guard busy.isEmpty else { return }
        // Only what you tapped or asked for a moment ago. Opening Wingman never starts it by itself.
        if let by = startBy { startBy = nil; if by > .now { await turnOn() } }
    }

    /// The one Start button. Mounts Apple's files if a restart took them away, opens the helper and waits until
    /// it really answers.
    func startHelper() { tapped = true; Task { await turnOn() } }

    /// From a notification: iOS opens Wingman first, and only then may it open the helper.
    func startWhenOpen() {
        guard taps else { return }
        startBy = .distantFuture; told = true
        if UIApplication.shared.applicationState == .active { Task { await resume() } }
    }

    func turnOn(remount: Bool = false) async {
        guard taps, busy.isEmpty, !Fixture.on else { return }
        busy = "Getting hold of your screen"
        problem = ""; note = ""
        defer { busy = ""; progress = nil }
        await Relay.shared.checkRunner()
        guard !Relay.shared.runnerUp else { return }
        #if WINGMAN_DDI
        if Self.filesMounted { mounted = true }
        if remount || !mounted { guard await prepare() else { return } }
        #endif
        await launch()
    }

    /// Apple's files if missing, tunnel, mount. Every finished part is kept.
    private func prepare() async -> Bool {
        #if WINGMAN_DDI
        defer { progress = nil; Loopback.shared.stop() }
        let ticker = Task { while !Task.isCancelled { follow(); try? await Task.sleep(for: .milliseconds(300)) } }
        defer { ticker.cancel() }
        if !files.complete {
            busy = "Downloading Apple’s files"
            do { try await files.download() } catch { problem = taps ? error.localizedDescription : ""; return false }
        }
        busy = "Checking the tunnel"
        tunnel = false
        for _ in 0..<10 where !tunnel { await check(); if !tunnel { try? await Task.sleep(for: .seconds(1)) } }
        guard PairingFileStore.exists else { problem = "Apple’s files are saved. Now choose your pairing file below."; return false }
        guard tunnel else { problem = "Apple’s files are saved, but the tunnel isn’t answering. Turn on Loopback in WireGuard, on Wi-Fi, close SideStore and try again."; return false }
        busy = "Turning on control"
        // A quick look at another app must not cut this short.
        let hold = BackgroundHold("Turn on control")
        await mounter.mount()
        hold.end()
        switch mounter.phase {
        case .mounted: mounted = true; return true
        case .failed(let why): problem = plain(why)
        default: problem = "That didn’t finish. Try again."
        }
        return false
        #else
        return true
        #endif
    }

    private func launch() async {
        guard taps else { return } // switched off while it was being prepared
        busy = "Getting hold of your screen"
        guard UIApplication.shared.applicationState == .active else {
            startBy = tapped ? .distantFuture : .now.addingTimeInterval(120)
            problem = "Open Wingman to start it."
            return
        }
        let hold = BackgroundHold("Start the helper")
        defer { hold.end() }
        guard await UIApplication.shared.open(Self.startLink) else {
            problem = "The second app for this isn’t installed. In SideStore, install iCTRL Runner from the Wingman source, then tap Start."
            return
        }
        tapped = false
        Relay.shared.hurry()
        for _ in 0..<30 {
            await Relay.shared.checkRunner()
            if Relay.shared.runnerUp { return }
            try? await Task.sleep(for: .seconds(1))
        }
        problem = "It did not start. Tap Start again, and if the \(UIDevice.current.model) asks for your passcode, enter it before you leave that screen."
    }

    // MARK: When it stops by itself

    func runnerChanged(_ up: Bool) {
        if up {
            downAt = nil; tried = false; resting = false
            startBy = nil
            problem = ""; note = ""
            Notify.shared.helperBack()
            // It runs although tapping is off: left from before the switch was there, or started by hand.
            if !taps { Task { for _ in 0..<30 where !Relay.shared.connected { try? await Task.sleep(for: .seconds(1)) }; if !taps { endHelper() } } }
        } else {
            if !Relay.shared.connected { resting = true } // out of the server's reach it ends by itself: no failure, and the next request starts it
            // Refused right after you asked: it was already gone, nobody had looked yet.
            if let asked = askedAt, Date().timeIntervalSince(asked) < 0.5 { downAt = asked.addingTimeInterval(-1) } else { downAt = .now }
            if !wantsOn { note = "" }
        }
    }

    /// The server has something to do on this screen and the helper isn't running. Nil: it answers now.
    func needed(_ why: String) async -> String? {
        guard taps else { return "off" }
        if Relay.shared.runnerUp { return nil }
        if !busy.isEmpty { return await settled() ? nil : "failed" }
        let active = UIApplication.shared.applicationState == .active
        // You ended it yourself in the middle of something: only a new request of yours brings it back.
        guard resting || downAt == nil || Self.mayStart(wantsOn: true, up: false, active: true, busy: false, tried: tried, asked: askedAt, down: downAt, now: .now) else { return "off" }
        guard active else {
            startBy = .now.addingTimeInterval(120) // opening Wingman hours later is about something else, and the server has dropped the request by then
            Notify.shared.wantsScreen(why)
            return "behind"
        }
        tried = true
        await turnOn()
        return Relay.shared.runnerUp ? nil : "failed"
    }
    private func settled() async -> Bool {
        while !busy.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
        return Relay.shared.runnerUp
    }

    /// Stay on for instant taps from any app, or only while there is something to do.
    func setKeep(_ on: Bool) {
        guard taps else { return }
        let before = keep
        keep = on
        Task {
            guard (try? await SharedConfig.post("/v1/devices/" + SharedConfig.deviceName + "/control", ["keep": on])) != nil else { keep = before; problem = "That didn’t reach Wingman. Try again."; return }
            if on, !Relay.shared.runnerUp { await turnOn() }
        }
    }
    /// The label goes away now. Your next request brings the helper back.
    func letGo() { setKeep(false) }

    /// Call first for every request you make in Wingman, by voice or typing.
    func ownerAsked() {
        askedAt = .now
        if Relay.shared.runnerUp { Task { await Relay.shared.checkRunner() } }
    }

    /// Only a request made after the helper stopped may start it again. If you stopped it in the middle of a job
    /// with the volume buttons, that job never brings it back.
    static func mayStart(wantsOn: Bool, up: Bool, active: Bool, busy: Bool, tried: Bool, asked: Date?, down: Date?, now: Date) -> Bool {
        guard wantsOn, !up, active, !busy, !tried, let asked else { return false }
        return asked > (down ?? .distantPast) && now.timeIntervalSince(asked) < 30
    }

    /// The server asked for something and nothing was there to do it.
    func commandMissed() {
        guard Self.mayStart(wantsOn: wantsOn, up: Relay.shared.runnerUp, active: UIApplication.shared.applicationState == .active,
                            busy: !busy.isEmpty, tried: tried, asked: askedAt, down: downAt, now: .now) else { return }
        tried = true
        Task { await turnOn() }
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
    @State private var helpOpen = false
    @ObservedObject private var feed = HomeFeed.shared
    static let newer: URL? = {
        var link = URLComponents()
        link.scheme = "sidestore"; link.host = "install"
        link.queryItems = [URLQueryItem(name: "url", value: Updates.releases + "iCTRL-Runner.ipa")]
        return link.url
    }()

    var body: some View {
        Listing {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Wingman does nearly everything without this").headline3()
                    Text("It is only for tapping and typing inside other apps. That needs a second app, a helper made with Apple’s developer tools. While the helper works, the \(UIDevice.current.model) shows “Automation Running” and gets darker. That is Apple’s safety notice, and it can’t be hidden.").font(.callout).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                }
                .padding(.vertical, 6)
                Toggle("Let Wingman tap in other apps", isOn: Binding(get: { control.taps }, set: { control.setTaps($0) }))
            } footer: { Footnote(control.taps ? "To stop everything at once, hold both volume buttons." : "Off, Wingman never starts the helper and never asks for it.") }
            if control.taps { helper }
        }
        .navigationTitle("Screen control").titled()
        .onChange(of: control.problem, initial: true) { _, why in if why.contains("tunnel") || why.contains("pairing file") { helpOpen = true } }
        .fileImporter(isPresented: $picking, allowedContentTypes: [.propertyList, .xml, .data]) { result in
            if case .success(let url) = result { control.importPairing(url) }
        }
        .task(id: control.taps) {
            await control.syncTaps()
            guard control.taps else { return }
            await pairing.check()
            while !Task.isCancelled && !Fixture.on {
                if control.busy.isEmpty { await control.check() }
                try? await Task.sleep(for: .seconds(3))
            }
        }
        .onDisappear { if control.busy.isEmpty { Loopback.shared.stop() } }
    }

    /// Installing, pairing and starting it. Only for those who turned it on.
    @ViewBuilder private var helper: some View {
        Section {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(title).headline3()
                    Text(detail).font(.callout).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                }
                if !control.busy.isEmpty { ControlProgress() }
                else if relay.runnerUp, pairing.paired { Button { control.letGo() } label: { QuietLabel(text: "Let go now", filled: true) }.buttonStyle(Pressed()) }
                else if !relay.runnerUp {
                    Button { control.startHelper() } label: { QuietLabel(text: pairing.paired ? "Start now" : "Start", filled: true) }.buttonStyle(Pressed())
                    if control.available && control.mounted && !control.problem.isEmpty {
                        Button("Turn on control again") { Task { await control.turnOn(remount: true) } }.buttonStyle(.bordered).tint(Palette.ink)
                    }
                }
                if !control.problem.isEmpty { Text(control.problem).font(.footnote).foregroundStyle(Palette.holdText) }
                if !control.note.isEmpty { Text(control.note).font(.footnote) }
            }
            .padding(.vertical, 6)
        }
        if feed.helperOld, let newer = Self.newer {
            Section { Button("Update the second app") { openURL(newer) } } footer: {
                Footnote("Yours is an old one. The new one lets go by itself when Wingman is closed, and the “Automation Running” label goes with it. SideStore puts it over the old one. Don’t delete that first.")
            }
        }
        if pairing.paired {
            Section {
                Toggle("Stay ready all the time", isOn: Binding(get: { control.keep }, set: { control.setKeep($0) }))
            } header: { Text("The “Automation Running” label") } footer: {
                Footnote("Apple shows this label while Wingman taps and types in your apps, and nobody can hide it. Most things don’t need that: Wingman opens apps and pages, reads your calendar and writes your mail without it. When it does need your screen, it lets go right after, and the label goes with it. Stay ready keeps it on, and the label too.")
            }
        }
        if relay.runnerUp || pairing.paired || pairing.until != nil { PairSection() }
        if control.available && !relay.runnerUp {
            if control.tunnel && control.paired {
                Section { DisclosureGroup("Setup help", isExpanded: $helpOpen) { setup } }
            } else {
                Section("Set up once") { setup }
            }
        } else if !control.available {
            Section { Text("This build doesn’t include on-device control. Install Wingman from the Wingman source.").font(.callout) }
        }
    }

    /// Ready only when the helper answers, it is paired and the server can reach this device.
    private var ready: Bool { relay.runnerUp && relay.connected && pairing.paired }
    private var title: String {
        if ready { return "Ready to tap for you" }
        if relay.runnerUp { return pairing.paired ? "Reconnecting" : "Pair it to finish" }
        if pairing.paired, control.wantsOn { return "Off until you need it" }
        return "Start the helper"
    }
    private var detail: String {
        if ready { return "Try “Open Notes and start a shopping list.”" }
        if relay.runnerUp { return pairing.paired ? "It is running. Wingman is connecting to your server." : "It is running. Pair it once below." }
        if pairing.paired, control.wantsOn { return "Ask for something that needs tapping, and it starts by itself for as long as that takes." }
        return "Tap Start: a second app opens for a moment and brings you back. If the \(UIDevice.current.model) asks for your passcode, enter it first. After a restart, do this again."
    }

    @ViewBuilder private var setup: some View {
        step(done: control.tunnel, "Tunnel", "Already on from installing? You’re done. Otherwise save Loopback.conf, then in WireGuard tap +, Create from file, choose it and turn it on. Stay on Wi-Fi.") {
            if let file = DeviceControl.file { ShareLink(item: file) { Text("Save file") } }
            Button("Get WireGuard") { openURL(URL(string: "https://apps.apple.com/app/id1441195209")!) }
        }
        step(done: control.paired, "Pairing file", "The file you exported from iloader on your PC. Look in Files, Downloads. If you installed with siboot instead, export it there under Tools, Pairing.") {
            Button(control.paired ? "Replace file" : "Choose file") { picking = true }
        }
    }

    private func step<Actions: View>(done: Bool, _ title: String, _ detail: String, @ViewBuilder actions: () -> Actions) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: done ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(done ? Palette.good : Palette.signal)
            VStack(alignment: .leading, spacing: 8) {
                Text(title).font(.body.weight(.medium))
                Text(detail).font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 10) { actions() }.lineLimit(1).fixedSize().buttonStyle(.bordered).tint(Palette.ink).controlSize(.small)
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
            Text(control.busy.hasPrefix("Downloading") ? "You can leave this screen or the app. It carries on from here."
                 : control.busy.hasPrefix("Getting hold") ? "Wait here until it answers. This can take half a minute." : "Keep Wingman open while it turns on.").font(.footnote).foregroundStyle(Palette.ink2).fixedSize(horizontal: false, vertical: true)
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
            state("Screen control is running", relay.runnerUp)
            state("Paired", pairing.paired)
            if let until = pairing.until { allow(until) }
            else if !relay.runnerUp {
                Text("It isn’t running. Tap Start above.").font(.callout)
            } else if !pairing.paired {
                Button("Pair") { pairing.start() }.buttonStyle(.borderedProminent).tint(Palette.button).foregroundStyle(Palette.buttonText).disabled(!brain.connected)
            }
            if !pairing.note.isEmpty { Text(pairing.note).font(.callout) }
        }
        .task { while !Task.isCancelled { await pairing.check(); try? await Task.sleep(for: .seconds(5)) } }
    }

    private func state(_ text: String, _ on: Bool) -> some View {
        Label { Text(text) } icon: { Image(systemName: on ? "checkmark.circle.fill" : "circle").foregroundStyle(on ? Palette.good : Palette.ink2) }
            .accessibilityValue(on ? "Yes" : "No")
    }

    private func allow(_ until: Date) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Now tap Allow").font(.headline)
                Spacer()
                Text(timerInterval: Date()...max(until, Date().addingTimeInterval(1)), countsDown: true).monospacedDigit().foregroundStyle(Palette.ink2)
            }
            // What to look for.
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    Image(systemName: "app.fill").font(.title).foregroundStyle(Palette.ink2)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("iCTRLUITests-Runner").font(.subheadline.weight(.semibold))
                        Text("wingman-brain wants to control this device").font(.footnote).foregroundStyle(Palette.ink2)
                    }
                }
                .padding(12)
                Divider()
                Text("Allow").font(.body.weight(.semibold)).frame(maxWidth: .infinity).padding(10)
            }
            .background(Color(uiColor: .tertiarySystemFill), in: RoundedRectangle(cornerRadius: 14)).accessibilityHidden(true)
            Text("1. Find this notification at the top of the screen, or swipe down from the top edge.\n2. Touch and hold it.\n3. Tap Allow.").font(.callout)
            Text("No notification? In the Settings app open Notifications, iCTRLUITests-Runner, turn on Allow Notifications, then pair again.").font(.footnote).foregroundStyle(Palette.ink2)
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
        let mine = list.first { $0["name"] as? String == SharedConfig.deviceName }
        paired = mine?["paired"] as? Bool == true
        let keep = mine?["keep"] as? Bool == true
        if DeviceControl.shared.keep != keep { DeviceControl.shared.keep = keep }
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
                note = Relay.shared.runnerUp ? "Ready. Say “Open Notes.”" : "Paired, but it isn’t running. Tap Start. You don’t need to pair again."
            } catch { note = error.localizedDescription }
        }
    }
}

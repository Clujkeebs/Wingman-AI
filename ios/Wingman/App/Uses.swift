// Everything iPadOS lets Wingman use, in one list: how each one stands, and one button to change it. Wingman asks for each by itself the
// first time it needs it, so nobody has to come here first.
import AVFoundation
import Contacts
import CoreLocation
import EventKit
import MediaPlayer
import Photos
import SwiftUI
import UserNotifications

enum UseState: Equatable {
    case unasked, on, picked, off, absent(String)
    var word: String {
        switch self {
        case .unasked: return "Not asked yet"
        case .on: return "On"
        case .picked: return "Only what you picked"
        case .off: return "Off"
        case .absent(let why): return why
        }
    }
    /// One button, or none where there is nothing to do.
    var button: String? {
        switch self {
        case .unasked: return "Allow"
        case .on, .picked: return "Change"
        case .off: return "Turn on"
        case .absent: return nil
        }
    }
}

enum Use: String, CaseIterable, Identifiable {
    case calendar, reminders, contacts, photos, location, microphone, camera, alarms, music, notifications, screen
    var id: String { rawValue }
    var title: String { self == .screen ? "Share my screen" : rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
    var icon: String {
        switch self {
        case .calendar: return "calendar"
        case .reminders: return "checklist"
        case .contacts: return "person.crop.circle"
        case .photos: return "photo"
        case .location: return "location"
        case .microphone: return "mic"
        case .camera: return "camera"
        case .alarms: return "alarm"
        case .music: return "music.note"
        case .notifications: return "bell"
        case .screen: return "rectangle.on.rectangle"
        }
    }
    /// What Wingman uses when it is on this device alone.
    static let alone: [Use] = [.calendar, .reminders, .contacts, .location, .microphone, .alarms, .music]
    /// The same in words, where it does less than with a server.
    var whatAlone: String {
        switch self {
        case .contacts: return "Get names right when you talk"
        case .location: return "What is near you"
        default: return what
        }
    }
    var what: String {
        switch self {
        case .calendar: return "See your days and plan them"
        case .reminders: return "Add things and tick them off"
        case .contacts: return "Get names right, and find a number when you ask"
        case .photos: return "Find, show and delete them"
        case .location: return "The weather, and what is near you"
        case .microphone: return "Hear you"
        case .camera: return "See what you hold up"
        case .alarms: return "Ring at the time you say"
        case .music: return "Play what you name"
        case .notifications: return "Reach you while you’re in another app"
        case .screen: return "Help with what you’re looking at"
        }
    }
}

@MainActor
final class Uses: ObservableObject {
    static let shared = Uses()
    @Published private(set) var states: [Use: UseState] = [:]

    func look() async {
        if Fixture.on {
            states = [.calendar: .on, .reminders: .on, .contacts: .unasked, .photos: .picked, .location: .on, .microphone: .on, .camera: .unasked, .alarms: .unasked, .music: .off, .notifications: .on, .screen: .off]
            return
        }
        var now: [Use: UseState] = [:]
        now[.calendar] = Self.of(EKEventStore.authorizationStatus(for: .event))
        now[.reminders] = Self.of(EKEventStore.authorizationStatus(for: .reminder))
        switch CNContactStore.authorizationStatus(for: .contacts) {
        case .notDetermined: now[.contacts] = .unasked
        case .authorized: now[.contacts] = .on
        case .limited: now[.contacts] = .picked
        default: now[.contacts] = .off
        }
        switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
        case .notDetermined: now[.photos] = .unasked
        case .authorized: now[.photos] = .on
        case .limited: now[.photos] = .picked
        default: now[.photos] = .off
        }
        switch CLLocationManager().authorizationStatus {
        case .notDetermined: now[.location] = .unasked
        case .authorizedAlways, .authorizedWhenInUse: now[.location] = .on
        default: now[.location] = .off
        }
        switch AVAudioApplication.shared.recordPermission {
        case .undetermined: now[.microphone] = .unasked
        case .granted: now[.microphone] = .on
        default: now[.microphone] = .off
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .notDetermined: now[.camera] = .unasked
        case .authorized: now[.camera] = .on
        default: now[.camera] = .off
        }
        switch MPMediaLibrary.authorizationStatus() {
        case .notDetermined: now[.music] = .unasked
        case .authorized: now[.music] = .on
        default: now[.music] = .off
        }
        now[.alarms] = alarms
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .notDetermined: now[.notifications] = .unasked
        case .denied: now[.notifications] = .off
        default: now[.notifications] = .on
        }
        now[.screen] = !ScreenShare.can ? .absent("Not in this install") : await ScreenShare.shared.check() ? .on : .off
        states = now
    }
    private static func of(_ s: EKAuthorizationStatus) -> UseState { s == .fullAccess ? .on : s == .notDetermined ? .unasked : .off }
    private var alarms: UseState {
        guard Alarms.here else {
            if #available(iOS 26.0, *) { return .absent("Not in this version of Wingman yet") }
            return .absent("Needs version 26 of the system")
        }
        switch Alarms.leave {
        case .unasked: return .unasked
        case .yes: return .on
        case .no: return .off
        }
    }

    /// The first time iPadOS asks. After that only the Settings app can change it.
    func tapped(_ use: Use) async {
        guard !Fixture.on else { return }
        if use == .screen { _ = try? await ScreenShare.shared.ask(); return }
        guard states[use] == .unasked else {
            let page = use == .notifications ? UIApplication.openNotificationSettingsURLString : UIApplication.openSettingsURLString
            if let url = URL(string: page) { _ = await UIApplication.shared.open(url) }
            return
        }
        switch use {
        case .calendar: await DeviceTools.ask(.event)
        case .reminders: await DeviceTools.ask(.reminder)
        case .contacts: _ = try? await CNContactStore().requestAccess(for: .contacts)
        case .photos: _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        case .location: _ = await Places.here()
        case .microphone: await Voice.shared.requestAuth()
        case .camera: _ = await AVCaptureDevice.requestAccess(for: .video)
        case .alarms: await Alarms.ask()
        case .music: _ = await MPMediaLibrary.requestAuthorization()
        case .notifications: _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
        case .screen: break
        }
        await look()
    }
}

struct UsesPage: View {
    @ObservedObject private var uses = Uses.shared
    @ObservedObject private var share = ScreenShare.shared
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Listing {
            Section {
                ForEach(Alone.on ? Use.alone : Use.allCases.filter { $0 != .screen }) { row($0) }
            } footer: { Footnote("Wingman asks for each one the first time it needs it. Say no to any of them, and the rest goes on working.") }
            if !Alone.on { Section { row(.screen) } footer: { Footnote("Wingman sees your screen while you share it. You stop it with the red sign at the top.") } }
        }
        .navigationTitle("What Wingman can use").titled()
        .task(id: phase) { if phase == .active || Fixture.on { await uses.look() } } // you may come back from the Settings app
        .onChange(of: share.on) { _, _ in Task { await uses.look() } }
    }
    private func row(_ use: Use) -> some View {
        UseRow(use: use, state: uses.states[use]) { Task { await uses.tapped(use) } }
    }
}

private struct UseRow: View {
    let use: Use, state: UseState?
    let act: () -> Void
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        // With very large words the button goes under them.
        let shape = size.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10)) : AnyLayout(HStackLayout(spacing: 14))
        shape {
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                Image(systemName: use.icon).font(.body.weight(.semibold)).foregroundStyle(Palette.ink2).frame(width: 26).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(use.title).font(.body.weight(.medium)).foregroundStyle(Palette.ink)
                    Text(Alone.on ? use.whatAlone : use.what).font(.subheadline).foregroundStyle(Palette.ink2)
                    if let state { Text(state.word).font(.footnote.weight(.medium)).foregroundStyle(state == .on ? Palette.good : Palette.ink2) }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            .accessibilityElement(children: .combine)
            if !size.isAccessibilitySize { Spacer(minLength: 0) }
            if let title = button { Button(title, action: act).buttonStyle(.bordered).tint(Palette.ink).controlSize(.small).lineLimit(1).fixedSize().accessibilityLabel(title + ", " + use.title) }
        }
        .padding(.vertical, 6)
    }
    private var button: String? {
        guard use == .screen, let state, state.button != nil else { return state?.button }
        return state == .on ? "How to stop" : "Share"
    }
}

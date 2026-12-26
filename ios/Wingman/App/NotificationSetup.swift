import SwiftUI
import UserNotifications

struct NotificationSetup: View {
    @Environment(\.scenePhase) private var phase
    @State private var settings: UNNotificationSettings?
    @State private var result = ""
    @State private var busy = false
    private let center = UNUserNotificationCenter.current()

    private func refresh() async {
        settings = await center.notificationSettings()
        HomeFeed.shared.muted = !(await Notify.shared.allowed())
        await Brain.shared.hello()
    }
    private func configure() {
        busy = true
        Task {
            defer { busy = false }
            do { _ = try await center.requestAuthorization(options: [.alert, .sound, .badge]) }
            catch { result = error.localizedDescription }
            await refresh()
        }
    }
    private func testAlert() {
        busy = true
        Task {
            defer { busy = false }
            let content = UNMutableNotificationContent()
            content.title = "Wingman"
            content.body = "Your test notification arrived."
            content.sound = .default
            content.categoryIdentifier = "news"
            do {
                try await center.add(UNNotificationRequest(identifier: "wingman-alert-check", content: content,
                    trigger: UNTimeIntervalNotificationTrigger(timeInterval: 8, repeats: false)))
                result = "Scheduled for 8 seconds from now. Lock the screen to check the alert."
            } catch { result = error.localizedDescription }
        }
    }

    var body: some View {
        Listing {
            if let s = settings {
                Section {
                    if s.authorizationStatus == .notDetermined {
                        Button("Allow notifications", action: configure)
                    } else {
                        LabeledContent("Permission", value: s.authorizationStatus == .provisional ? "Quiet delivery" : Notify.canDeliver(s.authorizationStatus) ? "Allowed" : "Off")
                        LabeledContent("Lock Screen", value: s.lockScreenSetting == .enabled ? "On" : "Off")
                        LabeledContent("Notification Center", value: s.notificationCenterSetting == .enabled ? "On" : "Off")
                        LabeledContent("Banners", value: s.alertSetting == .enabled ? "On" : "Off")
                        LabeledContent("Sounds", value: s.soundSetting == .enabled ? "On" : "Off")
                        Button("Open notification settings") {
                            if let url = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(url) }
                        }
                    }
                } header: { Text("This device") } footer: {
                    Footnote("Choose where reminders and requests appear. Focus and Scheduled Summary can delay alerts.")
                }
                if Notify.canDeliver(s.authorizationStatus) {
                    Section {
                        Button("Send a test notification", action: testAlert)
                    } footer: {
                        Footnote("This checks local delivery. When Wingman is closed, new server messages can wait until iOS refreshes the app.")
                    }
                }
                if !result.isEmpty { Text(result).font(.callout) }
            } else { ProgressView() }
        }
        .disabled(busy)
        .titled("Notifications")
        .task(id: phase) { if phase == .active { await refresh() } }
    }
}

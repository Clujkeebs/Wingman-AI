// Tells you when something needs you or is finished. An approval always shows, because Wingman can count as
// active behind another window. It can be answered from the notification: Approve needs an unlocked device, so
// iOS asks for Face ID, Touch ID or the passcode only when it is locked.
import UIKit
import UserNotifications

final class Notify: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Notify()
    private let center = UNUserNotificationCenter.current()
    private var guarding: Task<Void, Never>?
    private var guarded = true // one may be left from before Wingman was closed

    /// Runs at launch so an answer given while the app was closed still arrives.
    func setup() {
        center.delegate = self
        center.setNotificationCategories([UNNotificationCategory(identifier: "approval", actions: [
            UNNotificationAction(identifier: "approve", title: "Approve", options: [.authenticationRequired]),
            UNNotificationAction(identifier: "decline", title: "Decline", options: [.destructive]),
        ], intentIdentifiers: []), UNNotificationCategory(identifier: "runner", actions: [
            UNNotificationAction(identifier: "start", title: "Start", options: [.foreground]),
        ], intentIdentifiers: [])])
    }

    func ask() { center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in } }
    /// False once you turned notifications off for Wingman: approvals then show only in the app.
    func allowed() async -> Bool { await center.notificationSettings().authorizationStatus != .denied }

    /// What shows while Wingman is in front too.
    static func shows(category: String, active: Bool) -> Bool { category == "approval" || !active }

    @MainActor func approval(_ id: String, _ text: String) { post("approval-" + id, "Needs your OK", text, category: "approval", info: ["confirm": id]) }
    @MainActor func finished(_ title: String, _ text: String) { post(UUID().uuidString, title, text) }
    /// Only a tap can start the helper: iOS lets Wingman open it from the front alone. False when Wingman is on
    /// screen, which already shows it.
    @MainActor func helperStopped() -> Bool {
        guard UIApplication.shared.applicationState != .active else { return false }
        post("runner-down", "Wingman’s helper stopped", "Tap to start it.", category: "runner")
        return true
    }
    func helperBack() {
        center.removePendingNotificationRequests(withIdentifiers: ["runner-down"])
        center.removeDeliveredNotifications(withIdentifiers: ["runner-down"])
    }
    func closed(_ id: String) {
        center.removePendingNotificationRequests(withIdentifiers: ["approval-" + id])
        center.removeDeliveredNotifications(withIdentifiers: ["approval-" + id])
    }

    /// While a request of yours runs, one notice always waits a little ahead. It only ever shows when Wingman was
    /// closed or put to sleep in the middle, because a running Wingman keeps moving it.
    @MainActor func watch(_ running: Bool) {
        guard running else {
            guard guarded else { return }
            guarded = false
            guarding?.cancel(); guarding = nil
            center.removePendingNotificationRequests(withIdentifiers: ["gone"])
            center.removeDeliveredNotifications(withIdentifiers: ["gone"])
            return
        }
        guard guarding == nil else { return }
        guarded = true
        guarding = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                let content = UNMutableNotificationContent()
                content.title = "Wingman stopped in the background"
                content.body = "Tap to carry on."
                content.sound = .default
                self.center.removeDeliveredNotifications(withIdentifiers: ["gone"])
                // The same identifier replaces the one before.
                self.center.add(UNNotificationRequest(identifier: "gone", content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: 45, repeats: false)), withCompletionHandler: nil)
                try? await Task.sleep(for: .seconds(20))
            }
        }
    }

    @MainActor private func post(_ id: String, _ title: String, _ text: String, category: String = "", info: [String: String] = [:]) {
        guard Self.shows(category: category, active: UIApplication.shared.applicationState == .active) else { return }
        let content = UNMutableNotificationContent()
        content.title = String(title.prefix(80))
        content.body = String(text.prefix(240))
        content.sound = .default
        content.categoryIdentifier = category
        content.userInfo = info
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    /// About the answer you gave in a notification, wherever you can see it now.
    @MainActor private func tell(_ title: String, _ text: String) {
        if UIApplication.shared.applicationState == .active { Brain.shared.notice = title + ". " + text } else { finished(title, text) }
    }

    /// Asked only while Wingman is in front.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done(Self.shows(category: notification.request.content.categoryIdentifier, active: true) ? [.banner, .list, .sound] : [])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        let action = response.actionIdentifier
        if response.notification.request.content.categoryIdentifier == "runner" {
            Task { @MainActor in
                if action != UNNotificationDismissActionIdentifier { DeviceControl.shared.startWhenOpen() }
                done()
            }
            return
        }
        guard let id = response.notification.request.content.userInfo["confirm"] as? String else { return done() }
        guard ["approve", "decline"].contains(action) else {
            Task { @MainActor in
                // A tap on the notice itself opens the card. It never answers it.
                if action == UNNotificationDefaultActionIdentifier, !Brain.shared.confirms.isEmpty { Brain.shared.showApproval = true }
                done()
            }
            return
        }
        Task { @MainActor in
            do {
                let answer = try await SharedConfig.post("/v1/confirm", ["id": id, "ok": action == "approve"])
                if answer["ok"] as? Bool != true { self.tell("Too late", "That approval already expired or was answered.") }
            } catch { self.tell("Your answer didn’t reach Wingman", "Open the app and answer there.") }
            done()
        }
    }
}

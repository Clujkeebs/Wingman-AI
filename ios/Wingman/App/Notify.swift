// Tells you when something needs you or is finished while Wingman is not on screen. Approvals can be
// answered from the notification; approving asks for Face ID, Touch ID or your passcode first.
import UIKit
import UserNotifications

final class Notify: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Notify()
    private let center = UNUserNotificationCenter.current()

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

    @MainActor private func post(_ id: String, _ title: String, _ text: String, category: String = "", info: [String: String] = [:]) {
        guard UIApplication.shared.applicationState != .active else { return }
        let content = UNMutableNotificationContent()
        content.title = String(title.prefix(80))
        content.body = String(text.prefix(240))
        content.sound = .default
        content.categoryIdentifier = category
        content.userInfo = info
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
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
        guard let id = response.notification.request.content.userInfo["confirm"] as? String, ["approve", "decline"].contains(action) else { return done() }
        Task { @MainActor in
            do {
                let answer = try await SharedConfig.post("/v1/confirm", ["id": id, "ok": action == "approve"])
                if answer["ok"] as? Bool != true { self.finished("Too late", "That approval already expired or was answered.") }
            } catch { self.finished("Your answer didn’t reach Wingman", "Open the app and answer there.") }
            done()
        }
    }
}

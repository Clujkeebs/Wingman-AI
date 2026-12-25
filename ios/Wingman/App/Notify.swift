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
        center.setNotificationCategories(Self.usual)
    }
    /// Each question with its own answers on it, newest last. iOS keeps one list, so the usual ones go along every time.
    private var picks: [UNNotificationCategory] = []
    private func pick(_ n: NoticeItem) -> String {
        let id = "pick-\(n.id)"
        let answers = n.options.prefix(3).enumerated().map { i, o in UNNotificationAction(identifier: "option-\(i)", title: String(o.prefix(40)), options: [.authenticationRequired]) }
        picks = picks.filter { $0.identifier != id }.suffix(9) + [UNNotificationCategory(identifier: id, actions: answers + [Self.reply], intentIdentifiers: [])]
        center.setNotificationCategories(Self.usual.union(picks))
        return id
    }
    private static let reply = UNTextInputNotificationAction(identifier: "reply", title: "Reply", options: [.authenticationRequired], textInputButtonTitle: "Send", textInputPlaceholder: "Tell it what to do")
    private static var usual: Set<UNNotificationCategory> {
        [UNNotificationCategory(identifier: "approval", actions: [
            UNNotificationAction(identifier: "approve", title: "Approve", options: [.authenticationRequired]),
            UNNotificationAction(identifier: "decline", title: "Decline", options: [.destructive]),
        ], intentIdentifiers: []), UNNotificationCategory(identifier: "runner", actions: [
            UNNotificationAction(identifier: "start", title: "Start", options: [.foreground]),
        ], intentIdentifiers: []), UNNotificationCategory(identifier: "idea", actions: [
            UNNotificationAction(identifier: "do", title: "Do it", options: [.authenticationRequired]),
            UNNotificationAction(identifier: "no", title: "No thanks", options: [.destructive]),
        ], intentIdentifiers: [], options: .customDismissAction), UNNotificationCategory(identifier: "offer", actions: [
            // The microphone only starts with Wingman in front.
            UNNotificationAction(identifier: "do", title: "Take notes", options: [.authenticationRequired, .foreground]),
            UNNotificationAction(identifier: "no", title: "No thanks", options: [.destructive]),
        ], intentIdentifiers: [], options: .customDismissAction), UNNotificationCategory(identifier: "agent", actions: [reply], intentIdentifiers: [], options: .customDismissAction),
        UNNotificationCategory(identifier: "open", actions: [UNNotificationAction(identifier: "open", title: "Open", options: [.foreground])], intentIdentifiers: []),
        // iOS says when one of these is swiped away: news you never open stops ringing.
        UNNotificationCategory(identifier: "news", actions: [], intentIdentifiers: [], options: .customDismissAction)]
    }

    func ask() { center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in } }
    /// False once you turned notifications off for Wingman: approvals then show only in the app.
    func allowed() async -> Bool { await center.notificationSettings().authorizationStatus != .denied }

    /// What shows while Wingman is in front too.
    static func shows(category: String, active: Bool) -> Bool { !active || category.hasPrefix("pick-") || ["approval", "idea", "offer", "agent", "remind", "news"].contains(category) }

    /// How a notice shows: an offer has Do it, an agent can be answered.
    static func category(_ n: NoticeItem, several: Bool) -> String {
        if several { return "news" }
        if n.idea, n.notes.hasPrefix("start:") { return "offer" }
        return n.idea ? "idea" : n.kind == "remind" ? "remind" : n.agent.isEmpty ? "news" : "agent"
    }

    /// Something Wingman or an agent wants you to know. `job` is the reminder it is about, `ids` every notice it stands for.
    @MainActor func notice(_ n: NoticeItem, job: Int?, several: Bool, ids: [Int]) {
        Self.shown = Self.remember(ids.map(String.init), in: Self.shown)
        // What stands in front of you needs no sound: an agent's talk, or its group's.
        let there = n.group.isEmpty ? n.agent : Stage.ear(n.group)
        guard several || there.isEmpty || there != HomeFeed.shared.reading || UIApplication.shared.applicationState != .active else { return }
        let kind = !several && n.asksToPick ? pick(n) : Self.category(n, several: several)
        guard let job else {
            var info = ["notice": String(n.id), "agent": several || n.idea ? "" : n.agent]
            if !several, !n.notes.isEmpty { info["notes"] = n.notes }
            if !several, !n.group.isEmpty { info["group"] = n.group }
            if !several { for (i, o) in n.options.enumerated() { info["option-\(i)"] = o } }
            post("notice-\(n.id)", n.title, n.body, category: kind, info: info)
            return
        }
        // This device rings its own reminders, also when Wingman is closed. Only one that has not rung yet is shown here.
        Task {
            let mine = ReminderItem.prefix(job)
            let rang = await center.deliveredNotifications().contains { $0.request.identifier.hasPrefix(mine) && $0.date.timeIntervalSinceNow > -120 }
            guard !rang else { return }
            let waiting = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(mine) }
            center.removePendingNotificationRequests(withIdentifiers: waiting)
            post(waiting.first ?? mine + "now", n.title, n.body, category: kind)
        }
    }

    /// What this device has shown, so nothing is shown again after a restart: notices by number, questions by name.
    private static var shown: [String] {
        get { SharedConfig.defaults.stringArray(forKey: "noticesShown") ?? [] }
        set { if newValue != shown { SharedConfig.defaults.set(newValue, forKey: "noticesShown") } }
    }
    static func remember(_ new: [String], in old: [String]) -> [String] { Array((old + new.filter { !old.contains($0) }).suffix(300)) }
    /// They are on screen now.
    @MainActor func caughtUp(_ list: [NoticeItem]) {
        Self.shown = Self.remember(list.flatMap { [String($0.id)] + ($0.approval.isEmpty ? [] : [$0.approval]) }, in: Self.shown)
    }
    /// The server counts from one again.
    func forget() { Self.shown = [] }
    /// What came in while Wingman was closed and has not been shown here: only what the server thought worth a sound.
    static func missed(_ list: [NoticeItem], shown: [String], now: Date = Date()) -> [NoticeItem] {
        list.filter { n in
            n.sent && !n.seen && n.kind != "remind" && now.timeIntervalSince(n.at) < 86_400
                && !shown.contains(String(n.id)) && (n.approval.isEmpty || !shown.contains(n.approval))
        }.sorted { $0.id < $1.id }
    }

    /// Rings on this device at the right second, with or without the server or the app.
    @MainActor func schedule(_ list: [ReminderItem]) async {
        guard !Fixture.on else { return }
        let now = Date(), due = list.filter { $0.at > now }.sorted { $0.at < $1.at }.prefix(30)
        let keep = Set(due.map(\.key))
        let pending = await center.pendingNotificationRequests().filter { $0.identifier.hasPrefix("remind-") }
        // One that is about to ring is left alone: the server may already have taken it off its list.
        let over = pending.filter { r in
            // Its name holds the moment: iOS counts nextTriggerDate from now, not from when it was set.
            let moment = r.identifier.split(separator: "-").last.flatMap { Double($0) } ?? 0
            return !keep.contains(r.identifier) && moment - now.timeIntervalSince1970 > 3
        }
        center.removePendingNotificationRequests(withIdentifiers: over.map(\.identifier))
        let known = Set(pending.map(\.identifier))
        for r in due where !known.contains(r.key) {
            let content = UNMutableNotificationContent()
            content.title = String(r.title.prefix(80))
            content.body = r.body
            content.sound = .default
            content.categoryIdentifier = "remind"
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, r.at.timeIntervalSinceNow), repeats: false)
            try? await center.add(UNNotificationRequest(identifier: r.key, content: content, trigger: trigger))
        }
    }

    /// iOS woke Wingman for a moment while it was closed: show what came in since.
    @MainActor func catchUp() async {
        guard SharedConfig.configured, let home = try? await SharedConfig.get("/v1/home") as? [String: Any] else { return }
        HomeFeed.shared.startOver(home["fresh"] as? String ?? "")
        await schedule((home["reminders"] as? [[String: Any]] ?? []).compactMap(ReminderItem.init))
        let new = Self.missed((home["notices"] as? [[String: Any]] ?? []).compactMap(NoticeItem.init), shown: Self.shown)
        for n in new.suffix(4) {
            if n.approval.isEmpty { notice(n, job: nil, several: false, ids: [n.id]) } else { approval(n.approval, n.body.isEmpty ? n.title : n.body) }
        }
        Self.shown = Self.remember(new.map { String($0.id) }, in: Self.shown)
    }

    /// `quiet`: other news rang in the same moment.
    @MainActor func approval(_ id: String, _ text: String, quiet: Bool = false) {
        Self.shown = Self.remember([id], in: Self.shown)
        post("approval-" + id, "Needs your OK", text, category: "approval", info: ["confirm": id], quiet: quiet)
    }
    @MainActor func finished(_ title: String, _ text: String) { post(UUID().uuidString, title, text) }
    /// You asked for an app or a page while you are in another one. The newest takes the place of the one before.
    @MainActor func opens(_ urls: [URL], name: String, title: String? = nil) {
        var info = ["open": urls.map(\.absoluteString).joined(separator: "\n")]
        info["name"] = name
        post("open", title ?? (name.isEmpty || name == "it" ? "Tap to open it" : "Tap to open \(name)"), "", category: "open", info: info)
    }
    /// You asked for something that needs your screen while you are in another app. One tap, and it goes on.
    @MainActor func wantsScreen(_ why: String) {
        post("runner-down", "Tap so I can do it", why.isEmpty ? "I need your screen for that." : why, category: "runner")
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

    @MainActor private func post(_ id: String, _ title: String, _ text: String, category: String = "", info: [String: String] = [:], quiet: Bool = false) {
        guard Self.shows(category: category, active: UIApplication.shared.applicationState == .active) else { return }
        let content = UNMutableNotificationContent()
        content.title = String(title.prefix(80))
        content.body = String(text.prefix(240))
        content.sound = quiet ? nil : .default
        content.categoryIdentifier = category
        content.userInfo = info
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    /// About the answer you gave in a notification, wherever you can see it now.
    @MainActor private func tell(_ title: String, _ text: String) {
        if UIApplication.shared.applicationState == .active { Brain.shared.notice = title + ". " + text } else { finished(title, text) }
    }

    @MainActor private func answered(_ id: Int, agent: String, group: String, notes: String, action: String, words: String) async {
        do {
            // A tap opens the page at once. That it was read is said beside it.
            if action == UNNotificationDefaultActionIdentifier { Task { _ = try? await SharedConfig.post("/v1/notices/\(id)/opened", timeout: 20) } }
            else if action != UNNotificationDismissActionIdentifier { _ = try? await SharedConfig.post("/v1/notices/\(id)/opened", timeout: 5) }
            switch action {
            case UNNotificationDismissActionIdentifier: _ = try? await SharedConfig.post("/v1/notices/\(id)/dismissed"); return
            case "do" where notes.hasPrefix("start:"): // this device is in the room, whichever one the server would pick
                Notes.shared.follow(notes)
                _ = try? await SharedConfig.post("/v1/notices/seen", ["ids": [id]])
            case "do":
                let r = try await SharedConfig.post("/v1/notices/\(id)/do")
                if r["ok"] as? Bool != true { tell("That didn’t start", "Ask Wingman for it instead.") }
            case "reply" where !(agent + group).isEmpty && !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty:
                _ = try await SharedConfig.post(group.isEmpty ? "/v1/agents/\(agent)/say" : "/v1/groups/\(group)/say", ["text": words])
                _ = try? await SharedConfig.post("/v1/notices/seen", ["ids": [id]])
            case "no": _ = try await SharedConfig.post("/v1/notices/\(id)/dismissed")
            case UNNotificationDefaultActionIdentifier:
                if !notes.isEmpty { Notes.shared.follow(notes); if notes.hasPrefix("start:") { _ = try? await SharedConfig.post("/v1/notices/seen", ["ids": [id]]) }; break }
                if !group.isEmpty { HomeFeed.shared.wantedGroup = group; break }
                // An offer, or several at once, are on Home. An agent opens only when you have it.
                if !agent.isEmpty, !HomeFeed.shared.has(agent) { await HomeFeed.shared.load() }
                HomeFeed.shared.wanted = HomeFeed.shared.has(agent) ? agent : ""
            default: break
            }
        } catch { tell("That didn’t reach Wingman", "Open the app and try again.") }
        HomeFeed.shared.soon()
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
        let info = response.notification.request.content.userInfo
        if let list = info["open"] as? String {
            Task { @MainActor in if action != UNNotificationDismissActionIdentifier { Opener.tapped(list.split(separator: "\n").map(String.init)) }; done() }
            return
        }
        if let id = (info["notice"] as? String).flatMap({ Int($0) }) {
            let agent = info["agent"] as? String ?? "", group = info["group"] as? String ?? "", notes = info["notes"] as? String ?? "", chosen = info[action] as? String
            let words = chosen ?? (response as? UNTextInputNotificationResponse)?.userText ?? "" // an answer you tapped is what you say
            Task { @MainActor in
                await self.answered(id, agent: agent, group: group, notes: notes, action: chosen == nil ? action : "reply", words: words)
                done()
            }
            return
        }
        guard let id = info["confirm"] as? String else { return done() }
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

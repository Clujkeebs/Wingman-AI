// Sample data for the pictures the build takes (Debug builds only, launched with -WingmanScreens <scene>).
// Add -WingmanWindow 560x700 to see it in a small Stage Manager window.
import SwiftUI

enum Fixture {
    static var scene: String? {
        #if DEBUG
        return UserDefaults.standard.string(forKey: "WingmanScreens")
        #else
        return nil
        #endif
    }
    static var on: Bool { scene != nil }
    static var now: Date? { on ? Calendar.current.date(bySettingHour: 9, minute: 41, second: 0, of: Date()) : nil }

    static var window: CGSize? {
        #if DEBUG
        let p = (UserDefaults.standard.string(forKey: "WingmanWindow") ?? "").split(separator: "x").compactMap { Double($0) }
        return p.count == 2 ? CGSize(width: p[0], height: p[1]) : nil
        #else
        return nil
        #endif
    }
    static var review: [ReviewGroup] {
        guard on else { return [] }
        func item(_ k: String, _ n: Int, _ t: String, _ d: String, _ s: Bool) -> ReviewItem { ReviewItem(kind: k, key: String(n), title: t, detail: d, suggested: s) }
        return [
            ReviewGroup(kind: "needs", title: "Reminders", note: "Clearing a reminder never approves anything.", items: [item("needs", 1, "Pick a photo for the shop page.", "From your shop project", false)]
                + (2...6).map { item("needs", $0, "Autopilot couldn't finish \"Seller growth\": no result recorded.", "From background work", true) }),
            ReviewGroup(kind: "project", title: "Projects", note: "Clearing one also ends its daily run.", items: [item("project", 1, "Seller growth", "Wingman set this up (daily 07:30). No command from you started it.", true)]),
            ReviewGroup(kind: "request", title: "Past requests", note: "", items: [
                item("request", 1, "What’s the weather in Lisbon right now?", "Sent by our test run, not by you", true),
                item("request", 2, "Make a one-page site for a dog walking service called Good Boy Walks and put it online", "Sent by our test run, not by you", true),
                item("request", 3, "What’s on my calendar?", "Not sent from this app. It may be from the web page or a test.", false)]),
            ReviewGroup(kind: "site", title: "Web pages", note: "Clearing a page takes it offline.", items: [item("site", 1, "good-boy-walks", "Published by a test run. It is public.", true)]),
        ]
    }

    private static let longAnswer = """
        ## Buy the 18-inch model from the second row
        It is the quietest one that fits a small kitchen, and it dries plastic better than the other two. It costs **$749** this week, down from $829.

        ### How they compare
        1. **Slim 45**: 44 dB, 9 place settings, $689. The cheapest, but reviewers mention wet plastic after every cycle.
        2. **Quiet 45 Plus**: 42 dB, 10 place settings, $749. A third rack for cutlery, and the door opens by itself to dry.
        3. **Compact Pro**: 46 dB, 8 place settings, $879. The best build, but the loudest and the smallest.

        ### Before you order
        - Measure the opening. All three need 17.7 inches of width and 32 inches of height.
        - Ask for removal of the old machine. Two of the three stores do it for free.
        - Check the plug: the Compact Pro is hard-wired and needs an electrician.

        > Prices were checked this morning and can change.

        The full measurements and the installation guide are at [example.com/dishwashers](https://example.com/dishwashers).
        """

    /// Tells the screenshot job that this scene is in front and drawn.
    @MainActor static func ready() async {
        #if DEBUG
        while UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(200)) }
        try? await Task.sleep(for: .seconds(3))
        try? (scene ?? "").write(to: URL.documentsDirectory.appending(path: "scene-ready"), atomically: true, encoding: .utf8)
        #endif
    }

    /// The outline of a conversation in Messages, as the server sends it.
    private static var messages: [Aim.Box] {
        func box(_ x: Double, _ y: Double, _ w: Double, _ h: Double, _ kind: Int) -> Aim.Box { Aim.Box(frame: CGRect(x: x, y: y, width: w, height: h), kind: kind) }
        var all = [box(0.03, 0.09, 0.2, 0.05, 0), box(0.02, 0.16, 0.29, 0.05, 1), box(0.61, 0.03, 0.05, 0.07, 2), box(0.59, 0.11, 0.09, 0.03, 0), box(0.4, 0.89, 0.5, 0.06, 1), box(0.35, 0.895, 0.035, 0.05, 1), box(0.91, 0.895, 0.035, 0.05, 1)]
        for i in 0..<7 {
            let y = 0.24 + Double(i) * 0.105
            all += [box(0.015, y, 0.3, 0.095, 1), box(0.025, y + 0.02, 0.035, 0.055, 2), box(0.07, y + 0.015, 0.1, 0.03, 0), box(0.07, y + 0.05, 0.22 - Double(i % 3) * 0.04, 0.025, 0)]
        }
        for (y, w, mine) in [(0.2, 0.26, false), (0.3, 0.2, true), (0.39, 0.33, false), (0.52, 0.17, true), (0.62, 0.28, true), (0.74, 0.22, false)] {
            all.append(box(mine ? 0.97 - w : 0.35, y, w, 0.07, 1)); all.append(box((mine ? 0.97 - w : 0.35) + 0.015, y + 0.02, w - 0.03, 0.03, 0))
        }
        return all
    }

    /// Where the app opens for this picture.
    @MainActor static func place() {
        let stage = Stage.shared
        switch scene {
        case "agent": stage.at = .agent("scout")
        case "inbox": stage.at = .agent("inbox")
        case "code": stage.at = .agent("shop-page")
        case "new": stage.at = .new
        case "lock", "locked": stage.at = .lock
        case "settings", "ais", "connections", "voice", "alone", "more": stage.page = scene == "settings" ? nil : scene == "more" ? "advanced" : scene; stage.at = .settings
        case "device", "pair", "screen": stage.page = "screen"; stage.at = .settings
        case "review": stage.page = "review"; stage.at = .settings
        default: break
        }
    }

    @MainActor static func seed() {
        #if DEBUG
        place()
        let feed = HomeFeed.shared, brain = Brain.shared
        feed.frozen = true
        brain.connected = true
        if scene != "device" { Relay.shared.connected = true; Relay.shared.runnerUp = true; Pairing.shared.paired = true }
        // The sign-in belongs to the first picture; the other scenes show a set-up Wingman.
        let linked = scene == "signin" || scene == "connections" ? "available" : "connected"
        Services.shared.list = [
            Service(id: "tact", name: "Tact", what: "Your memory: who you are, your goals and projects", state: linked),
            Service(id: "railway", name: "Railway", what: "", state: "broken", detail: "Not answering. Sign in again."),
            Service(id: "calendar", name: "Google Calendar", what: "Events and reminders", state: "connected"),
            Service(id: "composio", name: "Gmail, Slack and more", what: "Through Composio. Sign in once, then say which app to add", state: linked),
            Service(id: "github", name: "GitHub", what: "Building things, and Wingman improving itself", state: linked, how: "code"),
            Service(id: "notion", name: "Notion", what: "Docs and notes", state: "available"),
            Service(id: "vercel", name: "Vercel", what: "", state: "blocked", how: "none", detail: "Vercel only lets apps it has approved sign in, and Wingman isn’t one."),
        ]
        if scene == "pair" { Pairing.shared.paired = false; Pairing.shared.until = Date().addingTimeInterval(47) }
        if scene == "device" {
            DeviceControl.shared.paired = true
            DeviceControl.shared.busy = "Downloading Apple’s files"
            DeviceControl.shared.progress = 0.42
        }
        seedAis()
        if ["empty", "signin"].contains(scene) { return }
        seedTeam(feed)
        let t = Fixture.now ?? Date(), ms = t.timeIntervalSince1970 * 1000, minute = 60_000.0
        if scene == "locked" {
            feed.lock = LockState(["on": true, "goal": "Finish my essay", "started": ms - 18 * minute, "until": ms + 32 * minute, "rest": 0, "slips": 1, "today": 75 * minute, "streak": 4, "watching": true]) ?? LockState()
            return
        }
        func at(_ s: Double, _ text: String) -> StepLine { StepLine(text: text, at: t.addingTimeInterval(s)) }
        func done(_ id: String, _ text: String, _ reply: String, _ ago: Double, steps: [StepLine] = [], failed: Bool = false) -> Brain.Request {
            Brain.Request(id: id, text: text, codex: false, progress: "Done", reply: reply, finished: true, failed: failed, started: t.addingTimeInterval(-ago), ended: t.addingTimeInterval(8 - ago), steps: steps)
        }
        let dentist = done("c", "Move my dentist appointment to Thursday at 3", "Done. It’s on Thursday at 3 PM, and the clinic confirmed.", 420, steps: [at(-420, "Opened the clinic’s page"), at(-415, "Picked Thursday, 3 PM"), at(-412, "Confirmed")])
        let paper = done("d", "Order more printer paper", "The store asked for a password, so I stopped. Nothing was ordered.", 9000, failed: true)
        let late = Brain.Request(id: "a", text: "Go to my texts with Matt and tell him I’m running ten minutes late", codex: false, spoken: true, task: 1, progress: "Tapping Send",
                                 heard: "Go to my texts with math and tell him I’m running ten minutes late", started: t.addingTimeInterval(-9), steps: [at(-7, "Opened Messages"), at(-5, "Opened Matt’s texts"), at(-2, "Typed it in")])
        let ready = PendingConfirm(["id": "a5", "text": "Shop page: Put the new product page live", "agent": "shop-page", "from": "Shop page"])
        let buy = PendingConfirm(["id": "a6", "text": "Scout: Buy the iPad Air for $479 at Northgate", "agent": "scout", "from": "Scout"])
        switch scene {
        case "home", "code", "hud": brain.requests = [dentist]; brain.confirms = [ready].compactMap { $0 }
        case "asks": brain.requests = [dentist]; brain.confirms = [ready, buy].compactMap { $0 }; feed.notices += [NoticeItem(["id": 9, "kind": "idea", "title": "Take the earlier train on Friday?", "body": "Yours is 40 minutes late. There is one at 14:05 with seats.", "ts": ms - 12 * minute])].compactMap { $0 }
        case "agent": brain.confirms = [buy].compactMap { $0 }
        case "acting", "full":
            brain.requests = [late, dentist]
            brain.aim = Aim(x: 0.93, y: 0.92, aspect: 1180.0 / 820, pressed: true, boxes: messages)
            if scene == "full" { brain.confirms = [PendingConfirm(id: "c1", text: "Send “Running ten minutes late, sorry” to Matt", because: ["You haven’t texted Matt before."])] }
        case "answer": brain.requests = [done("z", "Which plan should I ship first, and why?", "Ship the label preview first. It takes one day and fixes the step where most people stop. Bulk import can follow next week.", 90, steps: [at(-90, "Read your project notes"), at(-85, "Compared the three plans")]), dentist, paper]
        case "long": brain.requests = [done("z", "Compare the three quietest dishwashers under $900 for a small kitchen and tell me which one to buy", longAnswer, 300, steps: [at(-300, "Searched the web"), at(-290, "Read 6 reviews"), at(-270, "Checked prices in 3 stores")]), dentist]
        case "listen": brain.requests = [dentist]; Voice.shared.mode = .command; Voice.shared.transcript = "Open my texts with Matt and say I’m ten minutes late"; Voice.shared.level = 0.7
        default: brain.requests = [dentist]
        }
        #endif
    }

    /// Three helpers, something being built, news, and a day.
    @MainActor private static func seedTeam(_ feed: HomeFeed) {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, minute = 60_000.0
        func last(_ text: String, _ ago: Double) -> [String: Any] { ["who": "agent", "text": text, "ts": now - ago * minute] }
        let asks = ["asks", "agent"].contains(scene)
        let rows: [[String: Any]] = [
            ["slug": "scout", "name": "Scout", "status": asks ? "waiting" : "working", "kind": "agent", "run": 41, "step": "Comparing three stores", "unseen": 0, "at": now - 2 * minute, "next": now + 1340 * minute,
             "browser": ["url": "https://northgate.example/ipad-air", "title": "iPad Air 11-inch, 128 GB"],
             "role": "Watch the price of the 11-inch iPad Air at the big stores every morning and tell me when it drops below $500.", "last": last("On it.", 2)],
            ["slug": "inbox", "name": "Inbox", "status": "idle", "kind": "agent", "unseen": 1, "at": now - 34 * minute, "next": now + 60 * minute,
             "role": "Sort new mail every hour and draft answers.", "last": last("Two answers are drafted: the invoice question from Lena and the pickup time for Saturday.", 34)],
            ["slug": "trips", "name": "Trips", "status": "paused", "kind": "agent", "unseen": 0, "at": now - 4000 * minute, "role": "Plan my travel.", "last": last("Asleep until you need it.", 4000)],
            ["slug": "shop-page", "name": "Shop page", "status": "waiting", "kind": "code", "unseen": 0, "at": now - 6 * minute, "repo": "example/shop", "branch": "wingman/shop-page",
             "browser": ["url": "https://preview.example/shop", "title": "A preview only you can see"],
             "role": "Make the product page load faster and add a size guide.", "last": last("The page now loads in 0.9 seconds instead of 3.4. The size guide is in, and all 48 tests pass.", 6)],
        ]
        feed.agents = rows.compactMap(AgentItem.init)
        let news: [[String: Any]] = [
            ["id": 8, "kind": "done", "title": "The iPad Air is down to $479", "body": "It was $549 for weeks. The other stores are still at $529 or more.", "agent": "scout", "ts": now - 90 * minute, "seen": 1],
        ]
        feed.notices = news.compactMap(NoticeItem.init)
        let t = Fixture.now ?? Date()
        TodayFeed.shared.items = [TodayItem(id: "e", title: "Dentist", at: t.addingTimeInterval(95 * 60), event: true), TodayItem(id: "r", title: "Send the invoice to Lena", at: t.addingTimeInterval(4 * 3600), event: false),
                                  TodayItem(id: "s", title: "Pick up the parcel", at: t.addingTimeInterval(8 * 3600), event: false)]
        Brain.shared.jobSteps[41] = ["Read the last prices", "Opened the first store", "Comparing three stores"].compactMap { Brain.JobStep(["qid": 41, "text": $0]) }
        if scene == "home" { feed.work = [WorkItem(id: 7, title: "Research the best-selling card sets of 2026", status: "running", step: "Reading sales rankings from 4 sources")] }
    }

    /// An ordinary web page, as a helper's browser would show it.
    @MainActor static func page(_ slug: String) -> UIImage? {
        #if DEBUG
        let shop = slug == "shop-page"
        let view = shop ? SamplePage(site: "Harbour Studio", one: "Shop", two: "About", icon: "mug.fill", name: "Morning cup", price: "$34", was: "", note: "Small 200 ml, medium 300 ml, large 420 ml", first: "Add to bag", second: "Size guide")
            : SamplePage(site: "Northgate", one: "Tablets", two: "Phones", icon: "ipad.landscape", name: "iPad Air 11-inch, 128 GB, blue", price: "$479", was: "$549", note: "In stock. Pick up tomorrow after 10.", first: "Buy now", second: "Add to list")
        return ImageRenderer(content: view).uiImage
        #else
        return nil
        #endif
    }

    /// Two services of your own.
    @MainActor private static func seedAis() {
        let names = [["id": "openrouter", "name": "OpenRouter", "agents": true], ["id": "groq", "name": "Groq", "agents": false]]
        let list: [[String: Any]] = [
            ["id": 1, "preset": "openrouter", "name": "OpenRouter", "model": "a-large-model", "key": "…4f2c", "ok": true, "agents": true],
            ["id": 2, "preset": "groq", "name": "Groq", "model": "a-quick-model", "key": "…91aa", "ok": true, "agents": false],
        ]
        OwnAis.shared.take(["presets": names, "list": list, "roles": ["answers": 1, "screen": 2]])
    }

    /// The conversation of a sample agent.
    static func talk(_ slug: String) -> [AgentMessage] {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, minute = 60_000.0
        func m(_ id: Int, _ who: String, _ ago: Double, _ text: String) -> [String: Any] { ["id": id, "who": who, "ts": now - ago * minute, "text": text] }
        let rows: [[String: Any]] = slug == "shop-page" ? [
            m(1, "owner", 95, "Make the product page load faster and add a size guide."),
            m(2, "agent", 94, "I’m on it. I start with what makes it slow."),
            m(3, "agent", 6, "The page now loads in **0.9 seconds** instead of 3.4.\n\n- The pictures are sent in the right size.\n- The size guide opens next to the price.\n- All 48 tests pass."),
        ] : [
            m(1, "owner", 1500, "Watch the price of the 11-inch iPad Air every morning and tell me when it drops below $500."),
            m(2, "agent", 1499, "Will do. I check five stores every day at 8:00."),
            m(3, "agent", 90, "It dropped to **$479** at one store this morning, down from $549. The others are still at $529 or more."),
            m(4, "owner", 3, "Is that the 128 GB one? Check two more stores."),
        ]
        return rows.compactMap(AgentMessage.init)
    }
}

#if DEBUG
/// A plain shop page, 1024 by 700.
private struct SamplePage: View {
    let site: String, one: String, two: String, icon: String, name: String, price: String, was: String, note: String, first: String, second: String
    private let ink = Color(hex: 0x1D2433)
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            top
            Rectangle().fill(Color(hex: 0xE3E6EC)).frame(height: 1)
            HStack(alignment: .top, spacing: 40) { photo; words }.padding(36)
            Spacer(minLength: 0)
        }
        .foregroundStyle(ink).frame(width: 1024, height: 700).background(Color.white)
    }
    private var top: some View {
        HStack(spacing: 28) { Text(site).font(.system(size: 26, weight: .bold)); Spacer(); Text(one); Text(two); Text("Cart (1)") }
            .font(.system(size: 17)).padding(.horizontal, 36).frame(height: 72)
    }
    private var photo: some View {
        RoundedRectangle(cornerRadius: 12).fill(Color(hex: 0xF1F3F6)).frame(width: 470, height: 420)
            .overlay { Image(systemName: icon).font(.system(size: 170)).foregroundStyle(Color(hex: 0x3A4252)) }
    }
    private var words: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(name).font(.system(size: 34, weight: .bold))
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(price).font(.system(size: 40, weight: .bold))
                Text(was).strikethrough().font(.system(size: 24)).foregroundStyle(Color(hex: 0x7A8294))
            }
            Text(note).font(.system(size: 19)).foregroundStyle(Color(hex: 0x4B5465))
            Text(first).font(.system(size: 22, weight: .semibold)).foregroundStyle(.white).frame(width: 330, height: 60).background(ink, in: RoundedRectangle(cornerRadius: 10))
            Text(second).font(.system(size: 20, weight: .medium)).frame(width: 330, height: 56).overlay(RoundedRectangle(cornerRadius: 10).stroke(Color(hex: 0xB9C0CD)))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
#endif

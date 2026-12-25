// Sample data for the pictures the build takes (Debug builds only, launched with -WingmanScreens <scene>).
// Add -WingmanWindow 560x700 to see it in a small Stage Manager window.
import Photos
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
    /// The picture of Wingman without a server.
    static var alone: Bool { scene == "alonehome" }
    static var now: Date? { on ? Calendar.current.date(bySettingHour: 9, minute: 41, second: 0, of: Date()) : nil }

    static var window: CGSize? {
        #if DEBUG
        let p = (UserDefaults.standard.string(forKey: "WingmanWindow") ?? "").split(separator: "x").compactMap { Double($0) }
        return p.count == 2 ? CGSize(width: p[0], height: p[1]) : nil
        #else
        return nil
        #endif
    }
    static var computers: [[String: Any]] {
        [["id": 1, "name": "MacBook", "helper": true, "on": true], ["id": 2, "name": "Chrome on a Mac", "last": Date().timeIntervalSince1970 * 1000], ["id": 3, "name": "Edge on a PC", "last": Date().timeIntervalSince1970 * 1000 - 3 * 86_400_000]]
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

    private static let pageLook = "<meta name=viewport content='width=device-width'><style>body{font:18px -apple-system;margin:0;color:#111}main{max-width:420px;margin:48px auto;padding:0 24px}h1{font-size:30px}input,button{display:block;width:100%;box-sizing:border-box;font:inherit;padding:14px;margin:12px 0;border-radius:12px;border:1px solid #bbb}button{background:#1553d6;color:#fff;border:0;font-weight:600}td{padding:12px 0;border-bottom:1px solid #ddd}td+td{text-align:right}table{width:100%}</style>"
    static let shopLogin = "<title>Sign in</title>" + pageLook + "<main><h1>Hello</h1><p>Sign in to go on.</p><input placeholder='Email or username'><input type=password placeholder='Password'><button>Sign in</button></main>"
    static let shopSales = "<title>Your sales</title>" + pageLook + "<main><h1>Sales this week</h1><table><tr><td>Luka Doncic Prizm PSA 9<td>$212<tr><td>Charizard Base Set<td>$180<tr><td>Wembanyama Silver<td>$96</table><button>See all orders</button></main>"

    /// Tells the screenshot job that this scene is in front and drawn.
    @MainActor static func ready() async {
        #if DEBUG
        while UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(200)) }
        if scene == "pay" { Wallet.shared.pretend(paying: Payment(shop: "Northgate", host: "northgate.example", amount: "479.00 USD", what: "iPad Air 11-inch, 128 GB, blue. Pick up tomorrow.", card: "1", until: Date().addingTimeInterval(300))) }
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
    static let tries: [[String: Any]] = [
        ["group": "Right now", "say": "How much did I sell on eBay this week?", "what": "You sign in once, then it looks things up as you", "short": true],
        ["group": "Right now", "say": "Lock in for 25 minutes on my homework", "what": "Small news waits, and it notices apps that eat your time"],
        ["group": "Your day", "say": "Remind me to buy milk when I get to the supermarket", "what": "It rings when you arrive there", "short": true],
        ["group": "Mail", "say": "What should I answer Maria?", "what": "The reply is written the way you write", "short": true],
        ["group": "Agents", "say": "Make an agent that tells me what's new in trading cards every morning", "what": "It works on its own computer, also while your iPad is off", "short": true],
        ["group": "Your AIs", "say": "Ask all my AIs which laptop I should get", "what": "Every AI you connected answers, side by side", "short": true],
    ]
    /// The window of this picture has a place beside the talk.
    @MainActor private static var beside: Bool { let s = window ?? UIScreen.main.bounds.size; return Page(width: s.width, height: s.height).three }
    @MainActor static func place() {
        let stage = Stage.shared
        switch scene {
        case "agent": stage.at = .agent("scout")
        case "inbox": stage.at = .agent("inbox")
        case "code": stage.at = .agent("shop-page")
        case "agentdetails", "agentmore", "birds", "goal", "table":
            stage.at = .agent("scout")
            AgentChat.open("scout").part = scene == "agentmore" ? .more : .details
            AgentChat.open("scout").details = true
        case "board": stage.who = !beside
        case "group", "groupsheet": stage.at = .group("mugs")
        case "newgroup": stage.at = .newGroup
        case "new": stage.at = .new
        case "making": stage.at = .new; NewAgent.shared.making = "Find apartments in Boston under $2,000 and tell me when a new one shows up"
        case "quiet": stage.at = .agent("inbox")
        case "things": stage.corner = .things
        case "today":
            stage.corner = .today; HomeFeed.shared.sky = "41°, cloudy. Up to 45 today, with rain from about 3 PM"
            HomeFeed.shared.reminders = [ReminderItem(["id": 5, "at": (Fixture.now ?? Date()).timeIntervalSince1970 * 1000 + 26 * 3_600_000, "kind": "reminder", "text": "Ship the Charizard"])].compactMap { $0 }
        case "lock", "locked": stage.at = .lock
        case "settings", "ais", "connections", "vault", "voice", "alone", "whens", "tries", "computers", "use", "more": stage.page = scene == "settings" ? nil : scene == "more" ? "advanced" : scene; stage.at = .settings
        case "small": stage.page = "ais"; stage.at = .settings
        case "findapp": stage.page = "connections"; stage.at = .settings
        case "device", "pair", "screen": stage.page = "screen"; stage.at = .settings
        case "mail": stage.corner = .mail
        case "signpage":
            Task { _ = await Pages.shared.put("me", shopLogin, at: "https://www.ebay.com/signin"); Pages.shared.showing = Pages.Want(page: "me", agent: "", host: "ebay.com", why: "to see what you sold this week") }
        case "agentpage":
            stage.at = .agent("scout")
            Task { _ = await Pages.shared.put("agent-scout", shopSales, at: "https://www.ebay.com/sh/ovw") }
        case "mailform": Services.shared.mailForm = true
        case "mini": stage.corner = .mini("cards")
        case "files": stage.corner = .files
        case "tact": stage.corner = .tact
        case "noting": seedLive(); stage.corner = .note("live")
        case "notes": stage.corner = .note("n1")
        case "notelist": stage.corner = .notes
        case "looksroom": stage.corner = .looks("x")
        case "eyes": Eyes.shared.seed(nil); stage.corner = .eyes
        case "eyeslist": Eyes.shared.seed(Eyes.Listing(id: "l", slug: "table", title: "Cards for the show"), hint: "Charizard 1st Edition", times: 4); stage.corner = .eyes
        case "eyeswatch": Eyes.shared.seed(watching: "the water boils", see: "a pot on the stove, small bubbles"); stage.corner = .eyes
        case "minipics": stage.corner = .mini("table")
        case "review": stage.page = "review"; stage.at = .settings
        default: break
        }
    }

    @MainActor static func seed() {
        #if DEBUG
        place()
        let feed = HomeFeed.shared, brain = Brain.shared
        feed.frozen = true
        if scene == "small" || alone { LocalModels.shared.pretend([MiniRules.model: .loading(0.42)]) }
        if alone { brain.requests = seedAlone(); return }
        brain.connected = true
        if scene == "door" { TactDesk.shared.needed = true }
        if scene != "device" { Relay.shared.connected = true; Relay.shared.runnerUp = true; Pairing.shared.paired = true }
        // The sign-in belongs to the first picture; the other scenes show a set-up Wingman.
        let linked = scene == "signin" || scene == "connections" ? "available" : "connected"
        Services.shared.list = [
            Service(id: "tact", name: "Tact", what: "What every AI you use knows about you. Wingman runs on it", state: "connected", group: "core"),
            Service(id: "railway", name: "Railway", what: "Deployments and logs", state: "broken", detail: "Not answering. Sign in again.", group: "build"),
            Service(id: "calendar", name: "Google Calendar", what: "See and plan your days", state: "connected", group: "everyday", who: "sam@example.com"),
            Service(id: "gmail", name: "Gmail", what: "Read, sort, draft and send mail", state: linked, group: "everyday", who: "sam@example.com"),
            Service(id: "github", name: "GitHub", what: "Code, coding sessions, and Wingman improving itself", state: linked, how: "code", group: "build"),
        ] + [("outlook", "Outlook", "Microsoft mail and calendar", "everyday"), ("drive", "Google Drive", "Find and read your files", "everyday"), ("notion", "Notion", "Notes, docs and databases", "everyday"), ("todoist", "Todoist", "Your to-dos", "everyday"),
             ("dropbox", "Dropbox", "Your files", "everyday"), ("evernote", "Evernote", "Your notes", "everyday"), ("calendly", "Calendly", "Bookings", "everyday"), ("slack", "Slack", "Read and write in your workspaces", "people"), ("discord", "Discord", "Your account and servers", "people"),
             ("youtube", "YouTube", "Your channel and comments", "people"), ("stripe", "Stripe", "Payments and customers", "money"), ("vercel", "Vercel", "Sites and deployments", "build")].map { Service(id: $0.0, name: $0.1, what: $0.2, state: "available", group: $0.3) }
        let maxfusion: [String: Any] = ["id": "maxfusion", "name": "Maxfusion", "what": "Makes pictures and videos", "group": "make", "how": "page", "state": "available", "join": ["url": "https://example.com/join", "note": "Wingman earns a share if you sign up through this link. It costs you nothing extra."]]
        let maxmind: [String: Any] = ["id": "maxmind", "name": "MaxMind", "what": "Asks for a key from your account there", "group": "more", "how": "page", "state": "available", "key": true]
        Services.shared.take(["all": 2280, "found": scene == "findapp" ? [maxfusion, maxmind] : []], scene == "findapp" ? "max" : "")
        if scene == "pair" { Pairing.shared.paired = false; Pairing.shared.until = Date().addingTimeInterval(47) }
        if scene == "device" {
            DeviceControl.shared.paired = true
            DeviceControl.shared.busy = "Downloading Apple’s files"
            DeviceControl.shared.progress = 0.42
        }
        seedAis()
        if ["vault", "pay"].contains(scene) { seedVault() }
        if ["empty", "signin"].contains(scene) { return }
        seedTeam(feed)
        let t = Fixture.now ?? Date(), ms = t.timeIntervalSince1970 * 1000, minute = 60_000.0
        if scene == "locked" {
            feed.lock = LockState(["on": true, "goal": "Finish my essay", "started": ms - 18 * minute, "until": ms + 32 * minute, "rest": 0, "slips": 1, "today": 75 * minute, "streak": 4, "watching": true]) ?? LockState()
            return
        }
        func at(_ s: Double, _ text: String) -> StepLine { StepLine(text: text, at: t.addingTimeInterval(s)) }
        func cards(_ id: Int, _ card: [String: Any], _ state: [String: Any] = [:]) -> [String: Any] { ["id": id, "task": 90, "card": card, "state": state] }
        func done(_ id: String, _ text: String, _ reply: String, _ ago: Double, steps: [StepLine] = [], failed: Bool = false, task: Int? = nil) -> Brain.Request {
            Brain.Request(id: id, text: text, codex: false, task: task, progress: "Done", reply: reply, finished: true, failed: failed, started: t.addingTimeInterval(-ago), ended: t.addingTimeInterval(8 - ago), steps: steps)
        }
        let dentist = done("c", "Move my dentist appointment to Thursday at 3", "Done. It’s on Thursday at 3 PM, and the clinic confirmed.", 420, steps: [at(-420, "Opened the clinic’s page"), at(-415, "Picked Thursday, 3 PM"), at(-412, "Confirmed")])
        let paper = done("d", "Order more printer paper", "The store asked for a password, so I stopped. Nothing was ordered.", 9000, failed: true)
        let late = Brain.Request(id: "a", text: "Go to my texts with Matt and tell him I’m running ten minutes late", codex: false, spoken: true, task: 1, progress: "Tapping Send",
                                 heard: "Go to my texts with math and tell him I’m running ten minutes late", started: t.addingTimeInterval(-9), steps: [at(-7, "Opened Messages"), at(-5, "Opened Matt’s texts"), at(-2, "Typed it in")])
        let ready = PendingConfirm(["id": "a5", "text": "Shop page: Put the new product page live", "agent": "shop-page", "from": "Shop page"])
        let buy = PendingConfirm(["id": "a6", "text": "Scout: Buy the iPad Air for $479 at Northgate", "agent": "scout", "from": "Scout"])
        switch scene {
        case "home", "hud":
            brain.requests = [done("w", "Make an agent that watches the price of the iPad Air", "Scout is on it now, and then every day at 8 AM.", 240, task: 93), dentist]
            Cards.shared.take(["id": 11, "task": 93, "card": ["kind": "agent", "slug": "scout"], "state": [:]])
        case "code": brain.requests = [dentist]; brain.confirms = [ready].compactMap { $0 }
        case "asks": brain.requests = [dentist]; brain.confirms = [ready, buy].compactMap { $0 }; feed.notices += [NoticeItem(["id": 9, "kind": "idea", "title": "Take the earlier train on Friday?", "body": "Yours is 40 minutes late. There is one at 14:05 with seats.", "ts": ms - 12 * minute])].compactMap { $0 }
        case "agent": brain.confirms = [buy].compactMap { $0 }
        case "board": brain.requests = [dentist]; brain.confirms = [ready].compactMap { $0 }
        case "group", "groupsheet": brain.confirms = [PendingConfirm(["id": "a21", "text": "Inbox: Send the mail about the new mugs to 14 people", "agent": "inbox", "from": "Inbox"])].compactMap { $0 }
        case "crew": brain.requests = [done("k", "What did everybody get done?", "Three of them were busy. Two things need you.", 60, task: 90)]
            Cards.shared.take(cards(1, ["kind": "crew", "title": "Since yesterday", "rows": [["slug": "inbox", "did": "Sorted 41 mails and drafted 3 answers", "needs": "Read 2 drafts"], ["slug": "scout", "did": "Compared five stores. The iPad Air is down to $479", "needs": NSNull()], ["slug": "shop-page", "did": "Made the product page load in 0.9 seconds and added a size guide", "needs": "A yes to put it live"], ["slug": "trips", "did": "Nothing. It is paused", "needs": NSNull()]]]))
        case "agentpage": brain.confirms = [PendingConfirm(["id": "a8", "text": "Scout: Send to cardfan22: “I can do 200 for the Luka.”", "agent": "scout", "from": "Scout", "always": "on ebay.com"])].compactMap { $0 }
        case "acting", "full":
            brain.requests = [late, dentist]
            brain.aim = Aim(x: 0.93, y: 0.92, aspect: 1180.0 / 820, pressed: true, boxes: messages)
            if scene == "full" { brain.confirms = [PendingConfirm(id: "c1", text: "Send “Running ten minutes late, sorry” to Matt", because: ["You haven’t texted Matt before."])] }
        case "cards": brain.requests = [done("z", "Find me three quiet dishwashers under $900 and show me what the best one cost this year", "The Quiet 45 Plus fits best. It’s down to $749 this week.", 60, task: 90)]
            [cards(1, ["kind": "choices", "title": "Three that fit", "button": "Order it", "items": [["title": "Quiet 45 Plus", "note": "42 dB, dries well, third rack", "value": "$749"], ["title": "Slim 45", "note": "44 dB, the cheapest, dries badly", "value": "$689"], ["title": "Compact Pro", "note": "46 dB, best build, 8 settings", "value": "$879"]]]),
             cards(2, ["kind": "chart", "title": "Quiet 45 Plus this year", "type": "line", "unit": "$", "series": [["points": [["Jan", 899.0], ["Feb", 899.0], ["Mar", 879.0], ["Apr", 849.0], ["May", 829.0], ["Jun", 829.0], ["Jul", 799.0], ["Aug", 829.0], ["Sep", 829.0], ["Oct", 849.0], ["Nov", 779.0], ["Dec", 749.0]]]]])].forEach { Cards.shared.take($0) }
        case "lists": brain.requests = [done("z", "What should I pack for three days in Boston, and how did my sales go?", "Boston is cold and windy, so boots and a warm hat matter most. Sales are up on last month.", 60, task: 90)]
            [cards(1, ["kind": "facts", "items": [["label": "Sold in December", "value": "$1,284", "trend": "up", "note": "$310 more than November"], ["label": "Still to ship", "value": "3"]]]),
             cards(2, ["kind": "table", "title": "Best sellers", "columns": ["Card", "Sold", "Profit"], "rows": [["Charizard", "4", "$212"], ["Blastoise", "6", "$148"], ["Mew", "3", "$96"]]]),
             cards(3, ["kind": "checklist", "title": "Boston, 3 days", "items": ["Waterproof boots", "Hat, gloves, scarf", "2 sweaters", "Phone charger", "ID and tickets"]], ["ticked": [0, 3]])].forEach { Cards.shared.take($0) }
        case "written": brain.requests = [done("e", "Write an eBay listing for my Charizard", "It’s below. The condition and the price are blank, because I don’t know them yet.", 40, task: 91)]
            Cards.shared.take(["id": 77, "task": 91, "card": ["kind": "text", "title": "Your listing", "text": "Charizard 4/102, Base Set, Holo\n\nCondition: [condition]\nPrice: [price]\n\nFrom my own collection, kept in a sleeve and a top loader since the day it was pulled. The pictures show the exact card you get.\n\nShips in a sleeve, a top loader and a bubble mailer, with tracking."]])
        case "photos": brain.requests = [done("e", "Show me my photos from last weekend", "26 photos from last weekend.", 40, task: 90)]
            Cards.shared.take(cards(1, ["kind": "photos", "ids": (0..<26).map { "p\($0)" }, "count": 26]))
        case "eyes": brain.requests = [done("e", "What is this and what is it worth?", "That’s a first edition Charizard from the 1999 Base Set. In this shape they sell for around 900 dollars; have it graded before you sell.", 40)]
        case "looks", "looksroom": brain.requests = [done("l", "Make me three versions of a page for our table at the card show", "Here are three. Tap one to open it, or tell me what to change.", 60, task: 90)]
            let three: [[String: Any]] = [["name": "Wax Pack", "note": "Loud like a wrapper you tear open", "state": "ready", "v": 2, "page": "https://example.com/l/x/0"], ["name": "Graded", "note": "The whole show in a sealed slab", "state": "ready", "v": 2, "page": "https://example.com/l/x/1"], ["name": "Corner Booth", "note": "A floor map leads people to you", "state": "making", "v": 1]]
            LooksDesk.shared.take(["id": "x", "title": "Card show table", "shape": "page", "items": three, "picked": 0])
            Cards.shared.take(cards(1, ["kind": "looks", "id": "x"]))
        case "tips": brain.requests = [done("p", "Learn from this post for Scout", "Kim’s post has three things in it that fit Scout. Keep what you like.", 30, task: 90)]
            Cards.shared.take(cards(1, ["kind": "tips", "id": 4, "from": "Kim on X", "to": "scout", "tips": [["n": 1, "rule": "Begin with the number, then say where it is from.", "why": "You see the answer at once."],
                ["n": 2, "rule": "Say what you left out, and why.", "why": "No surprises later."], ["n": 3, "rule": "Read the page again before you call a price final.", "why": "Prices change while you compare."]]]))
        case "round": brain.requests = [done("r", "Ask all my AIs if I should learn Swift or Python first", "Start with Python. Grok would go straight to Swift, because you already know you want to make iPad apps.", 60, task: 90)]
            let claude = "Python first. You get something working on the first evening, and what you learn carries over to Swift. If all you want is one iPad app, go straight to Swift."
            let gemini = "I would start with Python. It asks less of you in the first weeks, and there is more help for beginners. I am not sure how much time you have."
            let grok = "Swift, if you want to make iPad apps. You learn faster on the thing you care about. Python is easier, but you would learn two things instead of one."
            Cards.shared.take(cards(1, ["kind": "voices", "title": "", "items": [["name": "Claude", "model": "", "text": claude], ["name": "Gemini", "model": "gemini-flash", "text": gemini], ["name": "Grok", "model": "grok", "text": grok], ["name": "OpenRouter", "model": "", "text": "", "why": "It took too long."]]]))
        case "try": brain.requests = [done("t", "What can you do?", "Just say what you want. What is quick I do right away, and for anything longer I make you an agent. Tap one to try it.", 20, task: 92)]
            Cards.shared.take(["id": 9, "task": 92, "card": ["kind": "try", "title": "", "items": tries.filter { $0["short"] != nil }], "state": [:]])
        case "undo": brain.requests = [done("u", "Put lunch with Sam on Saturday at noon and remind me to book a table", "Lunch with Sam is in for Saturday at noon, and I’ll remind you tomorrow at 10 to book a table.", 20, task: 91)]
            Cards.shared.undo(task: 91, 1)
        case "pick": brain.requests = [dentist]; feed.notices += [NoticeItem(["id": 12, "kind": "needs", "title": "Trips has a question", "body": "Which train on Friday?", "agent": "trips", "options": ["09:12, direct, $48", "10:40, one change, $31", "Neither, look at Saturday"], "ts": ms - minute])].compactMap { $0 }
        case "answer": brain.requests = [done("z", "Which plan should I ship first, and why?", "Ship the label preview first. It takes one day and fixes the step where most people stop. Bulk import can follow next week.", 90, steps: [at(-90, "Read your project notes"), at(-85, "Compared the three plans")]), dentist, paper]
        case "long": brain.requests = [done("z", "Compare the three quietest dishwashers under $900 for a small kitchen and tell me which one to buy", longAnswer, 300, steps: [at(-300, "Searched the web"), at(-290, "Read 6 reviews"), at(-270, "Checked prices in 3 stores")]), dentist]
        case "listen": brain.requests = [dentist]; Voice.shared.mode = .command; Voice.shared.transcript = "Make an agent that finds card shops and writes to them"; Voice.shared.level = 0.7
        default: brain.requests = [dentist]
        }
        #endif
    }

    /// What was said on this iPad alone: things that need no model, the way the rules in mini.js answer them.
    private static func seedAlone() -> [Brain.Request] {
        let t = now ?? Date()
        func said(_ id: String, _ text: String, _ reply: String, _ ago: Double) -> Brain.Request {
            Brain.Request(SaidHere.Line(id: id, text: text, reply: reply, here: "iPad", failed: false, at: t.addingTimeInterval(-ago), ended: t.addingTimeInterval(1 - ago)))
        }
        return [said("s3", "What’s 18% of 64?", "11.52.", 60),
                said("s2", "Remind me to call Mum tomorrow at 9", "“Call Mum” is in Reminders, tomorrow at 9 AM.", 180),
                said("s1", "What’s on my calendar tomorrow?", "One thing tomorrow: Dentist at 11 AM.", 240)]
    }

    /// Three agents, something being built, news, and a day.
    @MainActor private static func seedTeam(_ feed: HomeFeed) {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, minute = 60_000.0
        func last(_ text: String, _ ago: Double) -> [String: Any] { ["who": "agent", "text": text, "ts": now - ago * minute] }
        let asks = ["asks", "agent"].contains(scene)
        var web: [String: Any] = ["url": "https://northgate.example/ipad-air", "title": "iPad Air 11-inch, 128 GB"]
        if scene == "agentpage" { web = ["url": "https://www.ebay.com/sh/ovw", "title": "Your sales", "pad": true] }
        let rows: [[String: Any]] = [
            ["slug": "scout", "name": "Scout", "status": asks ? "waiting" : "working", "kind": "agent", "run": 41, "since": now - 4 * minute, "step": "Comparing three stores", "unseen": 0, "at": now - 2 * minute, "next": now + 1340 * minute,
             "browser": web, "bird": ["shape": "owl", "kin": "cobalt"],
             "role": "Watch the price of the 11-inch iPad Air at the big stores every morning and tell me when it drops below $500.", "last": last("On it.", 2)],
            ["slug": "inbox", "name": "Inbox", "status": "idle", "kind": "agent", "bird": ["shape": "pelican", "kin": "raspberry"], "unseen": 1, "at": now - 34 * minute, "next": now + 60 * minute,
             "role": "Sort new mail every hour and draft answers.", "last": last("Two answers are drafted: the invoice question from Lena and the pickup time for Saturday.", 34)],
            ["slug": "trips", "name": "Trips", "status": "paused", "kind": "agent", "bird": ["shape": "flamingo", "kin": "tangerine"], "unseen": 0, "at": now - 4000 * minute, "role": "Plan my travel.", "last": last("Asleep until you need it.", 4000)],
            ["slug": "shop-page", "name": "Shop page", "status": ["home", "hud", "quiet", "strip", "answer"].contains(scene) ? "idle" : "waiting", "kind": "code", "bird": ["shape": "woodpecker", "kin": "leaf"], "unseen": 0, "at": now - 6 * minute, "repo": "example/shop", "branch": "wingman/shop-page",
             "browser": ["url": "https://preview.example/shop", "title": "A preview only you can see"],
             "role": "Make the product page load faster and add a size guide.", "last": last("The page now loads in 0.9 seconds instead of 3.4. The size guide is in, and all 48 tests pass.", 6)],
        ]
        feed.agents = rows.compactMap(AgentItem.init)
        let busy = ["group", "groupsheet"].contains(scene)
        feed.groups = [["slug": "mugs", "name": "Mug launch", "about": "The new mugs go on sale on Saturday.", "answers": "lead", "lead": "shop-page", "members": ["shop-page", "inbox", "scout"], "status": busy ? "working" : "idle",
                        "step": busy ? "Shop page: Checking the page on a phone" : NSNull(), "last": ["who": "agent", "agent": "inbox", "text": "One mail is drafted for 14 people.", "ts": now - 4 * minute], "unseen": busy ? 0 : 2, "at": now - 4 * minute] as [String: Any]].compactMap(GroupItem.init)
        let news: [[String: Any]] = [
            ["id": 8, "kind": "done", "title": "The iPad Air is down to $479", "body": "It was $549 for weeks. The other stores are still at $529 or more.", "agent": "scout", "ts": now - 90 * minute, "seen": 1],
        ]
        feed.notices = news.compactMap(NoticeItem.init)
        let t = Fixture.now ?? Date()
        TodayFeed.shared.items = [TodayItem(id: "e", title: "Dentist", at: t.addingTimeInterval(95 * 60), event: true), TodayItem(id: "r", title: "Send the invoice to Lena", at: t.addingTimeInterval(4 * 3600), event: false),
                                  TodayItem(id: "s", title: "Pick up the parcel", at: t.addingTimeInterval(8 * 3600), event: false)]
        Brain.shared.jobSteps[41] = ["Read the last prices", "Opened the first store", "Comparing three stores"].compactMap { Brain.JobStep(["qid": 41, "text": $0]) }
        seedCorners(feed)
        if ["board", "home"].contains(scene) { Board.shared.take(board) }
        if scene == "strip" { feed.reminders = [ReminderItem(["id": 3, "at": now + 6 * minute, "kind": "timer", "text": "Pasta"])].compactMap { $0 }; feed.work = [WorkItem(id: 7, title: "Research the best-selling card sets of 2026", status: "running", step: "Reading sales rankings from 4 sources")] }
    }

    /// Who does what in the sample team.
    private static var board: [[String: Any]] {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, minute = 60_000.0
        let asks = scene == "board"
        let owl = ["shape": "owl", "kin": "cobalt"], peck = ["shape": "woodpecker", "kin": "leaf"], pelican = ["shape": "pelican", "kin": "raspberry"], flamingo = ["shape": "flamingo", "kin": "tangerine"]
        return [
            ["slug": "shop-page", "name": "Shop page", "bird": peck, "state": asks ? "blocked" : "done", "task": "Make the product page load faster and add a size guide", "progress": ["done": 5, "all": 6],
             "needs": asks ? "Put the new product page live?" : NSNull(), "ask": asks ? "a5" : NSNull(), "last": ["at": now - 6 * minute, "text": "The page now loads in 0.9 seconds."], "files": [["id": 31, "name": "Size guide.pdf"]], "waiting": 0, "locked": false],
            ["slug": "scout", "name": "Scout", "bird": owl, "state": "running", "task": "Compare the iPad Air in five stores", "now": "Comparing three stores", "progress": ["done": 3, "all": 7], "next": "Goes on by itself, round 3 of 12", "files": [[String: Any]](), "waiting": 1, "locked": true, "since": now - 4 * minute],
            ["slug": "inbox", "name": "Inbox", "bird": pelican, "state": "done", "task": "Sort new mail and draft answers", "last": ["at": now - 34 * minute, "text": "Two answers are drafted."], "next": "Every hour", "files": [[String: Any]](), "waiting": 0, "locked": false],
            ["slug": "trips", "name": "Trips", "bird": flamingo, "state": "idle", "task": "Plan my travel", "files": [[String: Any]](), "waiting": 0, "locked": false],
        ]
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

    /// Mail, small apps, files and what Tact holds.
    @MainActor private static func seedCorners(_ feed: HomeFeed) {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, hour = 3_600_000.0
        guard !["asks", "code", "agent"].contains(scene) else { return }
        feed.mail = 3
        Post.shared.linked = true
        Post.shared.take(["linked": true, "mails": [
            ["thread": "t1", "who": "Maria Lopez", "to": "maria@example.com", "subject": "Keyboard order", "summary": "Asks if order 1182 has shipped, and if you gift wrap.", "draft": "Hey Maria,\n\nit went out this morning, so it should be with you on Saturday. Yes, I can wrap it, no extra cost. Any color your brother likes?\n\nSam", "state": "reply", "at": now - 2 * hour],
            ["thread": "t2", "who": "Tom Becker", "subject": "Saturday", "summary": "Wants to know if Saturday at noon still works and if you bring the speaker.", "draft": "", "ask": "Does noon still work, and do you have the speaker?", "state": "reply", "at": now - 5 * hour],
            ["thread": "t3", "who": "Lena Fischer", "subject": "Invoice 31", "summary": "Needs the invoice with the new address.", "draft": "Hi Lena, here it is with the new address. Sam", "state": "reply", "at": now - 20 * hour]],
            "owed": [["id": 1, "owes": "me", "who": "Lena Fischer", "what": "Send the invoice with the new address", "due": "2026-12-28", "quote": "I’ll send it over on Monday", "state": "offered"], ["id": 2, "owes": "them", "who": "Tom Becker", "what": "Bring the drinks on Saturday", "due": "2026-12-26", "quote": "I’ll bring the drinks", "state": "offered"]]])
        let fields: [[String: Any]] = [["key": "name", "label": "Card", "type": "text", "need": true], ["key": "set", "label": "Set", "type": "text"], ["key": "paid", "label": "Paid", "type": "money"], ["key": "sold", "label": "Sold for", "type": "money"], ["key": "profit", "label": "Profit", "type": "money", "sum": "sold - paid"],
                                       ["key": "status", "label": "Status", "type": "choice", "options": ["To ship", "In stock", "Sold"]], ["key": "shipped", "label": "Shipped", "type": "check"]]
        func row(_ id: Int, _ name: String, _ set: String, _ status: String, _ profit: Double, _ done: Bool = false) -> [String: Any] { ["id": id, "data": ["name": name, "set": set, "status": status, "profit": profit, "shipped": done]] }
        let app: [String: Any] = ["slug": "cards", "title": "Card sales", "icon": "rectangle.stack.fill", "color": "yellow", "one": "card", "currency": "USD", "fields": fields, "count": 6, "undo": true,
                                  "totals": [["label": "Profit", "type": "money", "value": 312.4], ["label": "To ship", "type": "number", "value": 2], ["label": "In stock", "type": "number", "value": 3]],
                                  "show": ["title": "name", "under": ["set"], "value": "profit", "done": "shipped", "group": "status"],
                                  "rows": [row(1, "Charizard", "Base set", "To ship", 29.6), row(2, "Mew", "Black Star Promo", "To ship", 41), row(3, "Blastoise", "Base set", "In stock", 0), row(4, "Pikachu", "Jungle", "In stock", 0), row(5, "Snorlax", "Jungle", "In stock", 0), row(6, "Venusaur", "Base set", "Sold", 118.2, true)]]
        let runs: [String: Any] = ["slug": "runs", "title": "Runs", "icon": "figure.run", "color": "green", "one": "run", "fields": [["key": "day", "label": "Day", "type": "date"]], "count": 9, "totals": [["label": "Miles this month", "type": "number", "value": 27.5]], "show": ["title": "day"]]
        func held(_ id: Int, _ name: String, _ set: String, _ worth: Double, _ n: Int = 1) -> [String: Any] { ["id": id, "pic": "x", "data": ["name": name, "set": set, "worth": worth, "qty": n]] }
        let table: [String: Any] = ["slug": "table", "title": "Cards for the show", "icon": "rectangle.stack.fill", "color": "blue", "one": "card", "currency": "USD", "fields": [["key": "name", "label": "Name", "type": "text", "need": true], ["key": "set", "label": "Set", "type": "text"], ["key": "qty", "label": "Count", "type": "number"], ["key": "worth", "label": "Worth", "type": "money"]], "count": 4,
                                    "totals": [["label": "Cards", "type": "number", "value": 5], ["label": "Worth", "type": "money", "value": 1_214]], "show": ["title": "name", "under": ["set"], "value": "worth"],
                                    "rows": [held(4, "Charizard 1st Edition", "Base Set 4/102", 890), held(3, "Pikachu", "Base Set 58/102", 24, 2), held(2, "Umbreon VMAX", "Evolving Skies 215/203", 240), held(1, "Venusaur Holo", "Base Set 15/102", 60)]]
        MiniApps.shared.take(list: (scene ?? "").hasPrefix("eyes") || scene == "minipics" ? [table, app, runs] : [app, runs])
        Shelf.shared.files = [["id": 1, "name": "Ten shops for the pottery.pdf", "type": "application/pdf", "size": 184_000, "from": "Scout", "ts": now], ["id": 2, "name": "Size guide.png", "type": "image/png", "size": 96_000, "from": "Shop page", "ts": now]].compactMap(ShelfFile.init)
        WhenList.shared.take([["id": 1, "title": "Landlord writes", "when": "A mail comes in: from my landlord", "then": "Tell me", "on": true, "fired": 2, "last": now - 30 * hour],
                              ["id": 2, "title": "Before a meeting", "when": "10 minutes before anything in your calendar", "then": "Tell me who they are and what we talked about last.", "on": true, "fired": 0]])
        let hall: [String: Any] = ["id": "n1", "title": "Booth, banner and prices", "at": now - 5 * hour, "secs": 1560, "state": "ready", "words": 2140, "sum": [
            "gist": "The corner booth is taken for $400, to be paid by January 9. The banner will be blue, and the prices for the show are set.",
            "points": ["The hall wants $400 for two days, up from $350 last year.", "The printer needs the banner as a PDF, not a JPEG.", "Graded cards go for ten percent under the usual price, bulk cards three for $5."],
            "decided": ["Take the corner booth.", "Blue, not green: the green looks black from far away."], "open": ["Can they park behind the hall?"],
            "tasks": [["what": "Pay for the booth", "who": "", "due": "2026-12-24", "quote": "I’ll pay it tonight from the shop card", "state": "added"], ["what": "Send the banner to the printer as a PDF", "who": "Lena", "due": "2027-01-12", "quote": "he needs the file by the twelfth, and it has to be a PDF", "state": "open"], ["what": "Ask the hall about parking", "who": "", "due": "", "quote": "somebody has to ask the hall", "state": "open"]]],
            "lines": [["t": 4, "text": "Okay, so the thing with the hall. They want four hundred for the booth, two days."], ["t": 19, "text": "That’s a lot. Last year it was three fifty."]]]
        let bio: [String: Any] = ["id": "n2", "title": "Biology class", "at": now - 26 * hour, "secs": 2760, "state": "ready", "sum": ["gist": "How a cell makes energy: sugar is taken apart in three steps, and most of it happens in the mitochondria."]]
        Notes.shared.take([hall, bio]); Notes.shared.show(hall)
        let desk = TactDesk.shared
        desk.linked = true; desk.count = 4
        desk.take(["linked": true, "waiting": [["id": "a1", "ask": "Pick the price for the yearly plan", "project": "harbour"]],
                   "open": [["id": "a2", "ask": "Add sign-in with Google to the shop", "project": "harbour"], ["id": "a3", "ask": "Write three posts about the new mugs", "project": "harbour"]],
                   "jobs": [["name": "shop-speed", "goal": "Make the product page load in under a second", "project": "harbour", "saved_at": "2026-12-23T18:20:00Z"]],
                   "memories": [["id": 1, "kind": "fact", "text": "Runs a small pottery studio called Harbour Studio."], ["id": 2, "kind": "preference", "text": "Wants short answers with the number first."], ["id": 3, "kind": "fact", "text": "Sells old trading cards on the side."]]])
    }

    /// A talk that is being written down right now.
    @MainActor private static func seedLive() {
        let at = (now ?? Date()).addingTimeInterval(-754)
        let said = ["Okay, so the thing with the hall. They want four hundred for the booth, two days.", "That’s a lot. Last year it was three fifty.", "Yeah, but it’s the corner one, so everybody walks past it.", "Then we take it. I’ll pay it tonight from the shop card."]
        Notes.shared.pretend(.init(id: "live", at: at, title: "Card show planning", since: at), said.enumerated().map { SaidLine(t: 690 + $0.offset * 14, text: $0.element) }, tail: "Good. And the banner, the printer said blue or")
    }

    /// Two logins and two cards, all made up.
    @MainActor private static func seedVault() {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000
        Logins.shared.take([
            ["id": 1, "site": "ebay.com", "label": "", "user": "h…@example.com", "code": false, "allow": "ask", "used": now - 5_400_000, "by": "scout"],
            ["id": 2, "site": "northgate.example", "label": "Northgate", "user": "h…o", "code": true, "allow": "always", "used": NSNull(), "by": NSNull()]])
        Wallet.shared.pretend()
    }

    /// Two services of your own.
    @MainActor private static func seedAis() {
        let names: [[String: Any]] = [["id": "kilo", "name": "Free AI", "free": true, "note": "Others may keep what is written there and train with it, so Wingman never gives it your mail, notes, contacts or calendar."],
                                      ["id": "openrouter", "name": "OpenRouter", "agents": true], ["id": "groq", "name": "Groq", "agents": false]]
        let list: [[String: Any]] = [
            ["id": 1, "preset": "openrouter", "name": "OpenRouter", "model": "a-large-model", "key": "…4f2c", "ok": true, "agents": true],
            ["id": 2, "preset": "groq", "name": "Groq", "model": "a-quick-model", "key": "…91aa", "ok": true, "agents": false],
        ]
        let picks = [["what": "A question about your day", "ai": "Groq", "why": "it is quick"], ["what": "Comparing dishwashers", "ai": "OpenRouter", "why": "it takes some thinking"]]
        OwnAis.shared.take(["presets": names, "list": list, "roles": ["answers": 1, "screen": 2], "auto": ["on": true, "last": picks] as [String: Any]])
        let at = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, hour = 3_600_000.0
        Usage.shared.take(["plan": ["name": "your plan", "day": ["used": 41, "resets": at + 3 * hour], "week": ["used": 63, "resets": at + 70 * hour]] as [String: Any],
                           "agents": [["slug": "scout", "name": "Scout", "runs": 12, "tokens": 410_000], ["slug": "inbox", "name": "Inbox", "runs": 8, "tokens": 120_000]]])
    }

    /// What a sample agent does by itself, keeps in mind and may use.
    static func details(_ slug: String) -> [String: Any] {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, hour = 3_600_000.0
        guard slug == "scout" else { return ["routines": [[String: Any]](), "notes": [[String: Any]]()] }
        let goal: [String: Any] = ["what": "Find the cheapest iPad Air within 20 miles, with a price I can show at the counter", "since": now - 2 * hour, "until": now + 11 * hour, "runs": 2, "most": 12, "state": "on", "said": "", "ended": NSNull()]
        let items: [[String: Any]] = [
            ["id": 1, "what": "Read the price at all five stores", "state": "done", "proof": "Five prices from this morning are in the table Prices.", "at": now - hour],
            ["id": 2, "what": "Ask which ones match a lower price", "state": "open", "proof": "", "at": now - hour],
            ["id": 3, "what": "Check what is in stock nearby", "state": "open", "proof": "", "at": now - hour],
            ["id": 4, "what": "Look at used ones", "state": "dropped", "proof": "You want a new one.", "at": now - hour]]
        return ["goal": scene == "goal" ? goal : NSNull(), "items": scene == "goal" ? items : [[String: Any]](),
                "data": [["name": "Prices", "rows": 9, "columns": ["Store", "Price"], "at": now - hour, "last": "Northgate, 479"]], "how": ["days": 30, "runs": 27, "done": 25, "failed": 2, "fixed": 1, "steps": 212],
                "routines": [
                    ["id": "m1", "title": "Check the prices", "when": "Every day at 8:00", "task": "Look up the 11-inch iPad Air at the five stores and compare it with yesterday.", "on": true, "next": now + 22 * hour, "last": now - 2 * hour, "kind": "time", "schedule": "daily 08:00"],
                    ["id": "m2", "title": "Friday summary", "when": "Fridays at 16:00", "task": "Write down in three lines how the prices moved this week.", "on": false, "next": NSNull(), "last": NSNull(), "kind": "time", "schedule": "weekly fri 16:00"],
                    ["id": "w3", "title": "Sale mails", "when": "When a mail from a store comes in", "task": "See if the iPad Air is in it.", "on": true, "next": NSNull(), "last": now - 30 * hour, "kind": "event", "schedule": NSNull()]] as [[String: Any]],
                "notes": [
                    ["id": 3, "text": "Only the 128 GB one, in blue or grey.", "from": "You said it", "at": now - 3 * hour, "until": NSNull()],
                    ["id": 2, "text": "Northgate adds $15 for delivery, so pickup is cheaper.", "from": "It noticed", "at": now - 26 * hour, "until": NSNull()],
                    ["id": 1, "text": "The gift card runs out at the end of January.", "from": "From an email from Lena", "at": now - 90 * hour, "until": now + 800 * hour]] as [[String: Any]],
                "apps": [["id": "gmail", "name": "Gmail", "use": "read"], ["id": "calendar", "name": "Google Calendar", "use": "off"], ["id": "drive", "name": "Google Drive", "use": "all"]]]
    }

    /// The rows of a sample table.
    static var table: [String: Any] {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, day = 86_400_000.0
        let prices: [Double] = [549, 549, 539, 545, 529, 529, 515, 499, 479]
        let rows = prices.enumerated().map { i, p in ["at": now - Double(prices.count - 1 - i) * day, "cells": [i % 3 == 0 ? "Harbour Tech" : "Northgate", p, i % 4 != 1] as [Any]] as [String: Any] }
        return ["name": "Prices", "columns": ["Store", "Price", "In stock"], "total": rows.count, "rows": rows]
    }

    /// The talk of a sample group.
    static func group(_ slug: String) -> [String: Any] {
        let now = (Fixture.now ?? Date()).timeIntervalSince1970 * 1000, minute = 60_000.0
        func m(_ id: Int, _ who: String, _ agent: String, _ ago: Double, _ text: String) -> [String: Any] { ["id": id, "who": who, "agent": agent, "ts": now - ago * minute, "text": text] }
        return ["asks": ["a21"], "messages": [
            m(1, "note", "", 48, "Shop page leads this group."),
            m(2, "owner", "", 47, "@Shop page put the new mugs online, and @Inbox write to the people who asked for them."),
            m(3, "agent", "shop-page", 31, "The page is ready: six mugs, with sizes and pictures. @Scout what do others ask for one like this?"),
            m(4, "agent", "scout", 22, "Between $28 and $39 in four shops. **$34** sits well in the middle."),
            m(5, "agent", "scout", 22, "The cheapest one has no handle, so I left it out."),
            m(6, "agent", "shop-page", 12, "The price is in. @Inbox you can write now."),
            m(7, "agent", "inbox", 4, "One mail is drafted for 14 people. @you have a look before it goes out?")]]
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
            m(4, "owner", 3, "Is that the 128 GB one? Check two more stores.").merging(["told": "Say whether the $479 iPad Air is the 128 GB one, then check two more stores."]) { $1 },
        ] + (scene == "goal" ? [m(5, "owner", 1, "And ask if they take old ones back.").merging(["state": "waits"]) { $1 }] : [])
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

/// Tried in the simulator with real photos, the way a request does it. A test can't: the simulator forgets the permission each time it
/// installs the app for one. What works is written down after every step, for the build to read.
@MainActor
enum PhotoCheck {
    private static var lines: [String] = []
    private static func note(_ line: String) {
        lines.append(line)
        let file = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appending(path: "photo-check.txt")
        try? lines.joined(separator: "\n").write(to: file, atomically: true, encoding: .utf8)
    }
    private static func find(_ a: [String: Any]) async throws -> [String: Any] {
        try await Library.run(a.merging(["do": "find"]) { $1 }) as? [String: Any] ?? [:]
    }
    static func run() async {
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        note("permission \(status.rawValue)")
        guard status == .authorized else { note("end"); return }
        do {
            for kind in ["photo", "screenshot", "video", "selfie", "favorite"] { // a rule iOS doesn’t know would end the app here
                note("ok \(kind): \(Library.matching(["from": "2000-01-01T00:00:00.000Z", "to": "2099-01-01T00:00:00.000Z"], kind: kind).count)")
            }
            let picture = UIGraphicsImageRenderer(size: CGSize(width: 900, height: 600)).image { c in
                UIColor.white.setFill()
                c.fill(CGRect(x: 0, y: 0, width: 900, height: 600))
                ("Charizard 4/102" as NSString).draw(at: CGPoint(x: 60, y: 240), withAttributes: [.font: UIFont.boldSystemFont(ofSize: 84), .foregroundColor: UIColor.black])
            }
            try await PHPhotoLibrary.shared().performChanges { _ = PHAssetChangeRequest.creationRequestForAsset(from: picture) }
            let last = try await find(["kind": "photo", "last": 1]), item = (last["items"] as? [[String: Any]])?.first
            let fresh = abs((item?["at"] as? Double ?? 0) / 1000 - Date().timeIntervalSince1970) < 300
            note("\(fresh ? "ok" : "FAILED") the last photo is the one just taken")
            if let id = item?["id"] as? String, let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject {
                let big = await PhotoTaker.picture(asset, side: 1800, whole: true)
                note("\((big?.size.width ?? 0) > 500 ? "ok" : "FAILED") handed over: \(Int(big?.size.width ?? 0)) wide")
                let sizes = await Gaze.apart(else: [0, 0]) { [true, false].map { PhotoTaker.now(asset, side: $0 ? 1600 : 360, sharp: $0)?.width ?? 0 } }
                note("\(sizes[0] > 800 ? "ok" : "FAILED") to read: \(sizes[0]) wide, to look: \(sizes[1])")
            } else { note("FAILED the last photo has no name") }
            let old = try await find(["kind": "photo", "to": "1990-01-01T00:00:00.000Z"])
            note("\(old["count"] as? Int == 0 ? "ok" : "FAILED") none from before 1990")
            let words = try await find(["about": "charizard"])
            if !Gaze.trouble.isEmpty { note("trouble: \(Gaze.trouble)") }
            note("\((words["count"] as? Int ?? 0) >= 1 ? "ok" : "FAILED") written in it: \(words["count"] ?? 0) of \(words["looked"] ?? 0)")
            for what in ["flower", "waterfall", "mountain"] {
                let seen = try await find(["about": what])
                note("seen \(what): \(seen["count"] ?? 0) of \(seen["looked"] ?? 0)")
            }
            if !Gaze.trouble.isEmpty { note("trouble: \(Gaze.trouble)") }
        } catch { note("FAILED \(error.localizedDescription)") }
        note("end")
    }
}
#endif

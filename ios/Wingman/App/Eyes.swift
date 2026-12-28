// Eyes. Point the camera at something and talk about it: each time you ask, one picture goes with your words. Or hold things up
// one after the other: each one that is held still is read by your server and lands in one of your small apps, with its picture.
import SwiftUI
import UIKit

@MainActor
final class Eyes: ObservableObject {
    static let shared = Eyes()
    struct Listing: Equatable { var id: String; var slug = "", title = "" }
    /// One that is on the list already: a tap says there are more of it.
    struct Same: Equatable { let row: Int, name: String, field: String, now: Int }
    /// One picture on its way into the list. `why`: it didn't get there.
    struct Shot: Identifiable, Equatable {
        let id = UUID()
        let data: Data, small: UIImage?
        var why = ""
        static func == (a: Shot, b: Shot) -> Bool { a.id == b.id && a.why == b.why }
    }

    /// Something it keeps an eye on for you.
    struct Watching: Equatable { var id: String; let what: String; let since = Date(); var see = "", looks = 0 }

    @Published private(set) var on = false
    @Published private(set) var trouble = ""
    /// The trouble is settled in the iPad's settings.
    @Published private(set) var settings = false
    @Published private(set) var list: Listing?
    @Published private(set) var watching: Watching?
    @Published private(set) var shots: [Shot] = []
    /// What just happened, or what to do so that it can be read.
    @Published private(set) var hint = ""
    @Published private(set) var same: Same?
    /// How many went in since the list was opened.
    @Published private(set) var times = 0
    @Published private(set) var starting = false
    @Published private(set) var round = 0
    @Published var front = SharedConfig.defaults.bool(forKey: "eyesFront") { didSet { SharedConfig.defaults.set(front, forKey: "eyesFront") } }
    let lens = Lens()
    /// The room may be drawn in another place before it goes from the old one.
    private var rooms = 0
    /// Asked before the camera was open: it goes out with the first good picture.
    private var asking = ""
    private var question = UUID()
    private weak var askingBook: DraftBook?
    private var askingGeneration: UUID?
    private var askingAdvice = false
    /// Something was held still while three others were still being read.
    private var missed = false
    private var guarding: Task<Void, Never>?

    // MARK: Open and closed

    func closeNow() {
        question = UUID()
        asking = ""
        guarding?.cancel()
        if watching != nil { stopWatching() }
        if let l = list { list = nil; tidy(); Task { await end(l) } }
        on = false
        lens.stop()
        UIApplication.shared.isIdleTimerDisabled = false
        if Stage.shared.corner == .eyes { Stage.shared.show(.day) }
    }

    func appear() { rooms += 1; Task { await run() } }
    func vanish() {
        rooms -= 1
        Task {
            try? await Task.sleep(for: .milliseconds(400))
            guard rooms == 0 else { return }
            if let l = list { list = nil; tidy(); await end(l) } // left with the arrow: what is in it stays
            rest()
        }
    }
    /// The camera goes off when nobody looks through it, neither you nor Wingman.
    private func rest() {
        guard rooms == 0, watching == nil else { return }
        on = false; lens.stop()
        UIApplication.shared.isIdleTimerDisabled = false
    }
    /// You see the live picture, so what you say is about that.
    var open: Bool { on && rooms > 0 }
    func flip() { front.toggle(); Haptics.tick(); Task { await run(again: true) } }

    func run(again: Bool = false) async {
        guard !Fixture.on, rooms > 0, again || !on else { return }
        guard !ScreenLink.covered else { trouble = "Eyes closed. Tap Open eyes before using the camera."; return }
        let generation = VisualPrivacy.shared.generation
        trouble = ""; settings = false
        guard !LocalAnswer.on else { trouble = "Private is on, and the model on this device can’t see. Turn it off in Settings to use the camera."; on = false; return }
        do { try await lens.start(front: front) } catch {
            trouble = error.localizedDescription; settings = (error as? Lens.Problem)?.settings == true
            return
        }
        guard generation == VisualPrivacy.shared.generation, !ScreenLink.covered, rooms > 0 else { lens.stop(); return }
        lens.onStill = { Task { @MainActor in Eyes.shared.stands() } }
        lens.watch(list != nil)
        on = true; round += 1
        UIApplication.shared.isIdleTimerDisabled = true // your hands are full
        if !asking.isEmpty { await answer() }
    }
    /// Sends what was asked before the camera was there, once it had time to find its focus.
    private func answer() async {
        guard !asking.isEmpty, let book = askingBook, book === DraftBook.shared,
              let generation = askingGeneration, generation == VisualPrivacy.shared.generation,
              askingAdvice == SharedConfig.useChatGPT, !LocalAnswer.on else { asking = ""; return }
        let words = asking, questionID = question
        let start = round, facing = front, room = Stage.shared.at, corner = Stage.shared.corner
        let target = LiveCall.shared.agent, active = LiveCall.shared.active
        let advice = SharedConfig.useChatGPT, local = LocalAnswer.on
        asking = ""
        func current() -> Bool {
            !Task.isCancelled && generation == VisualPrivacy.shared.generation && !ScreenLink.covered &&
            questionID == question && book === DraftBook.shared && start == round && facing == front && open && list == nil &&
            room == Stage.shared.at && corner == Stage.shared.corner &&
            target == LiveCall.shared.agent && active == LiveCall.shared.active &&
            advice == SharedConfig.useChatGPT && local == LocalAnswer.on
        }
        try? await Task.sleep(for: .milliseconds(1300))
        guard current() else { return }
        let frame = await glance()
        guard current() else { return }
        guard let now = frame else { Brain.shared.notice = "I can’t see anything right now. Ask me again when the picture is there."; return }
        Brain.shared.say(words, spoken: true, pictures: [now])
    }
    /// What you see right now, to go with your words. Nil when the camera isn't open.
    func glance() async -> Data? {
        let generation = VisualPrivacy.shared.generation
        guard open, list == nil, !ScreenLink.covered, let image = await lens.picture(),
              generation == VisualPrivacy.shared.generation, open else { return nil }
        return image
    }

    // MARK: Asked for by voice

    func obey(_ what: String, _ a: [String: Any]) async throws {
        if what == "close" {
            question = UUID(); asking = ""
            if watching != nil { stopWatching() } else if let l = list { list = nil; tidy(); leave(l) } else if Stage.shared.corner == .eyes { Stage.shared.show(.day) }
            return
        }
        let generation = VisualPrivacy.shared.generation
        let book = DraftBook.shared, token = UUID(), advice = SharedConfig.useChatGPT
        question = token
        asking = ""
        for _ in 0..<15 where UIApplication.shared.applicationState != .active { try await Task.sleep(for: .milliseconds(200)) }
        guard token == question, book === DraftBook.shared, !LocalAnswer.on,
              advice == SharedConfig.useChatGPT, !Task.isCancelled else { throw CancellationError() }
        guard UIApplication.shared.applicationState == .active else { throw Lens.Problem("iOS only gives me the camera while Wingman is in front. Open Wingman and say it again.") }
        guard generation == VisualPrivacy.shared.generation, !ScreenLink.covered else { throw Lens.Problem("Eyes closed.") }
        if what == "paper" { try Paper.shared.open(); return }
        if what == "list", let l = a["list"] as? [String: Any], let id = l["id"] as? String { begin(Listing(id: id, slug: l["slug"] as? String ?? "", title: l["title"] as? String ?? "")) }
        if what == "watch", let e = a["watch"] as? [String: Any], let id = e["id"] as? String { guardOver(id, e["what"] as? String ?? "") }
        askingBook = book
        askingGeneration = generation
        askingAdvice = advice
        asking = a["ask"] as? String ?? ""
        Stage.shared.show(.eyes)
        if on { if !asking.isEmpty { Task { if question == token { await answer() } } }; return }
        // It is only open once there is a picture. The first time iOS asks you, which takes as long as it takes.
        trouble = ""
        defer { if !on && question == token { asking = "" } }
        for _ in 0..<270 {
            guard !Task.isCancelled, question == token, book === DraftBook.shared,
                  generation == VisualPrivacy.shared.generation else { throw CancellationError() }
            if on { return }
            if !trouble.isEmpty { throw Lens.Problem(trouble) }
            try? await Task.sleep(for: .milliseconds(100))
        }
        throw Lens.Problem("The camera didn’t open.")
    }

    // MARK: A list

    /// From the button. Without words the first thing you hold up says what kind of list it is.
    func write(_ about: String = "", app: String = "") {
        guard !ScreenLink.covered, list == nil, !starting else { return }
        starting = true
        Haptics.tick()
        Task {
            defer { starting = false }
            do {
                let r = try await SharedConfig.post("/v1/eyes", ["about": about, "app": app], timeout: 20)
                if !ScreenLink.covered, let id = r["id"] as? String { begin(Listing(id: id, slug: r["slug"] as? String ?? "", title: r["title"] as? String ?? "")) }
            } catch { Brain.shared.notice = error.localizedDescription }
        }
    }
    private func begin(_ l: Listing) { guarding?.cancel(); watching = nil; tidy(); withAnimation(Spring.answer) { list = l }; lens.watch(true); if !l.slug.isEmpty { Task { await MiniApps.shared.load(l.slug) } } }
    private func tidy() { shots = []; hint = ""; same = nil; times = 0; missed = false; lens.watch(false) }
    /// The server settled which app it goes into, or closed the list.
    func take(_ r: [String: Any]?, ended: String? = nil) {
        if let e = watching, e.id == ended { guarding?.cancel(); withAnimation(Spring.answer) { watching = nil }; rest() }
        if let l = list, l.id == ended { list = nil; tidy(); leave(l) }
        guard let r, let id = r["id"] as? String else { return }
        if list?.id == id { settle(r["slug"] as? String ?? "", r["title"] as? String ?? "") }
    }
    private func settle(_ slug: String, _ title: String) {
        guard !slug.isEmpty, list != nil else { return }
        if list?.slug != slug { withAnimation(Spring.answer) { list?.slug = slug; list?.title = title } }
        Task { await MiniApps.shared.load(slug) }
    }

    /// Something new is held still.
    fileprivate func stands() {
        guard on, list != nil else { return }
        guard shots.filter({ $0.why.isEmpty }).count < 3 else { missed = true; return }
        snap()
    }
    func snap() {
        guard let l = list else { return }
        Haptics.tick()
        Task {
            guard let data = await lens.picture() else { return }
            let small = await Task.detached(priority: .userInitiated) { UIImage(data: data)?.preparingThumbnail(of: CGSize(width: 160, height: 90)) }.value
            guard !ScreenLink.covered, list?.id == l.id else { return }
            let shot = Shot(data: data, small: small)
            withAnimation(Spring.answer) { shots.insert(shot, at: 0); hint = ""; same = nil }
            await read(shot, l)
        }
    }
    func retry(_ shot: Shot) {
        guard let l = list, let i = shots.firstIndex(where: { $0.id == shot.id }) else { return }
        shots[i].why = ""
        Task { await read(shot, l) }
    }
    func forget(_ shot: Shot) { withAnimation(Spring.answer) { shots.removeAll { $0.id == shot.id } } }

    private func read(_ shot: Shot, _ l: Listing) async {
        guard !ScreenLink.covered, list?.id == l.id else { return }
        do {
            let r = try await SharedConfig.upload("/v1/eyes/\(l.id)/show", shot.data, name: "picture")
            guard list?.id == l.id else { return }
            settle(r["slug"] as? String ?? "", r["title"] as? String ?? "")
            let added = (r["added"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String }, why = r["why"] as? String ?? ""
            let again = (r["again"] as? [[String: Any]] ?? []).first
            withAnimation(Spring.answer) {
                shots.removeAll { $0.id == shot.id }
                if why == "nothing" { lens.nothingThere() }
                else if !why.isEmpty { hint = why; lens.unread() }
                else if added.count > 1 { hint = "\(added.count) at once" }
                else if let one = added.first { hint = one }
                else if let name = again?["name"] as? String {
                    if let n = again?["count"] as? Int { hint = "\(name), now \(n)" }
                    else if let row = again?["id"] as? Int, let field = again?["field"] as? String { same = Same(row: row, name: name, field: field, now: again?["now"] as? Int ?? 1) }
                    else { hint = "\(name) is on it" }
                }
                times += added.count + (again?["count"] is Int ? 1 : 0)
            }
            if !added.isEmpty || again?["count"] is Int { Haptics.tick() }
        } catch {
            guard list?.id == l.id else { return }
            // The server was started anew, or closed the list because nothing came for a while. You are still at it.
            if error.localizedDescription.contains("list is closed"), !l.title.isEmpty, let r = try? await SharedConfig.post("/v1/eyes", ["app": l.title], timeout: 20), let id = r["id"] as? String, list?.id == l.id {
                list?.id = id
                if let now = list { await read(shot, now) }
                return
            }
            if let i = shots.firstIndex(where: { $0.id == shot.id }) { withAnimation(Spring.answer) { shots[i].why = error.localizedDescription } }
        }
        if missed, list != nil { missed = false; lens.again() }
    }

    /// There are more of the one you hold up.
    func more() {
        guard let s = same, let l = list, let m = MiniApps.shared.of(l.slug) else { return }
        Haptics.tick()
        withAnimation(Spring.answer) { same = Same(row: s.row, name: s.name, field: s.field, now: s.now + 1) }
        Task { await MiniApps.shared.save(m, s.row, [s.field: s.now + 1]) }
    }
    func finish() {
        guard let l = list else { return }
        Haptics.tick()
        list = nil; tidy(); leave(l)
        Task { await end(l) }
    }
    /// To what came of it.
    private func leave(_ l: Listing) { if Stage.shared.corner == .eyes { Stage.shared.show(l.slug.isEmpty ? .day : .mini(l.slug)) } }
    private func end(_ l: Listing) async {
        if let say = (try? await SharedConfig.post("/v1/eyes/\(l.id)/end", timeout: 20))?["say"] as? String, !say.isEmpty { Brain.shared.notice = say }
        await MiniApps.shared.refresh()
        await HomeFeed.shared.load()
    }

    // MARK: An eye on something

    private func guardOver(_ id: String, _ what: String) {
        if list != nil { list = nil; tidy() }
        hint = ""
        withAnimation(Spring.answer) { watching = Watching(id: id, what: what) }
        guarding?.cancel()
        guarding = Task { [weak self] in
            var last = Date.distantPast
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(2)) } catch { return }
                guard let self, let id = self.watching?.id else { return } // it gets a new one when the server started anew
                let gone = Date().timeIntervalSince(last)
                // When something changed at most every ten seconds, else once a minute.
                guard self.on, gone >= 10, let data = await self.lens.glimpse(due: gone >= 60) else { continue }
                last = Date()
                await self.look(id, data)
            }
        }
    }
    private func look(_ id: String, _ data: Data) async {
        guard !Task.isCancelled, !ScreenLink.covered, watching?.id == id else { return }
        do {
            let r = try await SharedConfig.upload("/v1/eyes/\(id)/check", data, name: "picture")
            guard watching?.id == id else { return }
            watching?.looks += 1; watching?.see = r["see"] as? String ?? ""
            guard r["so"] as? Bool == true else { return }
            guarding?.cancel()
            withAnimation(Spring.answer) { watching = nil; hint = r["say"] as? String ?? "" }
            rest()
        } catch let e as SharedConfig.APIError {
            guard let w = watching, w.id == id else { return }
            if e.localizedDescription.contains("is closed"), let r = try? await SharedConfig.post("/v1/eyes", ["watch": w.what], timeout: 20), let new = r["id"] as? String { watching?.id = new; return }
            watching?.see = "I couldn’t look just now. I keep trying."
        } catch {} // the net is gone for a moment: the next look comes in ten seconds
    }
    func stopWatching() {
        guard let e = watching else { return }
        guarding?.cancel()
        withAnimation(Spring.answer) { watching = nil }
        rest()
        Task { _ = try? await SharedConfig.post("/v1/eyes/\(e.id)/end", timeout: 20) }
    }

    /// For the pictures of the build.
    func seed(watching what: String, see: String) { watching = Watching(id: "w", what: what, see: see, looks: 14); on = true }
    func seed(_ l: Listing?, hint: String = "", times: Int = 0) { list = l; self.hint = hint; self.times = times; on = true; if l != nil { shots = [Shot(data: Data(), small: nil)] } }
}

/// The picture of one entry, cut to the thing on it.
@MainActor
enum Pictures {
    private static let kept = NSCache<NSString, UIImage>()
    static func of(_ slug: String, _ row: Mini.Row) async -> UIImage? {
        guard !row.pic.isEmpty, !Fixture.on else { return nil }
        let key = "\(slug)/\(row.id)/\(row.pic)" as NSString
        if let there = kept.object(forKey: key) { return there }
        guard let data = try? await SharedConfig.bytes("/v1/minis/\(slug)/rows/\(row.id)/picture?v=\(row.pic)") else { return nil }
        let box = row.box
        let ready = await Task.detached(priority: .utility) { cut(data, box) }.value
        if let ready { kept.setObject(ready, forKey: key) }
        return ready
    }
    /// With a little air around it.
    nonisolated static func cut(_ data: Data, _ box: [Double]) -> UIImage? {
        guard let whole = UIImage(data: data), let image = whole.cgImage else { return nil }
        guard box.count == 4 else { return whole.preparingForDisplay() }
        let w = Double(image.width), h = Double(image.height), air = 0.04
        let rect = CGRect(x: (box[0] - air) * w, y: (box[1] - air) * h, width: (box[2] + 2 * air) * w, height: (box[3] + 2 * air) * h).intersection(CGRect(x: 0, y: 0, width: w, height: h))
        guard rect.width > 20, rect.height > 20, let part = image.cropping(to: rect) else { return whole.preparingForDisplay() }
        return UIImage(cgImage: part).preparingForDisplay()
    }
}

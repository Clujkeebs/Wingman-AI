// What Wingman does without your screen: finding music by its words, shortcuts that answer once, alarms, and the picture of a shared screen.
import XCTest
@testable import Wingman

@MainActor
final class FreeTests: XCTestCase {
    // MARK: Music

    private func fit(_ said: String, _ title: String, _ by: String = "") -> Double { MusicWords.fit(MusicWords.of(said), .init(title: title, by: by)) }

    func testMusicIsFoundByItsWords() {
        XCTAssertEqual(fit("HELLO by adele", "Hello", "Adele"), 2); XCTAssertGreaterThan(fit("hello adele", "Hello", "Adele"), fit("hello adele", "Hello (Live)", "Adele"))
        XCTAssertGreaterThan(fit("deja vu beyonce", "Déjà Vu (feat. JAY-Z)", "Beyoncé"), 1.9, "accents and guests don’t count")
        XCTAssertEqual(fit("so what pink", "So What", "P!nk"), 2); XCTAssertEqual(fit("tik tok kesha", "TiK ToK", "Ke$ha"), 2)
        XCTAssertEqual(fit("dont stop believin", "Don’t Stop Believin’", "Journey"), 2)
        XCTAssertGreaterThan(fit("hello", "Hello", "Adele"), fit("hello", "Hello, Goodbye", "The Beatles"))
        XCTAssertEqual(fit("queen", "We Will Rock You", "Queen"), 0, "only who made it was named")
        XCTAssertEqual(fit("hello adele", "Hello", "Lionel Richie"), 0)
        XCTAssertGreaterThan(fit("hey jude the old version by the beatles", "Hey Jude", "The Beatles"), 0)
        XCTAssertEqual(MusicWords.of("The The"), ["the", "the"], "a name of small words only keeps them")
        XCTAssertEqual(MusicWords.core("(I Can't Get No) Satisfaction"), "(I Can't Get No) Satisfaction")
    }
    func testTheOnePlayedMoreOftenWins() {
        let rows = [MusicWords.Row(title: "Hello", by: "Adele", plays: 2), .init(title: "Hello", by: "Lionel Richie", plays: 9), .init(title: "Hello Again", by: "The Cars", plays: 99)]
        XCTAssertEqual(MusicWords.best(["hello"], rows)?.at, 1); XCTAssertNil(MusicWords.best(["goodbye"], rows))
    }
    func testApplesSearchHearsOnlyTheWords() throws {
        let link = try XCTUnwrap(MusicStore.search("salt + pepa push it", "song", 25)), parts = try XCTUnwrap(URLComponents(url: link, resolvingAgainstBaseURL: false))
        XCTAssertEqual(parts.host, "itunes.apple.com"); XCTAssertEqual(Set((parts.queryItems ?? []).map(\.name)), ["term", "media", "entity", "limit"])
        XCTAssertEqual(parts.queryItems?.first { $0.name == "term" }?.value, "salt + pepa push it"); XCTAssertFalse(link.absoluteString.contains("+"), "a plus would arrive as a space")
    }
    func testANameAloneIsEverythingOfThem() {
        func song(_ id: Int, _ title: String, _ by: String, _ artist: Int) -> MusicStore.Song? {
            MusicStore.Song(["wrapperType": "track", "trackId": id, "trackName": title, "artistName": by, "artistId": artist])
        }
        let found = [song(1, "Bohemian Rhapsody", "Queen", 7), song(2, "Dancing Queen", "ABBA", 8), song(3, "Under Pressure", "Queen", 7)].compactMap { $0 }
        XCTAssertEqual(MusicStore.pick(found, ["queen"], kind: "")?.ids, ["1", "3"])
        XCTAssertEqual(MusicStore.pick(found, ["dancing", "queen"], kind: "")?.ids, ["2"])
        let same = [song(4, "Killer Queen", "Queen", 7), song(5, "QUEEN", "Somebody", 9), song(6, "Queen", "Another", 10)].compactMap { $0 }
        XCTAssertEqual(MusicStore.pick(same, ["queen"], kind: "")?.ids, ["4"], "the band, not a song that is called so")
        let hello = [song(7, "Hello", "Adele", 1), song(8, "Hello", "Lionel Richie", 2), song(9, "Away", "Hello", 3)].compactMap { $0 }
        XCTAssertEqual(MusicStore.pick(hello, ["hello"], kind: "")?.ids, ["7"])
        XCTAssertEqual(MusicStore.pick(found, ["queen"], kind: "song")?.ids, ["2"])
        XCTAssertNil(MusicStore.pick([], ["queen"], kind: ""))
        XCTAssertNil(MusicStore.Song(["wrapperType": "track", "trackId": 4, "trackName": "Gone", "isStreamable": false]), "can’t be played")
    }

    // MARK: Shortcuts

    func testAShortcutGetsItsNameAndItsWords() throws {
        let link = try XCTUnwrap(ShortcutLink.run("Log & water", input: "2 + 2 = 4?", id: "abc")), parts = try XCTUnwrap(URLComponents(url: link, resolvingAgainstBaseURL: false))
        func value(_ name: String) -> String? { parts.queryItems?.first { $0.name == name }?.value }
        XCTAssertEqual(parts.scheme, "shortcuts"); XCTAssertEqual(parts.host, "x-callback-url"); XCTAssertEqual(parts.path, "/run-shortcut")
        XCTAssertEqual(value("name"), "Log & water"); XCTAssertEqual(value("input"), "text"); XCTAssertEqual(value("text"), "2 + 2 = 4?")
        XCTAssertEqual(value("x-success"), "wingman://shortcut/abc/done"); XCTAssertEqual(value("x-error"), "wingman://shortcut/abc/failed"); XCTAssertEqual(value("x-cancel"), "wingman://shortcut/abc/stopped")
        XCTAssertFalse(link.absoluteString.contains("+"))
        XCTAssertFalse(try XCTUnwrap(ShortcutLink.run("Good night", input: nil, id: "abc")).absoluteString.contains("input="))
    }
    func testItsAnswerCountsOnce() throws {
        var desk = ShortcutDesk()
        let now = Date(), back = try XCTUnwrap(URL(string: "wingman://shortcut/abc/done?result=5%20glasses"))
        XCTAssertNil(desk.accept(back, now: now), "nobody asked")
        desk.expect("abc", "Water", until: now.addingTimeInterval(60), now: now)
        XCTAssertNil(desk.accept(URL(string: "wingman://shortcut/other/done?result=x")!, now: now))
        let got = desk.accept(back, now: now)
        XCTAssertEqual(got?.answer, .done("5 glasses")); XCTAssertEqual(got?.name, "Water")
        XCTAssertNil(desk.accept(back, now: now), "a second time")
        desk.expect("late", "Water", until: now.addingTimeInterval(60), now: now)
        XCTAssertNil(desk.accept(URL(string: "wingman://shortcut/late/done")!, now: now.addingTimeInterval(61)))
    }
    func testHowAShortcutCanEnd() throws {
        XCTAssertEqual(ShortcutLink.answer(URL(string: "wingman://shortcut/a/failed?errorMessage=No%20such%20shortcut")!)?.answer, .failed("No such shortcut"))
        XCTAssertEqual(ShortcutLink.answer(URL(string: "wingman://shortcut/a/stopped")!)?.answer, .stopped)
        let long = try XCTUnwrap(URL(string: "wingman://shortcut/a/done?result=" + String(repeating: "x", count: 9000)))
        guard case .done(let text)? = ShortcutLink.answer(long)?.answer else { return XCTFail("no answer") }
        XCTAssertEqual(text.count, 8000)
    }
    func testOtherAddressesStayWhatTheyWere() {
        for other in ["wingman://open?corner=mail", "wingman://talk", "wingman://runner", "wingman://signed-in?name=Gmail", "https://shortcut/a/done"] {
            XCTAssertFalse(ShortcutRuns.shared.take(URL(string: other)!), other)
        }
        XCTAssertTrue(ShortcutRuns.shared.take(URL(string: "wingman://shortcut/unknown/done?result=hi")!), "nobody else gets it")
    }

    // MARK: Alarms

    private var york: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "America/New_York")!; return c }

    func testAnAlarmIsReadAsItWasAsked() throws {
        let now = try XCTUnwrap(DeviceTools.date("2026-12-25T15:00:00Z"))
        let once = try AlarmPlan(["title": " Bread ", "at": "2026-12-26T12:30:00.000Z"], now: now)
        XCTAssertEqual(once.title, "Bread"); XCTAssertEqual(once.days, []); XCTAssertEqual(once.at.timeIntervalSince(now), 21.5 * 3600)
        let week = try AlarmPlan(["at": "2026-12-20T12:30:00Z", "repeat": ["Fri", "mon", "mon"]], now: now)
        XCTAssertEqual(week.title, "Alarm"); XCTAssertEqual(week.days, ["mon", "fri"], "with days, only the time counts")
        XCTAssertEqual(week.clock(york).hour, 7); XCTAssertEqual(week.clock(york).minute, 30)
        for bad in [["title": "x"], ["at": "tomorrow"], ["at": "2026-12-25T14:59:00Z"]] { XCTAssertThrowsError(try AlarmPlan(bad, now: now)) }
        XCTAssertThrowsError(try AlarmPlan(["at": "2026-12-26T12:30:00Z", "repeat": ["someday"]], now: now))
    }
    func testWhenItRingsNext() throws {
        let friday = try XCTUnwrap(DeviceTools.date("2026-12-25T15:00:00Z")) // ten in the morning there
        func next(_ hour: Int, _ days: [String]) -> Date? { AlarmPlan.next(hour: hour, minute: 0, days: days, after: friday, york) }
        XCTAssertEqual(next(7, ["fri"]), DeviceTools.date("2027-01-01T12:00:00Z"), "today’s is over")
        XCTAssertEqual(next(11, ["mon", "fri"]), DeviceTools.date("2026-12-25T16:00:00Z")); XCTAssertEqual(next(7, ["mon", "fri"]), DeviceTools.date("2026-12-28T12:00:00Z"))
        XCTAssertEqual(next(7, []), DeviceTools.date("2026-12-26T12:00:00Z"))
    }

    // MARK: The shared screen

    func testAnOldPictureIsWaitedFor() {
        XCTAssertEqual(ScreenShare.next(age: 1, answered: nil), .take); XCTAssertEqual(ScreenShare.next(age: 5, answered: nil), .wait); XCTAssertEqual(ScreenShare.next(age: nil, answered: nil), .wait)
        XCTAssertEqual(ScreenShare.next(age: 90, answered: true), .take, "nothing has moved since"); XCTAssertEqual(ScreenShare.next(age: nil, answered: true), .wait, "the first one is on its way")
        XCTAssertEqual(ScreenShare.next(age: 90, answered: false), .over, "it ended without a word")
    }
    func testAPictureIsSmallEnoughToSend() async throws {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let noise = UIGraphicsImageRenderer(size: CGSize(width: 1400, height: 1000), format: format).image { c in
            for y in stride(from: 0, to: 1000, by: 4) { for x in stride(from: 0, to: 1400, by: 4) { UIColor(hue: .random(in: 0...1), saturation: 1, brightness: 1, alpha: 1).setFill(); c.fill(CGRect(x: x, y: y, width: 4, height: 4)) } }
        }
        let big = try XCTUnwrap(noise.jpegData(compressionQuality: 0.9)), said = try await ScreenShare.pack(big, at: Date(timeIntervalSince1970: 5))
        XCTAssertEqual(said["w"] as? Int, 1400); XCTAssertEqual(said["h"] as? Int, 1000); XCTAssertEqual(said["at"] as? Double, 5000)
        XCTAssertLessThan((said["image"] as? String ?? "").count, big.count)
        do { _ = try await ScreenShare.pack(Data([1, 2, 3]), at: Date()); XCTFail("not a picture") } catch {}
    }

    // MARK: Tapping in other apps

    func testTappingIsOffUntilYouSaySo() async {
        let d = UserDefaults.standard, keys = ["tapsOn", "tapsUntold", "controlOn"], was = keys.map { d.object(forKey: $0) }
        defer { for (k, v) in zip(keys, was) { d.set(v, forKey: k) } }
        d.removeObject(forKey: "tapsOn"); d.removeObject(forKey: "tapsUntold"); d.set(true, forKey: "controlOn")
        let control = DeviceControl()
        XCTAssertFalse(control.taps, "a helper from before doesn’t count"); XCTAssertFalse(control.lets)
        let said = await control.needed("Tap Send"); XCTAssertEqual(said, "off")
        control.setKeep(true); XCTAssertFalse(control.keep)
        control.heard(taps: true); XCTAssertTrue(control.taps); XCTAssertTrue(d.bool(forKey: "tapsOn"))
        control.heard(taps: false); XCTAssertFalse(control.taps, "the server said no")
        d.set(true, forKey: "tapsUntold"); control.heard(taps: true); XCTAssertFalse(control.taps, "what you chose here and it hasn’t heard yet goes first")
    }
    func testWhatThisDeviceOffers() {
        for word in ["music", "shortcut"] { XCTAssertTrue(DeviceTools.can.contains(word), word) }
        XCTAssertEqual(DeviceTools.can.contains("alarm"), Alarms.here); XCTAssertEqual(DeviceTools.can.contains("screen"), ScreenShare.can)
        for use in Use.allCases { XCTAssertFalse(use.what.isEmpty); XCTAssertNotNil(UIImage(systemName: use.icon), use.icon) }
        XCTAssertNil(UseState.absent("x").button); XCTAssertEqual(UseState.off.button, "Turn on")
    }
}

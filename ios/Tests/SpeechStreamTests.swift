import XCTest
@testable import Wingman

@MainActor
final class SpeechStreamTests: XCTestCase {
    func testMidUtteranceRouteChangeWithholdsFinalAndPreservesWords() throws {
        let v = Voice.shared
        let saved = (v.onCommand, v.onPartial, v.problem, v.unsent, SharedConfig.flowMode)
        let always = UserDefaults.standard.object(forKey: "alwaysListen")
        defer {
            v.stopListening()
            UserDefaults.standard.set(always, forKey: "alwaysListen")
            (v.onCommand, v.onPartial, v.problem, v.unsent) = (saved.0, saved.1, saved.2, saved.3)
            SharedConfig.flowMode = saved.4
        }
        UserDefaults.standard.set(false, forKey: "alwaysListen")
        v.unsent = nil
        v.onPartial = nil
        var received = [String]()
        v.onCommand = { text, _ in received.append(text) }
        SharedConfig.flowMode = false
        v.mode = .command
        XCTAssertTrue(v.recordingIsCurrent)
        v.hear("Please describe")
        SharedConfig.flowMode = true
        XCTAssertFalse(v.recordingIsCurrent)
        v.hear("Please describe a lake")
        v.talk() // Tapping again ends the turn without acquiring a microphone.
        XCTAssertTrue(received.isEmpty)
        XCTAssertEqual(try XCTUnwrap(v.unsent).text, "Please describe a lake")
        XCTAssertTrue(v.problem.contains("Nothing was sent"))
    }

    func testBlockedSpokenAttachmentKeepsOriginalAndFileTogether() throws {
        let hand = Hand(), voice = Voice.shared
        let before = (voice.unsent, Brain.shared.notice, SharedConfig.defaults.object(forKey: LocalAnswer.onKey))
        defer {
            voice.unsent = before.0
            Brain.shared.notice = before.1
            SharedConfig.defaults.set(before.2, forKey: LocalAnswer.onKey)
        }
        voice.unsent = nil
        SharedConfig.defaults.set(true, forKey: LocalAnswer.onKey)
        let target = Place.agent("fixture")
        let item = Handed(name: "draft", what: .text("One sample."))
        hand.add(item, to: target)
        XCTAssertTrue(hand.give("Read one", on: target, spoken: true, originalSpeech: "Read 1"))
        let draft = try XCTUnwrap(voice.unsent)
        XCTAssertEqual(draft.place, target)
        XCTAssertEqual(draft.text, "Read 1")
        XCTAssertEqual(hand.of(target), [item])
        XCTAssertFalse(hand.pending(target))
    }

    func testSpeechFailureNeverSendsThePartialCommand() {
        let v = Voice.shared, before = (v.onCommand, v.onPartial, v.problem, v.unsent)
        defer {
            (v.onCommand, v.onPartial, v.problem, v.unsent) = before
            v.stopListening()
        }
        var sent = false
        v.onPartial = nil
        v.onCommand = { _, _ in sent = true }
        v.mode = .command
        v.hear("send the proposal")
        v.onResult(nil, URLError(.timedOut))
        XCTAssertFalse(sent)
        XCTAssertEqual(v.unsent?.text, "send the proposal")
        XCTAssertTrue(v.problem.contains("Nothing was sent"))
    }

    func testVoiceCorrectionsBeforeDispatch() {
        XCTAssertNotNil(MiniRules.shared.holdCommand("Turn up the volume. Actually, stop."))
        XCTAssertNotNil(MiniRules.shared.holdCommand("Remind me to"))
        XCTAssertNil(MiniRules.shared.holdCommand("Remind me to check the volume"))
    }

    func testExtraPauseKeepsThoughtsTogetherAndStopFast() {
        var e = Endpointer()
        let t = Date()
        e.begin("read my calendar", at: t)
        XCTAssertFalse(e.finished(at: t + 1.4, extraPause: 1.1))
        XCTAssertTrue(e.finished(at: t + 2.1, extraPause: 1.1))
        e.begin("stop", at: t)
        XCTAssertTrue(e.finished(at: t + 0.55, extraPause: 1.1))
        XCTAssertTrue(Endpointer.keepListening("I want to", extraPause: 0))
        XCTAssertFalse(Endpointer.keepListening("stop", extraPause: 1.1))
    }

    func testRecognitionHintsIncludeMyTeamAndRespectTheLimit() {
        let phrases = Hints.withTeam(["Moss", "moss", "Bill\nMonday"], vocabulary: (1...120).map { "Person " + String($0) })
        XCTAssertEqual(phrases.count, 100)
        XCTAssertTrue(phrases.contains("Winglet Quick"))
        XCTAssertTrue(phrases.contains("Moss"))
        XCTAssertFalse(phrases.contains("moss"))
        XCTAssertFalse(phrases.contains("Bill\nMonday"))
    }

    func testSetupNeverEnablesHandsFreeFollowUp() {
        let now = Date()
        XCTAssertLessThan(Voice.followUpDeadline(setup: true, heard: "yes please", at: now), now)
        XCTAssertLessThan(Voice.followUpDeadline(setup: true, heard: "", at: now), now)
        XCTAssertGreaterThan(Voice.followUpDeadline(setup: false, heard: "read my calendar", at: now), now)
    }

    func testSentencesComeOutAsTheyFinish() {
        var feed = SentenceFeed()
        XCTAssertEqual(feed.add("It is 3"), [])
        XCTAssertEqual(feed.add(".5 degrees. Dr"), ["It is 3.5 degrees."])
        XCTAssertEqual(feed.add(". Lee called"), [], "a title is not the end of a sentence")
        XCTAssertEqual(feed.add("! Call back"), ["Dr. Lee called!"])
        XCTAssertEqual(feed.rest(), "Call back")
        XCTAssertEqual(SpeechText.sentences("1. Milk\n2. Eggs"), ["1. Milk", "2. Eggs"])
        XCTAssertEqual(SpeechText.sentences("See this.\n```\na. b. c.\n```\nDone."), ["See this.", "```\na. b. c.\n```", "Done."])
    }

    func testLongTextIsCutToFit() {
        let parts = SpeechText.chunks(String(repeating: "word ", count: 300))
        XCTAssertTrue(parts.count > 1 && parts.allSatisfy { $0.count <= 400 })
        XCTAssertEqual(parts.joined(separator: " ").split(separator: " ").count, 300, "nothing is lost")
        XCTAssertTrue(SpeechText.chunks(String(repeating: "x", count: 1500)).allSatisfy { $0.count <= 400 })
    }

    func testAnAnswerIsNeverSaidTwice() {
        var a = AnswerSpeech()
        XCTAssertEqual(a.stream("It is sunny. Take a "), ["It is sunny."])
        XCTAssertEqual(a.finish("It is sunny. Take a hat."), ["Take a hat."])
        var tool = AnswerSpeech()
        tool.alreadySaid("Opening it now.")
        XCTAssertEqual(tool.finish("Opening it now."), [])
        var plain = AnswerSpeech()
        XCTAssertEqual(plain.finish("Opening Calculator."), ["Opening Calculator."])
        XCTAssertEqual(plain.finish("On it."), [])
    }

    func testTextBeforeAToolIsDropped() {
        var a = AnswerSpeech()
        XCTAssertEqual(a.stream("Let me look"), [])
        a.workStarted()
        XCTAssertEqual(a.stream("You have two meetings. "), ["You have two meetings."])
        XCTAssertEqual(a.finish("You have two meetings."), [])
    }

    func testALongAnswerPointsToTheScreenOnce() {
        var a = AnswerSpeech()
        let text = (0..<30).map { "This is sentence number \($0). " }.joined()
        let said = a.stream(text)
        XCTAssertEqual(said.last, AnswerSpeech.more)
        XCTAssertLessThanOrEqual(said.dropLast().joined().count, AnswerSpeech.limit)
        XCTAssertEqual(a.finish(text), [])
    }

    func testTheEndOfACommand() {
        let t = Date(timeIntervalSince1970: 0)
        var e = Endpointer()
        e.begin(at: t)
        XCTAssertFalse(e.finished(at: t + 5), "nothing said yet")
        e.hear(0.5, at: t + 1)
        XCTAssertTrue(e.heard("open notes", at: t + 1))
        XCTAssertFalse(e.heard("open notes", at: t + 1.2), "unchanged words do not start the wait again")
        e.hear(0.01, at: t + 1.3)
        XCTAssertFalse(e.finished(at: t + 1.7), "a pause to think is not the end")
        XCTAssertTrue(e.finished(at: t + 1.86))
        _ = e.heard("open notes and", at: t + 1.2)
        XCTAssertFalse(e.finished(at: t + 2.4), "it clearly goes on")
        XCTAssertTrue(e.finished(at: t + 2.61))
    }

    func testPatienceFollowsTheWords() {
        XCTAssertEqual(Endpointer.patience("yes"), 0.5)
        XCTAssertEqual(Endpointer.patience("Go to my orders"), 0.85)
        for open in ["go to", "no wait", "text", "tell him", "open the", "show me what"] { XCTAssertEqual(Endpointer.patience(open), 1.6, open) }
    }

    func testWordsBeforeAPauseAreKept() {
        var h = HeardText()
        h.take("Hey wingman go to my", ended: false)
        h.take("Hey wing man go to my texts", ended: true)
        h.take("with", ended: false)
        h.take("with Matt", ended: false)
        XCTAssertEqual(h.text, "Hey wing man go to my texts with Matt")
        h.take("Hey wing man go to my texts with Matt", ended: true)
        XCTAssertEqual(h.text, "Hey wing man go to my texts with Matt", "the whole text again is not said twice")
        var more = HeardText()
        more.take("open notes", ended: true)
        more.take("open notes and write milk", ended: false)
        XCTAssertEqual(more.text, "open notes and write milk")
        var quiet = HeardText()
        quiet.take("go to my texts", ended: false)
        quiet.take("with", ended: false)
        XCTAssertEqual(quiet.text, "go to my texts with", "it can start again without saying so")
    }

    /// Two sentences that open alike are two sentences, however many words come at once.
    func testANewSentenceThatOpensLikeTheLastOne() {
        func said(_ sentences: [String], atOnce: Int) -> String {
            var h = HeardText()
            for s in sentences {
                let words = s.split(separator: " ")
                for n in stride(from: atOnce, to: words.count, by: atOnce) { h.take(words.prefix(n).joined(separator: " "), ended: false) }
                h.take(s, ended: true)
            }
            return h.text
        }
        for pair in [["I think we should go.", "I think we should wait until Friday."], ["The budget is four hundred.", "The budget is four thousand for the hall."]] {
            for n in 1...8 { XCTAssertEqual(said(pair, atOnce: n), pair.joined(separator: " "), "\(n) words at once") }
        }
    }

    func testACommandWithoutItsGreeting() {
        func command(_ parts: [(String, Bool)]) -> String? {
            var c = SpokenCommand(), woke = false
            for (text, ended) in parts { c.take(text, ended: ended); if !woke { woke = c.woken() != nil } }
            return woke ? c.text : nil
        }
        XCTAssertEqual(command([("Hey wing man open eBay", false)]), "open eBay")
        XCTAssertEqual(command([("Hey Wingman", false)]), "")
        XCTAssertEqual(command([("hey wingman", false), ("open eBay", false)]), "open eBay", "started over")
        XCTAssertEqual(command([("hey wingman", true), ("open", false), ("open eBay", false)]), "open eBay")
        XCTAssertEqual(command([("hey wingman", false), ("hey women open eBay", false)]), "open eBay", "the phrase was rewritten")
        XCTAssertEqual(command([("so then hey wingman", false), ("so then hey wingman tell Matt hey wingman is great", false)]), "tell Matt hey wingman is great")
        XCTAssertNil(command([("he was a wingman", false)]))
        var talk = SpokenCommand(after: "text Matt")
        talk.take("that I'm late", ended: false)
        XCTAssertEqual(talk.text, "text Matt that I'm late", "the microphone was replaced")
        var greeted = SpokenCommand()
        greeted.take("Hey wingman tell Matt hey wingman is great", ended: false)
        XCTAssertEqual(greeted.text, "tell Matt hey wingman is great")
    }

    /// The recognizer's last word, the timer and Cancel can all come at once.
    func testACommandIsHandedOverOnce() {
        let v = Voice.shared, before = (v.onCommand, v.onPartial), always = UserDefaults.standard.object(forKey: "alwaysListen")
        defer { (v.onCommand, v.onPartial) = before; UserDefaults.standard.set(always, forKey: "alwaysListen"); v.stopListening() }
        UserDefaults.standard.set(false, forKey: "alwaysListen")
        var sent: [String] = []
        v.onPartial = nil
        v.onCommand = { text, _ in sent.append(text) }
        v.mode = .command
        v.hear("open notes")
        v.hear("open notes please", final: true)
        v.hear("open notes please", final: true)
        XCTAssertEqual(sent, ["open notes please"])
        v.mode = .command
        v.hear("text math")
        v.cancelCommand()
        v.hear("text math", final: true)
        XCTAssertEqual(sent.count, 1, "Cancel sends nothing")
        v.mode = .command
        v.hear("Hey Wingman")
        XCTAssertEqual(v.transcript, "")
        v.cancelCommand()
        XCTAssertEqual(sent.count, 1, "a greeting alone sends nothing")
    }

    func testTheHeardToneIsAWave() {
        XCTAssertTrue(ServerVoice.isWave(Chime.wave))
        XCTAssertEqual(Chime.wave.count, 44 + 2 * 1323)
    }

    func testJobStepsInBothShapes() throws {
        let new = try XCTUnwrap(Brain.JobStep(["type": "step", "qid": 7, "kind": "tool", "text": "Reading", "ts": 2000.0]))
        XCTAssertEqual(new.kind, "tool"); XCTAssertEqual(new.at, Date(timeIntervalSince1970: 2))
        let old = try XCTUnwrap(Brain.JobStep(["type": "step", "qid": 7, "text": "Reading"]))
        XCTAssertEqual(old.kind, "step")
        XCTAssertNil(Brain.JobStep(["type": "step", "task": 7, "text": "Reading"]))
    }

    func testOnlyAWaveIsPlayed() {
        XCTAssertFalse(ServerVoice.isWave(Data("{\"error\":\"not ready\"}".utf8)))
        XCTAssertTrue(ServerVoice.isWave(Data("RIFF".utf8) + Data(count: 60)))
    }

    func testCuttingIn() {
        let answer = "The quiet one is down to seven hundred dollars this week."
        XCTAssertEqual(Interruption.heard("the quiet one is down to seven", over: answer), .none, "its own voice")
        XCTAssertEqual(Interruption.heard("the quiet one is down stop", over: answer), .hush)
        XCTAssertEqual(Interruption.heard("the quiet one is down hey wingman what about the other", over: answer), .wake)
        XCTAssertEqual(Interruption.heard("quiet", over: answer), .none, "it says that word itself")
        XCTAssertEqual(Interruption.heard("your stop is live", over: "Your shop is live."), .none, "a word of its own, heard wrong")
        XCTAssertEqual(Interruption.heard("hey wingman is ready", over: "Hey, Wingman is ready."), .none)
        XCTAssertEqual(Interruption.heard("stop it went out this morning to maria", over: "It went out this morning to Maria."), .none, "said long ago in this stretch")
    }
}

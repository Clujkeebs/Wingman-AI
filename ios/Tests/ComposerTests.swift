import XCTest
import SwiftUI
@testable import Wingman

final class ComposerTests: XCTestCase {
    @MainActor func testWaitLivesOnlyOnItsUnansweredTurn() {
        var one = Brain.Request(id: "a", text: "One", codex: false)
        var two = Brain.Request(id: "b", text: "Two", codex: false)
        one.here = "Small"; one.progress = "Loading Small"
        two.progress = "Checking message"
        XCTAssertEqual(one.waitingLabel, "Loading Small")
        XCTAssertEqual(two.waitingLabel, "Checking message")
        one.reply = "First words"
        XCTAssertNil(one.waitingLabel)
        two.uncertain = true
        XCTAssertNil(two.waitingLabel)
        one.reply = ""; one.finished = true
        XCTAssertNil(one.waitingLabel)
        let still = WingMotion(nil)
        XCTAssertEqual(still.lift, WingMotion(0.4).lift, accuracy: 0.001)
        XCTAssertEqual(WingMotion(0).lift, WingMotion(1.6).lift, accuracy: 0.001)
        XCTAssertGreaterThan(WingMotion(0.8).lift, WingMotion(0).lift)
        for i in 0...96 {
            let f = WingMotion(Double(i) / 60)
            let angle = abs(f.bank) * Double.pi / 180
            let box = CGFloat(cos(angle) + sin(angle)) * 17 * (11.0 / 28.0)
            XCTAssertLessThanOrEqual(f.lift + box, 9)
            XCTAssertLessThanOrEqual(abs(f.drift - f.lift) + box, 14)
            XCTAssertEqual(still.bank, 0)
            XCTAssertEqual(still.drift, 0)
            XCTAssertLessThanOrEqual(f.lift + 17 * (0.5 - 4.0/28.0), 9)
            XCTAssertLessThanOrEqual(5.5 + (f.trail + 1.5) / (2 * CGFloat(2).squareRoot()), 9)
        }
    }
    @MainActor func testK01K02K03K08NativeEditorSelectionAndRepeat() throws {
        let editor = MessageEditor()
        var sent = [String]()
        editor.submit = { sent.append(editor.text) }
        editor.text = "test"
        XCTAssertTrue(editor.returnDown([]))
        XCTAssertTrue(editor.returnDown([]))
        XCTAssertEqual(sent, ["test"])
        editor.releaseReturn()
        editor.text = "abCDxy"
        editor.selectedRange = NSRange(location: 2, length: 2)
        XCTAssertTrue(editor.returnDown(.shift))
        XCTAssertTrue(editor.returnDown(.shift))
        XCTAssertEqual(editor.text, "ab\nxy")
        XCTAssertEqual(editor.selectedRange.location, 3)
        editor.releaseReturn()
        editor.text = "first"
        editor.selectedRange = NSRange(location: 5, length: 0)
        XCTAssertTrue(editor.returnDown(.shift))
        editor.insertText("second")
        XCTAssertEqual(editor.text, "first\nsecond")
        XCTAssertEqual(sent.count, 1)
        editor.releaseReturn()
        XCTAssertTrue(editor.returnDown(.command))
        XCTAssertEqual(sent.last, "first\nsecond")
    }

    @MainActor func testK04K07K10K12EventIntent() {
        XCTAssertEqual(ComposerIntent.key([], marked: true), .system)
        XCTAssertEqual(ComposerIntent.key([.command, .shift], marked: false), .system)
        XCTAssertEqual(ComposerIntent.key(.alternate, marked: false), .system)
        XCTAssertEqual(ComposerIntent.key(.control, marked: false), .system)
        XCTAssertEqual(ComposerIntent.key(.shift, marked: false), .newline)
        XCTAssertFalse(ComposerIntent.ready(" \n ", files: false, busy: false))
        XCTAssertTrue(ComposerIntent.ready("", files: true, busy: false))
        XCTAssertFalse(ComposerIntent.ready("note", files: true, busy: true))
    }

    @MainActor func testK05K06K08RealDockNeverSendsFromTextChanges() async throws {
        // Host the actual shared control, including its binding and delivery closure.
        var draft = "restored\n"
        var sent = [String]()
        var spoken = 0
        let dock = Dock(prompt: "Test", hint: "Message", typed: Binding(get: { draft }, set: { draft = $0 }),
                        typing: .constant(false), talk: { spoken += 1 }, cancel: {}, stop: {},
                        send: { sent.append(draft); draft = "" }) { EmptyView() }
        let host = UIHostingController(rootView: dock.environmentObject(Brain.shared)
            .environmentObject(Voice.shared).environmentObject(Relay.shared).frame(width: 348))
        host.safeAreaRegions = []
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = host
        window.isHidden = false
        defer { window.isHidden = true }
        host.view.layoutIfNeeded()
        func find(_ view: UIView) -> MessageEditor? {
            if let editor = view as? MessageEditor { return editor }
            for child in view.subviews { if let editor = find(child) { return editor } }
            return nil
        }
        for _ in 0..<40 {
            window.layoutIfNeeded()
            if let field = find(host.view), field.bounds.width > 0 { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        let field = try XCTUnwrap(find(host.view))
        XCTAssertEqual(field.text, "restored\n")
        field.text = "one\n two\n"
        field.delegate?.textViewDidChange?(field)
        XCTAssertEqual(draft, "one\n two\n")
        XCTAssertTrue(sent.isEmpty)
        XCTAssertTrue(field.returnDown([]))
        field.releaseReturn()
        field.submit?()
        XCTAssertEqual(sent, ["one\n two\n"])
        XCTAssertEqual(spoken, 0)
        XCTAssertGreaterThan(field.bounds.width, 0)
        XCTAssertLessThan(field.bounds.width, 380)
    }

    @MainActor func testStopOnlyAffectsTheForegroundTurn() {
        let brain = Brain()
        brain.requests = [.init(id: "latest", text: "two", codex: false, task: 12, here: "Screen"),
                          .init(id: "older", text: "one", codex: false, task: 11, here: "Device tools")]
        brain.stop()
        XCTAssertTrue(brain.requests[0].failed)
        XCTAssertTrue(brain.requests[1].running)
        brain.handle(["type": "done", "task": 12, "ok": true, "say": "late"])
        XCTAssertEqual(brain.requests[0].reply, "Stopped.")
        brain.cancelCurrent()
        XCTAssertFalse(brain.requests[1].running)
    }

    @MainActor func testQ01IdentitySurvivesReconnect() {
        func ask(_ id: String) -> Question {
            Question(id: id, from: "Scout", agent: nil, text: "Proceed?", detail: "", yes: "Yes", no: "No", accept: {}, refuse: {})
        }
        XCTAssertEqual(Question.unique([ask("a1"), ask("a1"), ask("a2")]).map(\.id), ["a1", "a2"])
    }

    @MainActor func testK09K11U03AccountScopedRecoveryHasNoAutomaticSend() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let writer = DraftBook(directory: root)
        let name = UUID().uuidString
        writer.words = [.wingman: "paste\n", .agent("writer"): "new\n", .group("team"): "👋"]
        writer.remember(NSRange(location: 1, length: 1), at: .wingman)
        XCTAssertEqual(writer.selection(at: .wingman, in: "paste\n"), NSRange(location: 1, length: 1))
        XCTAssertEqual(writer.selection(at: .wingman, in: "👋"), NSRange(location: 2, length: 0))
        for cluster in ["👋🏾", "e\u{301}", "👨‍👧", "🇺🇸"] {
            let end = (cluster as NSString).length
            writer.remember(NSRange(location: 1, length: 0), at: .wingman)
            XCTAssertEqual(writer.selection(at: .wingman, in: cluster), NSRange(location: end, length: 0))
            writer.remember(NSRange(location: 0, length: 1), at: .wingman)
            XCTAssertEqual(writer.selection(at: .wingman, in: cluster), NSRange(location: end, length: 0))
            writer.remember(NSRange(location: 0, length: end), at: .wingman)
            XCTAssertEqual(writer.selection(at: .wingman, in: cluster), NSRange(location: 0, length: end))
        }
        XCTAssertTrue(writer.begin(name, place: .agent("writer"), text: "old\n"))
        XCTAssertFalse(writer.begin(name, place: .agent("writer"), text: "changed"))
        XCTAssertTrue(writer.visible.isEmpty)
        let again = DraftBook(directory: root)
        XCTAssertEqual(again.words[.wingman], "paste\n")
        XCTAssertEqual(again.words[.agent("writer")], "new\n")
        XCTAssertEqual(again.words[.group("team")], "👋")
        XCTAssertEqual(again.visible.first?.text, "old\n")
        XCTAssertEqual(again.visible.first?.id, name)
        XCTAssertTrue(DraftBook(directory: root.appendingPathComponent("other")).visible.isEmpty)
        again.finish(name)
        XCTAssertTrue(DraftBook(directory: root).visible.isEmpty)
        XCTAssertEqual(again.words[.agent("writer")], "new\n")
    }

    @MainActor func testU03AddingDraftStoragePreservesDisposableProfile() throws {
        let fm = FileManager.default
        let root = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? fm.removeItem(at: root) }
        let history = root.appendingPathComponent("said.json")
        let model = root.appendingPathComponent("Models/existing.gguf")
        let preferences = root.appendingPathComponent("settings.plist")
        let agent = root.appendingPathComponent("agent.json")
        let folder = root.appendingPathComponent("MessageDrafts/fixture")
        try fm.createDirectory(at: model.deletingLastPathComponent(), withIntermediateDirectories: true)
        // Sentinel bytes only. This fixture does not run an inference or touch the installed models.
        try Data("existing model sentinel".utf8).write(to: model)
        try PropertyListEncoder().encode(["theme": "dusk"]).write(to: preferences)
        try JSONEncoder().encode(["slug": "writer", "name": "Writer", "status": "idle"]).write(to: agent)
        let line = SaidHere.Line(id: "one", text: "Make a list", reply: "One item", here: "Winglet",
                                 failed: false, at: Date(timeIntervalSince1970: 1000), ended: nil)
        SaidHere.keep([line], history)
        let files = [history, model, preferences, agent]
        let before = try files.map { try Data(contentsOf: $0) }
        var draft: DraftBook? = DraftBook(directory: folder)
        draft?.words = [.agent("writer"): "unfinished\n"]
        draft = nil
        let reopened = DraftBook(directory: folder)
        XCTAssertEqual(reopened.words[.agent("writer")], "unfinished\n")
        let restored = try JSONDecoder().decode([String: String].self, from: Data(contentsOf: agent))
        XCTAssertEqual(AgentItem(restored)?.slug, "writer")
        XCTAssertEqual(SaidHere.read(history), [line])
        XCTAssertEqual(try files.map { try Data(contentsOf: $0) }, before)
        reopened.erase()
        XCTAssertEqual(try files.map { try Data(contentsOf: $0) }, before)
    }

    @MainActor func testK09FileReceiptIsRecoverableAfterRestart() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let writer = DraftBook(directory: root)
        let id = UUID().uuidString
        let source = Data("apples,3".utf8)
        let things = [Handed(name: "order.csv", what: .file(source)), Handed(name: "Notes", what: .text("exact\n"))]
        XCTAssertTrue(writer.begin(id, place: .wingman, text: "", mode: "Files", attachments: things))
        writer.hold(id)
        let again = DraftBook(directory: root)
        let turn = try XCTUnwrap(again.visible.first)
        let restored = try again.attachments(turn)
        XCTAssertEqual(restored.map(\.name), things.map(\.name))
        XCTAssertEqual(restored.map(\.what), things.map(\.what))
        again.finish(id)
        XCTAssertTrue(try FileManager.default.contentsOfDirectory(atPath: root.path).isEmpty)
    }

    @MainActor func testChoiceFromPreviousAccountCannotSubmitOrCloseCurrentQuestion() async {
        let delivery = ChoiceDelivery()
        var current = false
        var sent = 0, closed = 0, refreshed = 0
        let stale = delivery.send(key: "same", choice: "Blue", isCurrent: { current },
                                  deliver: { _ in sent += 1; return true },
                                  done: { closed += 1 }, refresh: { refreshed += 1 })
        XCTAssertNil(stale)
        XCTAssertEqual(sent, 0)
        current = true
        let active = delivery.send(key: "same", choice: "Blue", isCurrent: { current },
                                   deliver: { _ in
                                       sent += 1
                                       current = false
                                       await Task.yield()
                                       return true
                                   }, done: { closed += 1 }, refresh: { refreshed += 1 })
        await active?.value
        XCTAssertEqual(sent, 1)
        XCTAssertEqual(closed, 0)
        XCTAssertEqual(refreshed, 0)
        XCTAssertTrue(delivery.busy.isEmpty)
        XCTAssertNil(delivery.errors["same"])
    }

    @MainActor func testQ02FailedPickStaysOpenAndRetryKeepsTheOriginalReference() async {
        let delivery = ChoiceDelivery()
        var sent = [String](), closed = 0
        let first = delivery.send(key: "a", choice: "Blue", deliver: { ref in
            sent.append(ref); throw URLError(.timedOut)
        }, done: { closed += 1 }, refresh: {})
        XCTAssertNil(delivery.send(key: "a", choice: "Blue", deliver: { _ in true }, done: {}, refresh: {}))
        await first?.value
        XCTAssertEqual(closed, 0)
        XCTAssertNotNil(delivery.errors["a"])
        await delivery.send(key: "a", choice: "Blue", deliver: { ref in
            sent.append(ref); return true
        }, done: { closed += 1 }, refresh: {})?.value
        XCTAssertEqual(closed, 1)
        XCTAssertEqual(sent.count, 2)
        XCTAssertEqual(sent.first, sent.last)
    }
}

#if DEBUG
/// Real inbox and scroll coordinator with a fixed safe-area budget. No device keyboard simulation.
@MainActor private final class ApprovalScroll: ObservableObject {
    @Published var position = ScrollPosition(edge: .bottom)
}

@MainActor private final class ApprovalFrames {
    var values: [String: [CGRect]] = [:]
}

private struct ApprovalTranscript: View {
    let items: [Question]
    let measure: (CGRect) -> Void
    @ObservedObject var scroll: ApprovalScroll

    var body: some View {
        ScrollView {
            VStack {
                Color.clear.frame(height: 600)
                QuestionInbox(questions: items)
                    .onGeometryChange(for: CGRect.self) { $0.frame(in: .named("approval-window")) } action: { measure($0) }
                    .id(QuestionInbox.Target.heading)
            }.scrollTargetLayout().padding(.horizontal, 16)
        }
        .defaultScrollAnchor(.bottom).scrollPosition($scroll.position)
        .modifier(ChatPosition(position: $scroll.position, newest: nil, questions: items.map(\.id)))
        .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 128) }
        .safeAreaInset(edge: .bottom, spacing: 0) { Color.clear.frame(height: 78) }
        .coordinateSpace(name: "approval-window")
    }
}

final class NativeSendTests: XCTestCase {
    @MainActor private func waitFor(_ ready: () -> Bool) async throws {
        for _ in 0..<100 {
            if ready() { return }
            try await Task.sleep(for: .milliseconds(20))
        }
        XCTFail("Timed out waiting for native delivery")
        throw URLError(.timedOut)
    }

    @MainActor private func camera(_ root: URL) -> Brain {
        let b = Brain()
        b.testBook = DraftBook(directory: root)
        b.testCamera = { nil }
        b.testPost = { path, _ in
            XCTFail("Unexpected POST to \(path)")
            throw URLError(.notConnectedToInternet)
        }
        XCTAssertFalse(Fixture.on || LocalAnswer.on || ScreenLink.covered)
        return b
    }

    @MainActor func testFinalRetractionPrecedesCaptureAndDelivery() async {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        var captures = 0
        b.testCamera = { captures += 1; return nil }
        for text in ["Remind me to call Jo, cancel that", "Start a timer. Scratch that", "Open Maps, wait"] {
            XCTAssertFalse(b.submitEditor(text, original: text, codex: false, jpeg: nil))
            XCTAssertFalse(b.notice.isEmpty)
        }
        await Task.yield()
        XCTAssertEqual(captures, 0)
        XCTAssertTrue(b.requests.isEmpty)
        XCTAssertEqual(b.testBook?.visible.count, 0)
        XCTAssertNil(MiniRules.shared.withdrawn("Remind me to cancel my subscription"))
    }

    @MainActor func testLocalSecondMessageQueuesWithoutCancellingFirst() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        b.testCamera = nil
        let settings = SharedConfig.defaults, models = LocalModels.shared
        let keys = [LocalAnswer.onKey, LocalAnswer.computerKey, "useChatGPT", "flowMode", "localModel"]
        let saved = keys.map { settings.object(forKey: $0) }
        let choice = models.chosen, states = models.states
        defer {
            models.pretend(states); models.chosen = choice
            for (key, value) in zip(keys, saved) {
                if let value { settings.set(value, forKey: key) } else { settings.removeObject(forKey: key) }
            }
        }
        models.pretend([MiniRules.model: .ready, MiniRules.quick: .ready])
        LocalAnswer.chooseDevice("")
        var starts = 0, allowFirst = false
        b.testQuestion = { _, _ in
            starts += 1
            if starts == 1 {
                while !allowFirst { try await Task.sleep(for: .milliseconds(10)) }
                return "It is possible to lose money."
            }
            return "A trade depends on the players involved."
        }
        defer { allowFirst = true; b.cancelCurrent() }
        let first = "Can i make money in NFTs."
        XCTAssertTrue(b.submitEditor(first, original: first, codex: false, jpeg: nil))
        try await waitFor { starts == 1 }
        let a = try XCTUnwrap(b.requests.first?.id)
        let side = "Is an NBA 2K trade always fair?"
        XCTAssertTrue(b.submitEditor(side, original: side, codex: false, jpeg: nil))
        let second = try XCTUnwrap(b.requests.first?.id)
        XCTAssertNotEqual(a, second)
        XCTAssertEqual(starts, 1)
        XCTAssertTrue(b.requests.contains(where: { $0.id == a && !$0.finished }))
        b.cancelCurrent(only: second)
        allowFirst = true
        try await waitFor { b.requests.first(where: { $0.id == a })?.finished == true }
        XCTAssertEqual(b.requests.first(where: { $0.id == a })?.failed, false)
        XCTAssertEqual(b.requests.first(where: { $0.id == second })?.failed, true)
        XCTAssertEqual(starts, 1)
    }

    @MainActor func testRestoredLocalDraftIsNotAReceiptOrAQueuedAction() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let first = DraftBook(directory: root)
        let id = UUID().uuidString
        XCTAssertTrue(first.begin(id, place: .wingman, text: "My private question", mode: "On-device request"))
        let after = DraftBook(directory: root)
        XCTAssertEqual(after.visible.map(\.id), [id])
        XCTAssertEqual(after.visible.first?.mode, "On-device request")
        XCTAssertEqual(after.visible.first?.text, "My private question")
    }


    @MainActor func testServerReadinessCannotSilentlyOptIntoWinglet() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        b.testCamera = nil
        let models = LocalModels.shared, feed = HomeFeed.shared
        let states = models.states, selected = models.chosen, needed = feed.needsAi
        let saved = SharedConfig.defaults.object(forKey: "localModel")
        defer {
            feed.needsAi = needed
            models.pretend(states); models.chosen = selected
            if let saved { SharedConfig.defaults.set(saved, forKey: "localModel") }
            else { SharedConfig.defaults.removeObject(forKey: "localModel") }
        }
        models.pretend([MiniRules.model: .ready])
        models.chosen = MiniRules.model
        feed.needsAi = true
        XCTAssertTrue(LocalAnswer.ready)
        var localCalls = 0, paths = [String]()
        b.testQuestion = { _, _ in localCalls += 1; return "Unexpected device reply." }
        b.testPost = { path, _ in
            paths.append(path)
            throw URLError(.notConnectedToInternet)
        }
        let question = "Can i make money in NFTs."
        let original = "  " + question + "  "
        // The fixture uses a separate DraftBook and mocks the selected remote route.
        XCTAssertTrue(b.submitEditor(question, original: original, codex: false, jpeg: nil))
        try await waitFor { b.requests.first?.finished == true }
        XCTAssertEqual(paths, ["/v1/say-bound?json=1"])
        XCTAssertEqual(localCalls, 0)
        XCTAssertEqual(b.requests.first?.failed, true)
        XCTAssertEqual(DraftBook(directory: root).visible.first?.text, original)
        XCTAssertFalse(LocalAnswer.on)
    }

    @MainActor func testLocalCodeDraftUsesTextOnlyAndNeverRunsOrPublishes() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        b.testCamera = nil
        let settings = SharedConfig.defaults, models = LocalModels.shared
        let keys = [LocalAnswer.onKey, LocalAnswer.computerKey, "useChatGPT", "flowMode", "localModel"]
        let saved = keys.map { settings.object(forKey: $0) }
        let choice = models.chosen, states = models.states
        defer {
            models.pretend(states); models.chosen = choice
            for (key, value) in zip(keys, saved) {
                if let value { settings.set(value, forKey: key) } else { settings.removeObject(forKey: key) }
            }
        }
        models.pretend([MiniRules.model: .ready, MiniRules.quick: .ready])
        LocalAnswer.chooseDevice(MiniRules.model)
        var calls = 0
        let question = "Code a Python function to reverse a list"
        b.testQuestion = { turns, model in
            calls += 1
            XCTAssertEqual(turns.first?.text, LocalAnswer.codeRules)
            XCTAssertEqual(turns.last?.text, question)
            XCTAssertEqual(model.id, MiniRules.model)
            return "def reverse(items): return items[::-1]"
        }
        XCTAssertTrue(b.submitEditor(question, original: question, codex: false, jpeg: nil))
        try await waitFor { b.requests.first?.finished == true }
        let reply = try XCTUnwrap(b.requests.first)
        XCTAssertTrue(reply.codeOnly && reply.draftOnly)
        XCTAssertFalse(reply.failed)
        XCTAssertEqual(reply.reply, "def reverse(items): return items[::-1]")
        let line = try XCTUnwrap(reply.line)
        XCTAssertTrue(Brain.Request(line).codeOnly)
        let action = "Write a Python script and run it"
        XCTAssertTrue(b.submitEditor(action, original: action, codex: false, jpeg: nil))
        try await waitFor { b.requests.count == 2 && b.requests.first?.finished == true }
        XCTAssertEqual(b.requests.first?.failed, true)
        XCTAssertEqual(calls, 1)
        XCTAssertThrowsError(try LocalAnswer.codeDraft("I ran the tests."))
        XCTAssertThrowsError(try LocalAnswer.codeDraft(#"{"do":"run","steps":[]}"#))
    }

    @MainActor func testDeviceQuestionUsesTextOnceAndLiveQueryRequiresApproval() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        b.testCamera = nil
        let settings = SharedConfig.defaults, models = LocalModels.shared
        let keys = [LocalAnswer.onKey, LocalAnswer.computerKey, "useChatGPT", "flowMode", "localModel"]
        let saved = keys.map { settings.object(forKey: $0) }
        let choice = models.chosen, states = models.states
        defer {
            models.pretend(states); models.chosen = choice
            for (key, value) in zip(keys, saved) {
                if let value { settings.set(value, forKey: key) } else { settings.removeObject(forKey: key) }
            }
        }
        models.pretend([MiniRules.model: .ready, MiniRules.quick: .ready])
        LocalAnswer.chooseDevice("")
        let question = "Can i make money in NFTs."
        var generations = 0
        b.testQuestion = { turns, model in
            generations += 1
            XCTAssertEqual(turns.first?.text, LocalAnswer.questionRules)
            XCTAssertEqual(turns.last?.text.lowercased(), question.lowercased())
            XCTAssertEqual(model.id, MiniRules.model)
            return "A sale can lose money after fees."
        }
        XCTAssertTrue(b.submitEditor(question, original: question, codex: false, jpeg: nil))
        try await waitFor { b.requests.first?.finished == true }
        let initial = try XCTUnwrap(b.requests.first)
        XCTAssertEqual(initial.reply, "A sale can lose money after fees.")
        XCTAssertTrue(initial.canCheckSources)
        XCTAssertFalse(initial.failed || initial.draftOnly || initial.needsModel || initial.onComputer)
        XCTAssertNil(initial.sources)
        XCTAssertEqual(generations, 1)
        let live = "What are NFTs worth right now?"
        XCTAssertTrue(b.submitEditor(live, original: live, codex: false, jpeg: nil))
        try await waitFor { b.requests.count == 2 && b.requests.first?.finished == true }
        let second = try XCTUnwrap(b.requests.first)
        XCTAssertTrue(second.failed && second.needsWeb && second.canCheckSources)
        XCTAssertFalse(second.needsModel)
        XCTAssertNil(second.sources)
        XCTAssertNotEqual(initial.id, second.id)
        XCTAssertEqual(generations, 1)

        let book = try XCTUnwrap(b.testBook)
        XCTAssertEqual(book.visible.map(\.id), [second.id])
        XCTAssertTrue(book.recoverable(at: .wingman, turns: b.requests).isEmpty)
        // A dismissed search must be recoverable once its inline control leaves.
        XCTAssertEqual(book.recoverable(at: .wingman, turns: [initial, second]).map(\.id), [second.id])
        var displayed = second
        let source = try XCTUnwrap(Research.Source(["title":"Explanation", "url":"https://en.wikipedia.org/?curid=7", "detail":"Example"]))
        displayed.sources = Research.Result(index: .reference, query: "NFTs", sources: [source])
        XCTAssertTrue(book.recoverable(at: .wingman, turns: [initial, displayed]).isEmpty)
        displayed.uncertain = true
        XCTAssertEqual(book.recoverable(at: .wingman, turns: [displayed]).map(\.id), [second.id])
        XCTAssertEqual(DraftBook(directory: root).visible.first?.text, live)
        XCTAssertEqual(book.recoverable(at: .wingman, turns: []).map(\.id), [second.id])
        let access = "Can you use the internet?"
        XCTAssertTrue(b.submitEditor(access, original: access, codex: false, jpeg: nil))
        try await waitFor { b.requests.count == 3 && b.requests.first?.finished == true }
        let help = try XCTUnwrap(b.requests.first)
        XCTAssertFalse(help.failed || help.needsWeb || help.needsModel || help.onComputer)
        XCTAssertTrue(help.canCheckSources && help.reply.contains("Check sources"))
        XCTAssertNil(help.sources)
        XCTAssertEqual(book.visible.map(\.id), [second.id])
        XCTAssertEqual(generations, 1)
    }

    @MainActor func testRefusedVoiceRequestStaysEditableWithoutSending() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root), v = Voice.shared
        b.testCamera = nil
        let saved = (v.unsent, v.problem, SharedConfig.useChatGPT, SharedConfig.defaults.object(forKey: LocalAnswer.onKey))
        defer {
            v.unsent = saved.0
            v.problem = saved.1
            SharedConfig.useChatGPT = saved.2
            SharedConfig.defaults.set(saved.3, forKey: LocalAnswer.onKey)
        }
        // A stale server-only advice preference cannot override a private selection.
        SharedConfig.useChatGPT = true
        SharedConfig.defaults.set(true, forKey: LocalAnswer.onKey)
        v.unsent = nil
        v.submitRoot("Explain NFTs", original: "Explain N F Ts", changed: true, others: [], brain: b)
        XCTAssertTrue(b.requests.isEmpty)
        XCTAssertTrue(DraftBook(directory: root).visible.isEmpty)
        let draft = try XCTUnwrap(v.unsent)
        XCTAssertEqual(draft.text, "Explain N F Ts")
        XCTAssertEqual(draft.place, .wingman)
        XCTAssertTrue(v.takeUnsent(draft))
        XCTAssertFalse(v.takeUnsent(draft))
    }

    @MainActor func testSpokenTimeoutKeepsOneOriginalAndNeverReplays() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root), v = Voice.shared
        b.testCamera = nil
        let saved = (v.unsent, SharedConfig.useChatGPT)
        defer { v.unsent = saved.0; SharedConfig.useChatGPT = saved.1 }
        v.unsent = nil
        SharedConfig.useChatGPT = false
        let original = "Explain N F Ts", corrected = "Explain NFTs"
        var refs = [String]()
        b.testPost = { path, body in
            XCTAssertEqual(path, "/v1/say-bound?json=1")
            XCTAssertEqual(body["text"] as? String, corrected)
            XCTAssertEqual(body["source"] as? String, "voice")
            XCTAssertEqual(body["heard"] as? String, original)
            XCTAssertEqual(body["others"] as? [String], ["Explain NFT"])
            refs.append(try XCTUnwrap(body["ref"] as? String))
            throw URLError(.timedOut)
        }
        v.submitRoot(corrected, original: original, changed: true, others: ["Explain NFT"], brain: b)
        try await waitFor { b.requests.first?.uncertain == true }
        await b.recover()
        let reloaded = DraftBook(directory: root)
        let item = try XCTUnwrap(reloaded.visible.first)
        XCTAssertEqual(reloaded.visible.count, 1)
        XCTAssertEqual(item.text, original)
        XCTAssertFalse(item.rejected)
        XCTAssertEqual(refs, [item.id])
        XCTAssertEqual(b.requests.map { $0.id }, [item.id])
        XCTAssertNil(v.unsent)
    }

    @MainActor func testEditorKeepsRejectedAdviceThenSubmitsOnce() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        let book = try XCTUnwrap(b.testBook)
        let photo = Data([1, 9, 8])
        let original = " \tHey Wingman! \n"
        book.words[.wingman] = original
        var posts = 0
        b.testPost = { path, payload in
            posts += 1
            XCTAssertEqual(path, "/v1/codex/ask-once")
            XCTAssertEqual(payload["jpeg"] as? String, photo.base64EncodedString())
            throw URLError(.timedOut)
        }
        for _ in 0..<2 {
            XCTAssertFalse(b.submitEditor("Hey Wingman!", original: original, codex: true, jpeg: photo))
            XCTAssertTrue(b.requests.isEmpty)
            XCTAssertTrue(book.visible.isEmpty)
            let restored = DraftBook(directory: root)
            XCTAssertTrue(restored.visible.isEmpty)
            XCTAssertEqual(restored.words[.wingman], original)
            XCTAssertEqual(posts, 0)
        }
        let edited = " \tExplain  \n"
        book.words[.wingman] = edited
        XCTAssertTrue(b.submitEditor("Explain", original: edited, codex: true, jpeg: photo))
        try await waitFor { b.requests.first?.uncertain == true }
        let pending = DraftBook(directory: root).visible
        XCTAssertEqual(pending.count, 1)
        XCTAssertEqual(pending.first?.text, edited)
        XCTAssertEqual(pending.first?.photos, [photo])
        XCTAssertEqual(pending.first?.id, b.requests.first?.id)
        XCTAssertEqual(pending.first?.rejected, false)
        XCTAssertEqual(posts, 1)
    }

    @MainActor func testEditorStopOnlyRetiresThePendingCapture() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        XCTAssertTrue(b.submitEditor("Describe", original: " Describe ", codex: false, jpeg: nil))
        let first = try XCTUnwrap(b.requests.first)
        XCTAssertTrue(first.capturing)
        XCTAssertTrue(b.submitEditor("stop", original: "stop", codex: false, jpeg: nil))
        try await waitFor { b.requests.first?.finished == true }
        XCTAssertEqual(b.requests.map(\.id), [first.id])
        XCTAssertEqual(DraftBook(directory: root).visible.map(\.id), [first.id])
    }

    @MainActor func testStaleServerDoesNotRetryOnLegacyEndpoint() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        let words = "Describe this label"
        b.testCamera = { Data([7, 2, 9]) }
        var paths = [String]()
        b.testPost = { path, _ in
            paths.append(path)
            throw SharedConfig.APIError.said("Unknown endpoint")
        }
        XCTAssertEqual(b.submitDraft(words, original: words, place: .wingman), .pending)
        try await waitFor { b.requests.first?.uncertain == true }
        XCTAssertEqual(paths, ["/v1/say-bound?json=1"])
        XCTAssertEqual(b.requests.first?.uncertain, true)
        XCTAssertEqual(DraftBook(directory: root).visible.first?.text, words)
    }

    @MainActor func testCameraKeepsOriginalRefUntilOneResult() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        let bytes = Data([7, 2, 9]), words = "Describe this blue label"
        var calls = [String](), frames = 0
        var resume: CheckedContinuation<Data?, Never>?
        defer { resume?.resume(returning: nil) }
        b.testCamera = {
            frames += 1
            return await withCheckedContinuation { resume = $0 }
        }
        b.testPost = { path, body in
            XCTAssertEqual(path, "/v1/say-bound?json=1")
            XCTAssertEqual(body["pictures"] as? [String], [bytes.base64EncodedString()])
            calls.append(try XCTUnwrap(body["ref"] as? String))
            return ["ok": true, "task": 42, "say": "Blue"]
        }
        XCTAssertEqual(b.submitDraft(words, original: words + "\n", place: .wingman), .pending)
        let ref = try XCTUnwrap(DraftBook(directory: root).visible.first?.id)
        XCTAssertEqual(b.requests.map(\.id), [ref])
        XCTAssertTrue(b.requests[0].capturing)
        try await waitFor { resume != nil }
        XCTAssertEqual(b.say(words, reference: ref), .pending)
        XCTAssertTrue(calls.isEmpty)
        XCTAssertEqual(DraftBook(directory: root).visible.first?.text, words + "\n")
        resume?.resume(returning: bytes)
        resume = nil
        try await waitFor { b.requests.first?.finished == true }
        b.handle(["type": "done", "task": 42, "ok": true, "say": "Late"])
        XCTAssertEqual(frames, 1)
        XCTAssertEqual(calls, [ref])
        XCTAssertEqual(b.requests.map(\.reply), ["Blue"])
        XCTAssertTrue(DraftBook(directory: root).visible.isEmpty)
    }

    @MainActor func testMissingCameraAndStopPreserveDraftWithoutRemoteInterrupt() async throws {
        for stop in [false, true] {
            let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            defer { try? FileManager.default.removeItem(at: root) }
            let b = camera(root)
            let text = "Read this label"
            XCTAssertEqual(b.submitDraft(text, original: text, place: .wingman), .pending)
            let first = try XCTUnwrap(b.requests.first)
            if stop {
                XCTAssertEqual(b.submitDraft("stop", original: "stop", place: .wingman), .consumed)
            }
            try await waitFor { b.requests.first?.finished == true }
            await Task.yield()
            XCTAssertEqual(b.requests.count, 1)
            XCTAssertTrue(b.requests.first?.failed == true)
            let saved = DraftBook(directory: root).visible
            XCTAssertEqual(saved.map(\.id), [first.id])
            XCTAssertTrue(saved.first?.rejected == true)
        }
    }

    @MainActor func testLateFrameCannotCrossBooks() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let a = root.appendingPathComponent("A"), other = root.appendingPathComponent("B")
        let b = camera(a)
        var resume: CheckedContinuation<Data?, Never>?
        defer { resume?.resume(returning: nil) }
        b.testCamera = { await withCheckedContinuation { resume = $0 } }
        XCTAssertEqual(b.submitDraft("Describe this", original: "Describe this", place: .wingman), .pending)
        try await waitFor { resume != nil }
        let ref = try XCTUnwrap(b.requests.first?.id)
        let replacement = DraftBook(directory: other)
        XCTAssertTrue(replacement.begin(ref, place: .wingman, text: "Other account"))
        let original = try XCTUnwrap(b.testBook)
        b.testBook = replacement
        resume?.resume(returning: Data([1]))
        resume = nil
        try await waitFor { original.visible.first?.id == ref }
        XCTAssertEqual(DraftBook(directory: other).visible.first?.text, "Other account")
        XCTAssertTrue(replacement.visible.isEmpty)
    }

    @MainActor func testLostAdviceReceiptKeepsExactPhotosAndDoesNotRepeat() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        let photo = Data([1, 9, 8])
        var calls = 0
        b.testPost = { path, body in
            XCTAssertEqual(path, "/v1/codex/ask-once")
            XCTAssertEqual(body["jpeg"] as? String, photo.base64EncodedString())
            calls += 1
            throw URLError(.timedOut)
        }
        XCTAssertEqual(b.submitDraft("Explain", original: "Explain ", place: .wingman, codex: true, jpeg: photo), .dispatched)
        try await waitFor { b.requests.first?.uncertain == true }
        let saved = try XCTUnwrap(DraftBook(directory: root).visible.first)
        XCTAssertEqual(saved.id, b.requests.first?.id)
        XCTAssertEqual(saved.photos, [photo])
        XCTAssertEqual(saved.mode, "ChatGPT advice")
        XCTAssertFalse(saved.rejected)
        await b.recover()
        XCTAssertEqual(calls, 1)
        b.handle(["type": "ack", "ref": saved.id, "task": 19])
        b.handle(["type": "done", "task": 19, "ok": true, "say": "One answer"])
        XCTAssertEqual(b.requests.map(\.reply), ["One answer"])
        XCTAssertTrue(DraftBook(directory: root).visible.isEmpty)
    }

    @MainActor func testReselectingPinnedQuestionIssuesAnotherRevealWithoutAnswering() {
        let selection = PhoneQuestionSelection()
        let q = Question(id: "repeat", from: "Scout", agent: nil, text: "Proceed?", detail: "", yes: "Yes", no: "No",
                         accept: { XCTFail("Unexpected approval") }, refuse: { XCTFail("Unexpected refusal") })
        selection.choose(q)
        let first = selection.reveal
        XCTAssertNotNil(first)
        selection.choose(q)
        XCTAssertEqual(selection.selected, q.id)
        XCTAssertNotEqual(selection.reveal, first)
        let second = selection.reveal
        selection.selected = nil
        XCTAssertEqual(selection.reveal, second, "Clearing an expired selection must not move the transcript")
    }

    @MainActor func testCompactApprovalMenuClearsFacesAndSurvivesTranscriptScroll() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let b = Brain()
        b.requests = [.init(id: "earlier", text: "Move my dentist appointment to Thursday at 3", codex: false,
                            reply: "Done. It’s on Thursday at 3 PM, and the clinic confirmed.", finished: true)]
        b.confirms = ["Shop page", "Scout", "Inbox"].enumerated().map { index, name in
            var item = PendingConfirm(id: "a\(index + 5)", text: "Put the new product page live", because: [])
            item.from = name
            return item
        }
        let page = Page(width: 380, height: 480)
        let frames = ApprovalFrames()
        let selection = PhoneQuestionSelection()
        let question = try XCTUnwrap(Question.all(b, HomeFeed.shared).first { $0.id == "a5" })
        let root = PhoneDay(page: page, selection: selection)
            .environmentObject(b).environmentObject(Voice.shared).environmentObject(Relay.shared)
            .environment(\.dynamicTypeSize, .accessibility2)
            .environment(\.colorScheme, .light)
            .frame(width: page.width, height: page.height)
            .approvalBounds("window")
            .onPreferenceChange(ApprovalBounds.self) { value in
                Task { @MainActor in frames.values = value }
            }
        let host = UIHostingController(rootView: root)
        host.safeAreaRegions = []
        let window = UIWindow(windowScene: scene)
        window.rootViewController = host
        window.isHidden = false
        defer { window.isHidden = true }
        let keys = ["window", "header", "faces", "menu", "dock", "yes", "no", "reply"]
        // CI filters normal print output. Include only geometry and synthetic fixture state on failure.
        @MainActor func snapshot(_ scroll: UIScrollView?) -> String {
            let probes = keys.map { key in
                let rects = frames.values[key] ?? []
                return "\(key)[\(rects.count)]=\(rects.prefix(2).map { String(describing: $0) }.joined(separator: ","))"
            }.joined(separator: " ")
            let state = "alone=\(Alone.on) questions=\(b.confirms.count) selected=\(selection.selected == question.id)"
            guard let scroll else { return state + " " + probes }
            let rect = scroll.convert(scroll.bounds, to: window)
            let inset = scroll.adjustedContentInset
            return state + " " + probes + " scroll=\(String(describing: rect)) offset=\(scroll.contentOffset.y) contentHeight=\(scroll.contentSize.height) insets=\(inset.top),\(inset.bottom)"
        }
        @MainActor func reached(_ stage: String, scroll: UIScrollView? = nil,
                                file: StaticString = #filePath, line: UInt = #line,
                                check: @MainActor () -> Bool) async throws -> Bool {
            let initial = snapshot(scroll)
            for _ in 0..<100 {
                if check() { return true }
                try await Task.sleep(for: .milliseconds(20))
            }
            let last = snapshot(scroll)
            XCTFail("Compact approval timeout [\(stage)] initial=\(initial) final=\(last)", file: file, line: line)
            return false
        }
        guard try await reached("initial-probes", check: {
            window.layoutIfNeeded()
            return keys.allSatisfy { frames.values[$0]?.count == 1 }
        }) else { return }
        let viewport = try XCTUnwrap(frames.values["window"]?.first)
        let header = try XCTUnwrap(frames.values["header"]?.first)
        let dock = try XCTUnwrap(frames.values["dock"]?.first)
        let faces = try XCTUnwrap(frames.values["faces"]?.first)
        let menu = try XCTUnwrap(frames.values["menu"]?.first)
        XCTAssertEqual(viewport.width, 380, accuracy: 1)
        XCTAssertEqual(viewport.height, 480, accuracy: 1)
        XCTAssertGreaterThanOrEqual(menu.height, 44)
        XCTAssertGreaterThanOrEqual(menu.width, 44)
        XCTAssertTrue(viewport.contains(menu) && header.contains(menu))
        XCTAssertTrue(viewport.insetBy(dx: -1, dy: -1).contains(dock))
        XCTAssertGreaterThan(dock.minY - header.maxY, 44)
        XCTAssertLessThanOrEqual(menu.maxX, faces.minX + 0.5)
        XCTAssertLessThan(menu.maxY, dock.minY)
        @MainActor func transcript(_ view: UIView) -> UIScrollView? {
            if let scroll = view as? UIScrollView, !(scroll is UITextView) {
                let frame = scroll.convert(scroll.bounds, to: window)
                let inset = scroll.adjustedContentInset
                let overflow = scroll.contentSize.height + inset.top + inset.bottom - scroll.bounds.height
                if frame.minY >= header.maxY - 1, frame.maxY >= dock.minY - 1,
                   frame.width >= viewport.width - 1, !frame.intersects(faces), overflow > 1 {
                    return scroll
                }
            }
            for child in view.subviews {
                if let scroll = transcript(child) { return scroll }
            }
            return nil
        }
        guard let scroll = transcript(host.view) else {
            let geometry = snapshot(nil)
            XCTFail("Compact approval [transcript-lookup] no matching vertical scroll view. \(geometry)")
            return
        }
        @MainActor func visible(_ key: String) -> Bool {
            guard let r = frames.values[key]?.first else { return false }
            return r.height > 0 && r.minY >= header.maxY - 1 && r.maxY <= dock.minY + 1
        }
        // The first preference delivery can predate the initial question jump and dock inset.
        // Sample the UIKit offset and SwiftUI frames together across consecutive polls.
        for pass in 1...2 {
            var previousFrames: [String: [CGRect]]?
            var previousOffset: CGFloat?
            guard try await reached("question-ready-\(pass)", scroll: scroll, check: {
                window.layoutIfNeeded()
                let current = frames.values
                let offset = scroll.contentOffset.y
                defer { previousFrames = current; previousOffset = offset }
                return previousFrames == current && previousOffset == offset &&
                    keys.allSatisfy { current[$0]?.count == 1 } && visible("yes") && visible("no")
            }) else { return }
            let reply = try XCTUnwrap(frames.values["reply"]?.first)
            let target = scroll.contentOffset.y + reply.minY - header.maxY - 4
            let start = scroll.contentOffset.y
            let requested = max(-scroll.adjustedContentInset.top, target)
            scroll.setContentOffset(CGPoint(x: 0, y: requested), animated: false)
            guard try await reached("history-\(pass) start=\(start) target=\(requested)", scroll: scroll, check: {
                visible("reply") && !visible("yes") && !visible("no")
            }) else { return }
            XCTAssertEqual(frames.values["menu"], [menu])
            // Invoke the production pinned-menu action. No manual scroll back to the answers.
            selection.choose(question)
            guard try await reached("reveal-\(pass)", scroll: scroll, check: {
                visible("yes") && visible("no")
            }) else { return }
            XCTAssertEqual(frames.values["menu"], [menu])
        }
        XCTAssertEqual(frames.values["dock"], [dock])
        XCTAssertEqual(b.confirms.count, 3)
    }

    @MainActor func testApprovalOpensAtSelectorAboveLongRequest() async throws {
        let items = ["one", "two"].map { id in
            Question(id: id, from: "Shop page", agent: nil, text: "Put the new product page live?",
                     detail: String(repeating: "Review this line before publishing.\n", count: 80),
                     yes: "Publish the reviewed draft", no: "Keep as a draft",
                     accept: { XCTFail("Unexpected approval") }, refuse: { XCTFail("Unexpected refusal") })
        }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        for size in [CGSize(width: 380, height: 480), CGSize(width: 620, height: 680),
                     CGSize(width: 820, height: 1180), CGSize(width: 1180, height: 820)] {
            var frame = CGRect.zero
            let scroll = ApprovalScroll()
            let root = ApprovalTranscript(items: items, measure: { frame = $0 }, scroll: scroll)
                .frame(width: size.width, height: size.height)
                .environment(\.dynamicTypeSize, size.width <= 620 ? .accessibility3 : .large)
                .environment(\.colorScheme, size.width == 620 || size.width == 1180 ? .dark : .light)
            let host = UIHostingController(rootView: root)
            host.safeAreaRegions = []
            let window = UIWindow(windowScene: scene)
            window.rootViewController = host
            window.isHidden = false
            defer { window.isHidden = true }
            try await waitFor {
                window.layoutIfNeeded()
                return frame.height > size.height && abs(frame.minY - 128) < 3
            }
            XCTAssertGreaterThanOrEqual(frame.minY, 127, "Selector hidden by header at \(size)")
            XCTAssertLessThan(frame.minY + 44, size.height - 78)
            XCTAssertLessThanOrEqual(frame.width, size.width - 31)
            scroll.position.scrollTo(edge: .bottom)
            try await waitFor {
                window.layoutIfNeeded()
                return abs(frame.maxY - (size.height - 78)) < 3
            }
            XCTAssertLessThanOrEqual(frame.maxY, size.height - 75, "Actions hidden by composer")
        }
    }

    @MainActor func testPendingQuestionKeepsReturnOutOfChat() async throws {
        var draft = "yes"
        let previousNotice = Brain.shared.notice
        defer { Brain.shared.notice = previousNotice }
        let dock = Dock(prompt: "Test", hint: "Message", typed: Binding(get: { draft }, set: { draft = $0 }),
                        typing: .constant(true), questionPending: true, talk: {}, cancel: {}, stop: {},
                        send: { XCTFail("Return sent a possible approval") }) { EmptyView() }
        let host = UIHostingController(rootView: dock.environmentObject(Brain.shared)
            .environmentObject(Voice.shared).environmentObject(Relay.shared))
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }))
        let previous = scene.windows.first(where: { $0.isKeyWindow })
        let window = UIWindow(windowScene: scene)
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer { window.isHidden = true; previous?.makeKey() }
        func editors(_ view: UIView) -> [MessageEditor] {
            if let field = view as? MessageEditor { return [field] }
            return view.subviews.flatMap { editors($0) }
        }
        try await waitFor {
            window.layoutIfNeeded()
            guard let field = editors(host.view).first, field.bounds.width > 0 else { return false }
            return field.isFirstResponder || field.becomeFirstResponder()
        }
        let fields = editors(host.view)
        XCTAssertEqual(fields.count, 1)
        let field = try XCTUnwrap(fields.first)
        XCTAssertTrue(field.isFirstResponder)
        XCTAssertTrue(field.returnDown([]))
        XCTAssertTrue(field.returnDown([]))
        field.releaseReturn()
        XCTAssertEqual(draft, "yes")
        field.selectedRange = NSRange(location: 3, length: 0)
        XCTAssertTrue(field.returnDown(.shift))
        field.releaseReturn()
        XCTAssertEqual(field.text, "yes\n")
        field.setMarkedText("案", selectedRange: NSRange(location: 1, length: 0))
        XCTAssertNotNil(field.markedTextRange)
        XCTAssertFalse(field.returnDown([]))
        field.unmarkText()
        XCTAssertFalse(field.returnDown([]))
        field.releaseReturn()
    }

    @MainActor func testFocusedReturnAndSubmitYieldOneRecoverableCameraTurn() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        let words = "Read this blue label"
        var draft = words, calls = 0
        let dock = Dock(prompt: "Test", hint: "Message", typed: Binding(get: { draft }, set: { draft = $0 }),
                        typing: .constant(true), talk: {}, cancel: {}, stop: {}, send: {
            calls += 1
            XCTAssertEqual(b.submitDraft(draft, original: draft, place: .wingman), .pending)
            draft = ""
        }) { EmptyView() }
        let host = UIHostingController(rootView: dock.environmentObject(b)
            .environmentObject(Voice.shared).environmentObject(Relay.shared))
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }))
        let previous = scene.windows.first(where: { $0.isKeyWindow })
        let window = UIWindow(windowScene: scene)
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer { window.isHidden = true; previous?.makeKey() }
        func find(_ view: UIView) -> MessageEditor? {
            if let editor = view as? MessageEditor { return editor }
            for child in view.subviews { if let editor = find(child) { return editor } }
            return nil
        }
        try await waitFor {
            window.layoutIfNeeded()
            guard let field = find(host.view), field.window === window, field.bounds.width > 0 else { return false }
            return field.isFirstResponder || field.becomeFirstResponder()
        }
        let editor = try XCTUnwrap(find(host.view))
        XCTAssertTrue(editor.isFirstResponder)
        XCTAssertEqual(editor.text, words)
        XCTAssertTrue(editor.returnDown([]))
        editor.releaseReturn()
        editor.submit?()
        XCTAssertEqual(calls, 1)
        let id = try XCTUnwrap(b.requests.first?.id)
        XCTAssertTrue(b.requests.first?.capturing == true)
        XCTAssertEqual(DraftBook(directory: root).visible.map(\.id), [id])
        try await waitFor { b.requests.first?.finished == true }
        XCTAssertEqual(b.requests.map(\.id), [id])
        let saved = DraftBook(directory: root).visible
        XCTAssertEqual(saved.map(\.id), [id])
        XCTAssertEqual(saved.first?.text, words)
        XCTAssertTrue(saved.first?.rejected == true)
    }

    @MainActor func testCloseAfterPostSuppressesLateAnswerAndRetainsUnconfirmedCopy() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let b = camera(root)
        b.testCamera = { Data([4]) }
        var resume: CheckedContinuation<[String: Any], Never>?
        defer { resume?.resume(returning: ["ok": false]) }
        b.testPost = { _, _ in await withCheckedContinuation { resume = $0 } }
        XCTAssertEqual(b.submitDraft("Read this", original: "Read this", place: .wingman), .pending)
        try await waitFor { resume != nil }
        let id = try XCTUnwrap(b.requests.first?.id)
        b.closeSight()
        b.handle(["type": "ack", "ref": id, "task": 21])
        b.handle(["type": "done", "task": 21, "ok": true, "say": "Late"])
        resume?.resume(returning: ["ok": true, "say": "Late"])
        resume = nil
        await Task.yield()
        XCTAssertTrue(b.requests.first?.failed == true)
        XCTAssertNotEqual(b.requests.first?.reply, "Late")
        XCTAssertNil(b.requests.first?.task)
        XCTAssertEqual(b.testBook?.visible.first?.id, id)
        XCTAssertEqual(b.testBook?.visible.first?.rejected, false)
    }

    @MainActor func testRecoveryNamesUnsentAndUnconfirmedSeparatelyWithoutReplaying() {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let book = DraftBook(directory: root), first = UUID().uuidString, second = UUID().uuidString
        XCTAssertTrue(book.begin(first, place:.wingman, text:"  draft  "))
        book.hold(first, rejected:true)
        XCTAssertTrue(book.begin(second, place:.wingman, text:"maybe delivered"))
        book.hold(second)
        XCTAssertEqual(DraftBook.recoveryLabel(book.visible), "1 unsent · 1 unconfirmed")
        XCTAssertEqual(DraftBook(directory: root).visible.first { $0.id == first }?.text, "  draft  ")
        XCTAssertEqual(book.visible.count,2)
    }

    @MainActor func testDeviceCodeAndAccountReadbackStaySeparate() throws {
        let pending = try DeviceAccount(["connected": false, "verifying": true])
        XCTAssertFalse(pending.connected)
        XCTAssertTrue(pending.verifying)
        XCTAssertTrue(pending.code.isEmpty)
        XCTAssertFalse(try DeviceAccount(["connected": false, "userCode": "TEST-1234"]).connected)
        XCTAssertTrue(try DeviceAccount(["connected": true, "plan": "plus"]).connected)
        XCTAssertThrowsError(try DeviceAccount(["connected": true, "userCode": "TEST-1234"]))
        XCTAssertThrowsError(try DeviceAccount(["connected": false, "userCode": "https://invalid.test/"]))
        XCTAssertThrowsError(try DeviceAccount(["plan": "plus"]))
    }

    @MainActor func testStatusQuestionsDoNotSwallowWorkOrControls() {
        XCTAssertTrue(AgentChat.statusQuestion("Status?"))
        XCTAssertTrue(AgentChat.statusQuestion("Any updates?"))
        XCTAssertTrue(AgentChat.statusQuestion("Any updates on this?"))
        XCTAssertTrue(AgentChat.statusQuestion("Why this option?"))
        XCTAssertEqual(MiniRules.shared.agentIntent("Please stop"), "stop")
        for other in ["Status? Then send a note", "Stop", "No", "Check the website status"] {
            XCTAssertFalse(AgentChat.statusQuestion(other))
        }
    }

    @MainActor func testReceiptRequiresBothIdentitiesAndCurrentHistory() {
        let row: [String: Any] = ["id": 20, "client_ref": "current", "ok": 1, "ts": 200.0, "reply": "Answer"]
        let receipt: [String: Any] = ["row": row, "received": true, "ok": 1, "task": 20]
        XCTAssertNotNil(Brain.matchedReceipt(receipt, ref: "current", expected: 20, after: 100))
        XCTAssertNil(Brain.matchedReceipt(receipt, ref: "previous", expected: 20, after: 100))
        XCTAssertNil(Brain.matchedReceipt(receipt, ref: "current", expected: 3, after: 100))
        XCTAssertNil(Brain.matchedReceipt(receipt, ref: "current", expected: nil, after: 200))
        XCTAssertEqual(DraftBook.Receipt(["received": false, "uncertain": true]), .unavailable)
    }

    @MainActor func testAgentRecoveryNeedsOriginalReceipt() {
        let blocked: [String: Any] = ["ref": "original", "kind": "blocked", "ok": false, "reason": "worker"]
        XCTAssertEqual(DraftBook.Receipt.agent(blocked, ref: "original"), .blocked("worker"))
        XCTAssertEqual(DraftBook.Receipt.agent(blocked, ref: "other"), .unavailable)
        XCTAssertEqual(DraftBook.Receipt.agent(["received": true], ref: "original"), .unavailable)
        var row: [String: Any] = ["ref": "original", "kind": "status", "ownerId": 4, "replyId": 5, "answer": "Queued"]
        XCTAssertEqual(DraftBook.Receipt.agent(row, ref: "original"), .snapshot("Queued"))
        row["replyId"] = 4
        XCTAssertEqual(DraftBook.Receipt.agent(row, ref: "original"), .unavailable)
        XCTAssertFalse(DraftBook.Receipt.snapshot("Queued").canEditAsNew)
        XCTAssertTrue(DraftBook.Receipt.blocked("paused").canEditAsNew)
    }

    @MainActor func testReceiptStatesAreDistinct() {
        XCTAssertEqual(DraftBook.Receipt(nil), .unavailable)
        XCTAssertEqual(DraftBook.Receipt(["received": false]), .missing)
        XCTAssertEqual(DraftBook.Receipt(["received": true]), .received)
        XCTAssertEqual(DraftBook.Receipt(["received": true, "task": 5]), .working)
        XCTAssertEqual(DraftBook.Receipt(["received": true, "task": 5, "ok": 0]), .failed)
        XCTAssertEqual(DraftBook.Receipt(["received": true, "task": 5, "ok": 1]), .complete)
    }

    @MainActor func testLookupRecoveryFollowsInlineResultsForBothSavedModes() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let source = try XCTUnwrap(Research.Source(["title": "Example", "url": "https://en.wikipedia.org/?curid=7", "detail": "Excerpt"]))
        for mode in ["Wingman", "On-device request"] {
            let directory = root.appendingPathComponent(UUID().uuidString)
            let book = DraftBook(directory: directory)
            let id = UUID().uuidString
            let query = "  Current scores?\n"
            XCTAssertTrue(book.begin(id, place: .wingman, text: query, mode: mode))
            book.hold(id, rejected: true)
            var search = Brain.Request(id: id, text: query, codex: false, here: "Device",
                                       needsWeb: true, canCheckSources: true, finished: true, failed: true)
            let work = Brain.Request(id: UUID().uuidString, text: "Keep building", codex: false, task: 91)
            XCTAssertTrue(book.recoverable(at: .wingman, turns: [search, work]).isEmpty, mode)
            XCTAssertEqual(book.recoverable(at: .wingman, turns: [work, search]).map(\.id), [id], mode)
            search.sources = Research.Result(index: .reference, query: "scores", sources: [])
            XCTAssertEqual(book.recoverable(at: .wingman, turns: [work, search]).map(\.id), [id], mode)
            search.sources = Research.Result(index: .reference, query: "scores", sources: [source])
            XCTAssertTrue(book.recoverable(at: .wingman, turns: [work, search]).isEmpty, mode)
            search.uncertain = true
            XCTAssertEqual(book.recoverable(at: .wingman, turns: [search, work]).map(\.id), [id], mode)
            let restored = DraftBook(directory: directory).recoverable(at: .wingman, turns: [])
            XCTAssertEqual(restored.map(\.id), [id])
            XCTAssertEqual(restored.first?.text, query)
            XCTAssertEqual(restored.first?.mode, mode)
        }
    }

    @MainActor func testInlineLookupKeepsIndependentTaskAndFailedSendReviewable() {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let book = DraftBook(directory: root)
        let text = "Current scores?"
        let lookup = UUID().uuidString, failed = UUID().uuidString, other = UUID().uuidString
        for id in [failed, lookup] {
            XCTAssertTrue(book.begin(id, place: .wingman, text: text, mode: "On-device request"))
            book.hold(id, rejected: true)
        }
        XCTAssertTrue(book.begin(other, place: .agent("scout"), text: text, mode: "Agent"))
        book.hold(other)
        let search = Brain.Request(id: lookup, text: text, codex: false, here: "Device",
                                   needsWeb: true, canCheckSources: true, finished: true, failed: true)
        let task = Brain.Request(id: other, text: text, codex: false, task: 27)
        let turns = [search, task]
        XCTAssertEqual(book.recoverable(at: .wingman, turns: turns).map(\.id), [failed])
        XCTAssertEqual(book.recoverable(at: .agent("scout"), turns: turns).map(\.id), [other])
        XCTAssertTrue(book.recoverable(at: .agent("writer"), turns: turns).isEmpty)
        var assigned = search
        assigned.task = 28
        XCTAssertEqual(book.recoverable(at: .wingman, turns: [assigned, task]).map(\.id), [lookup, failed])
        XCTAssertEqual(Set(DraftBook(directory: root).visible.map(\.id)), Set([lookup, failed, other]))
    }

    @MainActor func testLookupNeverHidesUnconfirmedDeliveryOrProtectedPayload() {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        for kind in ["unconfirmed", "photo", "attachment", "Screen guidance", "ChatGPT advice"] {
            let book = DraftBook(directory: root.appendingPathComponent(UUID().uuidString))
            let id = UUID().uuidString
            let mode = ["Screen guidance", "ChatGPT advice"].contains(kind) ? kind : "On-device request"
            let photos = kind == "photo" ? [Data([4, 2])] : []
            let parts = kind == "attachment" ? [Handed(name: "Note", what: .text("Keep"))] : []
            XCTAssertTrue(book.begin(id, place: .wingman, text: "Question", mode: mode, photos: photos, attachments: parts))
            book.hold(id, rejected: kind != "unconfirmed")
            let search = Brain.Request(id: id, text: "Question", codex: false, here: "Device",
                                       needsWeb: true, canCheckSources: true, finished: true, failed: true)
            XCTAssertEqual(book.recoverable(at: .wingman, turns: [search]).map(\.id), [id], kind)
        }
    }
}
#endif

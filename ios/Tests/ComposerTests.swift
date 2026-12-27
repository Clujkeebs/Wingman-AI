import XCTest
import SwiftUI
@testable import Wingman

final class ComposerTests: XCTestCase {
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

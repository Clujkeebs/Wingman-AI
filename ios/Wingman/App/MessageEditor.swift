import SwiftUI
import UIKit

enum ComposerIntent {
    case system, newline, send

    static func key(_ flags: UIKeyModifierFlags, marked: Bool) -> ComposerIntent {
        guard !marked else { return .system }
        let mods = flags.subtracting([.alphaShift, .numericPad])
        if mods == .shift { return .newline }
        if mods.isEmpty || mods == .command { return .send }
        return .system
    }

    /// UITextView offsets count UTF-16 units. Both ends must also be Character
    /// boundaries, even when a different draft has the same UTF-16 length.
    static func selection(_ saved: NSRange?, in text: String) -> NSRange {
        let end = text.utf16.count
        let fallback = NSRange(location: end, length: 0)
        guard let saved, saved.location >= 0, saved.location <= end,
              saved.length >= 0, saved.length <= end - saved.location else { return fallback }
        if saved.location == end || (saved.location == 0 && saved.length == end) { return saved }
        var offset = 0, foundStart = saved.location == 0
        if saved.location == 0 && saved.length == 0 { return saved }
        for character in text {
            offset += String(character).utf16.count
            if offset == saved.location { foundStart = true }
            if offset >= NSMaxRange(saved) {
                return foundStart && offset == NSMaxRange(saved) ? saved : fallback
            }
        }
        return fallback
    }

    static func ready(_ text: String, files: Bool, busy: Bool) -> Bool {
        !busy && (files || !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }
}

/// Only a hardware Return delivered to the editing responder is a send command.
/// Newlines from the software keyboard, paste, undo, dictation and IMEs are ordinary edits.
final class MessageEditor: UITextView {
    var submit: (() -> Void)?
    var changed: ((String) -> Void)?
    var focus: ((Bool) -> Void)?
    var wantsFocus = false
    private var held = false
    private var passingThrough = false
    private var lastHeight: CGFloat = 0

    private func enter(_ press: UIPress) -> Bool {
        press.key?.keyCode == .keyboardReturnOrEnter || press.key?.keyCode == .keypadEnter
    }
    func returnDown(_ flags: UIKeyModifierFlags) -> Bool {
        if held { return true }
        if passingThrough { return false }
        switch ComposerIntent.key(flags, marked: markedTextRange != nil) {
        case .system: passingThrough = true; return false
        case .newline:
            held = true
            insertText("\n")
            scrollRangeToVisible(selectedRange)
        case .send:
            held = true
            // UITextViewDelegate already synchronized edits. Replaying text here
            // could restore a draft just cleared by a simultaneous Send tap.
            submit?()
        }
        return true
    }
    func releaseReturn() { held = false; passingThrough = false }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        guard isFirstResponder, isEditable else { super.pressesBegan(presses, with: event); return }
        let rest = presses.filter { !enter($0) || !returnDown($0.key?.modifierFlags ?? []) }
        if !rest.isEmpty { super.pressesBegan(rest, with: event) }
    }
    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        let rest = presses.filter { !enter($0) || !held }
        if presses.contains(where: enter) { releaseReturn() }
        if !rest.isEmpty { super.pressesEnded(rest, with: event) }
    }
    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        if presses.contains(where: enter) { releaseReturn() }
        super.pressesCancelled(presses, with: event)
    }
    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window == nil { releaseReturn() }
        else if wantsFocus { requestFocus() }
    }
    func requestFocus() {
        DispatchQueue.main.async { [weak self] in
            guard let self, wantsFocus, window != nil, !isFirstResponder,
                  window?.rootViewController?.presentedViewController == nil else { return }
            becomeFirstResponder()
        }
    }
    override var contentSize: CGSize {
        didSet {
            if abs(lastHeight - contentSize.height) > 0.5 {
                lastHeight = contentSize.height
                invalidateIntrinsicContentSize()
            }
        }
    }
}

struct ComposerField: UIViewRepresentable {
    @Binding var text: String
    @Binding var focused: Bool
    let hint: String
    let submit: () -> Void
    @Binding var composing: Bool
    var place: Place?
    var questionPending = false

    final class Delegate: NSObject, UITextViewDelegate {
        var composition: ((Bool) -> Void)?
        var selection: ((NSRange) -> Void)?
        func textViewDidChange(_ view: UITextView) {
            composition?(view.markedTextRange != nil)
            (view as? MessageEditor)?.changed?(view.text)
        }
        func textViewDidChangeSelection(_ view: UITextView) {
            composition?(view.markedTextRange != nil)
            if view.markedTextRange == nil { selection?(view.selectedRange) }
        }
        func textViewDidBeginEditing(_ view: UITextView) { (view as? MessageEditor)?.focus?(true) }
        func textViewDidEndEditing(_ view: UITextView) {
            (view as? MessageEditor)?.releaseReturn()
            (view as? MessageEditor)?.focus?(false)
            composition?(false)
        }
    }

    func makeCoordinator() -> Delegate { Delegate() }
    func makeUIView(context: Context) -> MessageEditor {
        let view = MessageEditor()
        view.backgroundColor = .clear
        view.textContainerInset = UIEdgeInsets(top: 13, left: 0, bottom: 13, right: 0)
        view.textContainer.lineFragmentPadding = 0
        view.adjustsFontForContentSizeCategory = true
        view.font = .preferredFont(forTextStyle: .body)
        view.isScrollEnabled = true
        view.isEditable = true
        view.allowsEditingTextAttributes = false
        view.smartQuotesType = .no
        view.smartDashesType = .no
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.accessibilityIdentifier = "message-editor"
        view.delegate = context.coordinator
        return view
    }
    func updateUIView(_ view: MessageEditor, context: Context) {
        view.accessibilityLabel = hint
        view.accessibilityHint = questionPending ? "Question open. Use Send. Shift Return starts a new line." : "Return sends. Shift Return starts a new line."
        view.textColor = UIColor(Palette.ink)
        view.submit = submit
        view.changed = { if text != $0 { text = $0 } }
        view.focus = { if focused != $0 { focused = $0 } }
        context.coordinator.composition = { if composing != $0 { composing = $0 } }
        if view.markedTextRange == nil, view.text != text {
            let old = view.selectedRange, wasEmpty = view.text.isEmpty
            let selection = wasEmpty ? place.map { DraftBook.shared.selection(at: $0, in: text) }
                : ComposerIntent.selection(old, in: text)
            view.text = text
            view.selectedRange = selection ?? NSRange(location: text.utf16.count, length: 0)
            if !view.isFirstResponder { view.undoManager?.removeAllActions(withTarget: view) }
        }
        context.coordinator.selection = { range in
            if let place { DraftBook.shared.remember(range, at: place) }
        }
        if view.wantsFocus != focused {
            view.wantsFocus = focused
            if focused { view.requestFocus() }
            else if view.isFirstResponder { view.resignFirstResponder() }
        }
    }
    func sizeThatFits(_ proposal: ProposedViewSize, uiView: MessageEditor, context: Context) -> CGSize? {
        guard let width = proposal.width, width.isFinite, width > 0 else { return nil }
        let line = uiView.font?.lineHeight ?? 21
        let wanted = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
        return CGSize(width: width, height: ceil(min(max(wanted, line + 26), min(line * 6 + 26, max(156, line + 26)))))
    }
}

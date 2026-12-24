// What sits above the input: at most one strip. Your OK, the job in hand, or one line that needs a tap.
import SwiftUI

/// How long the job in hand has run, and Stop. Always in the same place.
struct WorkStrip: View {
    var count = 1
    let started: Date
    var stop: () -> Void
    var body: some View {
        HStack(spacing: 8) {
            Text(count > 1 ? "Working on \(count) things" : "Working").font(.subheadline.weight(.medium))
            Group { if Fixture.on { Text("0:07") } else { Text(started, style: .timer) } }
                .font(.subheadline.monospacedDigit()).foregroundStyle(Palette.ink2).lineLimit(1)
            Spacer(minLength: 8)
            Button(action: stop) {
                Text("Stop").font(.subheadline.weight(.semibold)).padding(.horizontal, 16).frame(minHeight: 36)
                    .background(Palette.raised, in: Capsule()).overlay(Capsule().strokeBorder(Palette.line))
                    .frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).keyboardShortcut(.escape, modifiers: []).accessibilityLabel("Stop this job")
        }
        .padding(.leading, 16).padding(.trailing, 8).frame(minHeight: 52).plate()
    }
}

/// One line and at most one button.
struct NoteStrip: View {
    let text: String
    var detail = ""
    var button = ""
    var act: () -> Void = {}
    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(text).font(.subheadline).lineLimit(4)
                if !detail.isEmpty { Text(detail).font(.footnote.monospacedDigit()).foregroundStyle(Palette.ink2).lineLimit(2) }
            }
            Spacer(minLength: 8)
            if !button.isEmpty {
                Button(button, action: act).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.signal).buttonStyle(.plain)
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 4).frame(minHeight: 52).plate()
    }
}

/// Your OK. Long text scrolls inside it; both buttons are always on screen.
struct DecisionCard: View {
    let kind: String, text: String, detail: String, yes: String, no: String
    var limit: CGFloat
    var expires: Date?
    var stop: (() -> Void)?
    let approve: () -> Void
    let decline: () -> Void
    @State private var tall: CGFloat = 48

    private var words: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(text).font(.headline)
            if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(Palette.ink2) }
        }
        .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Text(kind).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.holdText).lineLimit(1)
                Spacer(minLength: 0)
                let now = Date()
                if let expires, expires > now {
                    Text(timerInterval: now...expires, countsDown: true).font(.footnote.monospacedDigit()).foregroundStyle(Palette.ink2)
                        .multilineTextAlignment(.trailing).frame(maxWidth: 56, alignment: .trailing).accessibilityLabel("Time left to answer")
                }
                if let stop {
                    Button("Stop", action: stop).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink2).buttonStyle(.plain)
                        .frame(minWidth: 44, minHeight: 44, alignment: .trailing).contentShape(Rectangle()).padding(.vertical, -12).accessibilityLabel("Stop this job")
                }
            }
            .frame(minHeight: 20)
            ScrollView { words.onGeometryChange(for: CGFloat.self) { $0.size.height } action: { tall = $0 } }
                .frame(height: min(tall, limit)).scrollBounceBehavior(.basedOnSize).scrollIndicatorsFlash(onAppear: true)
            HStack(spacing: 8) {
                Button(action: decline) {
                    Text(no).font(.headline).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, minHeight: 44).background(Palette.raised, in: Capsule()).overlay(Capsule().strokeBorder(Palette.line)).contentShape(Capsule())
                }
                Button(action: approve) {
                    Text(yes).font(.headline).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, minHeight: 44).background(Palette.button, in: Capsule()).contentShape(Capsule())
                }
            }
            .buttonStyle(.plain)
        }
        .padding(16).plate()
        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Palette.hold, lineWidth: 1.5))
    }
}

/// The strip for whatever is waiting on you, or the job in hand. The same on Home and in hands-free talk.
struct AttentionStrip: View {
    @ObservedObject var brain: Brain
    let page: Page
    private var running: [Brain.Request] { brain.requests.filter(\.running) }
    private var stop: (() -> Void)? { running.isEmpty ? nil : { brain.stop() } }
    /// What cannot wait. An agent's question can: it shows when nothing else has to be said.
    static func needed(_ brain: Brain) -> Bool { !brain.pressing.isEmpty || !brain.rules.isEmpty || brain.requests.contains(where: \.running) }

    var body: some View {
        if let c = brain.pressing.first {
            approval(c, of: brain.pressing.count)
        } else if let r = brain.rules.first {
            DecisionCard(kind: more("Keep this rule?", brain.rules.count), text: r.text, detail: r.effect == "block" ? "Wingman will refuse this from now on." : "Wingman will ask first from now on.",
                         yes: "Keep rule", no: "Discard", limit: page.decision, stop: stop, approve: { brain.answer(r, true) }, decline: { brain.answer(r, false) }).id(r.id)
        } else if let now = running.last {
            WorkStrip(count: running.count, started: now.started) { brain.stop() }
        } else if let c = brain.confirms.first {
            approval(c, of: brain.confirms.count)
        }
    }
    private func approval(_ c: PendingConfirm, of count: Int) -> some View {
        DecisionCard(kind: more("Approve this?", count), text: c.text, detail: c.because.joined(separator: " "), yes: "Approve", no: "Decline", limit: page.decision,
                     expires: c.lasting ? nil : c.expiresAt, stop: stop, approve: { brain.answer(c, true) }, decline: { brain.answer(c, false) }).id(c.id)
    }
    private func more(_ s: String, _ n: Int) -> String { n > 1 ? s + " 1 of \(n)" : s }
}

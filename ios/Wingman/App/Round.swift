// "Ask all my AIs": what each of them said to the same question, one under the other. The first sentence of an answer is the
// answer, so that is what you read first. Tap one for the rest.
import SwiftUI

struct RoundCard: View {
    let list: [ShownCard.Said]
    @State private var open: Set<Int> = []

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(list.enumerated()), id: \.offset) { i, one in block(i, one) }
        }
    }
    @ViewBuilder private func block(_ i: Int, _ one: ShownCard.Said) -> some View {
        if one.text.isEmpty { silent(one) } else {
            let parts = Self.split(one.text), whole = open.contains(i)
            Button { Haptics.tick(); withAnimation(Spring.answer) { if whole { open.remove(i) } else { open.insert(i) } } } label: {
                VStack(alignment: .leading, spacing: 8) {
                    who(one, more: !parts.rest.isEmpty, whole: whole)
                    Text(parts.first).font(.title3.weight(.medium)).fixedSize(horizontal: false, vertical: true)
                    if !parts.rest.isEmpty { Text(parts.rest).font(.callout).foregroundStyle(Palette.ink2).lineSpacing(2).lineLimit(whole ? nil : 2).fixedSize(horizontal: false, vertical: true) }
                }
                .multilineTextAlignment(.leading).padding(18).frame(maxWidth: .infinity, alignment: .leading)
                .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)).contentShape(Rectangle())
            }
            .buttonStyle(Pressed()).accessibilityHint(whole ? "Shows less" : "Shows all of it")
            .contextMenu { Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = one.text } }
        }
    }
    private func who(_ one: ShownCard.Said, more: Bool, whole: Bool) -> some View {
        HStack(spacing: 8) {
            Text(one.name).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.signal)
            Text(one.model).font(.footnote).foregroundStyle(Palette.ink2).lineLimit(1).truncationMode(.middle)
            Spacer(minLength: 0)
            if more { Image(systemName: "chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink2).rotationEffect(.degrees(whole ? 180 : 0)) }
        }
    }
    private func silent(_ one: ShownCard.Said) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(one.name).font(.subheadline.weight(.semibold))
            Text(one.why.isEmpty ? "No answer" : one.why).font(.subheadline).fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(Palette.ink2).padding(.horizontal, 18).padding(.vertical, 6)
    }

    /// The first sentence, and what comes after it. A point inside a number or a name does not end it.
    nonisolated static func split(_ text: String) -> (first: String, rest: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        var at = t.startIndex
        while at < t.endIndex {
            let c = t[at], next = t.index(after: at)
            if c == "\n" { break }
            if ".!?".contains(c), next == t.endIndex || t[next].isWhitespace, t.distance(from: t.startIndex, to: at) > 14 {
                return (String(t[...at]), String(t[next...]).trimmingCharacters(in: .whitespacesAndNewlines))
            }
            at = next
        }
        return (String(t[..<at]), String(t[at...]).trimmingCharacters(in: .whitespacesAndNewlines))
    }
}

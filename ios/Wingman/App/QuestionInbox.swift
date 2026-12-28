import SwiftUI

@MainActor
final class ChoiceDelivery: ObservableObject {
    static let shared = ChoiceDelivery()
    @Published private(set) var busy = Set<String>()
    @Published private(set) var errors: [String: String] = [:]
    private var references: [String: (choice: String, ref: String)] = [:]

    @discardableResult
    func send(key: String, choice: String, deliver: @escaping (String) async throws -> Bool,
              done: @escaping () -> Void, refresh: @escaping () async -> Void) -> Task<Void, Never>? {
        guard busy.insert(key).inserted else { return nil }
        errors[key] = nil
        let old = references[key]
        let ref = old?.choice == choice ? old!.ref : UUID().uuidString
        references[key] = (choice, ref)
        return Task {
            defer { busy.remove(key) }
            if (try? await deliver(ref)) == true {
                references[key] = nil
                done()
            } else {
                errors[key] = "Answer unconfirmed. Check the question before trying again."
            }
            await refresh()
        }
    }
}

/// Keep independent approvals separate even if their text is identical.
struct QuestionInbox: View {
    let questions: [Question]
    let limit: CGFloat
    @State private var selected: String?
    @ObservedObject private var folded = FoldedQuestions.shared

    var body: some View {
        if let current = questions.first(where: { $0.id == selected }) ?? questions.first {
            VStack(spacing: 5) {
                if questions.count > 1 {
                    Menu {
                        ForEach(Array(questions.enumerated()), id: \.element.id) { i, q in
                            Button {
                                selected = q.id
                                if folded.contains(q.id, q.text) { folded.toggle(q) }
                            } label: {
                                Text("\(i + 1). \(q.from) · \(q.text.prefix(82))")
                                if q.id == current.id { Image(systemName: "checkmark") }
                            }
                        }
                    } label: {
                        HStack {
                            Image(systemName: "tray.full")
                            Text("\(questions.count) need your answer").font(.subheadline.weight(.medium))
                            Spacer()
                            Image(systemName: "chevron.up.chevron.down")
                        }.frame(minHeight: 44).contentShape(Rectangle())
                    }.foregroundStyle(Palette.signal).hoverEffect(.highlight)
                }
                QuestionBlock(q: current, limit: limit).id(current.id)
            }
            .onChange(of: questions.first?.id) { _, _ in
                if questions.first?.expires != nil || !questions.contains(where: { $0.id == selected }) { selected = nil }
            }
        }
    }
}

struct ChatPosition: ViewModifier {
    @Binding var position: ScrollPosition
    let newest: String?
    let questions: [String]
    @State private var reading = false
    @State private var pending = false
    @Environment(\.accessibilityReduceMotion) private var reduced

    private func jump(animated: Bool = false) {
        withAnimation(reduced || !animated ? nil : .easeOut(duration: 0.18)) { position.scrollTo(edge: .bottom) }
        reading = false
        pending = false
    }
    func body(content: Content) -> some View {
        content
            .onScrollGeometryChange(for: Bool.self) { g in
                g.contentSize.height + g.contentInsets.bottom - g.contentOffset.y - g.containerSize.height < 65
            } action: { _, near in
                if near { reading = false; pending = false }
                else if position.isPositionedByUser { reading = true }
            }
            .onScrollPhaseChange { _, phase, context in
                if phase == .idle {
                    let g = context.geometry
                    reading = g.contentSize.height + g.contentInsets.bottom - g.contentOffset.y - g.containerSize.height >= 65
                    if !reading { pending = false }
                }
            }
            .onChange(of: newest) { _, _ in if reading { pending = true } else { jump() } }
            .onChange(of: questions) { _, now in if !now.isEmpty && !reading { jump() } }
            .overlay(alignment: .bottomTrailing) {
                if reading {
                    Button(action: { jump(animated: true) }) {
                        Label(questions.isEmpty ? (pending ? "New messages" : "Latest") : "\(questions.count) pending",
                              systemImage: "arrow.down")
                            .font(.subheadline.weight(.medium)).padding(.horizontal, 14)
                            .frame(minHeight: 44).background(.regularMaterial, in: Capsule())
                    }.buttonStyle(.plain).hoverEffect(.highlight).padding(8)
                        .keyboardShortcut("j", modifiers: [.command, .shift]).help("Jump to latest · ⇧⌘J")
                }
            }
    }
}

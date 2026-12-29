import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

/// On supported systems this uses only Apple's default on-device model. No tools,
/// server session, downloaded Wingman weights, or mixed conversation transcript.
@MainActor
enum BuiltInAnswer {
    nonisolated static let id = "apple-on-device"
    nonisolated static let name = "Apple Intelligence"

    static var unavailable: String? {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available: return nil
            case .unavailable(.appleIntelligenceNotEnabled): return "Turn on Apple Intelligence in Settings to use this model."
            case .unavailable(.modelNotReady): return "Apple’s model is still getting ready. Check Apple Intelligence in Settings."
            case .unavailable(.deviceNotEligible): return "This device doesn’t support Apple Intelligence. Try Winglet Quick."
            default: return "Apple Intelligence is unavailable. Check language and region in Settings."
            }
        }
        #endif
        return "Requires iOS or iPadOS 26 and Apple Intelligence. Winglet works on earlier systems."
    }

    nonisolated static func selected(choice: String, privateMode: Bool, installed: Bool, available: Bool) -> Bool {
        privateMode && (choice == id || (choice.isEmpty && !installed && available))
    }

    struct Problem: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    static func answer(_ text: String, context: [(asked: String, answer: String)], writing: Bool, instructions: String? = nil) async throws -> String {
        try Task.checkCancellation()
        if let reason = unavailable { throw Problem(message: reason) }
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            let session = LanguageModelSession(instructions: instructions ?? (writing ? LocalAnswer.writingRules : LocalAnswer.questionRules))
            let previous = context.prefix(2).reversed().map {
                "Earlier question: \($0.asked)\nEarlier reply: \($0.answer)"
            }
            let prompt = (previous + ["Current request: " + text]).joined(separator: "\n\n")
            do {
                let response = try await session.respond(to: prompt)
                try Task.checkCancellation()
                return try LocalAnswer.checkedText(response.content, draft: writing && instructions == nil)
            } catch {
                try Task.checkCancellation()
                if error is LocalAnswer.Unverified { throw error }
                throw Problem(message: "Apple Intelligence couldn’t finish this reply. Try a shorter question or select another model.")
            }
        }
        #endif
        throw Problem(message: "Apple Intelligence is unavailable.")
    }
}

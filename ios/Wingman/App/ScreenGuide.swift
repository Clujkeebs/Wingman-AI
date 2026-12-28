import Foundation
import Vision

/// A frame is data for one read-only answer. Never turn its contents into a command.
enum ScreenGuide {
    struct Label: Sendable {
        let text: String
        let x: CGFloat, y: CGFloat
        var place: String {
            let row = y > 0.66 ? "top" : y < 0.33 ? "bottom" : "middle"
            return row + (x < 0.33 ? " left" : x > 0.66 ? " right" : " center")
        }
    }
    struct Reply {
        let text: String
        let source: String
        var local = true
        /// A fixed acknowledgment can be spoken without sending any OCR text to speech services.
        var receipt: String?
    }
    static func stops(_ text: String) -> Bool {
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
        return clean.range(of: #"(?i)^(?:please )?(?:(?:stop|end) (?:sharing|broadcasting)(?: (?:my |the )?screen)?|(?:turn off|stop|end|disable) (?:my |the )?screen shar(?:e|ing)|stop looking at (?:my |the )?screen)$"#, options: .regularExpression) != nil
    }
    static let missing = "I haven’t received a screen frame. Tap Share screen and confirm Start Broadcast, or attach a screenshot."
    static func requiresFrame(_ text: String) -> Bool {
        guard !stops(text) else { return false }
        return text.range(of: #"(?i)\b(?:on (?:my |the |this )?screen|(?:see|check|read|look at|showing on|visible on|view|watch) (?:my |the |this )?screen|what (?:can |do )?you see(?: now)?[?.! ]*$)"#, options: .regularExpression) != nil
    }
    static func requested(_ text: String, sharing: Bool) -> Bool {
        guard sharing, !stops(text) else { return false }
        if requiresFrame(text) { return true }
        let q = text.lowercased()
        if q.range(of: #"\b(?:stop|end|start|turn off|don't|do not|don’t|disable) (?:looking at |sharing |broadcasting )?(?:my |the )?screen\b|\b(?:stop sharing|share my screen|take a screenshot|lock (?:the |my )?screen)\b"#, options: .regularExpression) != nil { return false }
        return q.range(of: #"\b(?:(?:my|the|this|your) screen|on[ -]?screen|screen shar(?:e|ing)|can you see(?! if)|do you see|what (?:are you looking at|am i looking at|should i (?:tap|press|click|do next))|where (?:do|should|can) i (?:tap|click|press)|walk me through (?:this|it)|what(?:’s|'s| is) (?:this|here)(?=[?!. ]*$)|look at (?:this|it)|what (?:about|do you see) now|what do you see|what are you seeing|what (?:is|does) this (?:app|page|button|error|menu|message|chart)|what do i (?:do|tap|click) (?:now|next)|which (?:button|one) (?:do|should) i (?:tap|click|press)|where (?:is|are) (?:the |my )?(?:button|settings|menu|swap|save|done)|what am i (?:on|seeing)|look (?:now|again)|read (?:this|that)|help me with this|swap (?:these|this)|my (?:crypto )?wallet)\b"#, options: .regularExpression) != nil
    }

    static func labels(_ jpeg: Data) async -> [Label] {
        await Task.detached(priority: .userInitiated) {
            let ask = VNRecognizeTextRequest()
            ask.recognitionLevel = .fast
            ask.usesLanguageCorrection = false
            do { try VNImageRequestHandler(data: jpeg, options: [:]).perform([ask]) } catch { return [Label]() }
            return (ask.results ?? []).compactMap { item -> Label? in
                guard let s = item.topCandidates(1).first, s.confidence > 0.3 else { return nil }
                return Label(text: String(s.string.prefix(150)), x: item.boundingBox.midX, y: item.boundingBox.midY)
            }
        }.value
    }

    static func sensitive(_ text: String) -> Bool {
        text.range(of: #"(?i)\b(?:wallet|swap|crypto|token|bitcoin|metamask|coinbase|phantom|eth|btc|usdc|solana|seed|mnemonic|recovery (?:words|phrase)|secret|private key|password|passcode|security code|verification code|one.time code|banking|account number|credit card|debit card|pin)\b|0x[a-f0-9]{30,}"#, options: .regularExpression) != nil
    }
    static func local(_ text: String, _ items: [Label]) -> Reply {
        let isPrivate = Self.sensitive(text + " " + items.map(\.text).joined(separator: " "))
        let swap = text.localizedCaseInsensitiveContains("swap")
        let target = items.first { item in
            let s = item.text.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
            if swap { return s == "swap" }
            return !s.isEmpty && s.count >= 3 && s.count <= 32 && text.lowercased().contains(s)
        }
        var answer: String
        if isPrivate {
            if swap {
                answer = target.map { "I see Swap near the " + $0.place + ". Tap it to review the quote." } ?? "I received the screen, but I can’t identify a Swap button."
                answer += " Check the tokens, network, minimum received and fees. Only you can confirm in your wallet."
            } else {
                answer = "I received the screen. I’m keeping this sensitive view on your device. Hide any secrets before asking about a specific control."
            }
        } else if let target {
            answer = "I see “" + target.text + "” near the " + target.place + "."
        } else if items.isEmpty {
            answer = "I received a frame but couldn’t read any labels. The app may hide its contents during sharing."
        } else {
            let labels = items.prefix(4).map { "“" + String($0.text.prefix(42)) + "”" }.joined(separator: ", ")
            answer = "I can read " + labels + ". Which control do you want to find?"
        }
        let receipt: String
        if items.isEmpty { receipt = "I received an image but couldn’t read it. The app may hide this screen." }
        else if isPrivate { receipt = "I can see your screen. I kept the details on your device." }
        else { receipt = "I can see your screen. I put the labels I found in the conversation." }
        return Reply(text: answer, source: "Screen · on device", receipt: receipt)
    }
}

extension ScreenShare {
    @MainActor func guide(_ text: String, privateOnly: Bool, advice: Bool, agent: String? = nil) async throws -> ScreenGuide.Reply {
        let generation = VisualPrivacy.shared.generation
        let session = ScreenLink.session, book = DraftBook.shared
        let route = SharedConfig.useChatGPT
        let shot = try await frame()
        func stillShared() -> Bool {
            book === DraftBook.shared && route == SharedConfig.useChatGPT && session != nil && session == ScreenLink.session && generation == VisualPrivacy.shared.generation
        }
        try Task.checkCancellation()
        guard stillShared() else { throw CancellationError() }
        let labels = await ScreenGuide.labels(shot.jpeg)
        try Task.checkCancellation()
        guard stillShared() else { throw CancellationError() }
        let local = ScreenGuide.local(text, labels)
        guard !privateOnly, !LocalAnswer.on, SharedConfig.configured,
              !ScreenGuide.sensitive(text + " " + labels.map(\.text).joined(separator: " ")) else { return local }
        guard !labels.isEmpty,
              text.range(of: #"(?i)^can you see (?:my screen|it)(?: now)?[?.!]*$"#, options: .regularExpression) == nil,
              let packed = try? await Self.pack(shot.jpeg, at: shot.at) else { return local }
        try Task.checkCancellation()
        guard stillShared() else { throw CancellationError() }
        guard on, !LocalAnswer.on, let image = packed["image"] as? String else { return local }
        do {
            var payload: [String: Any] = ["text": String(text.prefix(2000)), "image": image, "advice": advice]
            if let agent { payload["agent"] = agent }
            let data = try await SharedConfig.postFromChat("/v1/screen/guide", payload, timeout: 11)
            try Task.checkCancellation()
            guard stillShared(), !LocalAnswer.on else { throw CancellationError() }
            guard let answer = data["answer"] as? String, !answer.isEmpty else { return local }
            return ScreenGuide.Reply(text: answer, source: "Screen · " + (data["source"] as? String ?? "Server"), local: false)
        } catch {
            try Task.checkCancellation()
            guard stillShared() else { throw CancellationError() }
            return local
        }
    }
}

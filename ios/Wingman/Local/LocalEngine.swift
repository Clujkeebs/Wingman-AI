// Runs an open AI model on this device: loads the file, and turns a conversation into an answer. Nothing leaves
// the device and nothing that is said is logged. Foundation and llama.cpp only, so it also runs on Linux.
import Foundation
import llama

struct LocalTurn: Equatable, Sendable {
    enum Who: String, Sendable { case system, owner, wingman }
    var who: Who
    var text: String
}

enum LocalProblem: LocalizedError, Equatable {
    case notAModel, noMemory, tooLong, stopped, silent
    var errorDescription: String? {
        switch self {
        case .notAModel: return "This file isn’t a model that can run here."
        case .noMemory: return "This model doesn’t fit in memory."
        case .tooLong: return "That is too long for this model. Try a shorter piece."
        case .stopped: return "The model stopped working. Ask again."
        case .silent: return "The model had no answer. Ask in other words."
        }
    }
}

/// One model at a time, and one answer at a time: there is no `await` inside an answer, so nothing can free the
/// model while it is in use.
actor LocalEngine {
    /// The model in memory. It is freed with this object.
    private final class Loaded {
        let path: String, context: Int, cpu: Bool
        let model: OpaquePointer, ctx: OpaquePointer, vocab: OpaquePointer
        let format: ChatFormat
        /// Some models can only go forward: what they read can't be partly taken back, only put back to a copy.
        let exact: Bool

        init(path: String, context: Int, cpu: Bool) throws {
            guard Loaded.looksRight(path) else { throw LocalProblem.notAModel }
            guard let model = Loaded.open(path, wordsOnly: false, cpu: cpu) else {
                try Task.checkCancellation()
                // The words are readable, so it is the size that was the trouble.
                guard let words = Loaded.open(path, wordsOnly: true, cpu: true) else { throw LocalProblem.notAModel }
                llama_model_free(words)
                throw LocalProblem.noMemory
            }
            var p = llama_context_default_params()
            let trained = Int(llama_model_n_ctx_train(model))
            p.n_ctx = UInt32(trained > 0 ? min(context, trained) : context)
            p.n_batch = UInt32(LocalEngine.step)
            p.n_ubatch = UInt32(LocalEngine.step)
            let threads = Int32(max(1, min(6, ProcessInfo.processInfo.activeProcessorCount - 2)))
            p.n_threads = threads
            p.n_threads_batch = threads
            p.swa_full = false // much less memory. Going back then needs the copy below.
            guard !llama_model_has_encoder(model), llama_model_has_decoder(model), !llama_model_is_diffusion(model) else {
                llama_model_free(model)
                throw LocalProblem.notAModel
            }
            guard let ctx = llama_init_from_model(model, p) else { llama_model_free(model); throw LocalProblem.noMemory }
            guard let vocab = llama_model_get_vocab(model), llama_get_memory(ctx) != nil else {
                llama_free(ctx); llama_model_free(model)
                throw LocalProblem.notAModel
            }
            self.path = path; self.context = context; self.cpu = cpu
            self.model = model; self.ctx = ctx; self.vocab = vocab
            format = ChatFormat(template: llama_model_chat_template(model, nil).map { String(cString: $0) } ?? "")
            exact = !llama_model_is_recurrent(model) && !llama_model_is_hybrid(model) && llama_model_n_swa(model) == 0
        }
        deinit { llama_free(ctx); llama_model_free(model) }

        private static func looksRight(_ path: String) -> Bool {
            guard let file = FileHandle(forReadingAtPath: path) else { return false }
            defer { try? file.close() }
            return (try? file.read(upToCount: 4)) == Data("GGUF".utf8)
        }

        private static func open(_ path: String, wordsOnly: Bool, cpu: Bool) -> OpaquePointer? {
            var p = llama_model_default_params()
            p.vocab_only = wordsOnly
            // Called while it loads, on the thread of the task that asked, so a stopped task stops the loading too.
            p.progress_callback = { _, _ in !Task.isCancelled }
            if cpu {
                p.n_gpu_layers = 0
                var none: [ggml_backend_dev_t?] = [nil]
                return none.withUnsafeMutableBufferPointer { p.devices = $0.baseAddress; return llama_model_load_from_file(path, p) }
            }
            p.n_gpu_layers = 999
            return llama_model_load_from_file(path, p)
        }
    }

    /// How much is read in one go. An answer can be stopped between two of these.
    static let step = 512
    private static let started: Void = {
        llama_log_set({ _, _, _ in }, nil)
        llama_backend_init()
    }()

    private var loaded: Loaded?
    /// Everything the model has read so far, so the next question only adds what is new.
    private var past: [llama_token] = []
    /// A copy of the model's state just before its last answer, for models that can't go back by themselves.
    private var mark: (count: Int, state: [UInt8])?
    /// Where an overlong conversation was cut last time. Cutting at the same place keeps what was read.
    private var cut = 0

    private var requestedContext = 0
    var usingCPU: Bool { loaded?.cpu == true }
    static func reducedContext(_ requested: Int) -> Int { min(2048, requested) }

    /// Try the same file with less working memory when graphics allocation fails.
    /// Remember a successful fallback so the next prompt does not retry Metal.
    func load(path: String, context: Int, cpuOnly: Bool = false) throws {
        try Task.checkCancellation()
        if let loaded, loaded.path == path, requestedContext == context, !cpuOnly || loaded.cpu { return }
        unload()
        _ = LocalEngine.started
        #if targetEnvironment(simulator)
        let cpu = true
        #else
        let cpu = cpuOnly
        #endif
        do {
            loaded = try Loaded(path: path, context: context, cpu: cpu)
        } catch LocalProblem.noMemory {
            try Task.checkCancellation()
            let smaller = Self.reducedContext(context)
            guard !cpu || smaller < context else { throw LocalProblem.noMemory }
            loaded = try Loaded(path: path, context: smaller, cpu: true)
        }
        requestedContext = context
    }

    /// A real generation without tools, history or any user content.
    func probe(grammar: String?, system: String) async throws {
        let turns = [LocalTurn(who: .system, text: system),
                     LocalTurn(who: .owner, text: grammar == nil ? "Reply with one word: ready." : "Show the remaining tasks on the rehearsal list")]
        if let grammar {
            let result = try await act(turns, grammar: grammar, limit: 100) { _ in }
            guard let command = try? JSONSerialization.jsonObject(with: Data(result.raw.utf8)) as? [String: Any],
                  command["do"] is String else { throw LocalProblem.silent }
        } else {
            _ = try await answer(turns, limit: 96) { _ in }
        }
    }

    func unload() {
        loaded = nil
        past = []; mark = nil; cut = 0
    }

    /// A probe can demonstrate generation without proving a reply finished.
    struct Prose: Sendable {
        enum End: Equatable, Sendable { case model, marker, limit }
        let text: String
        let end: End

        struct Incomplete: LocalizedError {
            var errorDescription: String? {
                "This reply hit the device model’s limit. Ask for a shorter reply or split the request."
            }
        }

        func confirmed() throws -> String {
            guard end != .limit else { throw Incomplete() }
            return text
        }
    }

    func answer(_ turns: [LocalTurn], limit: Int, writing: Bool = false, onText: @Sendable (String) -> Void) async throws -> Prose {
        let (l, size, limit) = try prepare(turns, limit: limit)


        guard let sampler = LocalEngine.sampler(l.vocab, writing: writing) else { throw LocalProblem.noMemory }
        defer { llama_sampler_free(sampler) }
        var reply = Reply(ends: l.format.guessed ? ChatFormat.guess : [])
        var end = Prose.End.limit
        for _ in 0..<limit {
            try Task.checkCancellation()
            let next = llama_sampler_sample(sampler, l.ctx, -1)
            if llama_vocab_is_eog(l.vocab, next) { end = .model; break }
            let new = reply.add(piece(next, l))
            if !new.isEmpty { onText(new) }
            if reply.over { end = .marker; break }
            if past.count >= size { break }
            try read(past + [next], from: past.count, upTo: past.count + 1, l)
        }
        try Task.checkCancellation()
        let rest = reply.end()
        if !rest.isEmpty { onText(rest) }
        let text = reply.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw LocalProblem.silent }
        return Prose(text: text, end: end)
    }

    /// One piece of what it wrote, and how likely the model held it (the natural logarithm, before the grammar had a say).
    struct Piece: Codable, Equatable, Sendable { let text: String; let sure: Double }
    struct Written: Equatable, Sendable { var raw = ""; var pieces: [Piece] = [] }

    /// Writes in the form the grammar allows and in no other, always the likeliest way. `onText` gets everything written so far.
    func act(_ turns: [LocalTurn], grammar: String, limit: Int, onText: @Sendable (String) -> Void) async throws -> Written {
        let (l, size, limit) = try prepare(turns, limit: limit)
        guard let form = llama_sampler_init_grammar(l.vocab, grammar, "root") else { throw LocalProblem.notAModel }
        defer { llama_sampler_free(form) }
        var out = Written(), bytes: [UInt8] = []
        for _ in 0..<limit {
            try Task.checkCancellation()
            guard let logits = llama_get_logits_ith(l.ctx, -1) else { throw LocalProblem.stopped }
            let all = UnsafeBufferPointer(start: logits, count: Int(llama_vocab_n_tokens(l.vocab)))
            guard let next = LocalEngine.likeliest(all, form) else { break }
            if llama_vocab_is_eog(l.vocab, next) { break }
            llama_sampler_accept(form, next)
            let new = piece(next, l)
            out.pieces.append(Piece(text: String(decoding: new, as: UTF8.self), sure: LocalEngine.log(all, next)))
            bytes += new
            out.raw = String(decoding: bytes.prefix(Reply.whole(bytes)), as: UTF8.self)
            onText(out.raw)
            if past.count >= size || (out.pieces.count % 32 == 0 && LocalEngine.circles(out.raw)) { break }
            try read(past + [next], from: past.count, upTo: past.count + 1, l)
        }
        return out
    }

    /// The likeliest word the grammar takes. It is asked about the likeliest one alone first: asking about all of them takes far longer.
    private static func likeliest(_ all: UnsafeBufferPointer<Float>, _ form: UnsafeMutablePointer<llama_sampler>) -> llama_token? {
        func first(_ words: inout [llama_token_data]) -> llama_token? {
            words.withUnsafeMutableBufferPointer { list in
                var array = llama_token_data_array(data: list.baseAddress, size: list.count, selected: -1, sorted: false)
                llama_sampler_apply(form, &array)
                var best: llama_token_data?
                for i in 0..<array.size { if let w = array.data?[i], w.logit > -.infinity, w.logit > (best?.logit ?? -.infinity) { best = w } }
                return best?.id
            }
        }
        var top = 0
        for i in all.indices where all[i] > all[top] { top = i }
        var one = [llama_token_data(id: llama_token(top), logit: all[top], p: 0)]
        if let id = first(&one) { return id }
        var every = all.indices.map { llama_token_data(id: llama_token($0), logit: all[$0], p: 0) }
        return first(&every)
    }
    private static func log(_ all: UnsafeBufferPointer<Float>, _ word: llama_token) -> Double {
        var top = -Float.infinity
        for x in all where x > top { top = x }
        var sum = 0.0
        for x in all { sum += exp(Double(x - top)) }
        return Double(all[Int(word)] - top) - Foundation.log(sum)
    }
    /// A small model can get stuck and say the same thing for ever.
    static func circles(_ s: String) -> Bool {
        let end = String(s.suffix(40))
        guard end.count == 40 else { return false }
        return s.suffix(800).components(separatedBy: end).count > 3
    }

    // MARK: Reading

    /// Retry only before producing a token. No duplicate text or tool invocation.
    private func prepare(_ turns: [LocalTurn], limit: Int) throws -> (Loaded, Int, Int) {
        guard let path = loaded?.path else { throw LocalProblem.stopped }
        let cpu = usingCPU
        do { return try prepareOnce(turns, limit: limit) }
        catch LocalProblem.stopped where !cpu {
            try Task.checkCancellation()
            let original = requestedContext
            try load(path: path, context: Self.reducedContext(original), cpuOnly: true)
            requestedContext = original
            return try prepareOnce(turns, limit: limit)
        }
    }

    private func prepareOnce(_ turns: [LocalTurn], limit: Int) throws -> (Loaded, Int, Int) {
        guard let l = loaded else { throw LocalProblem.stopped }
        let size = Int(llama_n_ctx(l.ctx)), count = min(max(limit, 1), size / 2)
        try take(turns, room: size - count, l)
        return (l, size, count)
    }

    /// Reads what is new in a conversation, up to where the answer starts.
    private func take(_ turns: [LocalTurn], room: Int, _ l: Loaded) throws {
        let prompt = try fit(turns, room: room, l)
        guard !prompt.isEmpty else { throw LocalProblem.notAModel }
        let words = prompt + tokens(l.format.quiet, special: true, l)
        // The last piece is always read again: the answer starts from it.
        try read(words, from: back(to: min(shared(words), prompt.count - 1), l), upTo: prompt.count - 1, l)
        if !l.exact, mark?.count != past.count { mark = copy(l) }
        try read(words, from: past.count, upTo: words.count, l)
    }

    private func shared(_ words: [llama_token]) -> Int { zip(words, past).prefix { $0 == $1 }.count }

    private func read(_ words: [llama_token], from start: Int, upTo end: Int, _ l: Loaded) throws {
        var at = start
        while at < end {
            try Task.checkCancellation()
            var part = Array(words[at..<min(at + LocalEngine.step, end)])
            let count = Int32(part.count)
            let result = part.withUnsafeMutableBufferPointer { llama_decode(l.ctx, llama_batch_get_one($0.baseAddress, count)) }
            guard result == 0 else {
                // After a failure, such as iOS taking the graphics away, the model has to be loaded again.
                unload()
                throw LocalProblem.stopped
            }
            past += part
            at += part.count
        }
    }

    /// Goes back to the first `keep` words, or as near before it as this model can. Returns where it is now.
    private func back(to keep: Int, _ l: Loaded) -> Int {
        guard keep < past.count else { return past.count }
        let memory = llama_get_memory(l.ctx)
        if l.exact, llama_memory_seq_rm(memory, 0, llama_pos(keep), -1) {
            past.removeLast(past.count - keep)
        } else if let mark, mark.count <= keep, restore(mark.state, l), llama_memory_seq_rm(memory, 0, llama_pos(mark.count), -1) {
            past.removeLast(past.count - mark.count)
        } else {
            llama_memory_clear(memory, true)
            past = []; mark = nil
        }
        return past.count
    }

    private static let partial = llama_state_seq_flags(LLAMA_STATE_SEQ_FLAGS_PARTIAL_ONLY)
    private func copy(_ l: Loaded) -> (count: Int, state: [UInt8])? {
        var state = [UInt8](repeating: 0, count: llama_state_seq_get_size_ext(l.ctx, 0, LocalEngine.partial))
        let got = llama_state_seq_get_data_ext(l.ctx, &state, state.count, 0, LocalEngine.partial)
        return got > 0 ? (past.count, state) : nil
    }
    private func restore(_ state: [UInt8], _ l: Loaded) -> Bool {
        llama_state_seq_set_data_ext(l.ctx, state, state.count, 0, LocalEngine.partial) > 0
    }

    // MARK: Words in and out

    /// The conversation as this model reads it. When it is too long the oldest turns go, never the first instructions.
    private func fit(_ turns: [LocalTurn], room: Int, _ l: Loaded) throws -> [llama_token] {
        let rules = turns.filter { $0.who == .system }, talk = turns.filter { $0.who != .system }
        // Every cut starts at something you said.
        let starts = talk.indices.filter { $0 == 0 || talk[$0].who == .owner }
        guard let last = starts.last else { throw LocalProblem.silent }
        func from(_ i: Int) -> [llama_token] { spelled(rules + talk[i...], l) }
        let whole = from(0)
        if whole.count <= room { cut = 0; return whole }
        if cut > 0, starts.contains(cut) {
            let same = from(cut)
            if same.count <= room { return same }
        }
        // Cut deep, so the next few turns fit without cutting again.
        var kept = from(last)
        guard kept.count <= room else { throw LocalProblem.tooLong }
        cut = last
        for i in starts.dropLast().reversed() where i > 0 {
            let more = from(i)
            guard more.count <= room / 2 else { break }
            kept = more; cut = i
        }
        return kept
    }

    /// The model's own chat format around each turn. What was said is spelled out as plain text, so words that look
    /// like the format's own marks stay words.
    private func spelled(_ turns: [LocalTurn], _ l: Loaded) -> [llama_token] {
        let bos = llama_vocab_bos(l.vocab)
        var out = (llama_vocab_get_add_bos(l.vocab) || l.format.explicitStart) && bos >= 0 ? [bos] : []
        for part in l.format.parts(turns) { out += tokens(part.text, special: part.mark, l) }
        return out
    }

    private func tokens(_ text: String, special: Bool, _ l: Loaded) -> [llama_token] {
        guard !text.isEmpty else { return [] }
        let bytes = Int32(text.utf8.count)
        var out = [llama_token](repeating: 0, count: Int(bytes) + 8)
        var n = llama_tokenize(l.vocab, text, bytes, &out, Int32(out.count), false, special)
        if n < 0, n > Int32.min {
            out = [llama_token](repeating: 0, count: Int(-n))
            n = llama_tokenize(l.vocab, text, bytes, &out, Int32(out.count), false, special)
        }
        return Array(out.prefix(max(0, Int(n))))
    }

    private func piece(_ token: llama_token, _ l: Loaded) -> [UInt8] {
        var out = [CChar](repeating: 0, count: 64)
        var n = llama_token_to_piece(l.vocab, token, &out, Int32(out.count), 0, true)
        if n < 0 {
            out = [CChar](repeating: 0, count: Int(-n))
            n = llama_token_to_piece(l.vocab, token, &out, Int32(out.count), 0, true)
        }
        let bytes = out.prefix(max(0, Int(n))).map { UInt8(bitPattern: $0) }
        // The format's own marks are not part of the answer, except the ones that say it is thinking.
        if llama_vocab_is_control(l.vocab, token), !Reply.marks.contains(String(decoding: bytes, as: UTF8.self)) { return [] }
        return bytes
    }

    private static func sampler(_ vocab: OpaquePointer, writing: Bool) -> UnsafeMutablePointer<llama_sampler>? {
        guard let chain = llama_sampler_chain_init(llama_sampler_chain_default_params()) else { return nil }
        if writing {
            llama_sampler_chain_add(chain, llama_sampler_init_penalties(llama_vocab_n_tokens(vocab), 64, 1.08, 0, 0))
            llama_sampler_chain_add(chain, llama_sampler_init_greedy())
            return chain
        }
        llama_sampler_chain_add(chain, llama_sampler_init_top_k(40))
        llama_sampler_chain_add(chain, llama_sampler_init_penalties(llama_vocab_n_tokens(vocab), 64, 1.05, 0, 0))
        llama_sampler_chain_add(chain, llama_sampler_init_top_p(0.9, 1))
        llama_sampler_chain_add(chain, llama_sampler_init_min_p(0.05, 1))
        llama_sampler_chain_add(chain, llama_sampler_init_temp(0.6))
        llama_sampler_chain_add(chain, llama_sampler_init_dist(LLAMA_DEFAULT_SEED))
        return chain
    }
}

/// How a model wants a conversation written down.
struct ChatFormat {
    /// What a model writes when it was given a guessed format and goes on by itself.
    static let guess = ["<|im_end|>", "<|im_start|>"]
    let template: String
    // MiniCPM5 explicitly begins its ChatML template with <s>. The native ChatML formatter omits it.
    var explicitStart: Bool { template.hasPrefix("{{- bos_token }}") && template.contains("<|im_start|>") }
    /// Its own format is not one we know.
    var guessed: Bool { !template.contains("<|turn>") && (template.isEmpty || llama_chat_apply_template(template, nil, 0, true, nil, 0) < 0) }
    /// Said for the model before its answer, so it answers right away instead of thinking out loud first.
    var quiet: String { template.contains("</think>") ? "<think>\n\n</think>\n\n" : "" }

    /// The marks of the format and what was said, in order and apart.
    func parts(_ turns: [LocalTurn]) -> [(text: String, mark: Bool)] {
        // The format is made with stand-ins for what was said, two characters no model uses.
        let whole = written(turns.indices.map { (turns[$0].who, "\u{E000}\($0)\u{E001}") })
        var out: [(String, Bool)] = []
        for (n, piece) in whole.components(separatedBy: "\u{E000}").enumerated() {
            guard n > 0, let end = piece.firstIndex(of: "\u{E001}"), let i = Int(piece[..<end]), turns.indices.contains(i) else { out.append((piece, true)); continue }
            out.append((turns[i].text.trimmingCharacters(in: .whitespacesAndNewlines), false))
            out.append((String(piece[piece.index(after: end)...]), true))
        }
        return out
    }

    private func written(_ turns: [(who: LocalTurn.Who, text: String)]) -> String {
        if template.contains("<|turn>") { return gemma4(turns) }
        let roles: [LocalTurn.Who: String] = [.system: "system", .owner: "user", .wingman: "assistant"]
        let held = turns.map { (strdup(roles[$0.who]!), strdup($0.text)) }
        defer { for h in held { free(h.0); free(h.1) } }
        let chat = held.map { llama_chat_message(role: $0.0, content: $0.1) }
        // llama.cpp knows the common formats by sight. For any other, ChatML is the best guess.
        for name in [template, "chatml"] where !name.isEmpty {
            let size = llama_chat_apply_template(name, chat, chat.count, true, nil, 0)
            guard size > 0 else { continue }
            var out = [CChar](repeating: 0, count: Int(size) + 1)
            llama_chat_apply_template(name, chat, chat.count, true, &out, size + 1)
            return String(decoding: out.prefix(Int(size)).map { UInt8(bitPattern: $0) }, as: UTF8.self)
        }
        return ""
    }

    /// Gemma 4's format, which llama.cpp's own list doesn't have.
    private func gemma4(_ turns: [(who: LocalTurn.Who, text: String)]) -> String {
        let roles: [LocalTurn.Who: String] = [.system: "system", .owner: "user", .wingman: "model"]
        return turns.map { "<|turn>\(roles[$0.who]!)\n\($0.text)<turn|>\n" }.joined() + "<|turn>model\n"
    }
}

/// Turns what a model writes into words to show: whole characters only, and nothing it said to itself.
struct Reply {
    static let thoughts = [("<think>", "</think>"), ("<|channel>", "<channel|>")]
    static let marks = thoughts.flatMap { [$0.0, $0.1] }

    /// Words that end the answer.
    private let ends: [String]
    private(set) var text = ""
    private(set) var over = false
    /// A character can arrive in pieces.
    private var bytes: [UInt8] = []
    /// May be the start of a mark.
    private var held = ""
    /// What closes the thought it is in.
    private var closing: String?

    init(ends: [String] = []) { self.ends = ends }

    /// Returns the new words to show.
    mutating func add(_ new: [UInt8]) -> String {
        bytes += new
        let whole = Reply.whole(bytes)
        held += String(decoding: bytes.prefix(whole), as: UTF8.self)
        bytes.removeFirst(whole)
        return take()
    }

    /// The last of it. Half a character at the very end is left out.
    mutating func end() -> String {
        var out = take()
        if closing == nil, !over { out += show(held) }
        held = ""
        return out
    }

    static func strip(_ s: String) -> String {
        var r = Reply()
        _ = r.add(Array(s.utf8)); _ = r.end()
        return r.text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// How many bytes are whole characters. At most three at the end can be the start of one.
    static func whole(_ b: [UInt8]) -> Int {
        for back in 1...3 where back <= b.count {
            let c = b[b.count - back]
            if c & 0xC0 == 0x80 { continue } // the inside of a character
            let size = c >= 0xF0 ? 4 : c >= 0xE0 ? 3 : c >= 0xC0 ? 2 : 1
            return size > back ? b.count - back : b.count
        }
        return b.count
    }

    private mutating func take() -> String {
        var out = ""
        while !over {
            if let mark = closing {
                guard let r = held.range(of: mark) else { held = Reply.tail(held, [mark]); break }
                held = String(held[r.upperBound...]); closing = nil
                continue
            }
            let all = Reply.marks + ends
            guard let (r, mark) = all.compactMap({ m in held.range(of: m).map { ($0, m) } }).min(by: { $0.0.lowerBound < $1.0.lowerBound }) else {
                let keep = Reply.tail(held, all)
                out += show(String(held.dropLast(keep.count)))
                held = keep
                break
            }
            out += show(String(held[..<r.lowerBound]))
            held = String(held[r.upperBound...])
            if ends.contains(mark) { over = true; held = "" }
            closing = Reply.thoughts.first { $0.0 == mark }?.1
        }
        return out
    }

    /// The end of the text that could still become one of the marks.
    private static func tail(_ s: String, _ marks: [String]) -> String {
        let longest = marks.map(\.count).max() ?? 0
        for n in stride(from: min(longest - 1, s.count), to: 0, by: -1) {
            let end = String(s.suffix(n))
            if marks.contains(where: { $0.hasPrefix(end) }) { return end }
        }
        return ""
    }

    private mutating func show(_ s: String) -> String {
        let new = text.isEmpty ? String(s.drop(while: \.isWhitespace)) : s
        text += new
        return new
    }
}

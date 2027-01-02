// The models kept on this device: a short list of good ones, the ones you add, getting them, and asking them.
// iOS does the downloading, so it goes on while Wingman is closed, and a stopped one picks up where it was. It waits for Wi-Fi, unless you
// said yes to mobile data.
import Foundation
import Network
import UIKit
import Combine
import CryptoKit

/// Bound to one chat turn. Tests, calls and reference summaries never
/// publish their runtime state to whichever transcript happens to be visible.
typealias LocalProgress = @MainActor @Sendable (String) -> Void

struct LocalModel: Identifiable, Equatable, Codable {
    let id: String
    let name: String
    let maker: String
    let about: String
    let license: String
    let bytes: Int64
    /// Empty when Hugging Face gave none.
    let sha256: String
    let url: URL
    /// GB of memory the device needs to have.
    let memory: Double
    /// "1.3 GB", short enough for a button.
    var size: String {
        guard bytes >= 1_000_000_000 else { return "\(max(1, Int((Double(bytes) / 1e6).rounded()))) MB" }
        return (Double(bytes) / 1e9).formatted(.number.precision(.fractionLength(1))) + " GB"
    }
    /// In a sentence Winglet needs no version.
    var short: String { id == MiniRules.model ? "Winglet" : name }
}

/// A file on Hugging Face, from a link someone copied there.
struct HubFile: Equatable {
    let repo: String, revision: String, path: String
    var name: String { String(path.split(separator: "/").last ?? "") }

    init?(_ link: String) {
        var link = link.trimmingCharacters(in: .whitespacesAndNewlines)
        if !link.contains("://") { link = "https://" + link }
        guard let url = URLComponents(string: link), url.scheme?.lowercased() == "https", url.host?.lowercased() == "huggingface.co", url.port == nil, url.user == nil else { return nil }
        // huggingface.co/<maker>/<name>/blob/<version>/<folders and file>
        let p = url.path.split(separator: "/").map(String.init)
        guard p.count >= 5, ["blob", "resolve"].contains(p[2]), p.last!.lowercased().hasSuffix(".gguf"), !p.contains("..") else { return nil }
        repo = p[0] + "/" + p[1]; revision = p[3]; path = p[4...].joined(separator: "/")
    }

    static func url(_ pieces: String...) -> URL? {
        var c = URLComponents()
        c.scheme = "https"; c.host = "huggingface.co"
        c.path = "/" + pieces.joined(separator: "/")
        return c.url
    }
}

@MainActor
final class LocalModels: NSObject, ObservableObject {
    static let shared = LocalModels()
    /// iOS carries the downloads in two lines: one that waits for Wi-Fi, and one for those you let use mobile data.
    nonisolated static let sessionName = "wingman.local-models", mobileName = "wingman.local-models.mobile"

    enum State: Equatable { case none, loading(Double), checking, ready, failed(String) }

    @Published private(set) var states: [String: State] = [:]
    @Published var chosen: String { didSet { if chosen != oldValue { SharedConfig.defaults.set(chosen, forKey: "localModel") } } }
    @Published private(set) var added: [LocalModel]
    @Published private(set) var thinking = false
    /// The way to the internet costs by the gigabyte right now: mobile data, or a phone’s hotspot.
    @Published private(set) var costly = false
    /// There is no internet at all.
    @Published private(set) var cut = false
    /// Set by the app delegate when iOS wakes the app to say the downloads of one of the two are done.
    var finishEvents: [String: () -> Void] = [:]

    var all: [LocalModel] { LocalModels.catalogue + added }
    var current: LocalModel? {
        guard chosen.isEmpty || states[chosen] == .ready else { return nil }
        let id = LocalModels.pick(chosen, ready: all.map(\.id).filter { states[$0] == .ready })
        return all.first { $0.id == id }
    }
    var ready: Bool { current != nil }
    var hasPair: Bool { states[MiniRules.quick] == .ready && states[MiniRules.model] == .ready }
    var automatic: Bool { chosen.isEmpty && ready }

    /// Resolve once per turn. A manual choice always wins, including imported models.
    nonisolated static func route(_ text: String, chosen: String, ready: [String], followUp: Bool) -> String? {
        guard chosen.isEmpty || ready.contains(chosen) else { return nil }
        guard chosen.isEmpty, ready.contains(MiniRules.quick), ready.contains(MiniRules.model) else {
            return pick(chosen, ready: ready)
        }
        let involved = #"\b(?:plan|prioriti[sz]e|compare|analy[sz]e|reason|explain|why|debug|fix|build|design|code|implement|function|script|python|javascript|swift|sql|strategy|checklist|steps|decide|calculate|solve|prove|review|tradeoffs?|then|and|if|because)\b"#
        let complex = followUp || text.count > 100 || text.contains("\n") || text.range(of: involved, options: [.regularExpression, .caseInsensitive]) != nil
        return complex ? MiniRules.model : MiniRules.quick
    }

    func resolve(_ text: String, followUp: Bool, question: Bool = false) -> LocalModel? {
        // Prefer the larger installed Winglet for explanations, even short ones.
        if question && chosen.isEmpty && hasPair { return Self.mini }
        let id = Self.route(text, chosen: chosen, ready: all.map(\.id).filter { states[$0] == .ready }, followUp: followUp)
        return all.first { $0.id == id }
    }
    /// Which one answers: yours if you chose one, else the first on the list that is here. Winglet stands first.
    nonisolated static func pick(_ chosen: String, ready: [String]) -> String? { ready.contains(chosen) ? chosen : ready.first }
    /// The one that is on its way, Winglet before any other.
    var coming: LocalModel? { all.first { if case .loading = states[$0.id] { return true }; return states[$0.id] == .checking } }

    @Published private(set) var betaOne: Bool?
    @Published private(set) var updating = false
    @Published private(set) var updateMessage = ""
    private let engine = LocalEngine()
    private var callInference = false
    @Published private(set) var checkingModel: String?
    @Published private(set) var checkResult: [String: String] = [:]

    private var onCall: Bool { LiveCall.shared.active && !LiveCall.shared.muted }

    /// Share the normal inference lock. Never evict a model that is answering.
    func testModel(_ m: LocalModel) async {
        guard !thinking, !updating, states[m.id] == .ready, !Fixture.on else { return }
        let setup = MiniRules.supports(m.id) ? MiniRules.shared.setup : nil
        if MiniRules.supports(m.id), setup == nil {
            checkResult[m.id] = "Device tools are missing. Update Wingman and keep the model."
            return
        }
        checkingModel = m.id
        checkResult[m.id] = nil
        thinking = true
        ended = nil
        defer { checkingModel = nil; thinking = false; job = nil }
        let engine = engine, path = m.file.path
        // Exercise the same prose path as a question in the composer. A
        // grammar-conforming tool plan cannot establish that chat works.
        let turns = [LocalTurn(who: .system, text: LocalAnswer.questionRules),
                     LocalTurn(who: .owner, text: "In one short sentence, why do people plant trees?")]
        let size = context(for: m)
        let task = Task.detached(priority: .userInitiated) {
            try await engine.load(path: path, context: size)
            try Task.checkCancellation()
            let prose = try await engine.answer(turns, limit: 128, writing: true) { _ in }
            try Task.checkCancellation()
            let answer = try LocalAnswer.checkedText(prose.confirmed())
            let processor = await engine.usingCPU
            return "Why plant trees?\n" + answer + (processor ? "\nOn device · CPU" : "\nOn device · Graphics enabled")
        }
        job = task
        do {
            let result = try await withTaskCancellationHandler { try await task.value } onCancel: { task.cancel() }
            try Task.checkCancellation()
            if states[m.id] == .ready { checkResult[m.id] = result }
        } catch {
            if states[m.id] == .ready { checkResult[m.id] = ended?.localizedDescription ?? error.localizedDescription }
        }
    }

    private func context(for m: LocalModel) -> Int {
        if onCall || ProcessInfo.processInfo.physicalMemory < 5_000_000_000 { return 2048 }
        return added.contains(m) || MiniRules.supports(m.id) ? 4096 : 8192
    }

    func inspectVersion() async {
        let m = Self.mini
        guard !Fixture.on, states[m.id] == .ready, betaOne == nil else { return }
        let identity = await Task.detached(priority: .utility) {
            try? LocalModels.digest(of: m.file)
        }.value
        guard states[m.id] == .ready, betaOne == nil else { return }
        guard identity == WingletUpdate.oldHash || identity == m.sha256 else {
            updateMessage = "Couldn’t verify this version. Your model hasn’t been changed."
            return
        }
        betaOne = identity == WingletUpdate.oldHash
        updateMessage = ""
    }

    func updateWinglet() async {
        let m = Self.mini
        guard !updating, !thinking, betaOne == true, states[m.id] == .ready else { return }
        let free = (try? URL.applicationSupportDirectory.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage ?? .max
        guard free > m.bytes + WingletUpdate.size + 100_000_000 else {
            updateMessage = "Free up 1.8 GB to build the update safely. Your current model stays available."
            return
        }
        checkResult[m.id] = nil
        updating = true
        defer { updating = false }
        let output = LocalModel.folder.appendingPathComponent("winglet.updating")
        try? FileManager.default.removeItem(at: output)
        defer { try? FileManager.default.removeItem(at: output) }
        do {
            updateMessage = "Downloading changes over Wi-Fi…"
            let config = URLSessionConfiguration.ephemeral
            config.allowsCellularAccess = false
            config.timeoutIntervalForResource = 1800
            let session = URLSession(configuration: config)
            defer { session.invalidateAndCancel() }
            let (file, response) = try await session.download(from: WingletUpdate.url)
            defer { try? FileManager.default.removeItem(at: file) }
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw WingletUpdate.Failure.corrupt }
            updateMessage = "Applying and verifying updates…"
            try await Task.detached(priority: .utility) {
                guard try LocalModels.whole(file, bytes: WingletUpdate.size, sha256: WingletUpdate.digest) else { throw WingletUpdate.Failure.corrupt }
                try WingletUpdate.restore(base: m.file, patch: file, output: output, bytes: m.bytes, expected: m.sha256)
            }.value
            try Task.checkCancellation()
            guard !thinking else { throw Problem.busy }
            await engine.unload()
            guard rename(output.path, m.file.path) == 0 else { throw WingletUpdate.Failure.corrupt }
            betaOne = false
            updateMessage = "Updated to Beta 2."
        } catch {
            updateMessage = "Update paused. Your previous model is still installed. Try again on Wi-Fi with Wingman open."
        }
    }
    private var job: Task<String, Error>?
    /// Why the answer in hand was ended by the device, not by you.
    private var ended: Problem?
    private var wifi: URLSession!, mobile: URLSession!
    /// Which download it is: iOS counts them anew in each line.
    private struct Ride: Equatable { let mobile: Bool, id: Int }
    /// The one download per model.
    private var active: [String: Ride] = [:]
    /// You let these use mobile data.
    private var allowed: Set<String> = []
    private let path = NWPathMonitor()
    private var checks: [String: Task<Void, Never>] = [:]
    @Published private(set) var recovering = Set<String>()
    private var tries: [String: Int] = [:]
    private var refused: [String: String] = [:]
    /// Went on from a stopped download. The address it kept may be too old by now.
    private var resumed: Set<String> = []

    // MARK: The list

    /// Wingman’s own: the model the rules in mini.js were measured with. Base, maker, licence, version, file, bytes and checksum are those of
    /// `model` in src/core/mini.json (LocalTests compares them).
    nonisolated static let mini = LocalModel(
        id: MiniRules.model, name: "Winglet Beta 2", maker: "Built on MiniCPM5-2B by OpenBMB",
        about: "For reminders, task lists and short code examples. Works offline. Check important details.",
        license: "Apache 2.0", bytes: 1561314880,
        sha256: "f0c4ccd789147ccabd80917c081402ec2484fc56e3879a6f231b23f0a6501d56",
        url: URL(string: "https://github.com/Clujkeebs/Wingman-AI/releases/download/winglet-2/winglet.gguf")!,
        memory: needs(1561314880))

    /// What Winglet was called before it had its name. Whoever has it keeps it.
    nonisolated static let once = "wingman-mini"
    nonisolated static func named(_ id: String?) -> String? { id == once ? mini.id : id }

    nonisolated static let quick = LocalModel(
        id: MiniRules.quick, name: "Winglet Quick", maker: "Built on Qwen3-0.6B by the Qwen team",
        about: "A smaller download for everyday requests. Works offline. Choose Winglet for more involved tasks.",
        license: "Apache 2.0", bytes: 484219680,
        sha256: "7eff8b9aba57fc45700851a9228f4bc95108d8a4d8363248723a77902b3e1ead",
        url: URL(string: "https://github.com/Clujkeebs/Wingman-AI/releases/download/winglet-quick-1/winglet-quick.gguf")!,
        memory: 3)

    var suggested: LocalModel { fits(Self.mini) ? Self.mini : Self.quick }

    /// All free to use (Apache 2.0). Each address names one exact version of the file.
    nonisolated static let catalogue: [LocalModel] = [
        mini, quick,
        listed("qwen3.5-0.8b", "Qwen 3.5 Small", "Alibaba", "Quick replies and short rewrites. Runs on anything.",
               "unsloth/Qwen3.5-0.8B-GGUF", "6ab461498e2023f6e3c1baea90a8f0fe38ab64d0", "Qwen3.5-0.8B-Q4_K_M.gguf",
               532_517_120, "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517"),
        listed("qwen3.5-2b", "Qwen 3.5 Medium", "Alibaba", "Everyday questions, summaries and drafts.",
               "unsloth/Qwen3.5-2B-GGUF", "f6d5376be1edb4d416d56da11e5397a961aca8ae", "Qwen3.5-2B-Q4_K_M.gguf",
               1_280_835_840, "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223"),
        listed("qwen3.5-4b", "Qwen 3.5 Large", "Alibaba", "The best answers here: harder questions, code and long texts.",
               "unsloth/Qwen3.5-4B-GGUF", "e87f176479d0855a907a41277aca2f8ee7a09523", "Qwen3.5-4B-Q4_K_M.gguf",
               2_740_937_888, "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4"),
        listed("gemma-4-e2b", "Gemma 4", "Google", "Natural conversation and many languages.",
               "unsloth/gemma-4-E2B-it-GGUF", "0314792d7f1f7e229411f620751375812bb9faf2", "gemma-4-E2B-it-Q4_K_M.gguf",
               3_106_738_272, "740185b21d22ceb83a11c3aa62ad5842ef32c70f6096d756bbee85a1e4ec34b8"),
    ]
    nonisolated private static func listed(_ id: String, _ name: String, _ maker: String, _ about: String, _ repo: String, _ commit: String, _ file: String, _ bytes: Int64, _ sha256: String) -> LocalModel {
        LocalModel(id: id, name: name, maker: maker, about: about, license: "Apache 2.0", bytes: bytes, sha256: sha256,
                   url: HubFile.url(repo, "resolve", commit, file)!, memory: needs(bytes))
    }

    /// The file, room to work, and twice that: iOS gives one app about half of the memory.
    nonisolated static func needs(_ bytes: Int64) -> Double { (2 * (Double(bytes) / 1e9 * 1.15 + 0.4)).rounded(.up) }
    /// iOS reports a little less than the device is sold with, so whole GB are compared.
    nonisolated static func fits(_ m: LocalModel, memory: UInt64) -> Bool { (Double(memory) / 1_073_741_824).rounded(.up) >= m.memory }
    func fits(_ m: LocalModel) -> Bool { Fixture.on || LocalModels.fits(m, memory: ProcessInfo.processInfo.physicalMemory) }
    #if DEBUG
    /// For the pictures: nothing is downloaded.
    func pretend(_ s: [String: State]) { states = s }
    #endif

    override init() {
        let store = SharedConfig.defaults
        chosen = LocalModels.named(store.string(forKey: "localModel")) ?? ""
        added = (store.data(forKey: "localAdded").flatMap { try? JSONDecoder().decode([LocalModel].self, from: $0) } ?? []).filter {
            !$0.url.isFileURL || FileManager.default.fileExists(atPath: $0.file.path)
        }
        super.init()
        guard !Fixture.on else { return }
        func open(_ name: String) -> URLSession {
            let c = URLSessionConfiguration.background(withIdentifier: name)
            c.isDiscretionary = false
            c.sessionSendsLaunchEvents = true
            c.timeoutIntervalForResource = 7 * 24 * 3600
            c.allowsExpensiveNetworkAccess = name == LocalModels.mobileName
            return URLSession(configuration: c, delegate: self, delegateQueue: .main)
        }
        LocalModels.move(LocalModels.once, to: LocalModels.mini.id, in: LocalModel.folder)
        wifi = open(LocalModels.sessionName); mobile = open(LocalModels.mobileName)
        for m in all {
            // Never discard a previous download just because the catalogue changed.
            if has(m.file), size(m.file) != m.bytes {
                let previous = m.file.appendingPathExtension("previous")
                do { try FileManager.default.moveItem(at: m.file, to: previous) }
                catch { states[m.id] = .failed("A different version is already saved here."); continue }
            }
            if has(m.file) { states[m.id] = .ready } else if has(m.part) { check(m) }
            else if has(m.pieces) { states[m.id] = .failed("Part of this model is saved. Resume on Wi-Fi.") }
        }
        // Keep an explicit choice when another model finishes downloading later.
        // Keep a missing selection for recovery. Never silently replace it with another installed model.
        path.pathUpdateHandler = { [weak self] p in MainActor.assumeIsolated { self?.saw(cut: p.status != .satisfied, costly: p.isExpensive) } }
        path.start(queue: .main)
        Task {
            // Downloads iOS carried on while the app was closed.
            for over in [false, true] {
                for t in await line(over).allTasks {
                    guard let m = model(t), t.state == .running || t.state == .suspended, states[m.id] != .ready, checks[m.id] == nil else { t.cancel(); continue }
                    let ride = Ride(mobile: over, id: t.taskIdentifier)
                    if let mine = active[m.id], mine != ride { t.cancel(); continue }
                    active[m.id] = ride
                    if over { allowed.insert(m.id) }
                    states[m.id] = .loading(Double(t.countOfBytesReceived) / Double(max(1, m.bytes)))
                }
            }
        }
        let center = NotificationCenter.default
        center.addObserver(forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.rest(.memory) }
        }
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.rest(.away) }
        }
    }

    // MARK: Asking

    /// `onText` gets each new piece of the answer, in order. The whole answer is returned.
    func answer(_ turns: [LocalTurn], writing: Bool = false, model: LocalModel? = nil, progress: LocalProgress? = nil, onText: @escaping @MainActor (String) -> Void) async throws -> String {
        guard let m = model ?? current, states[m.id] == .ready else { throw Problem.nothing }
        // One you just stopped ends within a moment.
        while thinking, let job, job.isCancelled { _ = await job.result; await Task.yield() }
        guard !thinking, !updating || m.id != Self.mini.id else { throw Problem.busy }
        guard UIApplication.shared.applicationState != .background || onCall else { throw Problem.away }
        try Task.checkCancellation()
        thinking = true; ended = nil
        let label = m.short
        progress?("Loading " + label)
        let cpu = onCall
        callInference = cpu
        defer { thinking = false; job = nil; callInference = false }
        // Models you add can need much more room for the same length, so theirs is shorter.
        let engine = engine, path = m.file.path, context = self.context(for: m)
        let (pieces, feed) = AsyncStream<String>.makeStream()
        let job = Task.detached(priority: .userInitiated) {
            defer { feed.finish() }
            try await engine.load(path: path, context: context, cpuOnly: cpu)
            try Task.checkCancellation()
            await progress?("Answering with " + label)
            try Task.checkCancellation()
            let prose = try await engine.answer(turns, limit: writing ? 512 : 1024, writing: writing) { feed.yield($0) }
            try Task.checkCancellation()
            return try prose.confirmed()
        }
        self.job = job
        return try await withTaskCancellationHandler {
            for await piece in pieces { onText(piece) }
            do { return try await job.value } catch { throw ended ?? error }
        } onCancel: { job.cancel() }
    }

    /// The same for the model that comes with Wingman: it writes in one fixed form only. `onText` gets everything written so far.
    func act(_ turns: [LocalTurn], grammar: String, model: LocalModel? = nil, progress: LocalProgress? = nil, onText: @escaping @MainActor (String) -> Void) async throws -> LocalEngine.Written {
        guard let m = model ?? current, states[m.id] == .ready else { throw Problem.nothing }
        while thinking, let job, job.isCancelled { _ = await job.result; await Task.yield() }
        guard !thinking, !updating || m.id != Self.mini.id else { throw Problem.busy }
        guard UIApplication.shared.applicationState != .background || onCall else { throw Problem.away }
        try Task.checkCancellation()
        thinking = true; ended = nil
        let label = m.short
        progress?("Loading " + label)
        let cpu = onCall
        callInference = cpu
        defer { thinking = false; job = nil; callInference = false }
        let engine = engine, path = m.file.path, context = self.context(for: m)
        let (pieces, feed) = AsyncStream<String>.makeStream(bufferingPolicy: .bufferingNewest(1))
        let made = Task.detached(priority: .userInitiated) {
            defer { feed.finish() }
            try await engine.load(path: path, context: context, cpuOnly: cpu)
            try Task.checkCancellation()
            await progress?("Checking your request with " + label)
            try Task.checkCancellation()
            return try await engine.act(turns, grammar: grammar, limit: 700) { feed.yield($0) }
        }
        // Kept as one that gives words, so that stopping it works the same way.
        let job = Task { try await withTaskCancellationHandler { try await made.value.raw } onCancel: { made.cancel() } }
        self.job = job
        return try await withTaskCancellationHandler {
            for await piece in pieces { onText(piece) }
            do { return try await made.value } catch { throw ended ?? error }
        } onCancel: { made.cancel() }
    }

    /// Gives the memory back. iOS stops the graphics when Wingman leaves the screen, so an answer can't go on there.
    private func rest(_ why: Problem) {
        // A CPU-only answer in an explicit call can continue while iOS allows audio.
        if why == .away, onCall, callInference { return }
        if thinking { ended = why; job?.cancel() }
        let hold = UIApplication.shared.beginBackgroundTask(withName: "wingman.local-models", expirationHandler: nil)
        Task {
            await engine.unload()
            UIApplication.shared.endBackgroundTask(hold)
        }
    }

    enum Problem: LocalizedError, Equatable {
        case nothing, busy, away, memory, link, parts, eyes, gated, gone, offline
        var errorDescription: String? {
            switch self {
            case .nothing: return "Open Models & sign-in → Get more models."
            case .busy: return "The model is still answering. Wait for it, or stop it first."
            case .away: return "The model only works while Wingman is on the screen. Open Wingman and ask again."
            case .memory: return "This device ran low on memory, so the model stopped. Close other apps, or use a smaller model."
            case .link: return "Paste a link to a .gguf file on huggingface.co."
            case .parts: return "This model comes in several files. Choose one that is a single file."
            case .eyes: return "That file only adds seeing to a model. Choose the model itself."
            case .gated: return "This model needs a Hugging Face account that accepted its terms, so it can’t be added here."
            case .gone: return "Hugging Face doesn’t have that file."
            case .offline: return "Hugging Face didn’t answer. Try again."
            }
        }
    }

    // MARK: Adding one

    func importFile(_ source: URL) async throws -> String {
        LocalModel.makeFolder()
        let temp = LocalModel.folder.appendingPathComponent(UUID().uuidString + ".importing")
        defer { try? FileManager.default.removeItem(at: temp) }
        let worker = Task.detached(priority: .utility) {
            try FileModel.copy(source, to: temp, memory: ProcessInfo.processInfo.physicalMemory)
        }
        let model = try await withTaskCancellationHandler { try await worker.value } onCancel: { worker.cancel() }
        try Task.checkCancellation()
        // A downloaded release imported via Files should get the same local tools as Get.
        if let known = [Self.mini, Self.quick].first(where: { $0.sha256 == model.sha256 || ($0.id == Self.mini.id && model.sha256 == WingletUpdate.oldHash) }) {
            if states[known.id] == .ready { return known.short + " is already installed. Check its version in Get more models." }
            guard active[known.id] == nil, checks[known.id] == nil, !recovering.contains(known.id) else { throw Problem.busy }
            try FileManager.default.moveItem(at: temp, to: known.file)
            if known.id == Self.mini.id { betaOne = model.sha256 == WingletUpdate.oldHash; updateMessage = "" }
            states[known.id] = .ready
            for url in [known.rest, known.pieces, known.part] { try? FileManager.default.removeItem(at: url) }
            return known.short + " is ready in Models & sign-in."
        }
        if let ready = all.first(where: { states[$0.id] == .ready && $0.sha256 == model.sha256 }) {
            return ready.name + " is already here."
        }
        try FileManager.default.moveItem(at: temp, to: model.file)
        added.removeAll { $0.id == model.id }
        added.append(model)
        keep()
        states[model.id] = .ready
        return model.name + " is ready. Tap Use here to start."
    }

    func add(link: String) async throws {
        guard let file = HubFile(link) else { throw Problem.link }
        guard !file.name.lowercased().contains("mmproj") else { throw Problem.eyes }
        guard file.name.range(of: #"-\d{5}-of-\d{5}\.gguf$"#, options: .regularExpression) == nil else { throw Problem.parts }
        guard let page = HubFile.url("api/models", file.repo, "revision", file.revision), var ask = URLComponents(url: page, resolvingAgainstBaseURL: false) else { throw Problem.link }
        ask.queryItems = [URLQueryItem(name: "blobs", value: "true")]
        let (data, response) = try await URLSession.shared.data(from: ask.url!)
        switch (response as? HTTPURLResponse)?.statusCode ?? 0 {
        case 200: break
        case 401, 403: throw Problem.gated
        case 404: throw Problem.gone
        default: throw Problem.offline
        }
        let m = try LocalModels.found(data, file)
        guard !all.contains(where: { $0.url == m.url || $0.id == m.id }) else { return }
        added.append(m)
        keep()
    }

    /// What Hugging Face says about the file, held to the exact version it is at now.
    nonisolated static func found(_ data: Data, _ file: HubFile) throws -> LocalModel {
        guard let page = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let commit = page["sha"] as? String, commit.count == 40 else { throw Problem.offline }
        // False, or the word for how you ask for access.
        if page["gated"] is String || page["gated"] as? Bool == true { throw Problem.gated }
        let files = page["siblings"] as? [[String: Any]] ?? []
        guard let row = files.first(where: { $0["rfilename"] as? String == file.path }), let bytes = (row["size"] as? NSNumber)?.int64Value, bytes > 0,
              let url = HubFile.url(file.repo, "resolve", commit, file.path) else { throw Problem.gone }
        let safe = (file.repo + "-" + file.name.dropLast(5)).lowercased().map { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "." || $0 == "-") ? $0 : "-" }
        let license = (page["cardData"] as? [String: Any])?["license"] as? String ?? ""
        return LocalModel(id: String(safe), name: String(file.name.dropLast(5)), maker: String(file.repo.split(separator: "/")[0]), about: "Added by you.",
                          license: license, bytes: bytes, sha256: (row["lfs"] as? [String: Any])?["sha256"] as? String ?? "", url: url, memory: needs(bytes))
    }

    private func keep() { SharedConfig.defaults.set(try? JSONEncoder().encode(added), forKey: "localAdded") }

    // MARK: Getting them

    /// Keep this path independent of the iOS background session and its opaque resume data.
    func recover(_ m: LocalModel, mobile: Bool = false) {
        guard MiniRules.supports(m.id), !Fixture.on, checks[m.id] == nil, active[m.id] == nil,
              !recovering.contains(m.id), states[m.id] != .ready else { return }
        LocalModel.makeFolder()
        let already = ModelTransfer.size(m.pieces)
        let free = (try? URL.applicationSupportDirectory.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage ?? .max
        guard free > m.bytes - already + 100_000_000 else {
            states[m.id] = .failed("Free up space for the rest of the model, then resume.")
            return
        }
        if mobile { allowed.insert(m.id) } else { allowed.remove(m.id) }
        recovering.insert(m.id)
        states[m.id] = .loading(min(1, Double(already) / Double(m.bytes)))
        checks[m.id] = Task {
            defer { recovering.remove(m.id) }
            do {
                try await ModelTransfer.fetch(m, mobile: mobile) { value in
                    await MainActor.run {
                        if !Task.isCancelled { self.states[m.id] = .loading(value) }
                    }
                }
                try Task.checkCancellation()
                try FileManager.default.moveItem(at: m.pieces, to: m.part)
                check(m)
            } catch {
                guard !Task.isCancelled else { return }
                checks[m.id] = nil
                states[m.id] = .failed(error.localizedDescription + " Resume on Wi-Fi with Wingman open.")
            }
        }
    }

    /// Waits for Wi-Fi when there is none, unless you said yes to mobile data for this one.
    func get(_ m: LocalModel, mobile: Bool = false) {
        guard !m.url.isFileURL, !Fixture.on, active[m.id] == nil, states[m.id] != .ready, states[m.id] != .checking else { return }
        if mobile { allowed.insert(m.id) } else { allowed.remove(m.id) }
        if has(m.part) { check(m); return }
        guard !recovering.contains(m.id) else { return }
        if MiniRules.supports(m.id), has(m.pieces) { recover(m, mobile: mobile); return }
        let free = (try? URL.applicationSupportDirectory.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage ?? .max
        let need = m.bytes + 500_000_000
        guard free > need else {
            states[m.id] = .failed("Free up \(ByteCountFormatter.string(fromByteCount: need - free, countStyle: .file)) first.")
            return
        }
        tries[m.id] = 0
        begin(m)
    }

    /// Stops and keeps what arrived, for the next time.
    func stop(_ m: LocalModel) {
        halt(m)
        states[m.id] = has(m.pieces) ? .failed("Paused. Resume to keep your progress.") : State.none
    }
    @discardableResult private func halt(_ m: LocalModel) -> Task<Void, Never>? {
        let ride = active.removeValue(forKey: m.id)
        checks.removeValue(forKey: m.id)?.cancel()
        guard let ride else { return nil }
        let line = line(ride.mobile)
        return Task {
            for case let t as URLSessionDownloadTask in await line.allTasks where t.taskIdentifier == ride.id {
                if let data = await t.cancelByProducingResumeData(), active[m.id] == nil { try? data.write(to: m.rest, options: .atomic) }
            }
        }
    }
    /// You don’t want to wait for Wi-Fi: it goes on over mobile data from where it is.
    func goMobile(_ m: LocalModel) {
        guard !Fixture.on, !recovering.contains(m.id), case .loading = states[m.id], active[m.id]?.mobile != true else { return }
        allowed.insert(m.id)
        let halted = halt(m)
        Task {
            await halted?.value
            if case .loading = states[m.id] { begin(m) } // you may have stopped it in the meantime
        }
    }

    /// Why nothing arrives right now.
    enum Wait: Equatable { case wifi, internet }
    nonisolated static func waits(_ state: State?, cut: Bool, costly: Bool, mobile: Bool) -> Wait? {
        guard case .loading? = state else { return nil }
        return cut ? .internet : costly && !mobile ? .wifi : nil
    }
    func waits(_ m: LocalModel) -> Wait? { LocalModels.waits(states[m.id], cut: cut, costly: costly, mobile: allowed.contains(m.id)) }
    private func saw(cut now: Bool, costly dear: Bool) {
        if cut != now { cut = now }
        if costly != dear { costly = dear }
        for m in all where active[m.id] == nil && !recovering.contains(m.id) && waits(m) == nil { // held up until now
            if case .loading = states[m.id] { tries[m.id] = 0; begin(m) }
        }
    }
    private func line(_ mobile: Bool) -> URLSession { mobile ? self.mobile : wifi }

    func remove(_ m: LocalModel) {
        checkResult[m.id] = nil
        if m.id == Self.mini.id {
            guard !updating else { return }
            betaOne = nil; updateMessage = ""
        }
        if let ride = active.removeValue(forKey: m.id) {
            let line = line(ride.mobile)
            Task { for t in await line.allTasks where t.taskIdentifier == ride.id { t.cancel() } }
        }
        checks.removeValue(forKey: m.id)?.cancel()
        if current == m || (automatic && MiniRules.supports(m.id)) { job?.cancel(); Task { await engine.unload() } }
        for file in [m.file, m.part, m.rest, m.pieces] { try? FileManager.default.removeItem(at: file) }
        states[m.id] = nil
        // Keep an explicit choice unavailable until another model is selected. Empty means Auto.
        if added.contains(m) { added.removeAll { $0.id == m.id }; keep() }
    }

    /// The file of a model that got another name, with what a stopped download left.
    nonisolated static func move(_ old: String, to new: String, in folder: URL) {
        for ending in [".gguf", ".gguf.part", ".gguf.resume"] { // where one lies under the new name already, that one stays
            try? FileManager.default.moveItem(at: folder.appendingPathComponent(old + ending), to: folder.appendingPathComponent(new + ending))
        }
    }
    private func has(_ file: URL) -> Bool { FileManager.default.fileExists(atPath: file.path) }
    private func size(_ file: URL) -> Int64? { ((try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? NSNumber)?.int64Value }
    private func model(_ t: URLSessionTask) -> LocalModel? { all.first { $0.id == LocalModels.named(t.taskDescription) } }
    private func ride(_ s: URLSession, _ t: URLSessionTask) -> Ride { Ride(mobile: s.configuration.identifier == LocalModels.mobileName, id: t.taskIdentifier) }

    private func begin(_ m: LocalModel) {
        guard active[m.id] == nil, checks[m.id] == nil, !recovering.contains(m.id), states[m.id] != .ready else { return }
        LocalModel.makeFolder()
        refused[m.id] = nil
        let saved = try? Data(contentsOf: m.rest), over = allowed.contains(m.id), session = line(over)
        try? FileManager.default.removeItem(at: m.rest)
        let t = saved.map { session.downloadTask(withResumeData: $0) } ?? session.downloadTask(with: URLRequest(url: m.url, cachePolicy: .reloadIgnoringLocalCacheData))
        if saved == nil { resumed.remove(m.id) } else { resumed.insert(m.id) }
        t.taskDescription = m.id
        t.countOfBytesClientExpectsToReceive = m.bytes
        active[m.id] = Ride(mobile: over, id: t.taskIdentifier)
        if case .loading = states[m.id] {} else { states[m.id] = .loading(0) }
        t.resume()
    }

    /// Reads the whole file once, away from the screen's work, before it may be used.
    private func check(_ m: LocalModel) {
        states[m.id] = .checking
        checks[m.id] = Task {
            let part = m.part, bytes = m.bytes, sha256 = m.sha256
            let work = Task.detached(priority: .utility) { try LocalModels.whole(part, bytes: bytes, sha256: sha256) }
            let good = await withTaskCancellationHandler { try? await work.value } onCancel: { work.cancel() }
            guard !Task.isCancelled else { return }
            checks[m.id] = nil
            if good == true, (try? FileManager.default.moveItem(at: part, to: m.file)) != nil {
                if m.id == Self.mini.id { betaOne = false; updateMessage = "" }
                for url in [m.rest, m.pieces] { try? FileManager.default.removeItem(at: url) }
                states[m.id] = .ready
            } else {
                try? FileManager.default.removeItem(at: part)
                states[m.id] = .failed("The file arrived damaged. Get it again.")
            }
        }
    }

    /// The right size, and the right contents when they are known.
    nonisolated static func whole(_ file: URL, bytes: Int64, sha256: String) throws -> Bool {
        let input = try FileHandle(forReadingFrom: file)
        defer { try? input.close() }
        guard try input.seekToEnd() == UInt64(bytes) else { return false }
        guard !sha256.isEmpty else { return true }
        return try digest(of: file) == sha256.lowercased()
    }

    nonisolated private static func digest(of file: URL) throws -> String {
        let input = try FileHandle(forReadingFrom: file)
        defer { try? input.close() }
        var hash = SHA256()
        var more = true
        while more {
            try Task.checkCancellation()
            more = try autoreleasepool {
                guard let piece = try input.read(upToCount: 4 << 20), !piece.isEmpty else { return false }
                hash.update(data: piece)
                return true
            }
        }
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }
}

extension LocalModels: URLSessionDownloadDelegate {
    // The session calls these on the main queue.
    nonisolated func urlSession(_ session: URLSession, downloadTask t: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        MainActor.assumeIsolated {
            guard let m = model(t), !recovering.contains(m.id), states[m.id] != .ready,
                  active[m.id] == nil || active[m.id] == ride(session, t) else { return }
            let status = (t.response as? HTTPURLResponse)?.statusCode ?? 0
            guard status == 200 || status == 206 else { refused[m.id] = "HTTP \(status)"; return }
            LocalModel.makeFolder()
            try? FileManager.default.removeItem(at: m.part)
            do { try FileManager.default.moveItem(at: location, to: m.part) } catch { refused[m.id] = error.localizedDescription }
        }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask t: URLSessionDownloadTask, didWriteData: Int64,
                                totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        MainActor.assumeIsolated {
            guard let m = model(t), active[m.id] == ride(session, t) else { return }
            let now = min(1, Double(totalBytesWritten) / Double(max(1, m.bytes)))
            // Whole steps only: this is called many times a second.
            if case .loading(let was) = states[m.id], abs(now - was) < 0.005 { return }
            states[m.id] = .loading(now)
        }
    }

    nonisolated func urlSession(_ session: URLSession, task t: URLSessionTask, didCompleteWithError error: Error?) {
        MainActor.assumeIsolated {
            // A download you stopped is no longer the active one. One that ended while the app was closed never was.
            guard let m = model(t), !recovering.contains(m.id), states[m.id] != .ready,
                  active[m.id] == nil || active[m.id] == ride(session, t) else { return }
            let mine = active.removeValue(forKey: m.id) != nil
            // Swiped away in the middle: iOS hands over what is needed to go on at the next start, and only once.
            if !mine, error != nil, !has(m.rest), !has(m.file), let data = (error as? NSError)?.userInfo[NSURLSessionDownloadTaskResumeData] as? Data { try? data.write(to: m.rest, options: .atomic) }
            if let error {
                guard mine || (error as NSError).code != NSURLErrorCancelled else { return }
                if let data = (error as NSError).userInfo[NSURLSessionDownloadTaskResumeData] as? Data { try? data.write(to: m.rest, options: .atomic) }
                let problem = error as NSError
                if problem.domain == NSURLErrorDomain && problem.code == NSURLErrorCannotWriteToFile {
                    states[m.id] = .failed("Couldn’t save the model. Check free space in Settings.")
                } else {
                    again(m, "\(problem.localizedDescription) (\(problem.code))")
                }
            } else if let why = refused.removeValue(forKey: m.id) {
                // The address of a stopped download runs out after a while. Then it starts over, once.
                if resumed.remove(m.id) != nil { begin(m) } else { states[m.id] = .failed("The model host refused the download (\(why)). Try again later.") }
            } else if has(m.part) { check(m) }
        }
    }

    /// A break in the connection is tried again by itself, a few times.
    private func again(_ m: LocalModel, _ why: String) {
        guard waits(m) == nil else { return } // it goes on by itself once there is a way
        let n = tries[m.id, default: 0] + 1
        tries[m.id] = n
        guard n < 5 else { states[m.id] = .failed(why); return }
        Task {
            try? await Task.sleep(for: .seconds(n * 2))
            if case .loading = states[m.id] { begin(m) }
        }
    }

    nonisolated func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        MainActor.assumeIsolated {
            // iOS lets the app run until this is called, so the check gets done first.
            let running = Array(checks.values), done = finishEvents.removeValue(forKey: session.configuration.identifier ?? "")
            Task { for c in running { await c.value }; done?() }
        }
    }
}

/// Where a model lives. Not in the backup: it can always be downloaded again.
extension LocalModel {
    static let folder = URL.applicationSupportDirectory.appendingPathComponent("Models", isDirectory: true)
    var file: URL { LocalModel.folder.appendingPathComponent(id + ".gguf") }
    /// Arrived but not checked yet.
    var part: URL { file.appendingPathExtension("part") }
    /// What a stopped download needs to go on.
    var rest: URL { file.appendingPathExtension("resume") }

    static func makeFolder() {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var folder = folder, values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
    }
}

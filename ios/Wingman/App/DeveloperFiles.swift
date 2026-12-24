// Apple's developer files (about 100 MB, once). iOS does the downloading, so it goes on while you are on
// another screen, in another app, or after Wingman is closed. Finished files are kept and a stopped one
// picks up where it was.
import Foundation

struct RemoteFile { let name: String; let url: URL; let dest: URL; let share: Double }

@MainActor
final class DeveloperFiles: NSObject, ObservableObject {
    static let shared = DeveloperFiles(files: needed, configuration: {
        let c = URLSessionConfiguration.background(withIdentifier: "wingman.developer-files")
        c.isDiscretionary = false
        c.sessionSendsLaunchEvents = true
        c.timeoutIntervalForResource = 24 * 3600
        return c
    }())

    private static var needed: [RemoteFile] {
        #if WINGMAN_DDI
        return DeveloperDiskImageStore.mountMethod.components.map {
            RemoteFile(name: $0.rawValue, url: $0.remoteURL, dest: DeveloperDiskImageStore.url(for: $0), share: $0.weight)
        }
        #else
        return []
        #endif
    }

    @Published private(set) var progress = 0.0
    @Published private(set) var running = false
    /// Set by the app delegate when iOS wakes the app to say the downloads are done.
    var wakeDone: (() -> Void)?

    private let files: [RemoteFile]
    private var session: URLSession!
    private var part: [String: Double] = [:]
    private var tries: [String: Int] = [:]
    /// The one download per file. Claimed in the same step that starts it, so two taps can't both start one.
    private var active: [String: Int] = [:]
    private var refused = ""
    private var waiters: [CheckedContinuation<Void, Error>] = []

    init(files: [RemoteFile], configuration: URLSessionConfiguration) {
        self.files = files
        super.init()
        session = URLSession(configuration: configuration, delegate: self, delegateQueue: .main)
        measure()
    }

    var complete: Bool { files.allSatisfy(has) }
    private func has(_ f: RemoteFile) -> Bool { FileManager.default.fileExists(atPath: f.dest.path) }
    private func rest(_ f: RemoteFile) -> URL { f.dest.appendingPathExtension("resume") }

    /// Pick up downloads iOS carried on while the app was closed.
    func attach() async {
        for t in await session.allTasks {
            adopt(t)
            guard let name = t.taskDescription, t.countOfBytesExpectedToReceive > 0 else { continue }
            part[name] = Double(t.countOfBytesReceived) / Double(t.countOfBytesExpectedToReceive)
            running = true
        }
        measure()
    }

    /// Returns when every file is here. Safe to call again at any time: it joins what is already running.
    func download() async throws {
        for t in await session.allTasks { adopt(t) }
        guard !complete else { settle(nil); return }
        refused = ""; running = true
        for f in files where !has(f) && active[f.name] == nil { tries[f.name] = 0; begin(f) }
        measure()
        try await withCheckedThrowingContinuation { waiters.append($0) }
    }

    /// Stop now and keep what arrived.
    func pause() async {
        running = false
        active = [:]
        for case let t as URLSessionDownloadTask in await session.allTasks {
            guard let f = files.first(where: { $0.name == t.taskDescription }) else { continue }
            if let data = await t.cancelByProducingResumeData() { try? data.write(to: rest(f), options: .atomic) }
        }
        settle(CancellationError())
    }

    private func adopt(_ t: URLSessionTask) {
        if let name = t.taskDescription, t.state == .running || t.state == .suspended { active[name] = t.taskIdentifier }
    }

    private func begin(_ f: RemoteFile) {
        guard active[f.name] == nil else { return }
        try? FileManager.default.createDirectory(at: f.dest.deletingLastPathComponent(), withIntermediateDirectories: true)
        let saved = try? Data(contentsOf: rest(f))
        try? FileManager.default.removeItem(at: rest(f))
        let t = saved.map { session.downloadTask(withResumeData: $0) } ?? session.downloadTask(with: f.url)
        t.taskDescription = f.name
        active[f.name] = t.taskIdentifier
        t.resume()
    }

    private func measure() {
        let whole = files.reduce(0) { $0 + $1.share }
        progress = whole > 0 ? min(1, files.reduce(0) { $0 + $1.share * (has($1) ? 1 : part[$1.name] ?? 0) } / whole) : 0
    }

    private func settle(_ error: Error?) {
        running = false
        measure()
        let all = waiters
        waiters = []
        for w in all { if let error { w.resume(throwing: error) } else { w.resume() } }
    }

    enum Problem: LocalizedError {
        case stopped(Int), refused(String)
        var errorDescription: String? {
            switch self {
            case .stopped(let percent): return "The download stopped at \(percent)%. Tap the button again to carry on from there."
            case .refused(let why): return "Apple’s files couldn’t be downloaded (\(why)). Try again later."
            }
        }
    }
}

extension DeveloperFiles: URLSessionDownloadDelegate {
    // The session calls these on the main queue.
    nonisolated func urlSession(_ session: URLSession, downloadTask t: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        MainActor.assumeIsolated {
            guard let f = files.first(where: { $0.name == t.taskDescription }) else { return }
            let status = (t.response as? HTTPURLResponse)?.statusCode ?? 0
            guard status == 200 || status == 206 else { refused = "HTTP \(status)"; return }
            try? FileManager.default.removeItem(at: f.dest)
            do { try FileManager.default.moveItem(at: location, to: f.dest) } catch { refused = error.localizedDescription }
        }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask t: URLSessionDownloadTask, didWriteData: Int64,
                                totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        MainActor.assumeIsolated {
            guard let name = t.taskDescription, totalBytesExpectedToWrite > 0 else { return }
            part[name] = Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)
            running = true
            measure()
        }
    }

    nonisolated func urlSession(_ session: URLSession, task t: URLSessionTask, didCompleteWithError error: Error?) {
        MainActor.assumeIsolated {
            guard let f = files.first(where: { $0.name == t.taskDescription }) else { return }
            if active[f.name] == t.taskIdentifier { active[f.name] = nil }
            if let error {
                if let data = (error as NSError).userInfo[NSURLSessionDownloadTaskResumeData] as? Data { try? data.write(to: rest(f), options: .atomic) }
                guard running else { return } // paused on purpose
                tries[f.name, default: 0] += 1
                guard tries[f.name]! < 5 else { settle(Problem.stopped(Int(progress * 100))); return }
                let wait = Double(tries[f.name]! * 2)
                Task {
                    try? await Task.sleep(for: .seconds(wait))
                    if self.running, !self.has(f) { self.begin(f) }
                }
                return
            }
            if !refused.isEmpty { settle(Problem.refused(refused)); return }
            part[f.name] = 1
            measure()
            if complete { settle(nil) }
        }
    }

    nonisolated func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        MainActor.assumeIsolated { wakeDone?(); wakeDone = nil }
    }
}

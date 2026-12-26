import Foundation

/// Foreground recovery for large models. Fresh release URL per request, so a signed
/// redirect never has to survive a long pause. Only verified ranges advance the cursor.
enum ModelTransfer {
    static let block: Int64 = 32 << 20

    static func accepts(status: Int, range: String?, bytes: Int64, start: Int64, end: Int64, total: Int64) -> Bool {
        guard start >= 0, start <= end, end < total else { return false }
        if status == 200 { return start == 0 && bytes == total }
        return status == 206 && range?.lowercased() == "bytes \(start)-\(end)/\(total)" && bytes == end - start + 1
    }

    static func size(_ url: URL) -> Int64 {
        ((try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? NSNumber)?.int64Value ?? 0
    }

    static func fetch(_ m: LocalModel, mobile: Bool, progress: @escaping @Sendable (Double) async -> Void) async throws {
        let config = URLSessionConfiguration.ephemeral
        config.allowsCellularAccess = mobile
        config.allowsExpensiveNetworkAccess = mobile
        config.timeoutIntervalForResource = 600
        let session = URLSession(configuration: config)
        defer { session.invalidateAndCancel() }
        var at = size(m.pieces)
        guard at <= m.bytes else { throw FileModel.Issue("Saved download has an unexpected size. Remove the partial download before retrying.") }
        while at < m.bytes {
            try Task.checkCancellation()
            let end = min(m.bytes, at + block) - 1
            var request = URLRequest(url: m.url, cachePolicy: .reloadIgnoringLocalCacheData)
            request.setValue("bytes=\(at)-\(end)", forHTTPHeaderField: "Range")
            request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
            let (file, response) = try await session.download(for: request)
            defer { try? FileManager.default.removeItem(at: file) }
            try Task.checkCancellation()
            let http = response as? HTTPURLResponse, code = http?.statusCode ?? 0
            let count = size(file)
            guard accepts(status: code, range: http?.value(forHTTPHeaderField: "Content-Range"),
                          bytes: count, start: at, end: end, total: m.bytes) else {
                throw FileModel.Issue("Couldn’t get this section (HTTP \(code)). Try another network or use Files.")
            }
            if at == 0 {
                if size(m.pieces) == 0 { try? FileManager.default.removeItem(at: m.pieces) }
                try FileManager.default.moveItem(at: file, to: m.pieces)
            } else {
                let dest = try FileHandle(forWritingTo: m.pieces)
                defer { try? dest.close() }
                guard try dest.seekToEnd() == UInt64(at) else { throw WingletUpdate.Failure.corrupt }
                let src = try FileHandle(forReadingFrom: file)
                defer { try? src.close() }
                while let data = try src.read(upToCount: 1 << 20), !data.isEmpty {
                    try Task.checkCancellation()
                    try dest.write(contentsOf: data)
                }
                try dest.synchronize()
            }
            at += count
            guard size(m.pieces) == at else { throw WingletUpdate.Failure.corrupt }
            await progress(Double(at) / Double(m.bytes))
        }
    }
}

extension LocalModel {
    var pieces: URL { file.appendingPathExtension("sections") }
}

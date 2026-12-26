import Foundation
import CryptoKit

enum FileModel {
    struct Issue: LocalizedError {
        let errorDescription: String?
        init(_ why: String) { errorDescription = why }
    }

    static func validate(name: String, header: Data, bytes: Int64) throws {
        let lower = name.lowercased()
        guard lower.hasSuffix(".gguf"), !lower.contains("mmproj"),
              lower.range(of: #"-\d{5}-of-\d{5}\.gguf$"#, options: .regularExpression) == nil,
              bytes > 24, header.count == 8, header.prefix(4) == Data("GGUF".utf8),
              [2, 3].contains(header[4]), header.suffix(3) == Data([0, 0, 0]) else {
            throw Issue("Choose a single GGUF language model, version 2 or 3. Split models and vision adapters aren’t supported.")
        }
    }

    // Read a security-scoped file in small chunks. The user's original is never moved.
    static func copy(_ source: URL, to temp: URL, memory: UInt64) throws -> LocalModel {
        let scope = source.startAccessingSecurityScopedResource()
        defer { if scope { source.stopAccessingSecurityScopedResource() } }
        let info = try source.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
        guard info.isRegularFile == true, info.isSymbolicLink != true, let size = info.fileSize else { throw Issue("Choose a downloaded file in Files.") }
        let bytes = Int64(size)
        let file = try FileHandle(forReadingFrom: source)
        defer { try? file.close() }
        try validate(name: source.lastPathComponent, header: try file.read(upToCount: 8) ?? Data(), bytes: bytes)
        let needed = LocalModels.needs(bytes)
        guard Double(memory) / 1_073_741_824 > needed - 1 else { throw Issue("This model needs about \(Int(needed)) GB of device memory. Try a smaller Q4 GGUF.") }
        let available = (try? temp.deletingLastPathComponent().resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage ?? .max
        guard available > bytes + 500_000_000 else { throw Issue("Free up storage for a copy of this model, then try again.") }
        try file.seek(toOffset: 0)
        try Data().write(to: temp, options: .withoutOverwriting)
        let out = try FileHandle(forWritingTo: temp)
        defer { try? out.close() }
        var hash = SHA256(), count: Int64 = 0
        while let chunk = try file.read(upToCount: 4 << 20), !chunk.isEmpty {
            try Task.checkCancellation()
            count += Int64(chunk.count)
            guard count <= bytes else { throw Issue("The model changed while importing.") }
            hash.update(data: chunk)
            try out.write(contentsOf: chunk)
        }
        guard count == bytes else { throw Issue("The file is incomplete. Download it in Files and try again.") }
        let digest = hash.finalize().map { String(format: "%02x", $0) }.joined()
        let id = "file-" + digest
        return LocalModel(id: id, name: source.deletingPathExtension().lastPathComponent, maker: "Files", about: "Imported on this device.", license: "", bytes: bytes, sha256: digest, url: URL(fileURLWithPath: "/" + id + ".gguf"), memory: needed)
    }
}

import Foundation
import Compression

/// Each block is a raw DEFLATE stream of XOR differences, or zero for a verbatim copy.
/// The installed file stays in place until the replacement has passed its full digest check.
enum WingletUpdate {
    static let oldHash = "03a679fa2cb75a231ffd59ba56f7b4d8f857af619af3abc63fbf8b69a8c0aae9"
    static let digest = "fa834764b3de1038001b2aad3d8cd636ca4b2b7b783efade38ec46eb0258e877"
    static let size: Int64 = 139740067
    static let url = URL(string: "https://github.com/Clujkeebs/Wingman-AI/releases/download/winglet-2/winglet-1-2.delta")!
    enum Failure: Error { case corrupt }

    static func restore(base: URL, patch: URL, output: URL, bytes: Int64, expected: String) throws {
        let bad = Failure.corrupt
        let old = try FileHandle(forReadingFrom: base)
        defer { try? old.close() }
        let delta = try FileHandle(forReadingFrom: patch)
        defer { try? delta.close() }
        guard try delta.read(upToCount: 4) == Data("WLD1".utf8) else { throw bad }
        try Data().write(to: output, options: .withoutOverwriting)
        do {
            let out = try FileHandle(forWritingTo: output)
            defer { try? out.close() }
            var remaining = bytes
            while remaining > 0 {
                try Task.checkCancellation()
                let n = Int(min(remaining, 1 << 20))
                try autoreleasepool {
                    guard let len = try delta.read(upToCount: 4), len.count == 4,
                          var data = try old.read(upToCount: n), data.count == n else { throw bad }
                    let size = Int(len.withUnsafeBytes { $0.loadUnaligned(as: UInt32.self).littleEndian })
                    if size > 0 {
                        guard size <= 2 << 20, let compressed = try delta.read(upToCount: size), compressed.count == size else { throw bad }
                        var diff = [UInt8](repeating: 0, count: n + 1)
                        let count = compressed.withUnsafeBytes { src in
                            compression_decode_buffer(&diff, n + 1, src.bindMemory(to: UInt8.self).baseAddress!, size, nil, COMPRESSION_ZLIB)
                        }
                        guard count == n else { throw bad }
                        data.withUnsafeMutableBytes { (raw: UnsafeMutableRawBufferPointer) in
                            let dest = raw.bindMemory(to: UInt8.self)
                            for i in 0..<n { dest[i] ^= diff[i] }
                        }
                    }
                    try out.write(contentsOf: data)
                }
                remaining -= Int64(n)
            }
            try out.synchronize()
            guard try (delta.read(upToCount: 1) ?? Data()).isEmpty,
                  try (old.read(upToCount: 1) ?? Data()).isEmpty,
                  try LocalModels.whole(output, bytes: bytes, sha256: expected) else { throw bad }
        } catch {
            try? FileManager.default.removeItem(at: output)
            throw error
        }
    }
}

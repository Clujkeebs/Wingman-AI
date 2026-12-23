// The tunnel that lets this device reach its own developer services, so Wingman can mount the developer
// image with no computer. The WireGuard app (free on the App Store) carries packets for 10.7.0.1 to
// 127.0.0.1:51820; this answers as the WireGuard server there and hands each packet straight back with
// its addresses swapped. It listens on loopback only and forwards nothing to any other address.
//
// Written from the WireGuard protocol description (Noise_IKpsk2_25519_ChaChaPoly_BLAKE2s, responder side).
// The key pair is the published one from SideStore's Loopback tunnel, so one tunnel in the WireGuard app
// serves SideStore, siboot and Wingman. It protects nothing: the traffic never leaves this device.
import Foundation
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
#if canImport(Darwin)
import Darwin
#else
import Glibc
#endif

enum Blake2s {
    private static let iv: [UInt32] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
    private static let sigma: [[Int]] = [
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
        [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4], [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
        [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13], [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
        [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11], [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
        [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5], [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0]]

    static func hash(_ message: [UInt8], key: [UInt8] = [], size: Int = 32) -> [UInt8] {
        var h = iv
        h[0] ^= 0x01010000 ^ UInt32(key.count << 8) ^ UInt32(size)
        var input = key.isEmpty ? [] : key + [UInt8](repeating: 0, count: 64 - key.count)
        input += message
        if input.isEmpty { input = [UInt8](repeating: 0, count: 64) }
        let length = key.isEmpty ? message.count : message.count + 64
        var at = 0
        while at < input.count {
            let end = min(at + 64, input.count), last = end == input.count
            var block = Array(input[at..<end])
            block += [UInt8](repeating: 0, count: 64 - block.count)
            compress(&h, block, UInt64(last ? length : end), last)
            at = end
        }
        var out: [UInt8] = []
        for word in h { withUnsafeBytes(of: word.littleEndian) { out += [UInt8]($0) } }
        return Array(out.prefix(size))
    }

    private static func compress(_ h: inout [UInt32], _ block: [UInt8], _ count: UInt64, _ last: Bool) {
        var m = [UInt32](repeating: 0, count: 16)
        for i in 0..<64 { m[i / 4] |= UInt32(block[i]) << UInt32(8 * (i % 4)) }
        var v = h + iv
        v[12] ^= UInt32(truncatingIfNeeded: count)
        v[13] ^= UInt32(truncatingIfNeeded: count >> 32)
        if last { v[14] = ~v[14] }
        func turn(_ x: UInt32, _ n: UInt32) -> UInt32 { x >> n | x << (32 - n) }
        func mix(_ a: Int, _ b: Int, _ c: Int, _ d: Int, _ x: UInt32, _ y: UInt32) {
            v[a] = v[a] &+ v[b] &+ x; v[d] = turn(v[d] ^ v[a], 16)
            v[c] = v[c] &+ v[d]; v[b] = turn(v[b] ^ v[c], 12)
            v[a] = v[a] &+ v[b] &+ y; v[d] = turn(v[d] ^ v[a], 8)
            v[c] = v[c] &+ v[d]; v[b] = turn(v[b] ^ v[c], 7)
        }
        for s in sigma {
            mix(0, 4, 8, 12, m[s[0]], m[s[1]]); mix(1, 5, 9, 13, m[s[2]], m[s[3]])
            mix(2, 6, 10, 14, m[s[4]], m[s[5]]); mix(3, 7, 11, 15, m[s[6]], m[s[7]])
            mix(0, 5, 10, 15, m[s[8]], m[s[9]]); mix(1, 6, 11, 12, m[s[10]], m[s[11]])
            mix(2, 7, 8, 13, m[s[12]], m[s[13]]); mix(3, 4, 9, 14, m[s[14]], m[s[15]])
        }
        for i in 0..<8 { h[i] ^= v[i] ^ v[i + 8] }
    }

    static func hmac(_ key: [UInt8], _ data: [UInt8]) -> [UInt8] {
        var k = key.count > 64 ? hash(key) : key
        k += [UInt8](repeating: 0, count: 64 - k.count)
        let inner = hash(k.map { $0 ^ 0x36 } + data)
        return hash(k.map { $0 ^ 0x5c } + inner)
    }

    /// The protocol's KDF: `count` chained 32-byte outputs.
    static func kdf(_ key: [UInt8], _ input: [UInt8], _ count: Int) -> [[UInt8]] {
        let secret = hmac(key, input)
        var out: [[UInt8]] = []
        for i in 1...count { out.append(hmac(secret, (out.last ?? []) + [UInt8(i)])) }
        return out
    }
}

/// The WireGuard responder: one datagram in, at most one out. No sockets, so it can be tested anywhere.
final class LoopbackServer {
    static let config = """
    [Interface]
    PrivateKey = AIIeeUDvk3NeAFJ9BWCQvPJize/9WZibMnGJ/0rt5k4=
    Address = 10.7.0.10/24

    [Peer]
    PublicKey = kHDoekeYhBvfW9a9UQ+UCmpbG423eejTjcjW+DT+JF0=
    AllowedIPs = 10.7.0.1/32
    Endpoint = 127.0.0.1:51820
    """
    private static let device: [UInt8] = [10, 7, 0, 1]
    private struct Session { let index: UInt32, peer: UInt32, receive: SymmetricKey, send: SymmetricKey; var counter: UInt64 = 0 }

    private let key: Curve25519.KeyAgreement.PrivateKey
    private let client: [UInt8]
    private var sessions: [Session] = []
    private(set) var packets = 0

    init?() {
        guard let server = Data(base64Encoded: "UI+sCDEketXDq6vOAidLe0mYiHogMh1TA2zg3CqlxEA="),
              let client = Data(base64Encoded: "ow01dGyrgRSrjln9bGb6fx0FwY5XKSVMTaoKQ2GDSkM="),
              let key = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: server) else { return nil }
        self.key = key
        self.client = [UInt8](client)
    }

    func answer(_ datagram: [UInt8]) -> [UInt8]? {
        guard datagram.count >= 32, datagram[1] == 0, datagram[2] == 0, datagram[3] == 0 else { return nil }
        switch datagram[0] {
        case 1: return try? handshake(datagram)
        case 4: return try? data(datagram)
        default: return nil
        }
    }

    private func handshake(_ m: [UInt8]) throws -> [UInt8]? {
        guard m.count == 148 else { return nil }
        let me = [UInt8](key.publicKey.rawRepresentation)
        let macKey = Blake2s.hash([UInt8]("mac1----".utf8) + me)
        guard Blake2s.hash(Array(m[0..<116]), key: macKey, size: 16) == Array(m[116..<132]) else { return nil }
        let theirs = Array(m[8..<40]), sealedStatic = Array(m[40..<88]), sealedTime = Array(m[88..<116])
        var chain = Blake2s.hash([UInt8]("Noise_IKpsk2_25519_ChaChaPoly_BLAKE2s".utf8))
        var hash = Blake2s.hash(Blake2s.hash(chain + [UInt8]("WireGuard v1 zx2c4 Jason@zx2c4.com".utf8)) + me)
        chain = Blake2s.kdf(chain, theirs, 1)[0]
        hash = Blake2s.hash(hash + theirs)
        var keys = Blake2s.kdf(chain, try agree(key, theirs), 2)
        let caller = try open(keys[1], 0, sealedStatic, hash)
        guard caller == client else { return nil }
        hash = Blake2s.hash(hash + sealedStatic)
        keys = Blake2s.kdf(keys[0], try agree(key, caller), 2)
        _ = try open(keys[1], 0, sealedTime, hash)
        hash = Blake2s.hash(hash + sealedTime)
        chain = keys[0]

        let mine = Curve25519.KeyAgreement.PrivateKey(), pub = [UInt8](mine.publicKey.rawRepresentation)
        chain = Blake2s.kdf(chain, pub, 1)[0]
        hash = Blake2s.hash(hash + pub)
        chain = Blake2s.kdf(chain, try agree(mine, theirs), 1)[0]
        chain = Blake2s.kdf(chain, try agree(mine, caller), 1)[0]
        keys = Blake2s.kdf(chain, [UInt8](repeating: 0, count: 32), 3)
        hash = Blake2s.hash(hash + keys[1])
        let empty = try seal(keys[2], 0, [], hash)
        let transport = Blake2s.kdf(keys[0], [], 2)

        let index = UInt32.random(in: 1...UInt32.max), peer = Self.read32(m, 4)
        sessions.append(Session(index: index, peer: peer, receive: SymmetricKey(data: transport[0]), send: SymmetricKey(data: transport[1])))
        if sessions.count > 8 { sessions.removeFirst() }
        var reply: [UInt8] = [2, 0, 0, 0] + Self.bytes(index) + Self.bytes(peer) + pub + empty
        reply += Blake2s.hash(reply, key: Blake2s.hash([UInt8]("mac1----".utf8) + client), size: 16)
        return reply + [UInt8](repeating: 0, count: 16)
    }

    private func data(_ m: [UInt8]) throws -> [UInt8]? {
        guard let at = sessions.firstIndex(where: { $0.index == Self.read32(m, 4) }) else { return nil }
        let counter = UInt64(Self.read32(m, 8)) | UInt64(Self.read32(m, 12)) << 32
        var packet = try open(sessions[at].receive, counter, Array(m[16...]), [])
        // Only IPv4 packets addressed to the tunnel's own device address go back. Swapping two addresses
        // leaves the IP, TCP and UDP checksums valid.
        guard packet.count >= 20, packet[0] >> 4 == 4, Array(packet[16..<20]) == Self.device else { return nil }
        let source = Array(packet[12..<16])
        packet.replaceSubrange(12..<20, with: Self.device + source)
        let number = sessions[at].counter
        sessions[at].counter += 1
        packets += 1
        var out: [UInt8] = [4, 0, 0, 0]
        out += Self.bytes(sessions[at].peer)
        out += Self.bytes(number)
        out += try seal(sessions[at].send, number, packet, [])
        return out
    }

    private func agree(_ mine: Curve25519.KeyAgreement.PrivateKey, _ theirs: [UInt8]) throws -> [UInt8] {
        try mine.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: theirs)).withUnsafeBytes { [UInt8]($0) }
    }
    private func nonce(_ n: UInt64) throws -> ChaChaPoly.Nonce {
        let bytes: [UInt8] = [0, 0, 0, 0] + Self.bytes(n)
        return try ChaChaPoly.Nonce(data: bytes)
    }
    private func seal(_ key: [UInt8], _ n: UInt64, _ plain: [UInt8], _ extra: [UInt8]) throws -> [UInt8] { try seal(SymmetricKey(data: key), n, plain, extra) }
    private func open(_ key: [UInt8], _ n: UInt64, _ sealed: [UInt8], _ extra: [UInt8]) throws -> [UInt8] { try open(SymmetricKey(data: key), n, sealed, extra) }
    private func seal(_ key: SymmetricKey, _ n: UInt64, _ plain: [UInt8], _ extra: [UInt8]) throws -> [UInt8] {
        let box = try ChaChaPoly.seal(plain, using: key, nonce: try nonce(n), authenticating: extra)
        return [UInt8](box.ciphertext) + [UInt8](box.tag)
    }
    private func open(_ key: SymmetricKey, _ n: UInt64, _ sealed: [UInt8], _ extra: [UInt8]) throws -> [UInt8] {
        guard sealed.count >= 16 else { throw CocoaError(.coderInvalidValue) }
        let box = try ChaChaPoly.SealedBox(nonce: try nonce(n), ciphertext: sealed.dropLast(16), tag: sealed.suffix(16))
        return [UInt8](try ChaChaPoly.open(box, using: key, authenticating: extra))
    }
    private static func read32(_ b: [UInt8], _ at: Int) -> UInt32 {
        var v: UInt32 = 0
        for i in 0..<4 { v |= UInt32(b[at + i]) << UInt32(8 * i) }
        return v
    }
    private static func bytes<T: FixedWidthInteger>(_ v: T) -> [UInt8] { withUnsafeBytes(of: v.littleEndian) { [UInt8]($0) } }
}

/// Runs the server on 127.0.0.1:51820 while something needs the tunnel. One app can hold the port, so it
/// is released as soon as the mount is over and SideStore can use it again.
final class Loopback: @unchecked Sendable {
    static let shared = Loopback()
    private let lock = NSLock()
    private var generation = 0
    private var running = false

    /// Returns false when another app (SideStore, siboot) already answers the tunnel. That works too.
    @discardableResult
    func start() -> Bool {
        lock.lock(); defer { lock.unlock() }
        if running { return true }
        guard let server = LoopbackServer(), let fd = Self.bind() else { return false }
        generation += 1
        running = true
        let mine = generation
        Thread.detachNewThread { [self] in serve(fd, server, mine) }
        return true
    }

    func stop() { lock.lock(); running = false; lock.unlock() }

    private func active(_ mine: Int) -> Bool { lock.lock(); defer { lock.unlock() }; return running && generation == mine }

    private static func bind() -> Int32? {
        #if canImport(Darwin)
        let fd = socket(AF_INET, SOCK_DGRAM, 0)
        #else
        let fd = socket(AF_INET, Int32(SOCK_DGRAM.rawValue), 0)
        #endif
        guard fd >= 0 else { return nil }
        var address = sockaddr_in()
        #if canImport(Darwin)
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        #endif
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = UInt16(51820).bigEndian
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        // Wake twice a second to notice stop().
        var wait = timeval(tv_sec: 0, tv_usec: 500_000)
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &wait, socklen_t(MemoryLayout<timeval>.size))
        let ok = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
            #if canImport(Darwin)
            Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            #else
            Glibc.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            #endif
        } }
        if ok != 0 { close(fd); return nil }
        return fd
    }

    private func serve(_ fd: Int32, _ server: LoopbackServer, _ mine: Int) {
        var buffer = [UInt8](repeating: 0, count: 65_536)
        while active(mine) {
            var from = sockaddr_in(), size = socklen_t(MemoryLayout<sockaddr_in>.size)
            let n = withUnsafeMutablePointer(to: &from) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                recvfrom(fd, &buffer, buffer.count, 0, $0, &size)
            } }
            if n < 0 {
                if errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR { continue }
                break // iOS took the socket while the app was suspended
            }
            guard let reply = server.answer(Array(buffer[0..<n])) else { continue }
            _ = withUnsafePointer(to: &from) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                sendto(fd, reply, reply.count, 0, $0, size)
            } }
        }
        close(fd)
        lock.lock()
        if generation == mine { running = false }
        lock.unlock()
    }
}

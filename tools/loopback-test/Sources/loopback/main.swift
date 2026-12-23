import Foundation
func hex(_ b: [UInt8]) -> String { b.map { String(format: "%02x", $0) }.joined() }
precondition(hex(Blake2s.hash([UInt8]("abc".utf8))) == "508c5e8c327c14e2e1a72ba34eeb452f37458b209ed63a294d999b4c86675982", "BLAKE2s, RFC 7693 appendix B")
if CommandLine.arguments.contains("--config") { print(LoopbackServer.config); exit(0) }
precondition(LoopbackServer()?.answer([UInt8](repeating: 1, count: 148)) == nil, "garbage is ignored")
precondition(Loopback.shared.start(), "port 51820 is free")
print("ready")
setvbuf(stdout, nil, _IONBF, 0)
while true { sleep(60) }

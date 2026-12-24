// Run by test.sh together with the patch's WingmanSafe.swift.
import Foundation
#if canImport(CoreGraphics)
import CoreGraphics   // CGRect.null and .infinite
#endif

func check(_ ok: Bool, _ what: String, line: Int = #line) {
    guard !ok else { return }
    print("FAILED line \(line): \(what)")
    exit(1)
}

// Frames that crashed the helper become 0.
let bad: [CGFloat] = [.infinity, -.infinity, .nan, 1e300, -9.3e18, CGRect.null.minX, CGRect.infinite.width]
for v in bad { check(clampedInt(v) == 0, "\(v)") }
check(clampedInt(328.7) == 328, "rounds down")
check(clampedInt(-12.9) == -12, "rounds to zero")
check(clampedInt(Double.nan) == 0, "Double too")

// Why the last run ended.
let start = "[09:00:00.000] 🧩 setUpWithError begin\n"
check(LastExit.category(tail: start + "[exit] 💥 received signal SIGTRAP\n") == "signal:SIGTRAP", "crash")
check(LastExit.category(tail: start + "[exit] 💥 received signal type 'my password'\n") == "signal:other", "never log text")
check(LastExit.category(tail: start + "[09:01:00.000] Server stopped\n[exit] 🚪 atexit\n") == "stopped", "stopped wins over exit")
check(LastExit.category(tail: start + "[09:01:00.000] 🛑 Server stopped via notification\n") == "stopped", "stopped from the notice")
check(LastExit.category(tail: start + "[09:01:00.000] 🛑 Stopping server and ending test (no request for a while)\n[exit] 🚪 atexit\n") == "stopped", "stopped when idle")
check(LastExit.category(tail: start + "[exit] 🚪 atexit\n") == "exit", "exit")
check(LastExit.category(tail: start + "[09:01:00.000] ➡️ type text='Server stopped'\n") == "none", "a request can't fake it")
check(LastExit.category(tail: "[exit] 💥 received signal SIGABRT\n" + start) == "none", "only the last run counts")
check(LastExit.category(tail: "") == "none", "empty")

// From files: the newest log, only its end, and no file at all.
let dir = URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent("logs")
check(LastExit.category(logsIn: dir) == "none", "no folder")
try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
try (start + "[exit] 💥 received signal SIGSEGV\n").write(to: dir.appendingPathComponent("ictrl-2026-01-01.log"), atomically: true, encoding: .utf8)
try (start + String(repeating: "🌲 a line\n", count: 3000) + "[exit] 💥 received signal SIGTRAP\n")
    .write(to: dir.appendingPathComponent("ictrl-2026-01-02.log"), atomically: true, encoding: .utf8)
check(LastExit.category(logsIn: dir) == "signal:SIGTRAP", "newest file, cut inside a character")

// It ends by itself when nobody asks it for anything.
let t0 = Date(timeIntervalSince1970: 1_000_000), idle = IdleStop()
check(!idle.isOver(at: t0 + 1e9), "never until it is told")
idle.set(180, at: t0)
check(!idle.isOver(at: t0 + 180) && idle.isOver(at: t0 + 181), "after its time")
idle.request(at: t0 + 170)
check(!idle.isOver(at: t0 + 300) && idle.isOver(at: t0 + 351), "each request starts the time again")
idle.set(0, at: t0)
check(!idle.isOver(at: t0 + 1e9), "0 keeps it on")

// The pointer.
var g = PointerGate(enabled: false, medianMs: nil)
check(g.state == "off" && g.waitMs == 600, "off by default")
g.turn(true)
check(g.state == "on", "on")
g.note(.refused); g.note(.refused); g.note(.moved); g.note(.refused); g.note(.refused); g.note(.late)
check(g.state == "on", "only three refusals in a row stop it")
g.note(.refused)
check(g.state == "failed", "stops after three")
g.turn(true)
check(g.state == "on", "switching it on starts again")
g.medianMs = 200
check(g.waitMs == 300, "waits a little longer than it takes")
g.medianMs = 451
check(g.state == "too_slow" && g.tooSlow, "too slow for every tap")
check(PointerGate.median([]) == nil && PointerGate.median([3, 1, 2]) == 2 && PointerGate.median([4, 1, 2, 3]) == 2.5, "median")
print("Swift checks passed")

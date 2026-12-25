// What Apple's recognition finds in the simulator's own photos, asked on the Mac itself: the simulator has no Neural Engine and sees nothing.
// The same question with the same bar as Gaze.look in Library.swift. Usage: swift see_check.swift <folder>
import Foundation
import ImageIO
import Vision

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
var seen: [String: Set<String>] = [:]
for file in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] {
    let small = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 360] as CFDictionary
    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, small) else { continue }
    let ask = VNClassifyImageRequest()
    do { try VNImageRequestHandler(cgImage: picture).perform([ask]) } catch { print("\(file.lastPathComponent): \(error)"); continue }
    let things = (ask.results ?? []).filter { $0.hasMinimumRecall(0.01, forPrecision: 0.85) }.map(\.identifier)
    print("\(file.lastPathComponent): \(things.prefix(14).joined(separator: ", "))")
    for t in things { for part in t.split(separator: "_") { seen[String(part), default: []].insert(file.lastPathComponent) } }
}
for what in ["flower", "waterfall", "sky"] { print("\(seen[what] == nil ? "none" : "ok") \(what): \(seen[what]?.count ?? 0)") }

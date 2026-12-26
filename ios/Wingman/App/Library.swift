// Your photos and videos, found, shown and deleted through Apple's own Photos interface when you ask for it. Finding happens on this
// device, also what is in a picture or written in it. Your server hears how many there are and when they were taken; a picture itself only
// goes there when you want something done with it.
import AVKit
import Photos
import SwiftUI
import Vision

@MainActor
enum Library {
    static func run(_ a: [String: Any]) async throws -> Any {
        try await allow()
        switch a["do"] as? String ?? "" {
        case "find": return try await find(a)
        case "get": return try await hand(a["ids"] as? [String] ?? [], ticket: a["ticket"] as? String ?? "")
        case "delete": return try await remove(a)
        default: throw DeviceTools.Problem("This version of Wingman can’t do that yet.")
        }
    }
    private static func allow() async throws {
        switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
        case .authorized, .limited: return
        case .notDetermined:
            guard UIApplication.shared.applicationState == .active else { throw DeviceTools.Problem("Wingman has to ask for your photos once. Open Wingman and ask again.") }
            let now = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
            guard now == .authorized || now == .limited else { throw DeviceTools.Problem("You said no to the photos. You can change that in the Settings app, under Wingman.") }
        default: throw DeviceTools.Problem("Wingman may not see your photos. You can change that in the Settings app, under Wingman.")
        }
    }

    // MARK: Which ones

    /// Newest first. A picture of the screen is only one of "my photos" when what is in it was asked for.
    static func matching(_ a: [String: Any], kind: String) -> PHFetchResult<PHAsset> {
        let options = PHFetchOptions()
        var rules: [NSPredicate] = []
        if let from = day(a["from"]) { rules.append(NSPredicate(format: "creationDate >= %@", from as NSDate)) }
        if let to = day(a["to"]) { rules.append(NSPredicate(format: "creationDate < %@", to as NSDate)) }
        if kind == "screenshot" { rules.append(NSPredicate(format: "(mediaSubtypes & %d) != 0", Int(PHAssetMediaSubtype.photoScreenshot.rawValue))) }
        if kind == "favorite" { rules.append(NSPredicate(format: "isFavorite == YES")) }
        if !rules.isEmpty { options.predicate = NSCompoundPredicate(andPredicateWithSubpredicates: rules) }
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        if kind == "selfie" {
            guard let album = PHAssetCollection.fetchAssetCollections(with: .smartAlbum, subtype: .smartAlbumSelfPortraits, options: nil).firstObject else { return PHAsset.fetchAssets(withLocalIdentifiers: [], options: nil) }
            return PHAsset.fetchAssets(in: album, options: options)
        }
        return PHAsset.fetchAssets(with: kind == "video" ? .video : .image, options: options)
    }
    private static func pick(_ a: [String: Any], most: Int) -> (list: [PHAsset], count: Int) {
        let kind = a["kind"] as? String ?? "photo", last = (a["last"] as? NSNumber)?.intValue ?? 0
        let all = matching(a, kind: kind), plain = kind == "photo", most = last > 0 ? min(last, most) : most
        var list: [PHAsset] = []
        all.enumerateObjects { asset, _, stop in
            if plain, asset.mediaSubtypes.contains(.photoScreenshot) { return }
            list.append(asset)
            if list.count >= most { stop.pointee = true }
        }
        if last > 0 { return (list, list.count) }
        return (list, plain ? max(list.count, all.count - matching(a, kind: "screenshot").count) : all.count)
    }
    nonisolated static func day(_ v: Any?) -> Date? {
        guard let s = v as? String, !s.isEmpty else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)
    }
    private static func find(_ a: [String: Any]) async throws -> [String: Any] {
        let about = (a["about"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let limit = min(100, max(1, (a["limit"] as? NSNumber)?.intValue ?? 60))
        var said: [String: Any] = ["limited": PHPhotoLibrary.authorizationStatus(for: .readWrite) == .limited]
        guard !about.isEmpty else {
            let some = pick(a, most: limit)
            said["count"] = some.count
            said["items"] = some.list.map(row)
            return said
        }
        let all = matching(a, kind: a["kind"] as? String ?? "photo")
        var list: [PHAsset] = []
        all.enumerateObjects { asset, i, stop in if i >= 4000 { stop.pointee = true } else { list.append(asset) } }
        let seen = await Gaze.search(list, for: about, seconds: 25)
        let most = (a["last"] as? NSNumber)?.intValue ?? limit
        said["count"] = min(most, seen.found.count)
        said["items"] = seen.found.prefix(min(most, limit)).map(row)
        said["looked"] = seen.looked
        said["all"] = seen.looked >= all.count
        return said
    }
    private static func row(_ asset: PHAsset) -> [String: Any] { ["id": asset.localIdentifier, "at": (asset.creationDate ?? .distantPast).timeIntervalSince1970 * 1000] }

    // MARK: Handing over, and away with them

    private static func hand(_ ids: [String], ticket: String) async throws -> String {
        guard ticket.wholeMatch(of: /[0-9a-f-]{36}/) != nil, ids.count <= 12 else { throw DeviceTools.Problem("This version of Wingman can’t do that yet.") }
        for (i, id) in ids.enumerated() {
            guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject,
                  let picture = await PhotoTaker.picture(asset, side: 1800, whole: true),
                  let data = await Task.detached(priority: .userInitiated, operation: { picture.jpegData(compressionQuality: 0.82) }).value else { continue }
            _ = try await SharedConfig.upload("/v1/photos/\(ticket)/\(i)", data, name: "photo")
        }
        return "ok"
    }
    /// iOS asks itself before anything goes, and says how many.
    private static func remove(_ a: [String: Any]) async throws -> [String: Any] {
        var list: [PHAsset] = []
        if let ids = a["ids"] as? [String] { PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil).enumerateObjects { asset, _, _ in list.append(asset) } }
        else { list = pick(a, most: .max).list }
        guard !list.isEmpty else { return ["deleted": 0, "none": true] }
        guard UIApplication.shared.applicationState == .active else { throw DeviceTools.Problem("iOS asks you before photos are deleted. Open Wingman and say it again.") }
        let gone = list as NSArray
        do { try await PHPhotoLibrary.shared().performChanges { PHAssetChangeRequest.deleteAssets(gone) } }
        catch {
            if (error as? PHPhotosError)?.code == .userCancelled { return ["deleted": 0] }
            throw DeviceTools.Problem("iOS didn’t delete them. \(error.localizedDescription)")
        }
        return ["deleted": list.count]
    }
}

/// One picture of an asset, in the size that is needed.
enum PhotoTaker {
    /// `whole`: the real picture, from iCloud when it has to be. Else what is there at once.
    static func picture(_ asset: PHAsset, side: CGFloat, whole: Bool) async -> UIImage? {
        let options = PHImageRequestOptions()
        options.deliveryMode = whole ? .highQualityFormat : .fastFormat
        options.resizeMode = .fast
        options.isNetworkAccessAllowed = whole
        return await withCheckedContinuation { done in
            var told = false // these two ways answer once, and a second answer would end the app
            PHImageManager.default().requestImage(for: asset, targetSize: CGSize(width: side, height: side), contentMode: whole ? .aspectFit : .aspectFill, options: options) { image, _ in
                guard !told else { return }
                told = true
                done.resume(returning: image)
            }
        }
    }
    static func film(_ asset: PHAsset) async -> AVPlayer? {
        let options = PHVideoRequestOptions()
        options.isNetworkAccessAllowed = true
        let item: AVPlayerItem? = await withCheckedContinuation { done in
            PHImageManager.default().requestPlayerItem(forVideo: asset, options: options) { item, _ in done.resume(returning: item) }
        }
        return item.map(AVPlayer.init(playerItem:))
    }
    /// The same, waiting for it. Only away from the main thread. iOS’s quick picture can be as small as a stamp: enough to see a dog, never to
    /// read a name. `sharp` is for reading.
    static func now(_ asset: PHAsset, side: CGFloat, sharp: Bool) -> CGImage? {
        func get(_ mode: PHImageRequestOptionsDeliveryMode) -> CGImage? {
            let options = PHImageRequestOptions()
            options.isSynchronous = true
            options.deliveryMode = mode
            options.resizeMode = .fast
            var out: CGImage?
            PHImageManager.default().requestImage(for: asset, targetSize: CGSize(width: side, height: side), contentMode: .aspectFit, options: options) { image, _ in out = image?.cgImage }
            return out
        }
        if !sharp, let quick = get(.fastFormat), max(quick.width, quick.height) >= 200 { return quick }
        // The whole one may lie in iCloud only. Then the small one is all there is.
        return get(.highQualityFormat) ?? get(.fastFormat)
    }
}

/// What is in a picture, or written in it, seen by this device. It remembers what it saw, so the second search is quick.
enum Gaze {
    private static let same: [String: String] = ["puppy": "dog", "doggy": "dog", "kitten": "cat", "kitty": "cat", "kid": "child", "kids": "child", "children": "child", "auto": "car", "plane": "airplane", "bike": "bicycle", "mountains": "mountain", "ocean": "ocean", "sea": "ocean", "bill": "receipt", "dish": "food", "meal": "food"]
    /// "the red cars" is "red" and "car".
    static func words(_ about: String) -> [String] {
        about.lowercased().split { !$0.isLetter && !$0.isNumber }.map(String.init).filter { !["the", "a", "an", "my", "our", "some", "with", "of", "and", "photo", "picture"].contains($0) }.map { w in
            if let other = same[w] { return other }
            return w.count > 3 && w.hasSuffix("s") && !w.hasSuffix("ss") ? String(w.dropLast()) : w
        }
    }
    /// The names Apple's own model has for it: "dog" is "dog" and "hunting_dog". None: then it can only be something that is written there.
    static func names(for words: [String], among known: [String]) -> Set<String> {
        guard !words.isEmpty else { return [] }
        return Set(known.filter { name in let parts = Set(name.split(separator: "_").map(String.init)); return words.allSatisfy(parts.contains) && (name != "hot_dog" || words.contains("hot")) })
    }
    /// Photos and Vision wait inside these calls for helpers of their own. All tasks of the app share a few threads, and when each of those
    /// waits, no helper can start and nothing ever goes on. So it happens on threads of its own, and a picture that hangs is let go.
    private static let room = DispatchQueue(label: "wingman.gaze", qos: .userInitiated, attributes: .concurrent)
    #if targetEnvironment(simulator)
    static let patience: TimeInterval = 90 // without a Neural Engine one picture takes that long the first time
    #else
    static let patience: TimeInterval = 10
    #endif
    static func apart<T>(_ seconds: TimeInterval = patience, else none: T, _ work: @escaping () -> T) async -> T {
        await withCheckedContinuation { done in
            let first = First()
            room.async {
                let out = work()
                if first.take() { done.resume(returning: out) }
            }
            DispatchQueue.global().asyncAfter(deadline: .now() + seconds) { if first.take() { done.resume(returning: none) } }
        }
    }
    static func search(_ assets: [PHAsset], for about: String, seconds: TimeInterval) async -> (found: [PHAsset], looked: Int) {
        let words = words(about)
        guard !words.isEmpty else { return ([], 0) }
        let known: [String] = await apart(else: []) { (try? VNClassifyImageRequest().supportedIdentifiers()) ?? [] }
        let names = names(for: words, among: known), end = Date().addingTimeInterval(seconds)
        var hits: [Int] = [], looked = 0, next = 0
        await withTaskGroup(of: (Int, Bool).self) { group in
            func another() {
                guard next < assets.count else { return }
                let i = next, asset = assets[i]
                next += 1
                group.addTask(priority: .userInitiated) { (i, await apart(else: false) { shows(asset, names: names, words: words) }) }
            }
            for _ in 0..<4 { another() }
            while let (i, yes) = await group.next() {
                looked += 1
                if yes { hits.append(i) }
                if Date() < end { another() }
            }
        }
        Seen.shared.keep()
        return (hits.sorted().map { assets[$0] }, looked)
    }
    private static func shows(_ asset: PHAsset, names: Set<String>, words: [String]) -> Bool {
        autoreleasepool {
            if names.isEmpty {
                let text = Seen.shared.text(asset.localIdentifier) ?? read(asset)
                return words.allSatisfy(text.contains)
            }
            return !names.isDisjoint(with: Seen.shared.things(asset.localIdentifier) ?? look(asset))
        }
    }
    /// Why Apple’s own recognition didn’t work, for the build that tries it.
    nonisolated(unsafe) private(set) static var trouble = ""
    private static func see(_ ask: VNRequest, in picture: CGImage) -> Bool {
        #if targetEnvironment(simulator)
        ask.usesCPUOnly = true // there is no Neural Engine, and without this it gives up
        #endif
        do { try VNImageRequestHandler(cgImage: picture).perform([ask]); return true } catch { trouble = "\(type(of: ask)): \(error)"; return false }
    }
    private static func look(_ asset: PHAsset) -> [String] {
        guard let picture = PhotoTaker.now(asset, side: 360, sharp: false) else { return [] }
        let ask = VNClassifyImageRequest()
        guard see(ask, in: picture) else { return [] }
        let things = (ask.results ?? []).filter { $0.hasMinimumRecall(0.01, forPrecision: 0.85) }.map(\.identifier)
        Seen.shared.put(asset.localIdentifier, things: things)
        return things
    }
    private static func read(_ asset: PHAsset) -> String {
        guard let picture = PhotoTaker.now(asset, side: 1600, sharp: true) else { return "" }
        let ask = VNRecognizeTextRequest()
        ask.recognitionLevel = .accurate
        ask.usesLanguageCorrection = false
        guard see(ask, in: picture) else { return "" }
        let text = (ask.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ").lowercased()
        Seen.shared.put(asset.localIdentifier, text: String(text.prefix(1500)))
        return text
    }
}

/// Of two that want to answer, one may.
final class First: @unchecked Sendable {
    private let lock = NSLock()
    private var taken = false
    func take() -> Bool { lock.withLock { defer { taken = true }; return !taken } }
}

/// What was seen in which photo. It lies in this app's caches, which iOS clears when it needs the room, and is never sent anywhere.
private final class Seen: @unchecked Sendable {
    static let shared = Seen()
    private struct Notes: Codable { var things: [String: [String]] = [:], texts: [String: String] = [:] }
    private let lock = NSLock()
    private var notes: Notes
    private var changed = false
    private static var file: URL { URL.cachesDirectory.appending(path: "photos-seen.json") }
    private init() { notes = (try? Data(contentsOf: Self.file)).flatMap { try? JSONDecoder().decode(Notes.self, from: $0) } ?? Notes() }
    func things(_ id: String) -> [String]? { lock.withLock { notes.things[id] } }
    func text(_ id: String) -> String? { lock.withLock { notes.texts[id] } }
    func put(_ id: String, things: [String]) { lock.withLock { notes.things[id] = things; changed = true } }
    func put(_ id: String, text: String) { lock.withLock { notes.texts[id] = text; changed = true } }
    func keep() {
        let now: Notes? = lock.withLock { defer { changed = false }; return changed ? notes : nil }
        guard let now, let data = try? JSONEncoder().encode(now) else { return }
        try? data.write(to: Self.file, options: [.atomic, .completeFileProtection])
    }
}

// MARK: Under the answer

struct PhotosCard: View {
    private struct Open: Identifiable { let id: Int }
    let ids: [String], count: Int
    @State private var here: [PHAsset] = []
    @State private var gone = false
    @State private var open: Open?
    private static let most = 12
    private var shown: Int { Fixture.on ? min(ids.count, Self.most) : min(here.count, Self.most) }
    private var more: Int { max(0, count - shown) }

    var body: some View {
        Group {
            if gone { Text("These photos aren’t on this device.").font(.subheadline).foregroundStyle(Palette.ink2) }
            else if shown == 1 { tile(0).frame(maxWidth: 420).frame(height: 300) }
            else { grid }
        }
        .task(id: ids) { load() }
        .fullScreenCover(item: $open) { at in PhotoPages(photos: here, at: at.id) }
    }
    private var grid: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96, maximum: 190), spacing: 6)], spacing: 6) {
            ForEach(0..<shown, id: \.self) { i in tile(i).aspectRatio(1, contentMode: .fit) }
        }
    }
    private func tile(_ i: Int) -> some View {
        let last = i == shown - 1 && more > 0
        return Button { if !Fixture.on { open = Open(id: i) } } label: {
            PhotoTile(asset: here.indices.contains(i) ? here[i] : nil, number: i, side: shown == 1 ? 900 : 380)
                .overlay { if last { ZStack { Color.black.opacity(0.45); Text("+\(more)").font(.title2.weight(.semibold).monospacedDigit()).foregroundStyle(.white) } } }
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(Pressed())
        .accessibilityLabel(last ? "Photo \(i + 1), and \(more) more" : "Photo \(i + 1)")
    }
    private func load() {
        guard !Fixture.on else { return }
        let may = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        guard may == .authorized || may == .limited else { gone = true; return }
        var found: [String: PHAsset] = [:]
        PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil).enumerateObjects { asset, _, _ in found[asset.localIdentifier] = asset }
        here = ids.compactMap { found[$0] } // in the order they were found
        gone = here.isEmpty
    }
}
private struct PhotoTile: View {
    let asset: PHAsset?, number: Int, side: CGFloat
    @State private var picture: UIImage?
    var body: some View {
        Color.clear.overlay {
            if Fixture.on { FixtureCard(which: number) } else if let picture { Image(uiImage: picture).resizable().scaledToFill() } else { Palette.card }
        }
        .overlay(alignment: .bottomTrailing) { if asset?.mediaType == .video { Image(systemName: "play.fill").font(.footnote.weight(.semibold)).foregroundStyle(.white).padding(8).shadow(radius: 3) } }
        .clipped().contentShape(Rectangle())
        .task(id: asset?.localIdentifier) {
            guard let asset else { return }
            picture = await PhotoTaker.picture(asset, side: side, whole: false)
        }
    }
}
/// Large, one after the other, and from here to anybody.
private struct PhotoPages: View {
    let photos: [PHAsset]
    @State var at: Int
    @State private var whole: UIImage?
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        TabView(selection: $at) {
            ForEach(Array(photos.enumerated()), id: \.offset) { i, asset in PhotoPage(asset: asset).tag(i) }
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .background(.black).ignoresSafeArea()
        .overlay(alignment: .top) {
            HStack {
                Button { dismiss() } label: { RoundKey(icon: "xmark") }.accessibilityLabel("Close")
                Spacer()
                if let whole { let image = Image(uiImage: whole); ShareLink(item: image, preview: SharePreview("Photo", image: image)) { RoundKey(icon: "square.and.arrow.up") }.accessibilityLabel("Send this photo") }
            }
            .buttonStyle(Pressed()).padding(16).environment(\.colorScheme, .dark)
        }
        .task(id: at) {
            whole = nil
            guard photos.indices.contains(at) else { return }
            whole = await PhotoTaker.picture(photos[at], side: 2400, whole: true)
        }
    }
}
private struct PhotoPage: View {
    let asset: PHAsset
    @State private var picture: UIImage?
    @State private var film: AVPlayer?
    var body: some View {
        ZStack {
            if let film { VideoPlayer(player: film) } else if let picture { Image(uiImage: picture).resizable().scaledToFit() } else { Spinner() }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .task {
            if asset.mediaType == .video { film = await PhotoTaker.film(asset) } else { picture = await PhotoTaker.picture(asset, side: 2000, whole: true) }
        }
        .onDisappear { film?.pause() }
    }
}

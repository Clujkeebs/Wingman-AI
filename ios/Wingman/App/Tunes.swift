// "Play some Queen": looked up in your own music first, then in Apple Music, and played by the Music app without opening it. Apple lets
// other apps steer only its own Music app, so "next" and "what is this" know nothing of Spotify and the like. While you are in another app
// this works for as long as Wingman stays awake; iOS may still refuse to start music from there, and then it says so.
import MediaPlayer
import UIKit

/// Names compared by their words. Case, accents and signs don't count.
enum MusicWords {
    struct Row: Equatable { var title: String, by = "", plays = 0 }
    private static let small: Set<String> = ["the", "a", "an", "by", "and", "feat", "ft", "featuring"]

    static func of(_ s: String) -> [String] {
        let plain = s.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil)
        // "don't" is one word, and "P!nk" and "Ke$ha" are said as words.
        let signs = Array(plain.filter { $0 != "'" && $0 != "’" })
        let read = signs.indices.map { i -> Character in
            let c = signs[i]
            guard c == "!" || c == "$", i > 0, i + 1 < signs.count, signs[i - 1].isLetter, signs[i + 1].isLetter else { return c }
            return c == "!" ? "i" : "s"
        }
        let all = String(read).split { !$0.isLetter && !$0.isNumber }.map(String.init), big = all.filter { !small.contains($0) }
        return big.isEmpty ? all : big
    }
    /// "Hello (Live)" and "Hello - Remastered 2011" are both "Hello".
    static func core(_ title: String) -> String {
        let ends = ["(", "[", " - "].compactMap { title.range(of: $0)?.lowerBound }
        guard let end = ends.min(), end > title.startIndex else { return title }
        return String(title[..<end])
    }
    /// 0 is not it, 2 is exactly it.
    static func fit(_ want: [String], _ row: Row) -> Double {
        let asked = Set(want), title = Set(of(row.title)), short = Set(of(core(row.title))), by = Set(of(row.by))
        guard !asked.isEmpty, !title.isEmpty, !title.isDisjoint(with: asked) else { return 0 } // only who made it was named
        if asked.isSubset(of: title.union(by)) {
            let whole = Double(title.intersection(asked).count) / Double(title.count)
            let named = short.isEmpty ? 0 : Double(short.intersection(asked).count) / Double(short.count)
            return 1 + max(whole, named * 0.98) // the song itself before its live version
        }
        // More was said than the names hold: "Hey Jude, the old one, by the Beatles".
        return !short.isEmpty && !by.isEmpty && short.union(by).isSubset(of: asked) ? 0.9 : 0
    }
    /// The best one. Of two that fit as well, the one played more often, then the one that comes first.
    static func best(_ want: [String], _ rows: [Row]) -> (at: Int, fit: Double)? {
        var top: (at: Int, fit: Double)?
        for (i, row) in rows.enumerated() {
            let f = fit(want, row)
            guard f > 0 else { continue }
            if let t = top, f < t.fit || (f == t.fit && row.plays <= rows[t.at].plays) { continue }
            top = (i, f)
        }
        return top
    }
}

/// Apple's public search. It needs no key and hears nothing but the words.
enum MusicStore {
    struct Song: Equatable {
        let id: String, title: String, by: String, artist: Int, place: Int
        init?(_ r: [String: Any]) {
            guard r["wrapperType"] as? String == "track", let id = r["trackId"] as? Int, let title = r["trackName"] as? String, r["isStreamable"] as? Bool != false else { return nil }
            self.id = String(id); self.title = title
            by = r["artistName"] as? String ?? ""; artist = r["artistId"] as? Int ?? 0
            place = (r["discNumber"] as? Int ?? 1) * 1000 + (r["trackNumber"] as? Int ?? 0)
        }
        var row: MusicWords.Row { .init(title: title, by: by) }
    }
    struct Queue: Equatable {
        let songs: [Song], title: String, by: String
        var ids: [String] { songs.map(\.id) }
    }

    static func search(_ what: String, _ entity: String, _ limit: Int) -> URL? { link("search", ["term": what, "media": "music", "entity": entity, "limit": String(limit)]) }
    static func songs(of id: Int) -> URL? { link("lookup", ["id": String(id), "entity": "song", "limit": "100"]) }
    private static func link(_ path: String, _ items: [String: String]) -> URL? {
        guard var link = URLComponents(string: "https://itunes.apple.com/" + path) else { return nil }
        link.queryItems = items.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        link.percentEncodedQuery = link.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        return link.url
    }

    /// One song, or everything found of someone when only the name was said. Apple's own order settles the rest.
    static func pick(_ songs: [Song], _ want: [String], kind: String) -> Queue? {
        guard let first = songs.first else { return nil }
        // "Queen" is the band, although others call a song that. "Hello" is the song.
        let theirs = songs.filter { MusicWords.fit(want, .init(title: $0.by)) == 2 }
        let titled = songs.filter { MusicWords.fit(want, .init(title: $0.title)) > 1.9 }
        if kind.isEmpty, let one = theirs.first, theirs.count >= titled.count || (one == first && !titled.contains(first)) {
            return Queue(songs: songs.filter { $0.artist == one.artist }, title: one.title, by: one.by)
        }
        let one = MusicWords.best(want, songs.map(\.row)).map { songs[$0.at] } ?? first
        return Queue(songs: [one], title: one.title, by: one.by)
    }

    static func find(_ what: String, _ want: [String], kind: String) async throws -> Queue? {
        guard kind == "album" || kind == "artist" else { return pick(try await get(search(what, "song", 25)).compactMap(Song.init), want, kind: kind) }
        let album = kind == "album", field = album ? "collectionName" : "artistName", key = album ? "collectionId" : "artistId"
        let found = try await get(search(what, album ? "album" : "musicArtist", 10)).filter { $0[key] is Int }
        let rows = found.map { MusicWords.Row(title: $0[field] as? String ?? "", by: album ? $0["artistName"] as? String ?? "" : "") }
        guard !found.isEmpty else { return nil }
        let at = MusicWords.best(want, rows)?.at ?? 0, name = rows[at]
        guard let id = found[at][key] as? Int else { return nil }
        var songs = try await get(self.songs(of: id)).compactMap(Song.init)
        // Of an artist's songs only their own, not those they sing along in.
        if album { songs.sort { $0.place < $1.place } } else { songs = songs.filter { $0.artist == id } }
        guard let first = songs.first else { return nil }
        return Queue(songs: songs, title: album ? name.title : first.title, by: album ? name.by : first.by)
    }

    /// Without cookies, and up to twice more: Apple turns a request away now and then.
    private static let line = URLSession(configuration: .ephemeral)
    private static func get(_ url: URL?) async throws -> [[String: Any]] {
        guard let url else { return [] }
        for wait in [1000, 2000, 0] {
            let request = URLRequest(url: url, timeoutInterval: 8)
            if let (data, response) = try? await line.data(for: request), (response as? HTTPURLResponse)?.statusCode == 200,
               let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any] { return answer["results"] as? [[String: Any]] ?? [] }
            if wait > 0 { try await Task.sleep(for: .milliseconds(wait)) }
        }
        throw DeviceTools.Problem("It isn’t in your own music, and Apple’s music search didn’t answer. Try again in a moment.")
    }
}

@MainActor
enum Tunes {
    /// In the order that settles it when two fit as well.
    nonisolated static let kinds = ["artist", "playlist", "song", "album"]

    static func run(_ a: [String: Any]) async throws -> Any {
        try await allow()
        let player = MPMusicPlayerController.systemMusicPlayer
        switch a["do"] as? String ?? "" {
        case "play": return try await play((a["what"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines), kind: a["kind"] as? String ?? "", shuffle: a["shuffle"] as? Bool ?? false)
        case "now":
            guard let now = player.nowPlayingItem else { return [String: Any]() }
            var said: [String: Any] = ["title": now.title ?? "", "by": now.artist ?? ""]
            if player.playbackState != .playing { said["paused"] = true }
            return said
        case "next", "back":
            guard player.nowPlayingItem != nil else { throw DeviceTools.Problem("Nothing is on in the Music app, and Apple lets me skip only there.") }
            if a["do"] as? String == "next" { player.skipToNextItem() } else { player.skipToPreviousItem() }
            return "ok"
        default: throw DeviceTools.Problem("This version of Wingman can’t do that yet.")
        }
    }

    // MARK: Permission

    private static func allow() async throws {
        switch MPMediaLibrary.authorizationStatus() {
        case .authorized: return
        case .notDetermined:
            guard UIApplication.shared.applicationState == .active else { throw DeviceTools.Problem("Wingman has to ask for your music once. Open Wingman and ask again.") }
            guard await MPMediaLibrary.requestAuthorization() == .authorized else { throw DeviceTools.Problem("You said no to your music. You can change that in the Settings app, under Wingman.") }
        default: throw DeviceTools.Problem("Wingman may not use your music. You can change that in the Settings app, under Wingman.")
        }
    }

    // MARK: Playing

    private static func play(_ what: String, kind asked: String, shuffle: Bool) async throws -> [String: Any] {
        let want = MusicWords.of(what), kind = kinds.contains(asked) ? asked : ""
        guard !want.isEmpty else { throw DeviceTools.Problem("What should I play?") }
        // Thousands of songs take a moment, so that happens beside the screen.
        if let mine = await Task.detached(priority: .userInitiated, operation: { Own.find(want, kind: kind) }).value {
            let items = shuffle ? mine.items.shuffled() : mine.items, ids = Set(items.map(\.persistentID))
            guard await begin({ $0.setQueue(with: MPMediaItemCollection(items: items)) }, { ids.contains($0.persistentID) }) else { throw DeviceTools.Problem(stuck(mine.name.title)) }
            let first = items.first, artist = mine.kind == "artist"
            return ["playing": artist ? first?.title ?? "" : mine.name.title, "by": artist ? first?.artist ?? mine.name.title : mine.name.by, "from": "library"]
        }
        guard kind != "playlist" else { throw DeviceTools.Problem("There is no playlist called “\(what)” in your music.") }
        guard let found = try await MusicStore.find(what, want, kind: kind) else { throw DeviceTools.Problem("I found no music for “\(what)”.") }
        let ids = shuffle ? found.ids.shuffled() : found.ids, titles = Set(found.songs.map { MusicWords.of($0.title) })
        // The same song can have another number in your country, but not another name.
        let started = await begin({ $0.setQueue(with: ids) }) { ids.contains($0.playbackStoreID) || titles.contains(MusicWords.of($0.title ?? "")) }
        guard started else { throw DeviceTools.Problem("“\(found.title)” isn’t in your own music, and it didn’t start. Playing it from Apple Music needs a subscription\(away ? ", and Wingman open in front of you" : "").") }
        let first = MPMusicPlayerController.systemMusicPlayer.nowPlayingItem?.title // mixed, it is not the one found first
        return ["playing": kind == "album" ? found.title : first ?? found.title, "by": found.by, "from": "Apple Music"]
    }
    private static var away: Bool { UIApplication.shared.applicationState != .active }
    private static func stuck(_ name: String) -> String {
        away ? "iOS didn’t let “\(name)” start while you’re in another app. Open Wingman and say it again." : "The Music app didn’t start “\(name)”. Open it once and say it again."
    }

    private static var follows = false
    /// True once the Music app really plays it, never just because it was asked to.
    private static func begin(_ fill: (MPMusicPlayerController) -> Void, _ meant: (MPMediaItem) -> Bool) async -> Bool {
        let player = MPMusicPlayerController.systemMusicPlayer
        if !follows { follows = true; player.beginGeneratingPlaybackNotifications() } // without it, what it says about itself can be old
        player.shuffleMode = .off // mixed already, when that was asked for
        if player.repeatMode == .one { player.repeatMode = .none }
        fill(player)
        player.play()
        for _ in 0..<32 {
            try? await Task.sleep(for: .milliseconds(250))
            if player.playbackState == .playing, let now = player.nowPlayingItem, meant(now) { return true }
        }
        return false
    }
}

/// What is in your own music.
private struct Own: @unchecked Sendable {
    let items: [MPMediaItem], name: MusicWords.Row, kind: String

    static func find(_ want: [String], kind: String) -> Own? {
        var top: Own?, fit = 0.0
        for k in kind.isEmpty ? Tunes.kinds : [kind] {
            let all = list(k)
            guard let best = MusicWords.best(want, all.map(\.name)), best.fit > fit, !all[best.at].items.isEmpty else { continue }
            top = all[best.at]; fit = best.fit
        }
        return top
    }
    private static func list(_ kind: String) -> [Own] {
        func group(_ query: MPMediaQuery, _ name: (MPMediaItemCollection) -> MusicWords.Row) -> [Own] {
            (query.collections ?? []).map { Own(items: $0.items, name: name($0), kind: kind) }
        }
        switch kind {
        case "artist": return group(.artists()) { .init(title: $0.representativeItem?.artist ?? "") }
        case "playlist": return group(.playlists()) { .init(title: ($0 as? MPMediaPlaylist)?.name ?? "") }
        case "album": return group(.albums()) { .init(title: $0.representativeItem?.albumTitle ?? "", by: $0.representativeItem?.albumArtist ?? $0.representativeItem?.artist ?? "") }
        default: return (MPMediaQuery.songs().items ?? []).map { Own(items: [$0], name: .init(title: $0.title ?? "", by: $0.artist ?? "", plays: $0.playCount), kind: kind) }
        }
    }
}

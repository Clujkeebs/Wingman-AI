// Written by tools/flock.mjs from web/flock.js. Change it there.
import SwiftUI

/// The birds, in a box of 100 by 100. Bird.swift draws them.
enum BirdShape: String, CaseIterable, Codable {
    case pip, owl, duck, flamingo, toucan, penguin, pelican, cockatoo, kiwi, woodpecker

    enum Tone { case body, shade, tint, beak, white, dark }
    enum Part {
        case path(String, Tone), circle(CGFloat, CGFloat, CGFloat, Tone), line(String, CGFloat, Tone)
        /// Moves while it works. The second one of a pair moves the other way.
        case wing(String, Tone, Bool)
    }
    struct Eye { let x: CGFloat, y: CGFloat, r: CGFloat; init(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) { self.x = x; self.y = y; self.r = r } }

    var parts: [Part] {
        switch self {
        case .pip:
            return [
                .line("M38 84V94M56 84V94", 5, .beak),
                .path("M20 44L2 34L6 58Z", .shade),
                .circle(50, 52, 35, .body),
                .path("M30.8 81.3C40.0 87.3 51.6 88.7 61.9 84.9C72.3 81.1 80.3 72.7 83.5 62.2C70 58 46 62 31 81Z", .tint),
                .path("M82 40L99 49L82 58Z", .beak),
                .wing("M22 50C34 42 52 46 54 60C44 74 26 70 22 50Z", .shade, false),
            ]
        case .owl:
            return [
                .line("M38 88V95M62 88V95", 5, .beak),
                .path("M16 8C26 14 38 16 50 16C62 16 74 14 84 8C88 24 86 40 86 54C86 78 70 91 50 91C30 91 14 78 14 54C14 40 12 24 16 8Z", .body),
                .path("M50 91C36 91 28 80 28 70C28 62 38 58 50 58C62 58 72 62 72 70C72 80 64 91 50 91Z", .tint),
                .circle(37, 41, 16, .white),
                .circle(63, 41, 16, .white),
                .path("M43 52H57L50 64Z", .beak),
                .wing("M14 50C24 56 26 74 20 82C14 74 12 62 14 50Z", .shade, false),
                .wing("M86 50C76 56 74 74 80 82C86 74 88 62 86 50Z", .shade, true),
            ]
        case .duck:
            return [
                .path("M4 44C10 58 20 58 32 56H78C88 56 90 62 88 70C85 84 70 92 50 92C22 92 4 74 4 44Z", .body),
                .path("M44 34H80C80 46 84 52 86 60H38C42 52 44 46 44 34Z", .body),
                .circle(62, 30, 21, .body),
                .path("M80 28H92C97 28 99 31 98 35C97 40 92 42 84 42H80Z", .beak),
                .path("M43.6 41C52 49 72 50 80.6 41C81 44 81.6 46.4 82.4 48.6C70 57 52 56 41.6 48.8C42.6 46.4 43.3 44 43.6 41Z", .white),
                .wing("M18 62C32 58 54 60 62 66C58 82 28 84 18 62Z", .shade, false),
            ]
        case .flamingo:
            return [
                .line("M40 66V96M40 96H50", 5, .beak),
                .line("M52 66L62 80L50 86", 5, .beak),
                .path("M4 52C14 34 44 30 60 40C74 50 66 72 44 72C26 72 14 66 4 52Z", .body),
                .line("M52 57C78 60 80 45 68 37C56 29 56 17 68 16", 15, .body),
                .circle(70, 18, 11.5, .body),
                .path("M78 12C90 12 96 20 92 34C86 30 82 27 77 26Z", .beak),
                .path("M93 24C94 28 93 32 92 34C89 32 87 30.5 85 29.5Z", .dark),
                .wing("M12 50C24 38 46 40 52 50C44 64 24 64 12 50Z", .shade, false),
            ]
        case .toucan:
            return [
                .line("M36 86V95M48 86V95", 5, .beak),
                .path("M16 60L4 92L26 82Z", .shade),
                .path("M42 8C58 8 66 20 64 36C62 48 68 54 66 66C63 82 50 90 38 90C22 90 12 78 14 60C15 46 18 38 20 28C23 15 31 8 42 8Z", .body),
                .path("M42 14C56 12 63 24 62 36C61 48 56 54 46 54C36 52 34 42 35 32C35 22 37 16 42 14Z", .white),
                .path("M58 20C76 12 98 20 98 44C98 50 95 53 93 48C88 40 76 42 61 42C64 34 63 26 58 20Z", .beak),
                .path("M91 25C97 31 99 40 98 46C97 52 94 52 93 48C92 46 90 44 88 43C92 37 92 31 91 25Z", .dark),
                .wing("M16 56C28 52 42 58 44 72C36 86 18 82 16 56Z", .shade, false),
            ]
        case .penguin:
            return [
                .path("M24 92C24 86 32 84 40 86L46 94H24ZM76 92C76 86 68 84 60 86L54 94H76Z", .beak),
                .path("M50 6C72 6 80 24 80 46C80 74 72 91 50 91C28 91 20 74 20 46C20 24 28 6 50 6Z", .body),
                .path("M50 34C46 22 28 22 28 38C28 46 31 50 31 58C31 76 38 85 50 85C62 85 69 76 69 58C69 50 72 46 72 38C72 22 54 22 50 34Z", .white),
                .path("M42 42H58L50 52Z", .beak),
                .wing("M22 42C12 50 6 62 6 74C14 74 22 68 24 58Z", .shade, false),
                .wing("M78 42C88 50 94 62 94 74C86 74 78 68 76 58Z", .shade, true),
            ]
        case .pelican:
            return [
                .line("M30 86V95M46 86V95", 5, .beak),
                .path("M2 60C10 52 20 50 30 54C36 46 38 38 36 28C34 12 44 4 54 6C66 8 68 20 66 32C64 44 66 52 64 64C62 80 50 90 34 90C18 90 6 78 2 60Z", .body),
                .path("M60 20H98C98 42 88 58 72 58C63 58 60 48 61 38Z", .beak),
                .path("M60 16H97C99 16 99 23 97 23H60Z", .shade),
                .wing("M10 62C24 54 46 58 50 70C40 84 18 80 10 62Z", .shade, false),
            ]
        case .cockatoo:
            return [
                .line("M38 88V96M54 88V96", 5, .beak),
                .path("M46 26C30 22 18 12 16 2C30 2 42 8 48 18C46 8 50 0 58 0C66 6 66 16 62 26Z", .beak),
                .path("M12 92C14 66 26 52 32 40C34 24 44 16 56 16C70 16 78 26 78 38C78 48 74 54 74 62C74 80 62 90 46 90C34 90 26 84 22 80Z", .body),
                .path("M76 28C88 28 92 40 86 52C82 48 78 47 73 47Z", .dark),
                .path("M74 60C74 80 62 90 46 90C42 90 38 89 35 87C46 80 50 62 74 60Z", .tint),
                .wing("M20 74C26 56 44 50 54 58C54 74 38 84 20 74Z", .shade, false),
            ]
        case .kiwi:
            return [
                .line("M36 78V95M36 95H46M54 78V95M54 95H64", 5, .beak),
                .path("M42 20C52 20 56 24 62 22C74 18 84 26 84 36C84 46 78 50 76 58C73 74 60 84 42 84C20 84 6 70 6 52C6 34 22 20 42 20Z", .body),
                .line("M80 38C88 44 92 54 94 70", 6, .beak),
                .path("M76 58C73 74 60 84 42 84C34 84 27 82 21 78C40 80 58 74 76 58Z", .tint),
                .wing("M24 46C32 40 44 42 46 50C42 60 28 60 24 46Z", .shade, false),
            ]
        case .woodpecker:
            return [
                .path("M22 74L10 98L34 88Z", .shade),
                .line("M50 84L62 90M44 88L56 96", 5, .beak),
                .path("M28 4C40 2 58 4 66 14L40 26Z", .beak),
                .path("M34 20C40 10 66 8 70 26C72 38 66 44 66 56C66 78 52 92 32 92C18 92 16 78 20 64C24 50 30 38 34 20Z", .body),
                .path("M66 20L99 29L68 36Z", .dark),
                .path("M66 50C67 74 54 90 36 92C44 78 46 58 66 50Z", .tint),
                .wing("M22 60C32 48 46 50 48 60C44 78 28 86 20 78Z", .shade, false),
            ]
        }
    }
    var eyes: [Eye] {
        switch self {
        case .pip: return [Eye(62, 42, 7)]
        case .owl: return [Eye(37, 41, 8), Eye(63, 41, 8)]
        case .duck: return [Eye(64, 27, 6)]
        case .flamingo: return [Eye(70, 17, 4.6)]
        case .toucan: return [Eye(48, 29, 6)]
        case .penguin: return [Eye(40, 33, 5), Eye(60, 33, 5)]
        case .pelican: return [Eye(52, 20, 5.4)]
        case .cockatoo: return [Eye(58, 36, 6)]
        case .kiwi: return [Eye(68, 34, 4.6)]
        case .woodpecker: return [Eye(54, 28, 5.6)]
        }
    }
}

enum BirdColour: String, CaseIterable, Codable {
    case cobalt, tangerine, raspberry, leaf, violet, sun, lagoon, brick

    /// The colour itself, its shade, its tint, and the beak.
    var hex: (body: UInt32, shade: UInt32, tint: UInt32, beak: UInt32) {
        switch self {
        case .cobalt: return (0x2F5BFF, 0x1B3FD0, 0xB9C9FF, 0xFFB52E)
        case .tangerine: return (0xFF7A1F, 0xDB5B06, 0xFFD3AE, 0xFFD23F)
        case .raspberry: return (0xF0386B, 0xC61D50, 0xFFC2D2, 0xFFB52E)
        case .leaf: return (0x17A65B, 0x0B7F42, 0xB6EBC9, 0xFFB52E)
        case .violet: return (0x8250F5, 0x6232CF, 0xD8C8FF, 0xFFB52E)
        case .sun: return (0xF5B70A, 0xCF9200, 0xFFEDB0, 0xFF7A1F)
        case .lagoon: return (0x10A9B5, 0x077F8A, 0xB3ECEF, 0xFF8A3D)
        case .brick: return (0xC4532D, 0x9C3A19, 0xF5C9B5, 0xFFC44A)
        }
    }
}

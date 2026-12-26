// Written by tools/flock.mjs from web/flock.js. Change it there.
import SwiftUI

/// The birds, in a box of 100 by 100. Bird.swift draws them.
enum BirdShape: String, CaseIterable, Codable {
    case pip, owl, duck, flamingo, toucan, penguin, pelican, cockatoo, kiwi, woodpecker, lion, elephant, giraffe, hippo, rhino, warthog, meerkat, gazelle, cheetahCub, hyena, cat, tabby, siamese, calico, tiger, snowLeopard, leopard, jaguar, cheetah, lynx, fox, wolf, arcticFox, fennec, corgi, jackal, husky, coyote, dingo, redFox, dog, spaniel, labrador, beagle, dalmatian, dachshund, retriever, basset, pug, poodle, bear, panda, polarBear, grizzly, koala, cub, sunBear, brownBear, blackBear, redPanda, rabbit, hare, bunny, jackrabbit, cottonTail, snowshoeHare, pika, mountainHare, angoraRabbit, desertHare, raccoon, badger, otter, ferret, skunk, marten, weasel, mink, stoat, wolverine, mouse, hamster, gerbil, chinchilla, dormouse, rat, vole, guineaPig, fieldMouse, woodMouse, monkey, capuchin, tamarin, macaque, baboon, chimpanzee, gorilla, orangutan, gibbon, lemur, deer, reindeer, elk, moose, fallowDeer, stag, caribou, roeDeer, sikaDeer, muleDeer, cow, bull, bison, yak, ox, buffalo, calf, longhorn, zebu, wildebeest, sheep, lamb, goat, ram, alpaca, llama, ibex, angoraGoat, mouflon, merino, horse, pony, zebra, donkey, mustang, foal, mule, wildHorse, shetland, quagga, frog, treeFrog, toad, bullfrog, glassFrog, rainFrog, dartFrog, marshFrog, leopardFrog, reedFrog, fish, clownfish, koi, goldfish, butterflyfish, angelfish, tang, guppy, betta, sunfish, whale, dolphin, orca, blueWhale, beluga, porpoise, narwhal, humpback, pilotWhale, spermWhale, octopus, squid, cuttlefish, dumboOctopus, nautilus, kraken, bobtailSquid, giantSquid, reefSquid, blueRingOctopus, bee, ladybug, beetle, firefly, bumblebee, hornet, wasp, scarab, cricket, ant, butterfly, lunaMoth, monarch, swallowtail, damselfly, moth, dragonfly, blueMorpho, atlasMoth, lacewing, turtle, tortoise, terrapin, seaTurtle, boxTurtle, loggerhead, hawksbill, leatherback, greenTurtle, paintedTurtle, hedgehog, porcupine, echidna, tenrec, seaUrchin, pufferfish, blowfish, hedgehogFish, lionfish, spinyMouse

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
        case .lion:
            return [
                .circle(84, 50, 13, .shade),
                .circle(78, 70, 13, .shade),
                .circle(61, 82, 13, .shade),
                .circle(40, 82, 13, .shade),
                .circle(23, 70, 13, .shade),
                .circle(16, 50, 13, .shade),
                .circle(22, 30, 13, .shade),
                .circle(39, 18, 13, .shade),
                .circle(60, 18, 13, .shade),
                .circle(77, 30, 13, .shade),
                .circle(50, 56, 32, .body),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .elephant:
            return [
                .circle(21, 46, 21, .shade),
                .circle(79, 46, 21, .shade),
                .circle(50, 56, 37, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .line("M50 63Q44 95 65 84", 14, .shade),
                .line("M50 61Q46 88 65 82", 9, .tint),
            ]
        case .giraffe:
            return [
                .line("M35 34L29 10", 6, .shade),
                .circle(29, 9, 6, .beak),
                .path("M35 37Q9 18 5 22Q9 46 35 37Z", .body),
                .line("M65 34L71 10", 6, .shade),
                .circle(71, 9, 6, .beak),
                .path("M65 37Q91 18 95 22Q91 46 65 37Z", .body),
                .circle(50, 56, 34, .body),
                .circle(29, 61, 5, .shade),
                .circle(39, 33, 5, .shade),
                .circle(71, 61, 5, .shade),
                .circle(61, 33, 5, .shade),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .hippo:
            return [
                .circle(24, 28, 12, .body),
                .circle(24, 28, 7, .tint),
                .circle(76, 28, 12, .body),
                .circle(76, 28, 7, .tint),
                .circle(50, 56, 32, .body),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(41, 69, 17, .tint),
                .circle(41, 65, 4, .shade),
                .path("M27 76L31 65L35 76Z", .white),
                .circle(59, 69, 17, .tint),
                .circle(59, 65, 4, .shade),
                .path("M73 76L69 65L65 76Z", .white),
            ]
        case .rhino:
            return [
                .circle(24, 28, 12, .body),
                .circle(24, 28, 7, .tint),
                .circle(76, 28, 12, .body),
                .circle(76, 28, 7, .tint),
                .circle(50, 56, 33, .body),
                .path("M42 60L50 31L58 60Z", .white),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .warthog:
            return [
                .circle(24, 28, 12, .body),
                .circle(24, 28, 7, .tint),
                .circle(76, 28, 12, .body),
                .circle(76, 28, 7, .tint),
                .circle(50, 56, 34, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(41, 69, 17, .tint),
                .circle(41, 65, 4, .shade),
                .path("M27 76L31 65L35 76Z", .white),
                .circle(59, 69, 17, .tint),
                .circle(59, 65, 4, .shade),
                .path("M73 76L69 65L65 76Z", .white),
            ]
        case .meerkat:
            return [
                .circle(24, 28, 12, .body),
                .circle(24, 28, 7, .tint),
                .circle(76, 28, 12, .body),
                .circle(76, 28, 7, .tint),
                .circle(50, 56, 32, .body),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .gazelle:
            return [
                .line("M35 34L29 10", 6, .shade),
                .circle(29, 9, 6, .beak),
                .path("M35 37Q9 18 5 22Q9 46 35 37Z", .body),
                .line("M65 34L71 10", 6, .shade),
                .circle(71, 9, 6, .beak),
                .path("M65 37Q91 18 95 22Q91 46 65 37Z", .body),
                .circle(50, 56, 33, .body),
                .circle(29, 61, 5, .shade),
                .circle(39, 33, 5, .shade),
                .circle(71, 61, 5, .shade),
                .circle(61, 33, 5, .shade),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .cheetahCub:
            return [
                .circle(24, 28, 12, .body),
                .circle(24, 28, 7, .tint),
                .circle(76, 28, 12, .body),
                .circle(76, 28, 7, .tint),
                .circle(50, 56, 34, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .hyena:
            return [
                .circle(24, 28, 12, .body),
                .circle(24, 28, 7, .tint),
                .circle(76, 28, 12, .body),
                .circle(76, 28, 7, .tint),
                .circle(50, 56, 32, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .cat:
            return [
                .path("M20 46L17 5Q35 12 45 30Z", .body),
                .path("M24 36L23 16L35 29Z", .tint),
                .path("M80 46L83 5Q65 12 55 30Z", .body),
                .path("M76 36L77 16L65 29Z", .tint),
                .circle(50, 56, 32, .body),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .tabby:
            return [
                .path("M20 46L18 7Q35 12 45 30Z", .body),
                .path("M24 36L23 18L35 29Z", .tint),
                .path("M80 46L82 7Q65 12 55 30Z", .body),
                .path("M76 36L77 18L65 29Z", .tint),
                .circle(50, 56, 33, .body),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .path("M31 28L39 40L39 25L50 39L60 25L61 40L69 28Q50 17 31 28Z", .shade),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .siamese:
            return [
                .path("M20 46L19 9Q35 12 45 30Z", .body),
                .path("M24 36L23 20L35 29Z", .tint),
                .path("M80 46L81 9Q65 12 55 30Z", .body),
                .path("M76 36L77 20L65 29Z", .tint),
                .circle(50, 56, 34, .body),
                .circle(35, 49, 12, .shade),
                .circle(65, 49, 12, .shade),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .calico:
            return [
                .path("M20 46L20 11Q35 12 45 30Z", .body),
                .path("M24 36L23 22L35 29Z", .tint),
                .path("M80 46L80 11Q65 12 55 30Z", .body),
                .path("M76 36L77 22L65 29Z", .tint),
                .circle(50, 56, 32, .body),
                .path("M46 24L54 24L63 65L36 65Z", .white),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .tiger:
            return [
                .path("M20 46L17 13Q35 12 45 30Z", .body),
                .path("M24 36L23 24L35 29Z", .tint),
                .path("M80 46L83 13Q65 12 55 30Z", .body),
                .path("M76 36L77 24L65 29Z", .tint),
                .circle(50, 56, 33, .body),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .path("M31 28L39 40L39 25L50 39L60 25L61 40L69 28Q50 17 31 28Z", .shade),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .snowLeopard:
            return [
                .path("M20 46L18 5Q35 12 45 30Z", .body),
                .path("M24 36L23 16L35 29Z", .tint),
                .path("M80 46L82 5Q65 12 55 30Z", .body),
                .path("M76 36L77 16L65 29Z", .tint),
                .circle(50, 56, 34, .body),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .leopard:
            return [
                .path("M20 46L19 7Q35 12 45 30Z", .body),
                .path("M24 36L23 18L35 29Z", .tint),
                .path("M80 46L81 7Q65 12 55 30Z", .body),
                .path("M76 36L77 18L65 29Z", .tint),
                .circle(50, 56, 32, .body),
                .circle(24, 43, 4, .shade),
                .circle(30, 32, 3, .shade),
                .circle(42, 39, 3, .shade),
                .circle(76, 43, 4, .shade),
                .circle(70, 32, 3, .shade),
                .circle(58, 39, 3, .shade),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .jaguar:
            return [
                .path("M20 46L20 9Q35 12 45 30Z", .body),
                .path("M24 36L23 20L35 29Z", .tint),
                .path("M80 46L80 9Q65 12 55 30Z", .body),
                .path("M76 36L77 20L65 29Z", .tint),
                .circle(50, 56, 33, .body),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .cheetah:
            return [
                .path("M20 46L17 11Q35 12 45 30Z", .body),
                .path("M24 36L23 22L35 29Z", .tint),
                .path("M80 46L83 11Q65 12 55 30Z", .body),
                .path("M76 36L77 22L65 29Z", .tint),
                .circle(50, 56, 34, .body),
                .circle(24, 43, 4, .shade),
                .circle(30, 32, 3, .shade),
                .circle(42, 39, 3, .shade),
                .circle(76, 43, 4, .shade),
                .circle(70, 32, 3, .shade),
                .circle(58, 39, 3, .shade),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .lynx:
            return [
                .path("M20 46L18 13Q35 12 45 30Z", .body),
                .path("M24 36L23 24L35 29Z", .tint),
                .path("M80 46L82 13Q65 12 55 30Z", .body),
                .path("M76 36L77 24L65 29Z", .tint),
                .path("M20 43L5 1L43 28Z", .shade),
                .path("M80 43L95 1L57 28Z", .shade),
                .circle(50, 56, 32, .body),
                .line("M28 63L7 59M28 68L9 73", 2, .shade),
                .line("M72 63L93 59M72 68L91 73", 2, .shade),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .fox:
            return [
                .path("M20 46L17 5Q35 12 45 30Z", .body),
                .path("M24 36L23 16L35 29Z", .tint),
                .path("M80 46L83 5Q65 12 55 30Z", .body),
                .path("M76 36L77 16L65 29Z", .tint),
                .circle(50, 56, 32, .body),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .wolf:
            return [
                .path("M20 46L18 7Q35 12 45 30Z", .body),
                .path("M24 36L23 18L35 29Z", .tint),
                .path("M80 46L82 7Q65 12 55 30Z", .body),
                .path("M76 36L77 18L65 29Z", .tint),
                .circle(50, 56, 33, .body),
                .path("M19 35Q36 32 50 65L33 58Z", .tint),
                .path("M81 35Q64 32 50 65L67 58Z", .tint),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .arcticFox:
            return [
                .path("M20 46L19 9Q35 12 45 30Z", .body),
                .path("M24 36L23 20L35 29Z", .tint),
                .path("M80 46L81 9Q65 12 55 30Z", .body),
                .path("M76 36L77 20L65 29Z", .tint),
                .circle(50, 56, 34, .body),
                .circle(35, 49, 12, .shade),
                .circle(65, 49, 12, .shade),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .fennec:
            return [
                .path("M20 46L20 11Q35 12 45 30Z", .body),
                .path("M24 36L23 22L35 29Z", .tint),
                .path("M80 46L80 11Q65 12 55 30Z", .body),
                .path("M76 36L77 22L65 29Z", .tint),
                .path("M20 43L5 1L43 28Z", .shade),
                .path("M80 43L95 1L57 28Z", .shade),
                .circle(50, 56, 32, .body),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .corgi:
            return [
                .path("M20 46L17 13Q35 12 45 30Z", .body),
                .path("M24 36L23 24L35 29Z", .tint),
                .path("M80 46L83 13Q65 12 55 30Z", .body),
                .path("M76 36L77 24L65 29Z", .tint),
                .circle(50, 56, 33, .body),
                .path("M46 24L54 24L63 65L36 65Z", .white),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .jackal:
            return [
                .path("M20 46L18 5Q35 12 45 30Z", .body),
                .path("M24 36L23 16L35 29Z", .tint),
                .path("M80 46L82 5Q65 12 55 30Z", .body),
                .path("M76 36L77 16L65 29Z", .tint),
                .circle(50, 56, 34, .body),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .husky:
            return [
                .path("M20 46L19 7Q35 12 45 30Z", .body),
                .path("M24 36L23 18L35 29Z", .tint),
                .path("M80 46L81 7Q65 12 55 30Z", .body),
                .path("M76 36L77 18L65 29Z", .tint),
                .circle(50, 56, 32, .body),
                .path("M19 35Q36 32 50 65L33 58Z", .tint),
                .path("M81 35Q64 32 50 65L67 58Z", .tint),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .coyote:
            return [
                .path("M20 46L20 9Q35 12 45 30Z", .body),
                .path("M24 36L23 20L35 29Z", .tint),
                .path("M80 46L80 9Q65 12 55 30Z", .body),
                .path("M76 36L77 20L65 29Z", .tint),
                .circle(50, 56, 33, .body),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .dingo:
            return [
                .path("M20 46L17 11Q35 12 45 30Z", .body),
                .path("M24 36L23 22L35 29Z", .tint),
                .path("M80 46L83 11Q65 12 55 30Z", .body),
                .path("M76 36L77 22L65 29Z", .tint),
                .circle(50, 56, 34, .body),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .redFox:
            return [
                .path("M20 46L18 13Q35 12 45 30Z", .body),
                .path("M24 36L23 24L35 29Z", .tint),
                .path("M80 46L82 13Q65 12 55 30Z", .body),
                .path("M76 36L77 24L65 29Z", .tint),
                .circle(50, 56, 32, .body),
                .path("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z", .tint),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .dog:
            return [
                .circle(50, 56, 36, .body),
                .path("M33 26Q5 18 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 18 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .spaniel:
            return [
                .circle(50, 56, 37, .body),
                .path("M33 26Q5 19 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 19 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .labrador:
            return [
                .circle(50, 56, 38, .body),
                .path("M33 26Q5 20 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 20 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .beagle:
            return [
                .circle(50, 56, 36, .body),
                .path("M33 26Q5 21 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 21 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .dalmatian:
            return [
                .circle(50, 56, 37, .body),
                .path("M33 26Q5 22 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 22 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .dachshund:
            return [
                .circle(50, 56, 38, .body),
                .path("M33 26Q5 23 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 23 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .retriever:
            return [
                .circle(50, 56, 36, .body),
                .path("M33 26Q5 24 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 24 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .basset:
            return [
                .circle(50, 56, 37, .body),
                .path("M33 26Q5 25 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 25 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .pug:
            return [
                .circle(50, 56, 38, .body),
                .path("M33 26Q5 26 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 26 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .poodle:
            return [
                .circle(50, 56, 36, .body),
                .path("M33 26Q5 27 6 65Q11 83 24 72L30 51Z", .shade),
                .path("M67 26Q95 27 94 65Q89 83 76 72L70 51Z", .shade),
                .circle(50, 74, 7, .beak),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .bear:
            return [
                .circle(17, 30, 14, .shade),
                .circle(17, 30, 9, .tint),
                .circle(83, 30, 14, .shade),
                .circle(83, 30, 9, .tint),
                .circle(50, 56, 32, .body),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .panda:
            return [
                .circle(18, 30, 15, .shade),
                .circle(18, 30, 9, .tint),
                .circle(82, 30, 15, .shade),
                .circle(82, 30, 9, .tint),
                .circle(50, 56, 33, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .polarBear:
            return [
                .circle(19, 30, 16, .shade),
                .circle(19, 30, 9, .tint),
                .circle(81, 30, 16, .shade),
                .circle(81, 30, 9, .tint),
                .circle(50, 56, 34, .body),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .grizzly:
            return [
                .circle(20, 30, 14, .shade),
                .circle(20, 30, 9, .tint),
                .circle(80, 30, 14, .shade),
                .circle(80, 30, 9, .tint),
                .circle(50, 56, 32, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .koala:
            return [
                .circle(17, 30, 15, .shade),
                .circle(17, 30, 9, .tint),
                .circle(83, 30, 15, .shade),
                .circle(83, 30, 9, .tint),
                .circle(50, 56, 33, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .cub:
            return [
                .circle(18, 30, 16, .shade),
                .circle(18, 30, 9, .tint),
                .circle(82, 30, 16, .shade),
                .circle(82, 30, 9, .tint),
                .circle(50, 56, 34, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .sunBear:
            return [
                .circle(19, 30, 14, .shade),
                .circle(19, 30, 9, .tint),
                .circle(81, 30, 14, .shade),
                .circle(81, 30, 9, .tint),
                .circle(50, 56, 32, .body),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .brownBear:
            return [
                .circle(20, 30, 15, .shade),
                .circle(20, 30, 9, .tint),
                .circle(80, 30, 15, .shade),
                .circle(80, 30, 9, .tint),
                .circle(50, 56, 33, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .blackBear:
            return [
                .circle(17, 30, 16, .shade),
                .circle(17, 30, 9, .tint),
                .circle(83, 30, 16, .shade),
                .circle(83, 30, 9, .tint),
                .circle(50, 56, 34, .body),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .redPanda:
            return [
                .circle(18, 30, 14, .shade),
                .circle(18, 30, 9, .tint),
                .circle(82, 30, 14, .shade),
                .circle(82, 30, 9, .tint),
                .circle(50, 56, 32, .body),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .rabbit:
            return [
                .path("M30 38Q7 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q93 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 32, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .hare:
            return [
                .path("M30 38Q8 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q92 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 33, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .bunny:
            return [
                .path("M30 38Q9 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q91 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 34, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .jackrabbit:
            return [
                .path("M30 38Q10 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q90 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 32, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .cottonTail:
            return [
                .path("M30 38Q11 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q89 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 33, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .snowshoeHare:
            return [
                .path("M30 38Q12 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q88 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 34, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .pika:
            return [
                .path("M30 38Q13 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q87 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 32, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .mountainHare:
            return [
                .path("M30 38Q14 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q86 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 33, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .angoraRabbit:
            return [
                .path("M30 38Q15 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q85 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 34, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .desertHare:
            return [
                .path("M30 38Q16 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q84 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 32, .body),
                .path("M45 68L55 68L55 79L45 79Z", .white),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .raccoon:
            return [
                .circle(17, 30, 14, .shade),
                .circle(17, 30, 9, .tint),
                .circle(83, 30, 14, .shade),
                .circle(83, 30, 9, .tint),
                .circle(50, 56, 32, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .badger:
            return [
                .circle(18, 30, 15, .shade),
                .circle(18, 30, 9, .tint),
                .circle(82, 30, 15, .shade),
                .circle(82, 30, 9, .tint),
                .circle(50, 56, 33, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .otter:
            return [
                .circle(19, 30, 16, .shade),
                .circle(19, 30, 9, .tint),
                .circle(81, 30, 16, .shade),
                .circle(81, 30, 9, .tint),
                .circle(50, 56, 34, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .ferret:
            return [
                .circle(20, 30, 14, .shade),
                .circle(20, 30, 9, .tint),
                .circle(80, 30, 14, .shade),
                .circle(80, 30, 9, .tint),
                .circle(50, 56, 32, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .skunk:
            return [
                .circle(17, 30, 15, .shade),
                .circle(17, 30, 9, .tint),
                .circle(83, 30, 15, .shade),
                .circle(83, 30, 9, .tint),
                .circle(50, 56, 33, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .marten:
            return [
                .circle(18, 30, 16, .shade),
                .circle(18, 30, 9, .tint),
                .circle(82, 30, 16, .shade),
                .circle(82, 30, 9, .tint),
                .circle(50, 56, 34, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .weasel:
            return [
                .circle(19, 30, 14, .shade),
                .circle(19, 30, 9, .tint),
                .circle(81, 30, 14, .shade),
                .circle(81, 30, 9, .tint),
                .circle(50, 56, 32, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .mink:
            return [
                .circle(20, 30, 15, .shade),
                .circle(20, 30, 9, .tint),
                .circle(80, 30, 15, .shade),
                .circle(80, 30, 9, .tint),
                .circle(50, 56, 33, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .stoat:
            return [
                .circle(17, 30, 16, .shade),
                .circle(17, 30, 9, .tint),
                .circle(83, 30, 16, .shade),
                .circle(83, 30, 9, .tint),
                .circle(50, 56, 34, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .wolverine:
            return [
                .circle(18, 30, 14, .shade),
                .circle(18, 30, 9, .tint),
                .circle(82, 30, 14, .shade),
                .circle(82, 30, 9, .tint),
                .circle(50, 56, 32, .body),
                .circle(35, 51, 13, .shade),
                .circle(65, 51, 13, .shade),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .mouse:
            return [
                .circle(17, 30, 14, .shade),
                .circle(17, 30, 9, .tint),
                .circle(83, 30, 14, .shade),
                .circle(83, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 32, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .hamster:
            return [
                .circle(18, 30, 15, .shade),
                .circle(18, 30, 9, .tint),
                .circle(82, 30, 15, .shade),
                .circle(82, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 33, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .gerbil:
            return [
                .circle(19, 30, 16, .shade),
                .circle(19, 30, 9, .tint),
                .circle(81, 30, 16, .shade),
                .circle(81, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 34, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .chinchilla:
            return [
                .circle(20, 30, 14, .shade),
                .circle(20, 30, 9, .tint),
                .circle(80, 30, 14, .shade),
                .circle(80, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 32, .body),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .dormouse:
            return [
                .circle(17, 30, 15, .shade),
                .circle(17, 30, 9, .tint),
                .circle(83, 30, 15, .shade),
                .circle(83, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 33, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .rat:
            return [
                .circle(18, 30, 16, .shade),
                .circle(18, 30, 9, .tint),
                .circle(82, 30, 16, .shade),
                .circle(82, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 34, .body),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .vole:
            return [
                .circle(19, 30, 14, .shade),
                .circle(19, 30, 9, .tint),
                .circle(81, 30, 14, .shade),
                .circle(81, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 32, .body),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .guineaPig:
            return [
                .circle(20, 30, 15, .shade),
                .circle(20, 30, 9, .tint),
                .circle(80, 30, 15, .shade),
                .circle(80, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 33, .body),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .fieldMouse:
            return [
                .circle(17, 30, 16, .shade),
                .circle(17, 30, 9, .tint),
                .circle(83, 30, 16, .shade),
                .circle(83, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 34, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .woodMouse:
            return [
                .circle(18, 30, 14, .shade),
                .circle(18, 30, 9, .tint),
                .circle(82, 30, 14, .shade),
                .circle(82, 30, 9, .tint),
                .line("M58 85Q96 94 92 62", 5, .shade),
                .circle(50, 56, 32, .body),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .monkey:
            return [
                .circle(17, 50, 14, .shade),
                .circle(17, 50, 9, .tint),
                .circle(83, 50, 14, .shade),
                .circle(83, 50, 9, .tint),
                .circle(50, 56, 36, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .capuchin:
            return [
                .circle(18, 50, 15, .shade),
                .circle(18, 50, 9, .tint),
                .circle(82, 50, 15, .shade),
                .circle(82, 50, 9, .tint),
                .circle(50, 56, 37, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .tamarin:
            return [
                .circle(19, 50, 16, .shade),
                .circle(19, 50, 9, .tint),
                .circle(81, 50, 16, .shade),
                .circle(81, 50, 9, .tint),
                .circle(50, 56, 38, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .macaque:
            return [
                .circle(20, 50, 14, .shade),
                .circle(20, 50, 9, .tint),
                .circle(80, 50, 14, .shade),
                .circle(80, 50, 9, .tint),
                .circle(50, 56, 36, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .baboon:
            return [
                .circle(17, 50, 15, .shade),
                .circle(17, 50, 9, .tint),
                .circle(83, 50, 15, .shade),
                .circle(83, 50, 9, .tint),
                .circle(50, 56, 37, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .chimpanzee:
            return [
                .circle(18, 50, 16, .shade),
                .circle(18, 50, 9, .tint),
                .circle(82, 50, 16, .shade),
                .circle(82, 50, 9, .tint),
                .circle(50, 56, 38, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .gorilla:
            return [
                .circle(19, 50, 14, .shade),
                .circle(19, 50, 9, .tint),
                .circle(81, 50, 14, .shade),
                .circle(81, 50, 9, .tint),
                .circle(50, 56, 36, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .orangutan:
            return [
                .circle(20, 50, 15, .shade),
                .circle(20, 50, 9, .tint),
                .circle(80, 50, 15, .shade),
                .circle(80, 50, 9, .tint),
                .circle(50, 56, 37, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .gibbon:
            return [
                .circle(17, 50, 16, .shade),
                .circle(17, 50, 9, .tint),
                .circle(83, 50, 16, .shade),
                .circle(83, 50, 9, .tint),
                .circle(50, 56, 38, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .lemur:
            return [
                .circle(18, 50, 14, .shade),
                .circle(18, 50, 9, .tint),
                .circle(82, 50, 14, .shade),
                .circle(82, 50, 9, .tint),
                .circle(50, 56, 36, .body),
                .circle(36, 51, 17, .tint),
                .circle(64, 51, 17, .tint),
                .circle(50, 66, 18, .tint),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .deer:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 17 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 83 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 32, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .reindeer:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 18 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 82 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 33, .body),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .elk:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 19 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 81 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 34, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .moose:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 20 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 80 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 32, .body),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .fallowDeer:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 17 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 83 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 33, .body),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .stag:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 18 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 82 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 34, .body),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .caribou:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 19 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 81 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 32, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .roeDeer:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 20 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 80 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 33, .body),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .sikaDeer:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 17 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 83 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 34, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .muleDeer:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .line("M36 35Q17 21 18 5M23 23L8 18M31 29L33 12", 6, .shade),
                .line("M64 35Q83 21 82 5M77 23L92 18M69 29L67 12", 6, .shade),
                .circle(50, 56, 32, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .cow:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 5Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 5Q78 20 64 16Z", .beak),
                .circle(50, 56, 32, .body),
                .circle(50, 35, 4, .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .bull:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 7Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 7Q78 20 64 16Z", .beak),
                .circle(50, 56, 33, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .bison:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 9Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 9Q78 20 64 16Z", .beak),
                .circle(50, 56, 34, .body),
                .circle(38, 37, 7, .shade),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .yak:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 11Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 11Q78 20 64 16Z", .beak),
                .circle(50, 56, 32, .body),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .ox:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 13Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 13Q78 20 64 16Z", .beak),
                .circle(50, 56, 33, .body),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .buffalo:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 5Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 5Q78 20 64 16Z", .beak),
                .circle(50, 56, 34, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .calf:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 7Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 7Q78 20 64 16Z", .beak),
                .circle(50, 56, 32, .body),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .longhorn:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 9Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 9Q78 20 64 16Z", .beak),
                .circle(50, 56, 33, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .zebu:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 11Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 11Q78 20 64 16Z", .beak),
                .circle(50, 56, 34, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .wildebeest:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 13Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 13Q78 20 64 16Z", .beak),
                .circle(50, 56, 32, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .sheep:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 5Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 5Q78 20 64 16Z", .beak),
                .circle(50, 56, 32, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .lamb:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 7Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 7Q78 20 64 16Z", .beak),
                .circle(50, 56, 33, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .goat:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 9Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 9Q78 20 64 16Z", .beak),
                .circle(50, 56, 34, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .ram:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 11Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 11Q78 20 64 16Z", .beak),
                .circle(50, 56, 32, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .alpaca:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 13Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 13Q78 20 64 16Z", .beak),
                .circle(50, 56, 33, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .llama:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 5Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 5Q78 20 64 16Z", .beak),
                .circle(50, 56, 34, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .ibex:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 7Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 7Q78 20 64 16Z", .beak),
                .circle(50, 56, 32, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .angoraGoat:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 9Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 9Q78 20 64 16Z", .beak),
                .circle(50, 56, 33, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .mouflon:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 11Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 11Q78 20 64 16Z", .beak),
                .circle(50, 56, 34, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .merino:
            return [
                .path("M32 35Q13 21 4 33Q8 49 28 46Z", .shade),
                .path("M68 35Q87 21 96 33Q92 49 72 46Z", .shade),
                .path("M42 31Q14 35 11 13Q22 20 36 16Z", .beak),
                .path("M58 31Q86 35 89 13Q78 20 64 16Z", .beak),
                .circle(50, 56, 32, .body),
                .circle(28, 34, 12, .tint),
                .circle(40, 26, 13, .tint),
                .circle(72, 34, 12, .tint),
                .circle(60, 26, 13, .tint),
                .circle(50, 25, 12, .tint),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .horse:
            return [
                .path("M30 38Q7 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q93 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 32, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .circle(38, 37, 7, .shade),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .pony:
            return [
                .path("M30 38Q8 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q92 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 33, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .zebra:
            return [
                .path("M30 38Q9 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q91 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 34, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .donkey:
            return [
                .path("M30 38Q10 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q90 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 32, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .mustang:
            return [
                .path("M30 38Q11 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q89 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 33, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .foal:
            return [
                .path("M30 38Q12 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q88 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 34, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .mule:
            return [
                .path("M30 38Q13 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q87 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 32, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .wildHorse:
            return [
                .path("M30 38Q14 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q86 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 33, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .shetland:
            return [
                .path("M30 38Q15 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q85 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 34, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .circle(50, 35, 4, .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .quagga:
            return [
                .path("M30 38Q16 1 26 2Q39 2 41 36Z", .body),
                .line("M28 13L33 30", 6, .tint),
                .path("M70 38Q84 1 74 2Q61 2 59 36Z", .body),
                .line("M72 13L67 30", 6, .tint),
                .circle(50, 56, 32, .body),
                .path("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z", .shade),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 68, 13, .tint),
                .circle(43, 67, 3, .shade),
                .circle(56, 68, 13, .tint),
                .circle(57, 67, 3, .shade),
            ]
        case .frog:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 32, .body),
                .circle(46, 21, 3, .tint),
                .circle(55, 18, 4, .tint),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .treeFrog:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 33, .body),
                .circle(32, 45, 4, .tint),
                .circle(68, 45, 4, .tint),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .toad:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 34, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .bullfrog:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 32, .body),
                .circle(32, 44, 3, .shade),
                .circle(38, 48, 2, .shade),
                .circle(68, 44, 3, .shade),
                .circle(62, 48, 2, .shade),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .glassFrog:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 33, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .rainFrog:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 34, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .dartFrog:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 32, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .marshFrog:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 33, .body),
                .circle(50, 19, 4, .tint),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .leopardFrog:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 34, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .reedFrog:
            return [
                .circle(28, 33, 17, .body),
                .circle(72, 33, 17, .body),
                .circle(50, 56, 32, .body),
                .circle(38, 21, 7, .shade),
                .line("M31 60Q50 77 69 60", 3, .dark),
                .circle(25, 53, 5, .tint),
                .circle(75, 53, 5, .tint),
            ]
        case .fish:
            return [
                .path("M23 53Q0 32 2 75L28 67Z", .shade),
                .path("M77 53Q100 32 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(50, 62, 6, .beak),
            ]
        case .clownfish:
            return [
                .path("M23 53Q0 33 2 75L28 67Z", .shade),
                .path("M77 53Q100 33 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(50, 62, 6, .beak),
            ]
        case .koi:
            return [
                .path("M23 53Q0 34 2 75L28 67Z", .shade),
                .path("M77 53Q100 34 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(50, 62, 6, .beak),
            ]
        case .goldfish:
            return [
                .path("M23 53Q0 35 2 75L28 67Z", .shade),
                .path("M77 53Q100 35 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(50, 62, 6, .beak),
            ]
        case .butterflyfish:
            return [
                .path("M23 53Q0 36 2 75L28 67Z", .shade),
                .path("M77 53Q100 36 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(50, 62, 6, .beak),
            ]
        case .angelfish:
            return [
                .path("M23 53Q0 37 2 75L28 67Z", .shade),
                .path("M77 53Q100 37 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(50, 62, 6, .beak),
            ]
        case .tang:
            return [
                .path("M23 53Q0 38 2 75L28 67Z", .shade),
                .path("M77 53Q100 38 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(50, 35, 4, .tint),
                .circle(50, 62, 6, .beak),
            ]
        case .guppy:
            return [
                .path("M23 53Q0 39 2 75L28 67Z", .shade),
                .path("M77 53Q100 39 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(50, 62, 6, .beak),
            ]
        case .betta:
            return [
                .path("M23 53Q0 40 2 75L28 67Z", .shade),
                .path("M77 53Q100 40 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(38, 37, 7, .shade),
                .circle(50, 62, 6, .beak),
            ]
        case .sunfish:
            return [
                .path("M23 53Q0 41 2 75L28 67Z", .shade),
                .path("M77 53Q100 41 98 75L72 67Z", .shade),
                .path("M31 24Q48 1 66 9L62 25Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(50, 62, 6, .beak),
            ]
        case .whale:
            return [
                .path("M23 53Q0 32 2 75L28 67Z", .shade),
                .path("M77 53Q100 32 98 75L72 67Z", .shade),
                .line("M50 23Q50 5 33 8", 5, .tint),
                .line("M50 23Q50 5 67 8", 5, .tint),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .dolphin:
            return [
                .path("M23 53Q0 33 2 75L28 67Z", .shade),
                .path("M77 53Q100 33 98 75L72 67Z", .shade),
                .line("M50 23Q50 5 33 8", 5, .tint),
                .line("M50 23Q50 5 67 8", 5, .tint),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .orca:
            return [
                .path("M23 53Q0 34 2 75L28 67Z", .shade),
                .path("M77 53Q100 34 98 75L72 67Z", .shade),
                .line("M50 23Q50 5 33 8", 5, .tint),
                .line("M50 23Q50 5 67 8", 5, .tint),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .blueWhale:
            return [
                .path("M23 53Q0 35 2 75L28 67Z", .shade),
                .path("M77 53Q100 35 98 75L72 67Z", .shade),
                .line("M50 23Q50 5 33 8", 5, .tint),
                .line("M50 23Q50 5 67 8", 5, .tint),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .beluga:
            return [
                .path("M23 53Q0 36 2 75L28 67Z", .shade),
                .path("M77 53Q100 36 98 75L72 67Z", .shade),
                .line("M50 23Q50 5 33 8", 5, .tint),
                .line("M50 23Q50 5 67 8", 5, .tint),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .porpoise:
            return [
                .path("M23 53Q0 37 2 75L28 67Z", .shade),
                .path("M77 53Q100 37 98 75L72 67Z", .shade),
                .line("M50 23Q50 5 33 8", 5, .tint),
                .line("M50 23Q50 5 67 8", 5, .tint),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(50, 35, 4, .tint),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .narwhal:
            return [
                .path("M23 53Q0 38 2 75L28 67Z", .shade),
                .path("M77 53Q100 38 98 75L72 67Z", .shade),
                .circle(50, 52, 36, .body),
                .path("M44 28L50 1L56 28Z", .beak),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .path("M41 27L50 42L59 27Z", .tint),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .humpback:
            return [
                .path("M23 53Q0 39 2 75L28 67Z", .shade),
                .path("M77 53Q100 39 98 75L72 67Z", .shade),
                .line("M50 23Q50 5 33 8", 5, .tint),
                .line("M50 23Q50 5 67 8", 5, .tint),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(38, 37, 7, .shade),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .pilotWhale:
            return [
                .path("M23 53Q0 40 2 75L28 67Z", .shade),
                .path("M77 53Q100 40 98 75L72 67Z", .shade),
                .line("M50 23Q50 5 33 8", 5, .tint),
                .line("M50 23Q50 5 67 8", 5, .tint),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .spermWhale:
            return [
                .path("M23 53Q0 41 2 75L28 67Z", .shade),
                .path("M77 53Q100 41 98 75L72 67Z", .shade),
                .line("M50 23Q50 5 33 8", 5, .tint),
                .line("M50 23Q50 5 67 8", 5, .tint),
                .circle(50, 52, 36, .body),
                .path("M19 69Q50 59 81 69Q50 99 19 69Z", .tint),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .line("M42 60Q50 67 58 60", 3, .dark),
            ]
        case .octopus:
            return [
                .line("M25 51Q25 84 9 78M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 78M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .circle(32, 51, 3, .shade),
                .circle(38, 55, 2, .shade),
                .circle(68, 51, 3, .shade),
                .circle(62, 55, 2, .shade),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .squid:
            return [
                .line("M25 51Q25 84 9 79M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 79M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .cuttlefish:
            return [
                .line("M25 51Q25 84 9 80M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 80M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .dumboOctopus:
            return [
                .line("M25 51Q25 84 9 81M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 81M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .nautilus:
            return [
                .line("M25 51Q25 84 9 82M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 82M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .circle(50, 26, 4, .tint),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .kraken:
            return [
                .line("M25 51Q25 84 9 83M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 83M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .bobtailSquid:
            return [
                .line("M25 51Q25 84 9 84M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 84M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .circle(38, 28, 7, .shade),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .giantSquid:
            return [
                .line("M25 51Q25 84 9 85M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 85M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .circle(46, 28, 3, .tint),
                .circle(55, 25, 4, .tint),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .reefSquid:
            return [
                .line("M25 51Q25 84 9 86M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 86M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .circle(32, 52, 4, .tint),
                .circle(68, 52, 4, .tint),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .blueRingOctopus:
            return [
                .line("M25 51Q25 84 9 87M41 63Q38 99 27 88", 12, .shade),
                .line("M75 51Q75 84 91 87M59 63Q62 99 73 88", 12, .shade),
                .circle(50, 40, 32, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .line("M44 52Q50 59 56 52", 3, .dark),
            ]
        case .bee:
            return [
                .line("M40 38Q36 9 17 8", 3, .shade),
                .circle(17, 8, 5, .beak),
                .line("M60 38Q64 9 83 8", 3, .shade),
                .circle(83, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .ladybug:
            return [
                .line("M40 38Q36 9 18 8", 3, .shade),
                .circle(18, 8, 5, .beak),
                .line("M60 38Q64 9 82 8", 3, .shade),
                .circle(82, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .beetle:
            return [
                .line("M40 38Q36 9 19 8", 3, .shade),
                .circle(19, 8, 5, .beak),
                .line("M60 38Q64 9 81 8", 3, .shade),
                .circle(81, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .firefly:
            return [
                .line("M40 38Q36 9 20 8", 3, .shade),
                .circle(20, 8, 5, .beak),
                .line("M60 38Q64 9 80 8", 3, .shade),
                .circle(80, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(50, 27, 4, .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .bumblebee:
            return [
                .line("M40 38Q36 9 17 8", 3, .shade),
                .circle(17, 8, 5, .beak),
                .line("M60 38Q64 9 83 8", 3, .shade),
                .circle(83, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .hornet:
            return [
                .line("M40 38Q36 9 18 8", 3, .shade),
                .circle(18, 8, 5, .beak),
                .line("M60 38Q64 9 82 8", 3, .shade),
                .circle(82, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(38, 29, 7, .shade),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .wasp:
            return [
                .line("M40 38Q36 9 19 8", 3, .shade),
                .circle(19, 8, 5, .beak),
                .line("M60 38Q64 9 81 8", 3, .shade),
                .circle(81, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(46, 29, 3, .tint),
                .circle(55, 26, 4, .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .scarab:
            return [
                .line("M40 38Q36 9 20 8", 3, .shade),
                .circle(20, 8, 5, .beak),
                .line("M60 38Q64 9 80 8", 3, .shade),
                .circle(80, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(32, 53, 4, .tint),
                .circle(68, 53, 4, .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .cricket:
            return [
                .line("M40 38Q36 9 17 8", 3, .shade),
                .circle(17, 8, 5, .beak),
                .line("M60 38Q64 9 83 8", 3, .shade),
                .circle(83, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .ant:
            return [
                .line("M40 38Q36 9 18 8", 3, .shade),
                .circle(18, 8, 5, .beak),
                .line("M60 38Q64 9 82 8", 3, .shade),
                .circle(82, 8, 5, .beak),
                .circle(22, 57, 19, .tint),
                .circle(78, 57, 19, .tint),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(32, 52, 3, .shade),
                .circle(38, 56, 2, .shade),
                .circle(68, 52, 3, .shade),
                .circle(62, 56, 2, .shade),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .butterfly:
            return [
                .line("M40 38Q36 9 17 8", 3, .shade),
                .circle(17, 8, 5, .beak),
                .line("M60 38Q64 9 83 8", 3, .shade),
                .circle(83, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .lunaMoth:
            return [
                .line("M40 38Q36 9 18 8", 3, .shade),
                .circle(18, 8, 5, .beak),
                .line("M60 38Q64 9 82 8", 3, .shade),
                .circle(82, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .monarch:
            return [
                .line("M40 38Q36 9 19 8", 3, .shade),
                .circle(19, 8, 5, .beak),
                .line("M60 38Q64 9 81 8", 3, .shade),
                .circle(81, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(50, 27, 4, .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .swallowtail:
            return [
                .line("M40 38Q36 9 20 8", 3, .shade),
                .circle(20, 8, 5, .beak),
                .line("M60 38Q64 9 80 8", 3, .shade),
                .circle(80, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .damselfly:
            return [
                .line("M40 38Q36 9 17 8", 3, .shade),
                .circle(17, 8, 5, .beak),
                .line("M60 38Q64 9 83 8", 3, .shade),
                .circle(83, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(38, 29, 7, .shade),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .moth:
            return [
                .line("M40 38Q36 9 18 8", 3, .shade),
                .circle(18, 8, 5, .beak),
                .line("M60 38Q64 9 82 8", 3, .shade),
                .circle(82, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(46, 29, 3, .tint),
                .circle(55, 26, 4, .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .dragonfly:
            return [
                .line("M40 38Q36 9 19 8", 3, .shade),
                .circle(19, 8, 5, .beak),
                .line("M60 38Q64 9 81 8", 3, .shade),
                .circle(81, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(32, 53, 4, .tint),
                .circle(68, 53, 4, .tint),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .blueMorpho:
            return [
                .line("M40 38Q36 9 20 8", 3, .shade),
                .circle(20, 8, 5, .beak),
                .line("M60 38Q64 9 80 8", 3, .shade),
                .circle(80, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .atlasMoth:
            return [
                .line("M40 38Q36 9 17 8", 3, .shade),
                .circle(17, 8, 5, .beak),
                .line("M60 38Q64 9 83 8", 3, .shade),
                .circle(83, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .circle(32, 52, 3, .shade),
                .circle(38, 56, 2, .shade),
                .circle(68, 52, 3, .shade),
                .circle(62, 56, 2, .shade),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .lacewing:
            return [
                .line("M40 38Q36 9 18 8", 3, .shade),
                .circle(18, 8, 5, .beak),
                .line("M60 38Q64 9 82 8", 3, .shade),
                .circle(82, 8, 5, .beak),
                .path("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z", .shade),
                .circle(17, 40, 8, .tint),
                .circle(27, 69, 5, .beak),
                .path("M52 48Q99 1 98 38Q97 58 81 59Q99 91 69 85L50 59Z", .shade),
                .circle(83, 40, 8, .tint),
                .circle(73, 69, 5, .beak),
                .circle(50, 69, 21, .body),
                .path("M29 62L71 62L69 70L31 70Z", .shade),
                .circle(50, 42, 23, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .line("M45 51Q50 56 55 51", 2, .dark),
            ]
        case .turtle:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .tortoise:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .terrapin:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .seaTurtle:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .boxTurtle:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .loggerhead:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .hawksbill:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .leatherback:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .greenTurtle:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .paintedTurtle:
            return [
                .circle(50, 52, 42, .shade),
                .circle(16, 33, 10, .body),
                .circle(25, 84, 11, .body),
                .circle(84, 33, 10, .body),
                .circle(75, 84, 11, .body),
                .circle(50, 55, 27, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .hedgehog:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .circle(50, 35, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .porcupine:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .path("M41 27L50 42L59 27Z", .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .echidna:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .circle(38, 37, 7, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .tenrec:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .circle(46, 37, 3, .tint),
                .circle(55, 34, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .seaUrchin:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .circle(32, 61, 4, .tint),
                .circle(68, 61, 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .pufferfish:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .path("M40 31L47 21L50 27L56 20L60 31Z", .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .blowfish:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .circle(32, 60, 3, .shade),
                .circle(38, 64, 2, .shade),
                .circle(68, 60, 3, .shade),
                .circle(62, 64, 2, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .hedgehogFish:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .line("M43 32L47 38M51 31L55 37", 3, .shade),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .lionfish:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .path("M43 27L50 23L57 27L50 36Z", .beak),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
            ]
        case .spinyMouse:
            return [
                .path("M95 50L76 38L76 62Z", .shade),
                .path("M90 70L79 51L69 72Z", .shade),
                .path("M77 87L76 63L57 78Z", .shade),
                .path("M58 96L67 73L44 78Z", .shade),
                .path("M38 96L56 78L33 73Z", .shade),
                .path("M19 87L43 78L24 63Z", .shade),
                .path("M6 70L31 72L21 51Z", .shade),
                .path("M1 50L24 62L24 38Z", .shade),
                .path("M6 30L21 49L31 28Z", .shade),
                .path("M19 13L24 37L43 22Z", .shade),
                .path("M38 4L33 27L56 22Z", .shade),
                .path("M58 4L44 22L67 27Z", .shade),
                .path("M77 13L57 22L76 37Z", .shade),
                .path("M90 30L69 28L79 49Z", .shade),
                .circle(50, 50, 34, .body),
                .line("M28 55L36 60", 4, .tint),
                .line("M72 55L64 60", 4, .tint),
                .circle(44, 66, 9, .tint),
                .circle(56, 66, 9, .tint),
                .path("M44 59Q50 56 56 59Q50 70 44 59Z", .dark),
                .line("M50 64L50 68", 2, .dark),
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
        case .lion: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .elephant: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .giraffe: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .hippo: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .rhino: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .warthog: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .meerkat: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .gazelle: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .cheetahCub: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .hyena: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .cat: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .tabby: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .siamese: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .calico: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .tiger: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .snowLeopard: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .leopard: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .jaguar: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .cheetah: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .lynx: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .fox: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .wolf: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .arcticFox: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .fennec: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .corgi: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .jackal: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .husky: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .coyote: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .dingo: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .redFox: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .dog: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .spaniel: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .labrador: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .beagle: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .dalmatian: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .dachshund: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .retriever: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .basset: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .pug: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .poodle: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .bear: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .panda: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .polarBear: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .grizzly: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .koala: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .cub: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .sunBear: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .brownBear: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .blackBear: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .redPanda: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .rabbit: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .hare: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .bunny: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .jackrabbit: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .cottonTail: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .snowshoeHare: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .pika: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .mountainHare: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .angoraRabbit: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .desertHare: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .raccoon: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .badger: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .otter: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .ferret: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .skunk: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .marten: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .weasel: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .mink: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .stoat: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .wolverine: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .mouse: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .hamster: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .gerbil: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .chinchilla: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .dormouse: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .rat: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .vole: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .guineaPig: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .fieldMouse: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .woodMouse: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .monkey: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .capuchin: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .tamarin: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .macaque: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .baboon: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .chimpanzee: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .gorilla: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .orangutan: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .gibbon: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .lemur: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .deer: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .reindeer: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .elk: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .moose: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .fallowDeer: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .stag: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .caribou: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .roeDeer: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .sikaDeer: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .muleDeer: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .cow: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .bull: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .bison: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .yak: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .ox: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .buffalo: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .calf: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .longhorn: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .zebu: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .wildebeest: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .sheep: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .lamb: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .goat: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .ram: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .alpaca: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .llama: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .ibex: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .angoraGoat: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .mouflon: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .merino: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .horse: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .pony: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .zebra: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .donkey: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .mustang: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .foal: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .mule: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .wildHorse: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .shetland: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .quagga: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .frog: return [Eye(29, 33, 6), Eye(71, 33, 6)]
        case .treeFrog: return [Eye(28, 33, 6), Eye(72, 33, 6)]
        case .toad: return [Eye(27, 33, 6), Eye(73, 33, 6)]
        case .bullfrog: return [Eye(29, 33, 6), Eye(71, 33, 6)]
        case .glassFrog: return [Eye(28, 33, 6), Eye(72, 33, 6)]
        case .rainFrog: return [Eye(27, 33, 6), Eye(73, 33, 6)]
        case .dartFrog: return [Eye(29, 33, 6), Eye(71, 33, 6)]
        case .marshFrog: return [Eye(28, 33, 6), Eye(72, 33, 6)]
        case .leopardFrog: return [Eye(27, 33, 6), Eye(73, 33, 6)]
        case .reedFrog: return [Eye(29, 33, 6), Eye(71, 33, 6)]
        case .fish: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .clownfish: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .koi: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .goldfish: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .butterflyfish: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .angelfish: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .tang: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .guppy: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .betta: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .sunfish: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .whale: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .dolphin: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .orca: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .blueWhale: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .beluga: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .porpoise: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .narwhal: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .humpback: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .pilotWhale: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .spermWhale: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .octopus: return [Eye(36, 40, 6), Eye(64, 40, 6)]
        case .squid: return [Eye(35, 40, 6), Eye(65, 40, 6)]
        case .cuttlefish: return [Eye(34, 40, 6), Eye(66, 40, 6)]
        case .dumboOctopus: return [Eye(36, 40, 6), Eye(64, 40, 6)]
        case .nautilus: return [Eye(35, 40, 6), Eye(65, 40, 6)]
        case .kraken: return [Eye(34, 40, 6), Eye(66, 40, 6)]
        case .bobtailSquid: return [Eye(36, 40, 6), Eye(64, 40, 6)]
        case .giantSquid: return [Eye(35, 40, 6), Eye(65, 40, 6)]
        case .reefSquid: return [Eye(34, 40, 6), Eye(66, 40, 6)]
        case .blueRingOctopus: return [Eye(36, 40, 6), Eye(64, 40, 6)]
        case .bee: return [Eye(39, 41, 6), Eye(61, 41, 6)]
        case .ladybug: return [Eye(38, 41, 6), Eye(62, 41, 6)]
        case .beetle: return [Eye(37, 41, 6), Eye(63, 41, 6)]
        case .firefly: return [Eye(39, 41, 6), Eye(61, 41, 6)]
        case .bumblebee: return [Eye(38, 41, 6), Eye(62, 41, 6)]
        case .hornet: return [Eye(37, 41, 6), Eye(63, 41, 6)]
        case .wasp: return [Eye(39, 41, 6), Eye(61, 41, 6)]
        case .scarab: return [Eye(38, 41, 6), Eye(62, 41, 6)]
        case .cricket: return [Eye(37, 41, 6), Eye(63, 41, 6)]
        case .ant: return [Eye(39, 41, 6), Eye(61, 41, 6)]
        case .butterfly: return [Eye(39, 41, 6), Eye(61, 41, 6)]
        case .lunaMoth: return [Eye(38, 41, 6), Eye(62, 41, 6)]
        case .monarch: return [Eye(37, 41, 6), Eye(63, 41, 6)]
        case .swallowtail: return [Eye(39, 41, 6), Eye(61, 41, 6)]
        case .damselfly: return [Eye(38, 41, 6), Eye(62, 41, 6)]
        case .moth: return [Eye(37, 41, 6), Eye(63, 41, 6)]
        case .dragonfly: return [Eye(39, 41, 6), Eye(61, 41, 6)]
        case .blueMorpho: return [Eye(38, 41, 6), Eye(62, 41, 6)]
        case .atlasMoth: return [Eye(37, 41, 6), Eye(63, 41, 6)]
        case .lacewing: return [Eye(39, 41, 6), Eye(61, 41, 6)]
        case .turtle: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .tortoise: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .terrapin: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .seaTurtle: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .boxTurtle: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .loggerhead: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .hawksbill: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .leatherback: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .greenTurtle: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .paintedTurtle: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .hedgehog: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .porcupine: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .echidna: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .tenrec: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .seaUrchin: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .pufferfish: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .blowfish: return [Eye(36, 49, 6), Eye(64, 49, 6)]
        case .hedgehogFish: return [Eye(35, 49, 6), Eye(65, 49, 6)]
        case .lionfish: return [Eye(34, 49, 6), Eye(66, 49, 6)]
        case .spinyMouse: return [Eye(36, 49, 6), Eye(64, 49, 6)]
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

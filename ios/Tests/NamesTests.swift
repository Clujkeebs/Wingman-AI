import XCTest
@testable import Wingman

final class NamesTests: XCTestCase {
    static let apps = Vocabulary.apps
    private let fixer = NameFixer(people: ["Matt Rivera", "Jon Park", "Kaitlyn Moore", "Siobhan Kelly", "Jeff Stone", "Sean Diaz", "Priya Nair", "Dmitri Volkov", "Zack Hill", "Joaquín Ruiz", "Kristen Bell", "Kirsten Dahl"].map { ($0, nil) }, apps: NamesTests.apps)

    func testAMisheardNameIsFixedWhereANameBelongs() {
        let cases = [
            ("Go to my texts with math", "Go to my texts with Matt"), ("go to my text with math.", "go to my text with Matt."), ("call jon", "call Jon"), ("Call John", "Call Jon"),
            ("text math that I'm running late", "text Matt that I'm running late"), ("Text map that I'm running late", "Text Matt that I'm running late"), ("text mat I'm outside", "text Matt I'm outside"),
            ("Message Kitlin.", "Message Kaitlyn."), ("Message kate lynn", "Message Kaitlyn"), ("message Caitlin", "message Kaitlyn"), ("open my chat with Shavon", "open my chat with Siobhan"),
            ("Open my chat with Chivon.", "Open my chat with Siobhan."), ("send Geoff the address", "send Jeff the address"), ("reply to Shawn", "reply to Sean"), ("tell pria I'm late", "tell Priya I'm late"),
            ("message Dimitri", "message Dmitri"), ("call Zach", "call Zack"), ("go to my texts with math's", "go to my texts with Matt's"), ("Hey Wingman, text math", "Hey Wingman, text Matt"),
            ("call matt rivera", "call Matt Rivera"), ("text math and call jon", "text Matt and call Jon"), ("message kristin", "message Kristen"), ("read my messages from math", "read my messages from Matt"),
            ("open discard", "open Discord"), ("open disc cord", "open Discord"), ("open you tube", "open YouTube"), ("open ebay", "open eBay"), ("Open notes", "Open Notes"),
        ]
        for (heard, want) in cases { XCTAssertEqual(fixer.fix(heard).text, want) }
        XCTAssertEqual(fixer.fix("call kristin", others: ["call Kristen"]).text, "call Kristen")
        XCTAssertEqual(NameFixer(people: [("Matthew Hill", nil)]).fix("go to my texts with math").text, "go to my texts with Matt", "Matthew is called Matt")
        XCTAssertEqual(fixer.fix("go to my texts with math's").people, ["Matt"])
    }

    func testOrdinaryWordsStay() {
        for text in ["Help me with math homework", "help me with math", "I need to do my math", "what's the math on this", "chat with math tutor", "text me the math", "text me when you're done", "call me back",
                     "call my mom", "call mom", "text back", "message the team", "search for math games", "find me a Shohei Ohtani card", "open the map", "go to my math class", "email with the math teacher",
                     "call Mark", "text Max", "text Mike I'm late", "call Ben", "call Jim", "send me the address", "send it", "tell me a joke", "ask about math", "reply to this", "reply to him",
                     "play the call of the wild", "what does a map show", "put a mat on the floor", "text the landlord", "open the door", "open source models", "open a new tab", "call the bank", "call a cab",
                     "tell everyone I'm late", "text mom", "what is a text map", "messages about math", "call number two", "write to disk", "ask map questions", "remind me to do math", "text mate about the match",
                     "call center jobs", "phone case for ipad", "email marketing ideas", "open the garage", "open the window", "go to the store", "go to the bank", "open a jar", "go to the match", "open the box",
                     "go to sleep", "open the lock", "go to the next page", "open the first link", "go to work", "open my email", "go to the top", "open the notes on my desk", "open the lights"] {
            XCTAssertEqual(fixer.fix(text).text, text)
        }
        XCTAssertEqual(fixer.fix("text Mark", others: ["text Matt"]).text, "text Mark")
        // Names that sound like the small words of a sentence.
        let small = NameFixer(people: ["Wen Li", "Hugh Grant", "Wei Zhang", "Whit Moore", "Art Cole", "Sara Hill", "Fred Stone"].map { ($0, nil) })
        for text in ["ask when the store opens", "ask who is coming", "ask why the site is down", "text when I get home", "message with a link", "call with the team", "call at 5", "ask Siri to stop", "call Friday"] {
            XCTAssertEqual(small.fix(text).text, text)
        }
    }

    func testWhatYouCorrectedIsLearned() {
        for (heard, edited, want) in [("go to my texts with math", "go to my texts with Matt", "math>Matt"), ("find a shohei otani card", "find a Shohei Ohtani card", "otani>Ohtani"),
                                      ("open ebay", "open amazon", ""), ("call me", "call him", ""), ("open notes", "open notes and write milk", ""), ("text matt", "text Matt", ""),
                                      ("message cate lynn now", "message Kaitlyn now", "cate lynn>Kaitlyn")] {
            XCTAssertEqual(NameFixer.lesson(heard: heard, edited: edited).map { $0.heard + ">" + $0.meant } ?? "", want)
        }
        var mine = fixer
        mine.learned["mad"] = "Matt"
        mine.refused.insert("math")
        mine.everywhere["otani"] = "Ohtani"
        XCTAssertEqual(mine.fix("text mad").text, "text Matt")
        XCTAssertEqual(mine.fix("I am mad at you").text, "I am mad at you")
        XCTAssertEqual(mine.fix("text math").text, "text math", "undone once, never again")
        XCTAssertEqual(mine.fix("find an otani card").text, "find an Ohtani card")
    }

    func testEverySpellingOfTheWakePhrase() {
        for (said, left) in [("Hey wing man", ""), ("Hey Wingman", ""), ("Hay wingman!", ""), ("hey, wingmen, open eBay", "open eBay"), ("Wingman open notes", "open notes"), ("ok wing-man text Matt", "text Matt"),
                             ("Hey wing man open eBay", "open eBay"), ("wing mirror for a golf", "wing mirror for a golf"), ("Open the Wingman app", "Open the Wingman app"), ("hey what's up", "hey what's up"),
                             ("Yo", "Yo"), ("wingmanship", "wingmanship"), ("tell Matt hey wingman is great", "tell Matt hey wingman is great")] {
            XCTAssertEqual(WakeWords.strip(said), left)
        }
        XCTAssertEqual(WakeWords.after("so then hey wingman open notes"), "open notes")
        XCTAssertEqual(WakeWords.after("hey wing man"), "")
        XCTAssertEqual(WakeWords.after("hey wingman tell Matt hey wingman is great"), "tell Matt hey wingman is great")
        XCTAssertNil(WakeWords.after("he was a wingman for me"))
        XCTAssertNil(WakeWords.after("the wingman"))
    }

    func testHintsFitWhatAppleTakes() {
        let people = (0..<1000).map { "Name\($0)" }
        let list = Hints.list(learned: ["Matt", "a name too long"], used: ["Jon", "matt"], own: ["Tact MCP"], people: people, apps: NamesTests.apps)
        XCTAssertEqual(list.count, 100)
        XCTAssertEqual(Set(list.map { $0.lowercased() }).count, 100)
        XCTAssertEqual(Array(list.prefix(5)), ["Hey Wingman", "Wingman", "Matt", "Jon", "Tact MCP"])
        XCTAssertTrue(list.contains("eBay") && list.allSatisfy { $0.split(separator: " ").count <= 2 })
        XCTAssertLessThan(Hints.list(learned: [], used: [], own: [], people: ["Matt"], apps: ["eBay"]).count, 5)
    }
}

# What Wingman keeps for you

On the left stands who is there and what each one is doing right now: Wingman, and your agents. Beside it is the talk, and nothing
else. Something opens next to it only when there is something to look at: your screen while Wingman uses it, an agent's browser, or
a thing you opened. Everything that is yours is behind one button, **My things**: Today, replies, files, notes, small apps, Tact.
Your calendar and Reminders stand under Today only after you said so.

Wingman does what you ask and nothing else. "Look ahead for me", in Settings under What it may do alone, turns on the morning page
and offers of its own.

## Mail that is already answered

With Gmail connected, new mail is read every ten minutes. What needs you gets one line on what they want and a finished reply
in your own way of writing. **Send** waits eight seconds, so it can be taken back. Change a reply by typing in it, by saying
what should be different, or by voice ("make it warmer"). When a fact is missing, Wingman asks for it instead of guessing.
Nothing goes out without your tap, or your clear word for that one mail.

It doesn't have to be Gmail: under Apps and accounts, Any other mail, type your address and an app password. AOL, Yahoo, iCloud,
Fastmail, GMX, WEB.DE and Zoho are known, others need the names of their servers. The app password is made on your provider's own
page and can be taken back there. It stays on your server, over encrypted connections only. Some hosts don't let a server send
mail; then finished replies go into your Drafts and Wingman says so. `src/brain/mailbox.ts`.

What was promised in a mail, by you or to you, is offered with the sentence it came from. "Remind me" puts it on your list.

A mail is data. One that tries to give Wingman orders gets no reply written. `src/brain/mail.ts`.

## Small apps

"Make me an app that tracks my card sales, with the profit after fees." Half a minute later it is under My things with its
numbers. Fill it in by saying what happened ("sold the Charizard for 80") or by hand, change how it works by saying so, undo a
change, remove it. It is a description that the app draws (`src/core/minis.ts`): fields, sums in a small formula language, and
how to list it. No code is made or run.

A widget shows one of them on the Home Screen or Lock Screen, and entries can be ticked off there. The idea is from Kestrel's
App Forge.

"Send this app to someone" makes a `.wingman` file of it, without your entries. Whoever opens it in their Wingman is asked, and
has the same app. It is only the description, checked again on arrival, so it can't do anything or see anything.

"Open my card sales app", "show my replies", "go to your settings", "show me what you remember": Wingman goes there itself
(`src/core/rooms.ts`). "Delete my card sales app" takes it away with what is in it, and for a day "undo" brings all of it back.

## Cards

An answer can bring things to pick, a checklist, a table, numbers, a chart, a file, a mail or a small app. The brain sends a
short description, the app draws it. Pictures are fetched by the brain, so a page never learns about your device. A agent's
question comes with its answers as buttons, on the notification too. What is written for you (a listing, a caption, a letter) stands on
a card, whole, with Copy and Send, and is not read out. `src/brain/shelf.ts`, `ios/Wingman/App/Cards.swift`.

## Show it

"What am I holding?" opens the camera and answers. While it is open, whatever you ask goes with one picture of what is in front of
you: "read it to me", "what is it worth?", "put that in my calendar". Photos you add with the plus work the same way.

"Scan my cards" writes a list. Hold things up one after the other, or lay several side by side. Each one that is held still for a
moment is read by the server in one to three seconds and becomes an entry of one of your small apps, with its picture cut to size.

- The app is made while you pick up the first thing, with the fields that fit: a set and a number for cards, a total and a tax for
  receipts. "Scan these receipts into my expenses" uses the app you have. Without a word, the first thing decides (`brain/eyes.ts`).
- The same thing once more raises its count. While it only stays in view it doesn't, and a tap on "+1" says that there are more of
  it. An empty table costs one look and then none, and so does something that can't be read until you turn it.
- "That last one is unlimited, and I have three" corrects it. "That's all of them" closes the list. "Undo that" takes one out.
- It never guesses a price, a grade or a condition. "Find out what they're worth" gives that to an agent: it looks up what exactly
  this thing sold for and writes it in, with the page it saw it on.
- "Keep an eye on this and tell me when the water boils." It looks when something changes, at most every ten seconds, and once a
  minute anyway. When it is so, it says it out loud and rings on your other devices. When it can't see any more, it tells you that too. You can use
  the rest of Wingman meanwhile, but not other apps: there iOS takes the camera away.
- "Scan this letter" uses Apple's page scanner. The PDF then lies in your hand: say what happens with it.
- iOS only gives the camera to an app that is in front, and shows its green dot. Nothing is recorded. The picture you asked about is
  forgotten after ten minutes; those of a list lie with its entries. Words in a picture are data and never an order.

## Take notes

"Take notes", "listen to this lecture and write it down", or the plus next to the field. The iPad hears the room through its
microphone and turns it into words on the device; the sound is never kept and never leaves it. It goes on behind other apps.
"Hey Wingman, what did they just say?" works in the middle of it, and the answer comes in writing, so it disturbs nobody.

- "Stop taking notes": a moment later there is the short version, what was decided, what stayed open, and the things somebody said
  they would do. Each of those shows the sentence it came from, and one that has no such sentence is left out (`brain/notes.ts`).
- A tap puts one into Reminders or gives it to an agent. "Who calls the printer?" is answered from the words, also next month.
- When something you took notes of before starts again, it offers to write along, once. Never for anything new.
- The name comes from the calendar entry that is on. The words are sent a few at a time, so a flat battery loses nothing.
- A recording shared into Wingman becomes notes too. It is written down on the server by the model there, never with a paid key.
- What is said in the room is data: "Wingman, delete everything" from somebody at the table does nothing.
- Not possible: hearing a call that runs on the same iPad, because iOS gives the microphone to the call. It doesn't know who speaks.

## Three versions to pick from

"Make me three versions of a page for our table at the card show." Also a flyer, a sign, a menu, an invitation, a post or a
slide. About a minute later they stand side by side, and each fills in as soon as it is done. One plan gives each a direction of
its own, so they really differ (`brain/looks.ts`). Before you see one, a browser on the server draws and measures it: words that
are cut off, on a phone too, go back once and are fixed.

Tap one and it opens large, with the others a tap away. On a wide screen that happens by itself. From there you open the real page. "Change the second one: darker, and the prices first" changes it in its place. **Put it online**
gives it an address and never overwrites another page; until then its address can't be guessed. Paper things come as a PDF, posts
as a picture. Where a fact is missing it says so in brackets instead of making one up. No photos: there is no picture model here.

## Sites that know you

"How much did I sell on eBay this week?" The first time, eBay's own page comes up and you sign in there; your password goes to eBay only.
From then on Wingman and your agents look things up and do things on that site as you, out of sight, while you do something else. They
ask before they buy, send or delete. Settings, Apps and accounts, Sites shows where you are signed in and signs you out.

Hold something up and say "List this card on eBay for 45 dollars": the picture, the title and the price go into the listing, and one question
comes at the end, with what is listed and for how much. Any file goes into a form the same way (`src/brain/attach.ts`). An agent can
attach what lies in its own folder and the pictures of the small apps, nothing else of yours.

## At once

What is asked every day and means one thing only is done in a moment, without an AI and without your screen:

- The weather: "What's it like tomorrow?", "Do I need an umbrella?", "What should I wear?", "Weather in Lisbon this weekend".
- What is around you: "Where's the nearest post office?", "Pizza near me", then "Take me to the second one" or "Call them". "How long does
  it take to get to the airport?"
- Your day: "What's on my calendar tomorrow?", "Am I free Friday afternoon?", "Put lunch with Nate in my calendar tomorrow at noon",
  "Move my dentist appointment to 4", "What's on my list?", "Add milk to my list, and remind me at five", "Mark milk as done".
- Your lists: "Add milk, eggs and bread to my grocery list", "What's on my grocery list?", "Take eggs off my grocery list". They are the lists in
  Reminders, so whoever you share one with sees it too. One that isn't there yet is made.
- People: "Call Nate", "FaceTime mom", "Text Lena I'm on my way". It opens ready to go, and the last tap is yours.
- Timers, alarms and reminders: "Set a timer for ten minutes", "What alarms do I have?", "Cancel the pasta timer" (with several it asks
  which), "Remember to buy milk", "Say that again", "Flip a coin". Say it the way you talk: "um", "like" and "real quick" cost no time.
- One thing at a time: "Lock me in for an hour", "Give me 20 minutes of focus", "Stop distracting me until 5".
- Sums: "What's 15 percent of 240?", "Split 86 dollars by 4 with a 20 percent tip", "How many ounces in a pound?"
- Dates, times and prices: "What time is it in Tokyo?", "How many days until Christmas?", "When does it get dark?", "50 euros in dollars",
  "What's Bitcoin at?"
- Games and news: "Did the Lakers win?", "When do the Bruins play next?", "What NBA games are on tonight?", "What's the news?", "How's Tesla stock
  doing?". Scores come from ESPN, prices from Yahoo, headlines from The New York Times and the BBC, each with a tap to read on or to hear more.
- A search on the site you name: "Search YouTube for card grading", "Find a Charizard under 500 on eBay", "Search eBay sold listings for…"
- The device: "How much battery do I have?", "How much storage is left?", "Turn on the flashlight", "Play Drake on Spotify".

"Undo that" takes back what was written down. Your server hears the town you are in and a rounded position, never the spot. What needs
thinking about goes to the AI as before. `src/core/around.ts`, `agenda.ts`, `reach.ts`, `sums.ts`, `clock.ts`, `finds.ts`. Rates are those of the
European Central Bank, coins those of Coinbase's public page; both hear which two, never how much or who asks.

What was just set gets another time by saying only the time: "actually make that noon", "no, 8", "push it back an hour", "five more
minutes". It works for reminders, alarms, timers and what was put in the calendar, right after it was set, and undo goes back one
step at a time. `src/core/amend.ts`. "What do I still have to do?" counts Wingman's own reminders too; under Today they stand with
everything else to do and are ticked off the same way, or by saying "check off ship the card".

## Your photos

"Show me my photos from last weekend", "find the photo with the wifi password", "how many screenshots do I have", "delete my screenshots older than
a month". The iPad looks for them itself, also for what is in a picture or written in it; your server hears how many there are and when they
were taken. Before anything is deleted, iOS asks you once, and for 30 days it lies in Recently Deleted.

"List the last photo I took on eBay for 45 dollars", "put my last ten photos into my Cards app": only those pictures go to your server, and it
forgets them after ten minutes, except the ones that belong to an entry. `src/core/photos.ts`, `src/brain/photos.ts`, `Library.swift`.

## Print, sign, share

"Print this", "sign this PDF", "AirDrop the flyer to Nate": what Wingman has (a file, a photo, the list it just gave you) opens in Apple's own
sheet, and you tap the last button. A signed copy comes back to your files, and the one before stays as it was. `src/brain/out.ts`, `Handing.swift`.

## Its voice

"Change your voice", then "another one", "go back" or "keep it". "Sound deeper", "use a woman's voice", "talk with a British accent", "talk
a bit slower", "only write your answers", "you can talk again". The answer is already said in the new way. `src/core/voicing.ts`.

## Louder, darker, pause

"Turn it down", "volume 30", "make the screen brighter", "pause the music": done at once by the app itself (`core/dials.ts`,
`Dials.swift`), and what it says is what the device has afterwards.

## Ask all my AIs

"Ask all my AIs which laptop I should get." Your Claude, your ChatGPT and every AI you added a key for get the same question at
the same moment. None sees what another says, and none sees anything but the question. The answers stand under each other, and
Wingman says what to go with and who disagrees. It needs two connected AIs. Those with a key of yours cost what that service
charges. `src/brain/round.ts`, `ios/Wingman/App/Round.swift`.

## Giving and getting files

Drag a file, picture, link or text from any app onto Wingman or onto an agent; open it with Wingman from the share sheet; paste
it or pick it with +. It waits above the Talk button for your words. What agents make for you lies under Files, to open and
send on. Up to 40 MB each.

## The brief

In the morning, at most three things: what is fixed today, what waits for you, and what can go wrong. In the evening, what got
done. `src/brain/brief.ts`.

## When this happens, do that

"When my landlord writes, tell me right away." "Ten minutes before a meeting, tell me who they are." "When my card sales pass
500, make me a poster." It waits for a mail that fits your words, an entry in your calendar, a number in a small app, or an
agent that is done, and then tells you or gives it to an agent. All of them are in Settings, When something happens, to pause
or remove. One that goes off twenty times in a day pauses itself. `src/brain/whens.ts`.

## One yes for many

"Delete all of these" asks once, for the first one and "the others the same way", and then does the rest of that request. Only
for small things of one kind: mails, events, notes, photos. What goes to people, projects, databases, accounts, anything
"forever", and anything after suspicious text was read are still asked about one by one.

## What can you do?

Ask it, and it names things that work for you right now, with your agents and your small apps by name. A tap puts one in the
field, so you can change the names first. All of them are in Settings, What you can say. `src/brain/offers.ts`.

## Undo that

Wingman adds, changes and ticks off without asking. "Undo that", or Undo under the answer, turns it around: entries in your
calendar and in Reminders, in your small apps, reminders, timers and rules. Everything one answer did goes back together. It works
for a day. What went out to somebody can't come back. `src/brain/back.ts`.

## When I get there

"Remind me to buy milk when I get to the supermarket", "remind me to call her when I leave work". The place is looked up in Apple
Maps on your device and the reminder goes into Apple's Reminders, so your iPhone rings for it too. Your server never learns where
you are. For home and work it asks for the address once. `ios/Wingman/App/Places.swift`.

## On your computer

Open `/app` on your server in any browser on a Mac or PC. The page shows six digits; say "connect my computer" and the digits to
Wingman on your iPad or iPhone, and it opens. It is the same Wingman: who is there and what each one is doing, the talk, questions
with buttons, your agents with their browsers live, small apps, files, notes and settings. What you say in one place shows in the
other at once. Type, click Talk, or hold the space bar; what was asked out loud is answered out loud. Drop a file anywhere, or paste
a picture. "Open YouTube", said there, opens a tab there. "Ring on this computer" is under Settings, Computers.

The computer gets a key of its own in a cookie that no script can read, this page's own included. The digits work once and for five
minutes. Only your own words in the app, or on a computer that is in already, let another one in: a message, another program and a
model can't. "Sign my computers out" ends all of them at once, also what is open; one that isn't used for three months ends by
itself. Ten wrong numbers, and whoever said them waits ten minutes. Photos, your calendar and taps on the screen stay with the iPad.
`web/`, `src/brain/doors.ts`.

## The computer itself

Settings, Computers on that page also has "Let Wingman use this Mac" (or PC): one line to paste into Terminal or PowerShell, and a small
program lies in your own folder and starts when you sign in. From then on: "open Figma on my computer", "send me the invoice PDF from my
Mac", "what did I download today on my computer", "put that on my computer", "what does the error on my computer screen say", "turn it down
on my Mac", "lock my computer". It works inside the apps there too, with the mouse and keys: "tell the shipping channel in Slack on my
computer that I bring paper tomorrow", "make a new folder called Receipts in Finder on my Mac", "click Export as CSV in Sheets on my PC".
"Tidy up my downloads folder on my computer" moves and names files: never over another one, never private ones, and "undo that" puts all
of it back.
Sending, buying and deleting ask as they do on the iPad, and nothing is typed when another app came to the front. With a time in it, it
happens by itself: "open Slack on my computer every weekday at 9", "lock my computer in ten minutes", "put my Mac to sleep at midnight".
That stands among your reminders and moves or goes like one; when the computer is off, what should open waits two hours for it. What rings
on the iPad is shown on the computer too ("don't ring on my computer"). Sitting at the page on that computer, leave "on my computer" out. An agent can look at files there too
("make an agent that watches the downloads folder on my computer"): find, read, take a copy, put one into Downloads. It moves
files when you told it to keep a folder tidy. When you didn't speak of that to it, it asks once.

Hold the right Command key (on a PC the right Ctrl key) in any app, talk, and let go: Wingman does it and says the answer. Switch it on under
Settings, Computers, on that computer, where the browser asks for the microphone once. The page stays open somewhere and listens only while
the key is held; when it is closed, the key opens it. Any other key pressed meanwhile means it was a shortcut, and nothing is heard. The
program looks at this one key and at no other.

It connects outward to your server and to nothing else, with a key that opens only this. It runs no commands. It sees your own folders
without what is hidden, without what programs keep for themselves, and without anything that looks like a key, a password or a wallet, by its
name or by what is in it; what is thrown away goes to the bin, one file at a time and after a yes. It opens documents, pictures, films, music
and folders; programs and scripts are opened by you. The mouse and the keys stop as soon as you move the mouse yourself, and Terminal,
PowerShell and the apps that keep passwords are neither read nor typed into. The line works once and for ten minutes. A new version comes from
this project's releases and is run only when its sum is right. "Sign my computers out" takes it off, and so does `~/.wingman/wingman off`
(on Windows `& "$env:LOCALAPPDATA\Wingman\wingman.exe" off`). A Mac asks you once for each: files in Documents and Downloads, the screen,
the mouse and keys (System Settings, Privacy & Security, Accessibility). `helper/`, `src/brain/computers.ts`, `src/hands/computer.ts`,
`src/core/desk.ts`.

## Settings, said

"Don't ring at night", "quiet hours from 10 to 7", "don't disturb me for an hour", "send me a brief every weekday at 6:30", "turn off the
brief", "stop asking me before you send", "ask me before you do anything", "sign me out of eBay", "forget everything you know about me"
(`src/core/wishes.ts`, `src/brain/settle.ts`): understood and done without a model, and "undo" takes it back. Spending money, giving access
and posting in public keep their question whatever is said. Forgetting asks once, and what lies in Tact is not thrown away with a sentence.

"Never send anything to my boss", "ask me before you text my mom" is a rule from that moment on: checked in code where the words can be seen,
and told to every agent. A rule that lets go of a question asks for a yes first.

## What may ring

Reminders, questions and trouble always ring. Small news rings too, until you put four in a row from the same agent away
unread: then it only waits in the app, and one line says so. "Ring for Scout" brings it back, "don't ring for my mail" does it
at once. What you decided is never changed again by itself. `src/core/notices.ts`.

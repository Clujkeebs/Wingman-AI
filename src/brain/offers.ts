// "What can you do?" Things to say that work right now for this owner: what is linked, which agents and small apps there
// are, and nothing that would only end in "connect this first". Every sentence is one that Wingman really understands.
import { LooksRoom } from "./looks.js";
import type { Wingman } from "./wingman.js";

export interface Offer { say: string; what: string; group: "Right now" | "Your computer" | "Your day" | "Mail" | "Lists and small apps" | "Agents" | "Building" | "Your AIs" }

export function offers(w: Wingman): Offer[] {
  const linked = new Set([...Object.keys(w.mcpAll()), ...w.linkedApps()]), helpers = w.agents.list().filter(a => !["wingman-self", "lookout"].includes(a.slug)), app = w.minis.list()[0], mail = w.mail.linked, waiting = mail ? w.mail.open()[0] : null, screen = !!w.hands.paired, out: Offer[] = [];
  const add = (group: Offer["group"], say: string, what: string) => out.push({ group, say, what });
  if (w.has("web", "ipad") || w.has("web", "iphone")) add("Right now", "How much did I sell on eBay this week?", w.sites.length ? "It looks it up as you, out of sight" : "You sign in once on the real page. From then on it looks things up as you");
  else add("Right now", "Open eBay and show me what I bought", "It goes straight to the page");
  if (w.has("around")) add("Your day", "Do I need a jacket tomorrow?", "The weather, a post office nearby, your battery: said at once");
  if (w.canSee && (w.has("web", "ipad") || w.has("web", "iphone"))) add("Right now", "List this card on eBay for 45 dollars", "Hold it up while you say it. It fills in the listing with the picture, and asks before it goes up");
  if (screen) { add("Right now", "What's on my screen, and what should I do here?", "It looks and says what it thinks"); }
  add("Right now", "Set a timer for ten minutes", "It rings over every app");
  if (w.photos.there) add("Right now", "Delete my screenshots older than a month", "It finds them, and iOS asks you once");
  if (!w.doors.list().length) add("Right now", "Connect my computer", "The same Wingman on your Mac or PC, in the browser");
  if (w.computers.there) {
    add("Your computer", "What's on my computer screen, and what should I do?", "It looks at it and tells you"); if (w.computers.usable) add("Your computer", "Make a new folder called Receipts on my computer", "It uses the mouse and keys there, in any app, and asks before it sends, buys or deletes");
    add("Your computer", "Tidy up my downloads folder on my computer", "It sorts everything into folders. \"Undo that\" puts it all back"); add("Your computer", "Send me the newest PDF from my computer", "It lands here, ready to mail or to hand to an agent"); add("Your computer", "Open Slack on my computer every weekday at 9", "Once or again and again, also when nobody is there");
    add("Your computer", "Make an agent that watches the downloads folder on my computer", "It tells you what is new, or sorts it into a list");
  } else if (w.doors.list().length) add("Your computer", "Let Wingman use my computer", "One line to paste there. Then it opens apps, finds files, clicks and types for you");
  if (w.has("music")) add("Right now", "Play some jazz", "From your own music first, then Apple Music, and nothing opens in front of you");
  if (w.has("screen")) add("Right now", "What does this mean, on my screen?", "You share your screen with one tap, and it looks along for as long as you want");
  if (w.has("voice")) add("Right now", "Change your voice", "You hear the next one at once, and \"go back\" brings this one back");
  if (w.canHear) add("Right now", "Take notes of this meeting", "It listens along. After it you get the short version and the to-dos");
  if (w.canSee) add("Right now", "What am I holding?", "It opens the camera and looks. Ask about anything in front of you");
  if (w.canWatch) add("Right now", "Keep an eye on this and tell me when the water boils", "The camera stays on it, and it calls you");
  add("Right now", "Lock in for 25 minutes on my homework", "Small news waits, and it notices apps that eat your time");
  add("Your day", "Put lunch in my calendar on Saturday at noon", "In your own calendar. \"Undo that\" takes it out again");
  if (w.has("lists")) add("Your day", "Add milk, eggs and bread to my grocery list", "In Reminders, so whoever you share that list with sees it");
  add("Your day", "What's the news?", "The first stories of two front pages, each a tap away");
  add("Your day", "Remind me to buy milk when I get to the supermarket", "It rings when you arrive there");
  add("Your day", "What's on tomorrow, and what could go wrong?", "It reads your calendar and Reminders");
  if (mail) { add("Mail", waiting ? `What should I answer ${waiting.who.split(" ")[0]}?` : "Who is waiting for an answer?", "The reply is written the way you write"); add("Mail", "When my landlord writes, tell me right away", "It keeps an eye on it"); }
  else add("Mail", "Connect my Gmail", "Then it reads what comes in and writes the answers ahead");
  if (w.canSee) add("Lists and small apps", "Scan my cards", "Hold them up one after the other. Each lands in a list, with its picture");
  if (app) add("Lists and small apps", `Add something to ${app.spec.title}`, "Say it the way it comes to your mind");
  add("Lists and small apps", app ? "Make me an app for my workouts, with a chart" : "Make me an app for my card sales, with the profit", "It's there a moment later, and you just talk to fill it");
  if (helpers[0]) add("Agents", `What did ${helpers[0].name} find?`, "Ask any of your agents by name");
  add("Agents", "Make an agent that tells me what's new in trading cards every morning", "It works on its own computer, even while your device is off");
  if (w.has("web", "ipad") || w.has("web", "iphone")) add("Agents", "Make an agent that answers my buyers on eBay", "It writes the replies and asks before it sends, until you say that it needn't");
  const stock = w.minis.list().find(m => /card|sale|sell|stock|inventor|shop/i.test(m.spec.title) && m.spec.fields.some(f => f.type === "money"));
  if (stock && (w.has("web", "ipad") || w.has("web", "iphone"))) add("Agents", `Make an agent that lists everything in ${stock.spec.title} on eBay`, "One after the other, with the pictures you took. It asks before the first one goes up");
  add("Agents", "Make an agent that finds ten shops that could sell my pottery", "It works in its own browser and hands you the list");
  if (LooksRoom.here) add("Building", "Make me three versions of a flyer for my shop", "Three finished designs side by side, you pick one");
  add("Building", linked.has("github") || w.github.token ? "Build me a page for my shop, and show me before it goes live" : "Connect my GitHub", linked.has("github") || w.github.token ? "It writes, tests and shows it to you" : "Then it can build and fix things for days");
  add("Building", "Make a page for my bake sale where people can order", "It's online in minutes, keeps the orders and tells you when one comes in");
  if (linked.has("github") || w.github.token) add("Building", "Make a real iPad app that counts my workouts", "An agent writes it, a Mac builds it, and you install it with one tap");
  if (w.withCan("card")) add("Agents", "Make an agent that finds the cheapest noise-cancelling headphones and buys them for me", "It compares the real prices. Your iPad shows you shop and total, and asks for your face");
  add("Building", "Your answers are too long, change that", "You can change Wingman itself by saying what bothers you");
  if (w.ais.all().filter(a => a.model && a.preset !== "elevenlabs").length + (w.smallProvider() ? 1 : 0) + (w.chatgptThere ? 1 : 0) > 1) add("Your AIs", "Ask all my AIs which laptop I should get", "Every AI you connected answers, side by side");
  return out;
}
/** One of each kind, for an answer that has to be short. */
export function few(all: Offer[], most = 6): Offer[] { const seen = new Set<string>(), first = all.filter(o => !seen.has(o.group) && !!seen.add(o.group)); return first.slice(0, most); }

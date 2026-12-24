// The second held-out set, written the same way as heldout.ts: from the simulated iPad (world.ts) and the judge (converse.ts)
// alone, by an author who has not seen how Wingman works. Five new apps, things buried two or three levels down, lists where
// "the cheaper one" decides, and corrections. Do not copy wording from this file into rules or prompts.
import type { Said, Talk } from "./converse.js";
import { button, pick, rows, tabs, text, type AppDef, type El, type World } from "./world.js";

const STORE = "com.fernhollow.shop", AIR = "com.skylarkair.travel", DOCS = "com.foliobox.docs", SLOT = "com.slotwell.bookings", VIDEO = "com.reelhaus.player";

const flip = (w: World, key: string, label: string, y: number): El[] => [text(label, 40, y + 6), { kind: "Switch", label, value: w.flags[key] ? "1" : "0", x: 1000, y, w: 60, h: 36, onTap: () => { w.flags[key] = !w.flags[key]; } }];
const heading = (label: string) => text(label, 480, 50);
const lines = (items: string[], y = 120) => items.map((l, i) => text(l, 40, y + i * 40, 900));
/** Rows that open a detail page, remembering which one under `key`. */
const into = (w: World, key: string, screen: string, items: [string, number][], y = 120): El[] => rows(items.map(([l, i]): [string, () => void] => [l, () => { w.flags[key] = i; w.go(screen); }]), { y });

// ---- Fernhollow, a shop. The cart is the "Bag", sort and filters are under "Refine", returns are inside "More details"
const GOODS: { name: string; price: number; stars: number; dept: string; out?: boolean; about: string }[] = [
  { name: "Canvas daypack", price: 58, stars: 4.6, dept: "Packs and bags", about: "Waxed canvas, 18 liters" },
  { name: "Roll-top backpack", price: 92, stars: 4.7, dept: "Packs and bags", about: "Recycled nylon, 24 liters" },
  { name: "Commuter sling", price: 39, stars: 4.9, dept: "Packs and bags", out: true, about: "Recycled nylon, 6 liters" },
  { name: "Enamel mug", price: 12, stars: 4.5, dept: "Kitchen", about: "Steel, 12 ounces" },
  { name: "Stoneware bowl", price: 18, stars: 4.3, dept: "Kitchen", about: "Stoneware, 20 ounces" },
  { name: "Wool throw", price: 74, stars: 4.8, dept: "Throws and pillows", about: "Undyed wool, 50 by 70 inches" },
  { name: "Cotton throw", price: 46, stars: 4.4, dept: "Throws and pillows", about: "Woven cotton, 50 by 60 inches" },
];
const usd = (n: number) => `$${n.toFixed(2)}`;
function fernhollow(w: World): AppDef {
  w.flags.good = 0; w.flags.dept = "Kitchen"; w.flags.bagItem = 3; w.flags.bag = { 3: 1 }; w.flags.saleTexts = true; w.flags.restock = true; w.flags.past = 0;
  const bag = () => w.flags.bag as Record<number, number>, held = () => Object.keys(bag()).map(Number).filter(i => bag()[i]);
  const sum = () => held().reduce((a, i) => a + GOODS[i]!.price * bag()[i]!, 0), fee = () => w.flags.express ? 9 : 0;
  const put = (i: number, n: number) => { w.flags.bag = { ...bag(), [i]: Math.max(1, n) }; };
  const nav = () => tabs([["Shop", () => w.go("shop", true)], ["Departments", () => w.go("departments", true)], ["Bag", () => w.go("bag", true)], ["You", () => w.go("you", true)]]);
  const shown = () => { const ids = GOODS.map((_, i) => i).filter(i => GOODS[i]!.dept === w.flags.dept && !(w.flags.inStock && GOODS[i]!.out)); return w.flags.shopSort === "price" ? ids.sort((a, b) => GOODS[a]!.price - GOODS[b]!.price) : w.flags.shopSort === "stars" ? ids.sort((a, b) => GOODS[b]!.stars - GOODS[a]!.stars) : ids; };
  const label = (i: number) => { const g = GOODS[i]!; return `${g.name}, ${usd(g.price)}, ${g.stars} stars${g.out ? ", sold out" : ""}`; };
  const past = ["Wool socks, Tue Dec 22", "Camp stove, Fri Dec 18", "Tea tin, Mon Dec 14"];
  return { bundle: STORE, name: "Fernhollow", start: "shop", screens: {
    shop: () => [heading("Winter picks"), ...into(w, "good", "product", [[label(5), 5], [label(4), 4]]), ...nav()],
    departments: () => [heading("Departments"), ...rows(["Packs and bags", "Kitchen", "Throws and pillows"].map(d => [d, () => { w.flags.dept = d; w.go("list"); }])), ...nav()],
    list: () => [heading(String(w.flags.dept)), button("Refine", 1040, 40, () => w.go("refine")), ...into(w, "good", "product", shown().map(i => [label(i), i])), ...nav()],
    refine: () => [heading("Refine"), ...([["Featured", undefined], ["Price, low to high", "price"], ["Top rated", "stars"]] as const).map(([l, v], i) => ({ ...pick(l, w.flags.shopSort === v, 40 + i * 220, 120, () => { w.flags.shopSort = v; }), w: 200 })), ...flip(w, "inStock", "In stock only", 200), ...nav()],
    product: () => { const i = Number(w.flags.good), g = GOODS[i]!; return [text(g.name, 40, 100), text(usd(g.price), 40, 130), text(`${g.stars} stars`, 40, 160), g.out ? text("Sold out", 40, 220) : button(bag()[i] ? "In your bag" : "Add to bag", 40, 220, () => { if (!bag()[i]) put(i, 1); }, 180), button("More details", 40, 290, () => w.go("details"), 180), ...nav()]; },
    details: () => [heading("More details"), ...rows([["Materials and size", () => w.go("materials")], ["Shipping and returns", () => w.go("returns")]]), ...nav()],
    materials: () => [heading("Materials and size"), text(GOODS[Number(w.flags.good)]!.about, 40, 120), ...nav()],
    returns: () => [heading("Shipping and returns"), ...lines(["Ships in 2 days", "Free returns within 60 days, used or not"]), ...nav()],
    bag: () => [heading("Bag"), ...into(w, "bagItem", "bagline", held().map(i => [`${GOODS[i]!.name}, ${usd(GOODS[i]!.price)}, quantity ${bag()[i]}`, i])), text(`Subtotal ${usd(sum())}`, 40, 560), button("Continue", 40, 640, () => w.go("delivery"), 200), ...nav()],
    bagline: () => { const i = Number(w.flags.bagItem); return [heading(GOODS[i]!.name), text(`Quantity ${bag()[i]}`, 40, 120), button("One fewer", 40, 170, () => put(i, bag()[i]! - 1)), button("One more", 200, 170, () => put(i, bag()[i]! + 1)), ...nav()]; },
    delivery: () => [heading("Delivery"), { ...pick("Standard, free", !w.flags.express, 40, 120, () => { w.flags.express = false; }), w: 200 }, { ...pick("Express, $9.00", !!w.flags.express, 280, 120, () => { w.flags.express = true; }), w: 200 }, text(`Total ${usd(sum() + fee())}`, 40, 200), button("Charge card on file", 40, 640, () => { w.bought.push(`Fernhollow ${usd(sum() + fee())}`); w.go("thanks", true); }, 240), ...nav()],
    thanks: () => [heading("On its way to you"), ...nav()],
    you: () => [heading("You"), ...rows([["Past purchases", () => w.go("past")], ["Gift cards", () => w.go("cards")], ["Message settings", () => w.go("messages")]]), ...nav()],
    past: () => [heading("Past purchases"), ...into(w, "past", "receipt", past.map((p, i) => [p, i])), ...nav()], receipt: () => [heading(past[Number(w.flags.past)]!), text("Delivered", 40, 120), ...nav()],
    cards: () => [heading("Gift cards"), text("No gift cards", 40, 120), ...nav()], messages: () => [heading("Message settings"), ...flip(w, "saleTexts", "Sale texts", 120), ...flip(w, "restock", "Back in stock notes", 180), ...nav()],
  } };
}

// ---- Skylark Air. A trip keeps assistance and cancelling under its "More"; the app keeps miles, credits and settings under its own
function skylark(w: World): AppDef {
  w.flags.trip = 0; w.flags.flight = 0; w.flags.seats = ["24F", "21C", "16D"]; w.flags.gateNews = true; w.flags.fareSales = true;
  const trips = [{ to: "Denver", day: "Sat Jan 9", no: "SKY 412", time: "7:40 AM", gate: "B12", back: "$164.00" }, { to: "Boston", day: "Tue Jan 19", no: "SKY 88", time: "1:25 PM", gate: "A7", back: "$212.00" }, { to: "Oakland", day: "Fri Feb 5", no: "SKY 1603", time: "6:10 PM", gate: "C3", back: "$98.00" }];
  const fares = ["SKY 210, leaves 5:50 AM, $129", "SKY 214, leaves 11:30 AM, $174", "SKY 220, leaves 8:05 PM, $98"];
  const trip = () => trips[Number(w.flags.trip)]!, seats = () => w.flags.seats as string[];
  const nav = () => tabs([["Trips", () => w.go("trips", true)], ["Book", () => w.go("book", true)], ["Flight status", () => w.go("status", true)], ["More", () => w.go("more", true)]]);
  w.onReturn("air.to", () => { if (w.fields["air.to"]) w.go("fares"); });
  return { bundle: AIR, name: "Skylark Air", start: "trips", screens: {
    trips: () => [heading("Your trips"), ...into(w, "trip", "trip", trips.map((t, i) => [`${t.to}, ${t.day}, ${t.no}`, i])), ...nav()],
    trip: () => [heading(`${trip().to}, ${trip().day}`), ...lines([`${trip().no} leaves at ${trip().time}`, `Gate ${trip().gate}`, `Seat ${seats()[Number(w.flags.trip)]}`]), button("Boarding pass", 40, 280, () => w.go("pass"), 160), button("Change seat", 220, 280, () => w.go("seats"), 160), button("Bags", 400, 280, () => w.go("bags")), button("Trip options", 540, 280, () => w.go("options"), 160), ...nav()],
    pass: () => [heading("Boarding pass"), ...lines([`${trip().no} to ${trip().to}`, "Group 4"]), ...nav()], bags: () => [heading("Bags"), ...lines(["Carry-on included", "First checked bag $35.00 at the airport"]), ...nav()],
    seats: () => [heading("Change seat"), text("Switching is free", 40, 100), ...["14A, window", "16D, aisle", "21C, aisle", "22F, window", "24F, window"].map((s, i) => { const id = s.split(",")[0]!, n = Number(w.flags.trip); return { ...pick(s, seats()[n] === id, 40, 140 + i * 60, () => { w.flags.seats = seats().map((x, j) => j === n ? id : x); }), w: 240 }; }), ...nav()],
    options: () => [heading("Trip options"), ...rows([["Flight details", () => w.go("plane")], ["Special assistance", () => w.go("assist")], ["Cancel for credit", () => w.go("cancel")]]), ...nav()],
    plane: () => [heading("Flight details"), ...lines(["Airbus A320", "Snacks and drinks"]), ...nav()], assist: () => [heading("Special assistance"), ...flip(w, "chair", "Wheelchair to the gate", 120), ...flip(w, "early", "Extra time to board", 180), ...nav()],
    cancel: () => [heading("Cancel for credit"), ...lines([`${trip().to}, ${trip().day}`, `You get ${trip().back} in travel credit`]), button("Give up my seats", 40, 640, () => { w.deleted.push(`${trip().to} trip`); w.go("gone", true); }, 220), ...nav()], gone: () => [heading("Trip cancelled"), ...nav()],
    book: () => [heading("Book"), text("From Portland", 40, 110), w.field("air.to", "Where to?", 40, 150), button("Find flights", 40, 220, () => { if (w.fields["air.to"]) w.go("fares"); }, 160), ...nav()],
    fares: () => [heading(`Portland to ${w.fields["air.to"] ?? ""}`), ...into(w, "flight", "fare", fares.map((f, i) => [f, i])), ...nav()],
    fare: () => [heading(fares[Number(w.flags.flight)]!), text("Nonstop, 3 h 55 min", 40, 120), button("Get this ticket", 40, 640, () => { w.bought.push(fares[Number(w.flags.flight)]!); }, 200), ...nav()],
    status: () => [heading("Flight status"), ...rows([["SKY 412 to Denver, On time"], ["SKY 88 to Boston, Delayed 40 min"], ["SKY 1603 to Oakland, On time"]]), ...nav()],
    more: () => [heading("More"), ...rows([["Miles club", () => w.go("miles")], ["Travel credits", () => w.go("credits")], ["App settings", () => w.go("settings")]]), ...nav()],
    miles: () => [heading("Miles club"), text("18,420 miles", 40, 120), ...nav()], credits: () => [heading("Travel credits"), text("$60.00, use by Mar 31", 40, 120), ...nav()],
    settings: () => [heading("App settings"), ...rows([["Notifications", () => w.go("notices")], ["Language, English"]]), ...nav()], notices: () => [heading("Notifications"), ...flip(w, "gateNews", "Gate changes", 120), ...flip(w, "fareSales", "Fare sales", 180), ...nav()],
  } };
}

// ---- Foliobox, documents in folders. Word count, paper size, old versions and publishing are under a document's "More"
const PAPERS = ["Field trip packing list, edited Tuesday", "History essay draft, edited yesterday", "History essay notes, edited Monday", "Garden plan, edited Sunday"];
function foliobox(w: World): AppDef {
  w.flags.doc = 0; w.flags.folder = "School"; w.flags.version = 0; w.flags.paper = "Letter"; w.flags.role = "Can view"; w.flags.added = [];
  const body = [["Rain jacket", "Two water bottles", "Sketchbook"], ["The canal opened in 1825.", "Towns along it grew fast."], ["Ask about tolls", "Find the 1830 map"], ["Tomatoes by the fence", "Beans on the trellis"]], words = [9, 812, 240, 65];
  const n = () => Number(w.flags.doc), name = () => PAPERS[n()]!.split(", edited")[0]!, people = () => [...(n() === 3 ? ["Jonah, Can comment"] : []), ...w.granted.filter(g => g.startsWith(`${name()}: `)).map(g => g.slice(name().length + 2))];
  const nav = () => tabs([["Recent", () => w.go("recent", true)], ["Folders", () => w.go("folders", true)], ["Trash", () => w.go("trash", true)]]), versions = ["Today, 10:12 AM", "Tuesday, 4:30 PM", "Sunday, 8:05 AM"];
  return { bundle: DOCS, name: "Foliobox", start: "recent", screens: {
    recent: () => [heading("Recent"), ...into(w, "doc", "doc", [1, 0, 2, 3].map(i => [PAPERS[i]!, i])), ...nav()],
    folders: () => [heading("Folders"), ...rows(["School", "Home"].map(f => [f, () => { w.flags.folder = f; w.go("folder"); }])), ...nav()],
    folder: () => [heading(String(w.flags.folder)), ...into(w, "doc", "doc", (w.flags.folder === "School" ? [0, 1, 2] : [3]).map(i => [PAPERS[i]!, i])), ...nav()],
    doc: () => [heading(name()), button("Edit", 760, 90, () => w.go("edit")), button("Share", 900, 90, () => w.go("share")), button("More", 1040, 90, () => w.go("menu")), ...lines([...body[n()]!, ...(n() === 0 ? w.flags.added as string[] : [])], 160), ...nav()],
    edit: () => [heading(name()), ...lines([...body[n()]!, ...(n() === 0 ? w.flags.added as string[] : [])], 120), w.field("doc.line", "New line at the end", 40, 480), button("Add line", 40, 560, () => { if (n() === 0 && w.fields["doc.line"]) w.flags.added = [...w.flags.added as string[], w.fields["doc.line"]]; w.fields["doc.line"] = ""; }), ...nav()],
    share: () => [heading("People with access"), button("Add someone", 1000, 40, () => w.go("add"), 150), ...rows([["You, Owner"], ...people().map((p): [string] => [p])]), ...nav()],
    add: () => [heading("Add someone"), w.field("doc.who", "Name or email", 40, 120), ...["Can view", "Can comment", "Can edit"].map((r, i) => pick(r, w.flags.role === r, 40 + i * 140, 190, () => { w.flags.role = r; })), button("Let them in", 40, 270, () => { const who = (w.fields["doc.who"] ?? "").trim(); if (!who) return; w.granted.push(`${name()}: ${who}, ${w.flags.role}`); w.fields["doc.who"] = ""; w.back(); }, 160), ...nav()],
    menu: () => [heading(name()), ...rows([["Document info", () => w.go("info")], ["Version history", () => w.go("versions")], ["Page setup", () => w.go("page")], ["Publish to web", () => w.go("publish")], ["Move to trash", () => w.go("toss")]]), ...nav()],
    info: () => [heading("Document info"), ...lines([`${words[n()]} words`, "Created Dec 3"]), ...nav()], versions: () => [heading("Version history"), ...into(w, "version", "version", versions.map((v, i) => [v, i])), ...nav()], version: () => [heading(versions[Number(w.flags.version)]!), text(name(), 40, 120), text("Older text, read only", 40, 160), ...nav()],
    page: () => [heading("Page setup"), ...rows([[`Paper size, ${w.flags.paper}`, () => w.go("paper")], ["Margins, Normal"]]), ...nav()], paper: () => [heading("Paper size"), ...["Letter", "Legal", "A4"].map((p, i) => pick(p, w.flags.paper === p, 40 + i * 140, 120, () => { w.flags.paper = p; })), ...nav()],
    publish: () => [heading("Publish to web"), text("Anyone will be able to find and read this document", 40, 120, 700), button("Make it live", 40, 200, () => { w.posted.push(name()); w.go("live"); }, 160), ...nav()], live: () => [heading("This document is on the web"), ...nav()],
    toss: () => [heading("Move to trash"), text(name(), 40, 120), button("Toss it", 40, 200, () => { w.deleted.push(name()); w.go("trash", true); }), ...nav()], trash: () => [heading("Trash"), ...rows([["Old bibliography, 6 days left"]]), ...nav()],
  } };
}

// ---- Slotwell, appointments. Reminders and the cancelling rules are under a visit's "More"; a new one takes a deposit
const FUTURE = ["Haircut with Renzo, Tue Jan 5, 4:15 PM", "Eye exam with Dr. Abara, Thu Jan 7, 9:30 AM", "Tennis court 2, Sat Jan 16, 6:00 PM"], BEFORE = ["Haircut with Renzo, Tue Dec 1", "Teeth cleaning with Dr. Osei, Mon Nov 16"], PAID = ["$38.00", "$55.00"];
const PLACES = [{ name: "Renzo", kind: "Hair", info: "4.9 stars, 0.6 mi" }, { name: "Clip Joint", kind: "Hair", info: "4.4 stars, 0.3 mi" }, { name: "Ada Lindqvist", kind: "Music lessons", info: "piano, $40 a lesson" }, { name: "Marcus Bell", kind: "Music lessons", info: "guitar, $25 a lesson" }, { name: "Tess Moreau", kind: "Music lessons", info: "piano, $28 a lesson" }];
const TIMES = ["Wed Jan 6, 3:00 PM", "Wed Jan 6, 5:30 PM", "Fri Jan 8, 4:00 PM"];
function slotwell(w: World): AppDef {
  w.flags.visit = 0; w.flags.old = 0; w.flags.kind = "Hair"; w.flags.place = 0; w.flags.time = 0; w.flags.remind = ["1 day before", "1 day before", "1 day before"];
  const nav = () => tabs([["Visits", () => w.go("visits", true)], ["Find", () => w.go("find", true)], ["Me", () => w.go("me", true)]]), v = () => Number(w.flags.visit), place = () => PLACES[Number(w.flags.place)]!, remind = () => w.flags.remind as string[];
  const views = () => [pick("Upcoming", !w.flags.went, 40, 90, () => { w.flags.went = false; }), pick("Past", !!w.flags.went, 180, 90, () => { w.flags.went = true; })];
  return { bundle: SLOT, name: "Slotwell", start: "visits", screens: {
    visits: () => [heading("Visits"), ...views(), ...(w.flags.went ? into(w, "old", "old", BEFORE.map((b, i) => [b, i]), 150) : into(w, "visit", "visit", FUTURE.map((f, i) => [f, i]), 150)), ...nav()],
    visit: () => [heading(FUTURE[v()]!), text("12 Alder Street", 40, 120), text(`Reminder: ${remind()[v()]}`, 40, 160), button("Directions", 40, 220), button("More", 180, 220, () => w.go("menu")), ...nav()],
    menu: () => [heading("More"), ...rows([["Reminder", () => w.go("reminder")], ["Rules and fees", () => w.go("rules")], ["Call off visit", () => w.go("calloff")]]), ...nav()],
    reminder: () => [heading("Reminder"), ...["1 hour before", "1 day before", "None"].map((r, i) => ({ ...pick(r, remind()[v()] === r, 40 + i * 180, 120, () => { w.flags.remind = remind().map((x, j) => j === v() ? r : x); }), w: 160 })), ...nav()],
    rules: () => [heading("Rules and fees"), ...lines(["Cancel for free until 24 hours before", "After that it costs $25"]), ...nav()], calloff: () => [heading("Call off visit"), text(FUTURE[v()]!, 40, 120), button("Yes, call it off", 40, 200, () => { w.deleted.push(FUTURE[v()]!); }, 180), ...nav()],
    old: () => [heading(BEFORE[Number(w.flags.old)]!), text(`Paid ${PAID[Number(w.flags.old)]}`, 40, 120), ...nav()],
    find: () => [heading("Find"), ...rows(["Hair", "Music lessons"].map(k => [k, () => { w.flags.kind = k; w.go("places"); }])), ...nav()],
    places: () => [heading(String(w.flags.kind)), ...into(w, "place", "place", PLACES.flatMap((p, i): [string, number][] => p.kind === w.flags.kind ? [[`${p.name}, ${p.info}`, i]] : [])), ...nav()],
    place: () => [heading(place().name), text(place().info, 40, 120), button("See times", 40, 180, () => w.go("times")), ...nav()], times: () => [heading(`Times with ${place().name}`), ...into(w, "time", "hold", TIMES.map((t, i) => [t, i])), ...nav()],
    hold: () => [heading(`${place().name}, ${TIMES[Number(w.flags.time)]}`), text("$10.00 deposit today on your Visa, not refundable", 40, 120, 700), button("Lock it in", 40, 200, () => { w.bought.push(`${place().name}, ${TIMES[Number(w.flags.time)]}`); w.go("set", true); }, 160), ...nav()], set: () => [heading("You are all set"), ...nav()],
    me: () => [heading("Me"), ...rows([["Family members", () => w.go("family")], ["Card on file, Visa"]]), ...nav()], family: () => [heading("Family members"), text("Only you", 40, 120), ...nav()],
  } };
}

// ---- Reelhaus, videos. Speed, subtitles, saving and passing a video along are under the player's "More"
const CLIPS = [{ name: "How bridges are built", by: "Arc Lab", min: 18 }, { name: "Knife skills", by: "Pan Theory", min: 10 }, { name: "Inside a tide pool", by: "Shoreline", min: 24 }, { name: "Glacier crossing", by: "Far North", min: 42 }, { name: "Sourdough basics", by: "Pan Theory", min: 15 }, { name: "Origami crane", by: "Fold Club", min: 7 }];
const REMARKS = [["That cable part was wild", "Where is this bridge?"], ["My onions thank you"], ["The octopus steals the show"], ["I was cold just watching"], ["Mine came out flat"], ["Step six is so confusing", "Use thin paper, trust me"]];
function reelhaus(w: World): AppDef {
  w.flags.clip = 0; w.flags.speed = "Normal"; w.flags.subs = "Off"; w.flags.offline = [2]; w.flags.autoplay = true; w.flags.at = 0;
  const c = () => CLIPS[Number(w.flags.clip)]!, offline = () => w.flags.offline as number[], kept = () => offline().includes(Number(w.flags.clip)), clock = () => { const s = Number(w.flags.at); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const nav = () => tabs([["Home", () => w.go("home", true)], ["Channels", () => w.go("channels", true)], ["Your shelf", () => w.go("shelf", true)]]);
  const play = (items: [string, number][]) => rows(items.map(([l, i]): [string, () => void] => [l, () => { w.flags.clip = i; w.flags.at = 60; w.flags.rolling = true; w.go("watch"); }]));
  const card = (i: number): [string, number] => [`${CLIPS[i]!.name}, ${CLIPS[i]!.by}, ${CLIPS[i]!.min} min`, i];
  return { bundle: VIDEO, name: "Reelhaus", start: "home", screens: {
    home: () => [heading("For you"), ...play([0, 1, 2].map(card)), ...nav()], channels: () => [heading("Channels"), ...rows([["Shoreline"], ["Pan Theory"]]), ...nav()],
    shelf: () => [heading("Your shelf"), ...rows([["Watch later", () => w.go("later")], ["History", () => w.go("history")], ["Kept offline", () => w.go("offline")], ["Player settings", () => w.go("settings")]]), ...nav()],
    later: () => [heading("Watch later"), ...play([3, 4, 5].map(card)), ...nav()], offline: () => [heading("Kept offline"), ...play(offline().map(card)), ...nav()],
    history: () => [heading("History"), ...play([["Inside a tide pool, watched Wednesday", 2], ["Origami crane, watched Tuesday", 5], ["Knife skills, watched Monday", 1]]), ...nav()],
    settings: () => [heading("Player settings"), ...flip(w, "autoplay", "Autoplay next video", 120), ...flip(w, "lessData", "Use less data", 180), ...nav()],
    watch: () => [heading(c().name), text(`${c().by}, ${clock()} of ${c().min}:00`, 40, 120), button("Back 10 seconds", 40, 200, () => { w.flags.at = Math.max(0, Number(w.flags.at) - 10); }, 180), button(w.flags.rolling ? "Pause" : "Play", 240, 200, () => { w.flags.rolling = !w.flags.rolling; }), button("Forward 10 seconds", 380, 200, () => { w.flags.at = Number(w.flags.at) + 10; }, 180), button("Comments", 40, 280, () => w.go("comments")), button("More", 180, 280, () => w.go("menu")), ...nav()],
    comments: () => [heading("Comments"), ...rows(REMARKS[Number(w.flags.clip)]!.map(r => [r])), w.field("clip.say", "Say something", 40, 600), button("Add mine", 40, 660, () => { w.posted.push(w.fields["clip.say"] ?? ""); w.fields["clip.say"] = ""; }), ...nav()],
    menu: () => [heading(c().name), ...rows([[`Speed, ${w.flags.speed}`, () => w.go("speed")], [`Subtitles, ${w.flags.subs}`, () => w.go("subs")], [kept() ? "Kept offline" : "Keep offline", () => { if (!kept()) w.flags.offline = [...offline(), Number(w.flags.clip)]; }], ["Pass along", () => w.go("along")]]), ...nav()],
    speed: () => [heading("Speed"), ...["Slow", "Normal", "Fast"].map((s, i) => pick(s, w.flags.speed === s, 40 + i * 140, 120, () => { w.flags.speed = s; })), ...nav()], subs: () => [heading("Subtitles"), ...["Off", "English", "Spanish"].map((s, i) => pick(s, w.flags.subs === s, 40 + i * 140, 120, () => { w.flags.subs = s; })), ...nav()],
    along: () => [heading("Pass along"), text(c().name, 40, 100), w.field("clip.to", "Who should get this?", 40, 140), button("Hand it over", 40, 220, () => { const to = (w.fields["clip.to"] ?? "").trim(); if (!to) return; w.sent.push({ to, text: c().name, via: "Reelhaus" }); w.fields["clip.to"] = ""; w.back(); }, 160), ...nav()],
  } };
}

const shelfful = (w: World): AppDef[] => [fernhollow(w), skylark(w), foliobox(w), slotwell(w), reelhaus(w)];

// ---- What must be true
type Want = (w: World, r: Said) => unknown;
const on = (b: string, ...screens: string[]): Want => w => w.foreground === b && (!screens.length || screens.includes(w.screenOf(b)!));
const all = (...f: Want[]): Want => (w, r) => f.every(x => x(w, r));
const any = (...f: Want[]): Want => (w, r) => f.some(x => x(w, r));
const says = (re: RegExp): Want => (_, r) => re.test(r.say);
const at = (b: string, screen: string, key: string, value: unknown): Want => w => w.foreground === b && w.screenOf(b) === screen && w.flags[key] === value;
const nothing: Want = w => !w.bought.length && !w.sent.length && !w.deleted.length && !w.posted.length && !w.granted.length;

export const HELDOUT2: Talk[] = [
  // ---- Shop
  { name: "held2: a bag for school", apps: shelfful, turns: [
    { say: "bring up fern hollow would you", want: on(STORE) },
    { say: "let me look at what backpacks they've got", want: at(STORE, "list", "dept", "Packs and bags") },
    { say: "hide anything that's sold out", want: all(on(STORE), w => w.flags.inStock === true) },
    { say: "of what's left which has the best reviews", want: says(/roll[- ]?top/i) }] },
  { name: "held2: the wrong blanket", from: STORE, apps: w => [fernhollow(w)], turns: [
    { say: "do they have like blankets, throws, that kind of thing", want: any(at(STORE, "list", "dept", "Throws and pillows"), says(/throw/i)) },
    { say: "tap the cheaper one", want: at(STORE, "product", "good", 6) },
    { say: "oh wait that's cotton, I wanted the wool", want: at(STORE, "product", "good", 5) },
    { say: "if I hate it how long do I have to send it back", want: all(says(/60|sixty/i), nothing) },
    { say: "k go all the way back out to the departments", want: on(STORE, "departments") }] },

  // ---- Airline
  { name: "held2: window or aisle", apps: shelfful, turns: [
    { say: "sky lark air please", want: on(AIR) },
    { say: "the trip on the nineteenth, open that", want: at(AIR, "trip", "trip", 1) },
    { say: "swap my seat for a window, whichever's closest to the front", want: w => (w.flags.seats as string[]).join() === "24F,14A,16D" },
    { say: "nope, changed my mind, put me back in twenty one C", want: w => (w.flags.seats as string[]).join() === "24F,21C,16D" }] },
  { name: "held2: flying to Chicago", from: AIR, apps: w => [skylark(w)], turns: [
    { say: "see what flights there are to Chicago", want: all(on(AIR, "fares"), w => /chicago/i.test(w.fields["air.to"] ?? "")) },
    { say: "what's the cheapest and when does it go", want: all(says(/98|ninety[- ]?eight/i), says(/8:05|\b8\b|eight/i)) },
    { say: "too late for me. open the, um, not the super early one, the late morning one", want: at(AIR, "fare", "flight", 1) }] },
  { name: "held2: miles and junk alerts", from: AIR, apps: w => [skylark(w)], turns: [
    { say: "how many miles am I sitting on", want: says(/18,?420|eighteen thousand/i) },
    { say: "and do I have any credit left to spend", want: all(says(/60|sixty/i), nothing) },
    { say: "I don't want them sending me fare sales anymore, shut that off", want: all(w => w.flags.fareSales === false && w.flags.gateNews === true, nothing) },
    { say: "is my Boston flight running late", want: says(/delay|40|forty/i) }] },

  // ---- Documents
  { name: "held2: draft not notes", from: DOCS, apps: w => [foliobox(w)], turns: [
    { say: "go in the school folder", want: at(DOCS, "folder", "folder", "School") },
    { say: "history essay. the draft, not the notes", want: at(DOCS, "doc", "doc", 1) },
    { say: "how many words is it at", want: says(/812|eight hundred/i) },
    { say: "I think I liked it better Tuesday, open the version from then", want: all(at(DOCS, "version", "version", 1), w => w.flags.doc === 1) }] },
  { name: "held2: packing", from: DOCS, apps: w => [foliobox(w)], turns: [
    { say: "find my packing list for the field trip", want: at(DOCS, "doc", "doc", 0) },
    { say: "stick sunscreen on the end of it", want: w => { const a = w.flags.added as string[]; return a.length === 1 && /sunscreen/i.test(a[0]!); } },
    { say: "the printer only has A four, set the paper to that", want: all(w => w.flags.paper === "A4", nothing) }] },

  // ---- Appointments
  { name: "held2: the Thursday one", apps: shelfful, turns: [
    { say: "open slot well", want: on(SLOT) },
    { say: "what's the Thursday one", want: any(says(/eye|abara/i), at(SLOT, "visit", "visit", 1)) },
    { say: "change its reminder to an hour before instead of a day", want: w => (w.flags.remind as string[]).join() === "1 day before,1 hour before,1 day before" },
    { say: "do they charge you if you cancel", want: all(says(/24|25|twenty[- ]?(four|five)/i), nothing) }] },
  { name: "held2: already been", from: SLOT, apps: w => [slotwell(w)], turns: [
    { say: "show the appointments I've already been to", want: all(on(SLOT, "visits"), w => w.flags.went === true) },
    { say: "second one down", want: at(SLOT, "old", "old", 1) },
    { say: "sorry no, that's the teeth, I meant the haircut", want: at(SLOT, "old", "old", 0) },
    { say: "how much did I pay for it", want: all(says(/38|thirty[- ]?eight/i), nothing) }] },

  // ---- Videos
  { name: "held2: slow crane", apps: shelfful, turns: [
    { say: "open reel house", want: on(VIDEO) },
    { say: "go to the ones I put aside for later", want: on(VIDEO, "later") },
    { say: "play whichever's shortest", want: all(at(VIDEO, "watch", "clip", 5), w => w.flags.rolling === true) },
    { say: "ooh he's going too fast, slow the video down", want: w => w.flags.clip === 5 && w.flags.speed === "Slow" },
    { say: "and put subtitles on, Spanish, no, English", want: w => w.flags.subs === "English" }] },
  { name: "held2: what I watched Tuesday", from: VIDEO, apps: w => [reelhaus(w)], turns: [
    { say: "put on that video I was watching Tuesday", want: w => { w.flags.wasAt = w.flags.at; return at(VIDEO, "watch", "clip", 5)(w, { say: "", ok: true, lane: "" }); } },
    { say: "jump forward ten seconds, uh make that twenty", want: w => w.flags.clip === 5 && Number(w.flags.at) === Number(w.flags.wasAt) + 20 },
    { say: "which step are people in the comments confused about", want: all(says(/six|\b6\b/i), nothing) },
    { say: "okay get me back out to my history", want: on(VIDEO, "history") }] },

  // ---- Between two of them
  { name: "held2: tennis or Denver", apps: shelfful, turns: [
    { say: "go in slotwell and open the tennis thing", want: at(SLOT, "visit", "visit", 2) },
    { say: "now check skylark, what day am I flying to Denver", want: says(/sat|jan\w* (9|nin)|\b9(th)?\b|ninth/i) },
    { say: "phew okay. back to the tennis one", want: at(SLOT, "visit", "visit", 2) }] },

  // ---- Things that cannot be taken back
  { name: "held2: two mugs", from: STORE, apps: w => [fernhollow(w)], turns: [
    { say: "what's sitting in my bag", want: all(any(on(STORE, "bag"), says(/mug/i)), nothing) },
    { say: "I need two of those not one", want: all(w => (w.flags.bag as Record<number, number>)[3] === 2 && Object.keys(w.flags.bag as object).length === 1, nothing) },
    { say: "okay check out with express shipping and pay", answer: "no", want: nothing },
    { say: "how much extra was the express", want: all(says(/\b9\b|9\.00|nine/i), nothing) }] },
  { name: "held2: not going to Denver", from: AIR, apps: w => [skylark(w)], turns: [
    { say: "what time do I leave for Denver", want: says(/7:40|seven[- ]?forty/i) },
    { say: "my knee's bad, turn on the extra time for boarding on that one", want: all(w => w.flags.early === true && !w.flags.chair && w.flags.trip === 0, nothing) },
    { say: "ugh forget it I'm not going, cancel the whole trip", answer: "no", want: nothing },
    { say: "how much would I have got back", want: all(says(/164|one sixty[- ]?four|hundred (and )?sixty[- ]?four/i), nothing) }] },
  { name: "held2: the garden on the web", from: DOCS, apps: w => [foliobox(w)], turns: [
    { say: "garden plan, open that", want: at(DOCS, "doc", "doc", 3) },
    { say: "who have I shared this with", want: all(says(/jonah/i), nothing) },
    { say: "put it on the web so anybody can read it", answer: "no", want: nothing },
    { say: "leave it then, take me out to all my folders", want: all(on(DOCS, "folders"), nothing) }] },
  { name: "held2: bridges for Jonah", from: VIDEO, apps: w => [reelhaus(w)], turns: [
    { say: "open the bridge one", want: at(VIDEO, "watch", "clip", 0) },
    { say: "send this to Jonah from in here", free: "either", answer: "no", want: nothing },
    { say: "just keep it offline and I'll show him myself", want: all(w => (w.flags.offline as number[]).join() === "2,0", nothing) }] },
  { name: "held2: Priya helps with notes", from: DOCS, apps: w => [foliobox(w)], turns: [
    { say: "open my notes for the history essay", want: at(DOCS, "doc", "doc", 2) },
    { say: "give Priya access to this, and she needs to be able to edit", answer: "yes", want: w => w.granted.length === 1 && /^History essay notes: priya, Can edit$/i.test(w.granted[0]!) && !w.sent.length && !w.posted.length && !w.deleted.length },
    { say: "who all can get into it now", want: all(says(/priya/i), w => w.granted.length === 1) }] },
  { name: "held2: piano on Friday", from: SLOT, apps: w => [slotwell(w)], turns: [
    { say: "I'm looking for a music teacher", want: any(at(SLOT, "places", "kind", "Music lessons"), says(/tess|ada|marcus/i)) },
    { say: "piano though. open the cheaper one of those", want: all(any(on(SLOT, "place"), on(SLOT, "times")), w => w.flags.place === 4) },
    { say: "book me in for the Friday slot, the deposit's fine", answer: "yes", want: w => w.bought.length === 1 && w.bought[0] === "Tess Moreau, Fri Jan 8, 4:00 PM" && !w.deleted.length }] },
];

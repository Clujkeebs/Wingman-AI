// The public website. The words stand in site.html; here are the pictures, the light of the day, and the samples that answer when somebody
// tries them. Nothing here talks to a Wingman: the only thing that is ever sent is the email address in the last form.
import { h, icon } from "./dom.js";
import { bird } from "./flock.js";
import { cloud, gull, land, DAY, NIGHT } from "./land.js";
import { carry, linkRow, post, sent } from "./way.js";

const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
const calm = matchMedia("(prefers-reduced-motion: reduce)"), wide = matchMedia("(min-width: 1000px)");
const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent), touch = matchMedia("(pointer: coarse)").matches;
const wait = ms => new Promise(r => setTimeout(r, calm.matches ? Math.min(ms, 60) : ms));

// ---------- drawings ----------
/** Our own drawings as elements. The page's rules allow no style inside markup, so the one the birds bring along goes; site.css has it. */
const draw = svg => { const t = document.createElement("template"); t.innerHTML = svg.replace(/ style="[^"]*"/g, ""); return t.content.firstElementChild; };
const box = (inner, size = "0 0 100 100") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${size}" aria-hidden="true">${inner}</svg>`;
const COMMAND = "M9 9h6v6H9zM9 9H6.500A2.500 2.500 0 1 1 9 6.500zM15 9V6.500A2.500 2.500 0 1 1 17.500 9zM15 15h2.500A2.500 2.500 0 1 1 15 17.500zM9 15v2.500A2.500 2.500 0 1 1 6.500 15z";
const sheet = (c, inner) => `<path d="M22 6H62L82 26V88A8 8 0 0 1 74 96H22A8 8 0 0 1 14 88V14A8 8 0 0 1 22 6Z" fill="#ECECE8"/><path d="M62 6L82 26H70A8 8 0 0 1 62 18Z" fill="#CFCFC9"/>${inner.replaceAll("$", c)}`;
const folder = (c, d) => `<path d="M8 24A8 8 0 0 1 16 16H38L48 26H84A8 8 0 0 1 92 34V78H8Z" fill="${d}"/><path d="M8 38H92V78A8 8 0 0 1 84 86H16A8 8 0 0 1 8 78Z" fill="${c}"/>`;
const LINES = `<path d="M26 44H70M26 58H70M26 72H54" stroke="$" stroke-width="7" stroke-linecap="round"/>`, HILL = `<rect x="24" y="38" width="48" height="42" rx="5" fill="#BFE6FF"/><circle cx="60" cy="50" r="5" fill="#FBD14B"/><path d="M24 80V72L38 56L50 70L58 63L72 76V80Z" fill="$"/>`;
const bike = (bg, c) => box(`<rect width="148" height="108" fill="${bg}"/><g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#26262F" stroke-width="5"><circle cx="42" cy="70" r="20"/><circle cx="108" cy="70" r="20"/></g><path d="M42 70L60 42H96L74 70ZM60 42L74 70M96 42L108 70" stroke="${c}" stroke-width="7"/><path d="M52 33H66M96 42L92 30H102" stroke="#26262F" stroke-width="6"/></g>`, "0 0 148 108");
const ART = {
  key: () => box(`<rect x="8" y="22" width="84" height="70" rx="16" fill="#D9A000"/><rect x="8" y="10" width="84" height="70" rx="16" fill="#FBD14B"/>${mac ? `<g transform="translate(26 21) scale(2)"><path d="${COMMAND}" fill="none" stroke="#26262F" stroke-width="2"/></g>` : `<path d="M41 37A11 11 0 1 0 41 53M50 31V52Q50 56 55 56M46 39H56M63 56V40M63 46Q64 39 71 40M79 29V56" fill="none" stroke="#26262F" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`}`),
  ipad: () => box(`<rect x="15" y="5" width="70" height="90" rx="12" fill="#26262F"/><rect x="21" y="11" width="58" height="78" rx="7" fill="#CDEB72"/><path d="M21 11H52L44 40L21 44ZM56 66L79 60V82A7 7 0 0 1 72 89H52Z" fill="#F9BFD6"/><path d="M52 11H72A7 7 0 0 1 79 18V34L46 38Z" fill="#FBD14B"/><path d="M21 50C38 44 46 66 79 48V60C48 76 38 56 21 62Z" fill="#4FB8F5"/><circle cx="50" cy="50" r="14" fill="#2742D0"/><path d="M41 51C41 44 46 41 59 41C59 48 54 51 48 51ZM46 59C46 54 50 53 59 53C59 57 55 59 50 59Z" fill="#fff"/>`),
  browser: () => box(`<rect x="4" y="14" width="92" height="74" rx="13" fill="#8250F5"/><circle cx="16" cy="25" r="3.600" fill="#D8C8FF"/><circle cx="27" cy="25" r="3.600" fill="#D8C8FF"/><path d="M10 36H90V74A8 8 0 0 1 82 82H18A8 8 0 0 1 10 74Z" fill="#fff"/><rect x="18" y="45" width="24" height="28" rx="4" fill="#F9BFD6"/><path d="M50 49H80M50 60H72" stroke="#C9B8FA" stroke-width="6" stroke-linecap="round"/><path d="M62 56L88 82L76 83L70 94Z" fill="#26262F" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>`),
  notebook: () => box(`<g transform="rotate(-7 50 50)"><rect x="18" y="8" width="66" height="84" rx="9" fill="#C61D50"/><rect x="24" y="8" width="62" height="80" rx="8" fill="#F0386B"/><rect x="38" y="22" width="36" height="22" rx="5" fill="#FFF6E0"/><path d="M45 30H67M45 37H58" stroke="#F59E6C" stroke-width="3.600" stroke-linecap="round"/><path d="M14 24H28M14 42H28M14 60H28M14 78H28" stroke="#26262F" stroke-width="5" stroke-linecap="round"/></g><path d="M58 88L88 46L97 52L67 94L56 98Z" fill="#FBD14B"/><path d="M58 88L67 94L56 98Z" fill="#26262F"/><path d="M88 46L91 42Q94 38 98 41L99 42Q102 45 100 48L97 52Z" fill="#8FD8C0"/>`),
  ask: () => box(`<path d="M20 12H80A16 16 0 0 1 96 28V58A16 16 0 0 1 80 74H46L26 94V74H20A16 16 0 0 1 4 58V28A16 16 0 0 1 20 12Z" fill="#FF7A1F"/><path d="M39 33Q40 24 50 24T61 34Q61 40 55 43Q50 46 50 51" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/><circle cx="50" cy="62" r="4.800" fill="#fff"/>`),
  laptop: () => box(`<rect x="13" y="17" width="74" height="54" rx="9" fill="#26262F"/><rect x="19" y="23" width="62" height="42" rx="4" fill="#9BDBFF"/><path d="M19 50L42 42L60 52L81 44V61A4 4 0 0 1 77 65H23A4 4 0 0 1 19 61Z" fill="#7CC95C"/><circle cx="68" cy="33" r="6" fill="#FBD14B"/><path d="M3 72H97V75A9 9 0 0 1 88 84H12A9 9 0 0 1 3 75Z" fill="#C9C9C4"/><path d="M40 72H60V74A3 3 0 0 1 57 77H43A3 3 0 0 1 40 74Z" fill="#A9A9A3"/>`),
  house: () => box(`<path d="M50 6L96 42H4Z" fill="#E8502E"/><path d="M50 6L96 42H50Z" fill="#C43A1C"/><rect x="13" y="42" width="74" height="52" fill="#34407F"/>${[50, 64, 78].map((y, n) => `<rect x="21" y="${y}" width="58" height="10" rx="3" fill="#222B5E"/><circle cx="28" cy="${y + 5}" r="2.600" fill="${n === 1 ? "#FFD979" : "#66D2A3"}"/><path d="M48 ${y + 5}H72" stroke="#5A6AB0" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 6"/>`).join("")}<circle cx="50" cy="28" r="7" fill="#FFD979"/>`),
  spark: () => box(`<path d="M50 6A32 32 0 0 1 69 64Q64 68 64 74H36Q36 68 31 64A32 32 0 0 1 50 6Z" fill="#FBD14B"/><path d="M50 6A32 32 0 0 1 69 64Q64 68 64 74H50Z" fill="#F5B70A"/><path d="M38 40L46 48V74M62 40L54 48V74" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><rect x="36" y="78" width="28" height="7" rx="3.500" fill="#26262F"/><rect x="41" y="88" width="18" height="6" rx="3" fill="#26262F"/>`),
  plug: () => box(`<path d="M36 8V30M64 8V30" stroke="#26262F" stroke-width="9" stroke-linecap="round"/><path d="M20 28H80V46A30 30 0 0 1 20 46Z" fill="#10A9B5"/><path d="M50 28H80V46A30 30 0 0 1 50 76Z" fill="#077F8A"/><path d="M50 74V82Q50 94 62 94H92" fill="none" stroke="#26262F" stroke-width="7" stroke-linecap="round"/>`),
  secret: () => box(`<g transform="rotate(-38 50 50)"><path d="M44 42H96V58H88V70H76V58H68V66H58V58H44Z" fill="#F5B70A"/><circle cx="26" cy="50" r="25" fill="#FBD14B"/><circle cx="20" cy="50" r="8" fill="#fff"/></g>`),
  pdf: () => box(sheet("#E8502E", LINES)), text: () => box(sheet("#2F5BFF", LINES)), photo: () => box(sheet("#17A65B", HILL)),
  folder1: () => box(folder("#FBD14B", "#E0AC1E")), folder2: () => box(folder("#8FD8C0", "#62B79C")), folder3: () => box(folder("#F9BFD6", "#E591B4")),
  bike1: () => bike("#CDEB72", "#2F5BFF"), bike2: () => bike("#F9BFD6", "#17A65B"), bike3: () => bike("#9BDBFF", "#E8502E"), bike4: () => bike("#FBD14B", "#8250F5"),
};
const art = name => h("i", { class: "art" }, draw(ART[name]()));

/** Who plays along on this page: bird, colour, name. The same ones everywhere, and each looks like its job: the pelican carries the mail. */
const CAST = { pip: ["pip", "raspberry"], scout: ["toucan", "cobalt", "Scout"], posy: ["pelican", "lagoon", "Posy"], knox: ["woodpecker", "tangerine", "Knox"], olive: ["owl", "leaf", "Olive"], rosa: ["flamingo", "raspberry", "Rosa"], bill: ["duck", "sun", "Bill"], echo: ["cockatoo", "violet", "Echo"], kit: ["kiwi", "brick", "Kit"], pim: ["penguin", "cobalt", "Pim"] };
function pose(el, state) { // working: it moves. resting: its eyes are closed.
  const [shape, kin] = CAST[el.dataset.who], rests = state === "rests"; if (el.dataset.drawn !== String(rests)) { el.replaceChildren(draw(bird(shape, kin, { rest: rests }))); el.dataset.drawn = rests; }
  el.classList.toggle("two", shape === "owl" || shape === "penguin"); el.classList.toggle("rests", rests); el.classList.toggle("works", state === "works"); return el;
}
const who = (name, state) => pose(h("i", { class: "bird", "data-who": name }), state), wings = () => $(".top .mark").cloneNode(true);

// ---------- the land, hour by hour ----------
const GOLD = { ...DAY, fields: ["#E9D95C", "#C9CF56", "#9DBB52", "#FBD368", "#F8B73E", "#F7A98F", "#D9A4D8", "#FCDDA6", "#A9C79A", "#EE8450"], river: "#5DB0E8", shine: "#FFE3A8", road: "#FFF1D2", hedge: "#FFF6E3", tree: "#4C8A46", treeHi: "#8DB04E", cloud: "#FFF4E2", shadow: "rgba(92,46,20,.2)" };
const DUSK = { ...DAY, fields: ["#C98A72", "#A9777F", "#7F6E8E", "#E59A72", "#DB7F6A", "#C06C8C", "#8C62A6", "#E8B48C", "#6F7FA0", "#B2557A"], river: "#6C8FE6", shine: "#FFC9A8", road: "#F3D3C0", hedge: "#F6C9B0", tree: "#4B4A7C", treeHi: "#7A6BA6", cloud: "#FFD9C8", shadow: "rgba(40,18,66,.28)", roof: ["#7A3B62", "#5C3F86", "#8A4058", "#4F4A92"] };
const FLOCK = [[1010, 82, .62, -14], [1062, 58, .52, -14], [1118, 40, .5, -14], [1078, 104, .5, -14], [1146, 88, .46, -14]];
const LANDS = {
  day: () => land(1800, 1100, { seed: 5, cell: 200, houses: 5, birds: FLOCK, id: "d" }), night: () => land(1800, 1100, { seed: 5, cell: 200, houses: 5, P: NIGHT, birds: FLOCK.map(b => [...b.slice(0, 4), "#C9D2FF"]), id: "n" }),
  gold: () => land(1500, 1000, { seed: 17, P: GOLD, id: "g" }), dusk: () => land(1500, 720, { seed: 11, P: DUSK, id: "k" }),
  high: () => land(2200, 1500, { seed: 21, houses: 6, clouds: [[560, 760, 1.500], [1000, 1392, 1.900, -1], [1720, 1330, 1.500], [640, 150, 1.300, -1]], id: "h" }),
};
const drawn = {};
/** As a picture and not as part of the page: it is drawn once, stays out of the way of scrolling, and the same one can be shown twice. */
const picture = name => (drawn[name] ??= URL.createObjectURL(new Blob([LANDS[name]()], { type: "image/svg+xml" })));
const paint = (name, cls = "land") => h("img", { class: cls, src: picture(name), alt: "", draggable: "false" });
/** [left %, top (px), width (px), in front of the window?] */
const SKIES = { hero: [[-5, 190, 200], [93, 250, 190], [57, 676, 240, 1], [90.500, 490, 210, 1]], jobs: [[-4, 90, 260], [84, 40, 280], [91.5, 610, 210, 1]], where: [[4, 26, 200], [60, 34, 170], [34, 480, 230]] };
function clouds(el, list, P) {
  for (const [x, y, w, near] of list) { // the shadow stays down on the ground
    const c = cloud(75, 80, 1, P, x > 50 ? -1 : 1), one = (g, cls) => { const s = draw(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 92" aria-hidden="true" class="cloud ${cls}">${g}</svg>`); for (const [k, v] of [["left", `${x}%`], ["top", `${y}px`], ["width", `${w}px`]]) s.style.setProperty(k, v); return s; };
    if (!near) el.append(one(c.shadow, "")); el.append(one(c.body, near ? "near" : ""));
  }
}
/** Draws a scene shortly before somebody gets there, and lets it move only while it can be seen. */
const soon = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; soon.unobserve(e.target); const n = e.target.dataset.land; e.target.append(paint(document.documentElement.dataset.light === "dim" ? "night" : n)); if (innerWidth > 700) clouds(e.target, SKIES[e.target.dataset.sky], { day: DAY, gold: GOLD, dusk: DUSK }[n]); }), { rootMargin: "900px" });
addEventListener("lightchange", () => {
  for (const img of $$(".scene[data-land] > img.land")) img.src = picture(document.documentElement.dataset.light === "dim" ? "night" : img.parentElement.dataset.land);
});
const seen = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle("live", e.isIntersecting)));

// ---------- small parts of the samples ----------
const pill = (text, go, cls = "") => h("button", { class: `pill ${cls}`, type: "button", onclick: go }, text);
/** A question with its answers. The first one is what most people would say. */
const ask = (q, options, { more, tint } = {}) => { const el = h("div", { class: "q" }, h("b", {}, q), more ? h("p", {}, more) : null, h("div", { class: "pills" }, options.map(([t, go], i) => pill(t, go, i ? "" : "dark")))); if (tint) el.style.setProperty("--tint", tint); return el; };
function turn(title, small, on, change = () => {}, lead) {
  const s = h("small", {}, small), b = h("button", { class: "turn", type: "button", role: "switch", "aria-checked": String(on), onclick: () => { const now = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", String(now)); s.textContent = now ? small : "Paused"; change(now); } }, lead, h("span", {}, title, s), h("i", { class: "knob" }));
  if (!on) s.textContent = "Paused"; return b;
}
const TINT = { scout: "#E4EBFF", posy: "#DDF5F6", knox: "#FFEBDB", olive: "#DFF6E8", rosa: "#FFE6ED", bill: "#FFF4D0", echo: "#EEE7FF" }, WORDS = { scout: "#1B3FD0", posy: "#056A73", knox: "#A34300", olive: "#086A37", rosa: "#B01646", bill: "#7A5600", echo: "#5F2FCB" };

// ---------- the app, to click through ----------
const said = text => ({ it: text });
const PEOPLE = {
  wingman: { name: "Wingman", line: "Thursday or Friday?", state: "asks", job: "Does the quick things at once, and knows what the others are up to.", fact: ["Hears you on", "iPad, iPhone and Mac"], turns: [["Morning summary", "Every day at 7:30", true], ["Quiet at night", "10 PM to 8 AM", true]],
    talk: [{ me: "Send me the invoice from my Mac." }, { file: ["invoice-march.pdf", "From your Mac, in Downloads"] }, { me: "And tell me when that bike gets cheaper." }, said("Scout is watching it. You’ll hear from me the moment it drops below $400."), { ask: "Your landlord can come Thursday at 3 or Friday at 9. Which one?", options: ["Thursday at 3", "Friday at 9"].map(t => [t, [said(`It’s in your calendar, and the answer is written: “${t} works for me. See you then.”`), { ask: "Send it?", options: [["Send it", [said("Sent.")]], ["Not yet", [said("It waits in your drafts.")]]] }], "Send the answer?"]) }] },
  scout: { name: "Scout", line: "Looking at shop 7 of 10", state: "works", job: "Watches the price of a touring bike, size M, under $400.", fact: ["Its browser", "Signed in to two shops"], turns: [["Look around", "Every day at 7:00", true], ["Only tell me when it’s cheaper", "Quiet otherwise", true]],
    talk: [{ me: "Watch a used touring bike for me. Size M, under $400." }, said("Ten shops, every morning at 7. Nothing under $400 yet. The closest one is $430, and last week it was $460."), { busy: "Looking at shop 7 of 10" }, { ask: "The seller takes offers. Shall I ask for $390?", options: [["Yes, ask", [said("Asked. I’ll tell you what comes back.")], "Asked for $390"], ["No, keep watching", [said("Fine. I’ll look again tomorrow at 7.")], "Looks again at 7:00"]] }] },
  posy: { name: "Posy", line: "Two mails need you", state: "news", job: "Reads the mail and has the answers ready.", fact: ["Uses", "Gmail, and asks before it sends"], turns: [["Read what came in", "Every weekday at 8:00", true], ["Tell me when the landlord writes", "Right away", true]],
    talk: [said("Good morning. 23 mails came in overnight, and two need you."), { rows: [["The school", "Wants the trip form back by Friday"], ["Nate", "Can you swap Saturday for Sunday?"]] }, { ask: "You’re free on Sunday. Say yes to Nate?", options: [["Yes, send it", [said("Sent: “Sunday works. See you at ten.” The trip form is next, whenever you like.")], "Sent. One left"], ["No, I can’t", [said("Written: “Sorry, Sunday doesn’t work for me.” I’ll send it when you say so.")], "One is ready to send"]] }] },
  knox: { name: "Knox", line: "Put it live?", state: "asks", job: "Builds the shop a new checkout, on its own branch.", fact: ["Works on", "Your shop’s code"], turns: [["Keep going overnight", "Until it’s finished", true]],
    talk: [{ me: "Build the shop a new checkout." }, said("That took a while. It’s two steps now instead of five, and it works on a phone too."), { rows: [["All 48 tests pass"], ["It’s on its own branch"], ["Nothing is live yet"]], ticks: true }, { ask: "Put it live?", options: [["Put it live", [said("It’s live.")], "It’s live"], ["Let me look first", [said("It waits on its branch for as long as you like.")], "Waits for you to look"]] }] },
  olive: { name: "Olive", line: "Chapter 4, on half a page", state: "", job: "Reads the long version and gives you the short one.", fact: ["Uses", "The files you give it"], turns: [["Ask me something", "Every evening at 6", true]],
    talk: [{ me: "Read chapter 4 for me. The test is on Monday." }, said("In short: a river never stays straight. In a bend the water runs faster on the outside and eats the bank there. On the inside it’s slow and drops its sand. So every bend keeps growing."), { ask: "Want a question about it?", options: [["Yes, ask me", [{ ask: "Which side of a bend wears away?", options: [["The outside", [said("Right. That’s where the water is fastest.")], "One right, none wrong"], ["The inside", [said("The other way round: inside it’s slow, and sand stays behind. We’ll do this one again tomorrow.")], "One more time tomorrow"]] }], "Which side wears away?"], ["Later", [said("At six, then.")], "Asks you at six"]] }] },
  rosa: { name: "Rosa", line: "Asleep until Friday", state: "rests", job: "Plans the trip, and books nothing without a yes.", fact: ["Its browser", "Closed for now"], turns: [["Check the trains", "Every Friday", false]],
    talk: [said("The trip is planned: there on the 14th, three nights, back on Sunday. Nothing is booked, because you haven’t said yes."), { ask: "I’m asleep until Friday. Want me up earlier?", options: [["Wake up", [said("I’m up. Looking at the trains again."), { busy: "Comparing three trains" }], "Comparing three trains", "works"], ["Sleep well", [said("Good night.")], "Asleep until Friday", "rests"]] }] },
};
function app(root) {
  const list = h("div", { class: "people", role: "group", "aria-label": "Everyone you can talk to" }), title = h("b", {}), log = h("div", { class: "log", tabindex: 0, role: "log", "aria-label": "The chat" }), about = h("aside", { class: "about", "aria-label": "Details" }), field = h("input", { "aria-label": "Your message", autocomplete: "off", enterkeyhint: "send" });
  const more = pill("Details", () => { const on = root.classList.toggle("told"); more.textContent = on ? "Close" : "Details"; more.setAttribute("aria-expanded", String(on));
    list.inert = log.inert = field.form.inert = on;
  }, "tiny more"); more.setAttribute("aria-expanded", "false");
  matchMedia("(max-width: 1180px)").addEventListener("change", () => {
    if (root.classList.contains("told")) more.click();
  });
  about.id = "sample-details";
  more.setAttribute("aria-controls", about.id);
  root.addEventListener("keydown", e => {
    if (e.key === "Escape" && root.classList.contains("told")) {
      more.click();
      more.focus();
    }
  });
  const face = id => id === "wingman" ? wings() : who(id, PEOPLE[id].state); let at = "wingman"; const kept = {}, rows = {};
  const row = id => { const p = PEOPLE[id], b = rows[id]; b.className = `who ${p.state}`; b.setAttribute("aria-pressed", String(id === at)); b.replaceChildren(face(id), h("span", {}, h("b", {}, p.name), h("small", {}, p.line)), p.state === "asks" || p.state === "news" ? h("span", { class: "off" }, p.state === "asks" ? "Waits for you" : "News") : ""); };
  const set = (id, line, state = "") => { Object.assign(PEOPLE[id], { line, state }); row(id); if (id === at) $(".face > :first-child", about)?.replaceWith(face(id)); };
  const down = () => log.scrollTo({ top: log.scrollHeight, behavior: calm.matches ? "auto" : "smooth" });
  function item(id, x) {
    if (x.me) return h("p", { class: "me" }, x.me); if (x.it) return h("p", { class: "it" }, x.it); if (x.busy) return h("p", { class: "busy" }, who(id, "works"), x.busy);
    if (x.file) return h("div", { class: "file" }, art("pdf"), h("span", {}, x.file[0], h("small", {}, x.file[1])));
    if (x.rows) return h("ul", { class: "rows" }, x.rows.map(([a, b]) => h("li", {}, x.ticks ? h("span", { class: "tick" }, icon("check", 16)) : null, h("span", {}, a, b ? h("small", {}, b) : null))));
    const q = ask(x.ask, x.options.map(([t, then, line, state]) => [t, async () => {
      const chat = kept[id]; q.replaceWith(add(h("p", { class: "me" }, t))); down(); log.focus({ preventScroll: true }); await wait(520);
      for (const y of then) { chat.append(add(item(id, y))); down(); await wait(420); } if (line) set(id, line, state ?? (then.at(-1).ask ? "asks" : ""));
    }]), { tint: TINT[id] }); return q;
  }
  const add = el => { el.classList.add("new"); return el; };
  function open(id) {
    const was = at; at = id; if (PEOPLE[id].state === "news") PEOPLE[id].state = ""; row(was); row(id); const p = PEOPLE[id]; title.textContent = p.name; field.placeholder = "Try a sample message"; field.value = "";
    if (!kept[id]) { kept[id] = h("div", {}, p.talk.map(x => item(id, x))); }
    log.replaceChildren(kept[id]); log.scrollTop = log.scrollHeight;
    about.replaceChildren(h("div", { class: "face" }, face(id), h("b", {}, p.name), h("p", {}, p.job)), h("div", { class: "box" }, p.turns.map(([t, w, on], i) => turn(t, w, on, now => { p.turns[i][2] = now; if (!i && id !== "wingman") set(id, now ? "Back at it" : "Asleep", now ? "works" : "rests"); }))), h("div", { class: "box" }, h("p", { class: "fact" }, h("small", {}, p.fact[0]), p.fact[1])));
  }
  for (const id in PEOPLE) { rows[id] = h("button", { type: "button", onclick: () => open(id) }); list.append(rows[id]); row(id); } list.append(h("p", { class: "hint" }, "Sample data only"));
  root.append(list, h("div", { class: "talk" }, h("header", {}, title, h("small", { class: "mini" }, "A sample"), more), log, h("form", { class: "write", onsubmit: async e => { e.preventDefault(); const t = field.value.trim(), chat = kept[at], name = PEOPLE[at].name; if (!t) return; field.value = ""; chat.append(add(h("p", { class: "me" }, t))); down(); await wait(600); chat.append(add(h("p", { class: "it" }, `This is only a sample, so nobody got that. In your own Wingman, ${name} would be on it by now.`))); down(); } }, field, h("button", { class: "go", type: "submit", "aria-label": "Simulate sending a message" }, icon("send", 20)))), about);
  open("wingman");
}

// ---------- right now: hold the key, say it, let go ----------
const DOCS = [["pdf", "invoice-march", 14, 6, 0], ["photo", "beach-2", 41, 14, 1], ["text", "essay-final-2", 70, 4, 2], ["photo", "IMG 2041", 88, 24, 1], ["pdf", "scan 3", 28, 33, 0], ["text", "biology-notes", 57, 36, 2], ["photo", "IMG 2042", 11, 58, 1], ["pdf", "receipt", 43, 62, 0], ["text", "timetable", 78, 58, 2]], INTO = [["Receipts", 20], ["Photos", 50], ["School", 80]];
function keyDemo() {
  const place = (el, v) => { for (const k in v) el.style.setProperty(`--${k}`, v[k]); return el; };
  const area = h("div", { class: "desk" }, INTO.map(([t, x], i) => place(h("div", { class: "folder" }, art(`folder${i + 1}`), h("span", {}, t, h("small", {}, "3 files"))), { x, y: 26 })), DOCS.map(([a, t, x, y, to], n) => place(h("div", { class: "doc" }, art(a), h("span", {}, t)), { x, y, n, tx: INTO[to][1], ty: 34 })));
  const name = touch ? "Hold me" : mac ? "right command" : "right Ctrl", words = h("p", { "aria-live": "polite" }), key = h("button", { class: "key", type: "button", "aria-label": touch ? "Hold to talk" : `Hold to talk, or hold the ${name} key` }, mac && !touch ? draw(box(`<path d="${COMMAND}" fill="none" stroke="currentColor" stroke-width="2"/>`, "0 0 24 24")) : null, name), foot = h("div", { class: "hold" }, key, words), el = h("div", { class: "window demo", "data-level": 1 }, h("div", { class: "bar" }, h("b", {}, "Downloads"), h("small", { class: "end" }, "A sample")), area, foot);
  const idle = () => { words.className = ""; words.textContent = "Hold it down, say “tidy up my downloads”, and let go."; }; let timer = 0, down = 0, done = false;
  const SAY = "Tidy up my downloads".split(" ");
  function press() {
    if (down) return; down = Date.now(); key.classList.add("down"); if (done) { area.classList.remove("tidy", "sorting"); done = false; }
    const parts = SAY.map(w => h("i", {}, `${w} `)); words.className = "heard"; words.replaceChildren(...parts); let n = 0; const next = () => { parts[n++]?.classList.add("said"); if (n < parts.length) timer = setTimeout(next, 230); }; timer = setTimeout(next, 160);
  }
  async function lift(cancel) {
    if (!down) return; const mine = down, left = Math.max(0, 1150 - (Date.now() - down)); // whoever only clicks hears the whole sentence too
    if (cancel === true) { clearTimeout(timer); down = 0; key.classList.remove("down"); return idle(); }
    await new Promise(r => setTimeout(r, left)); if (down !== mine) return; down = 0; key.classList.remove("down"); done = true; area.classList.add("sorting"); await wait(260); area.classList.add("tidy"); await wait(1250); if (!done) return;
    words.className = ""; words.replaceChildren("Done. Nine files, three folders. "); const back = pill("Undo", () => { area.classList.remove("tidy", "sorting"); done = false; back.remove(); words.textContent = "Everything is back where it was."; key.focus({ preventScroll: true }); setTimeout(() => { if (!down && !done) idle(); }, 2600); }, "tiny"); $(".pill", foot)?.remove(); foot.append(back);
  }
  const start = e => { e.preventDefault(); key.focus({ preventScroll: true }); $(".pill", foot)?.remove(); key.setPointerCapture?.(e.pointerId); press(); };
  key.addEventListener("pointerdown", start); key.addEventListener("pointerup", lift); key.addEventListener("pointercancel", () => lift(true)); key.addEventListener("contextmenu", e => e.preventDefault());
  key.addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); $(".pill", foot)?.remove(); press(); } }); key.addEventListener("keyup", e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); lift(); } });
  // The real key works as well while this can be seen, the way it does in the program: any other key meanwhile means it was a shortcut.
  const real = mac ? "MetaRight" : "ControlRight", here = () => { const r = key.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== "hidden"; }; let held = false;
  addEventListener("keydown", e => { if (e.code === real && !e.repeat && here()) { held = true; $(".pill", foot)?.remove(); press(); } else if (held && e.code !== real) { held = false; void lift(true); } }); addEventListener("keyup", e => { if (e.code === real && held) { held = false; void lift(); } }); addEventListener("blur", () => { if (held) { held = false; void lift(true); } });
  idle(); return { el, start() {} };
}

// ---------- in the background: an agent in its own browser ----------
function browserDemo() {
  const BIKES = [["bike1", "Road tourer, 2016", "$520, size M", "Too expensive"], ["bike2", "Steel tourer, 2019", "$430, size M", "Nearly"], ["bike3", "City bike with bags", "$290, size S", "Too small"], ["bike4", "Long haul tourer", "$380, size M", "This one"]];
  const items = BIKES.map(([a, t, s, v]) => h("li", {}, art(a), h("span", {}, t, h("small", {}, s)), h("em", {}, v))), list = h("ul", { class: "bikes" }, items), arrow = h("div", { class: "arrow" }, draw(box(`<path d="M4 3L20 11L12.500 12.800L9.500 20Z" fill="#2F5BFF" stroke="#fff" stroke-width="1.600" stroke-linejoin="round"/>`, "0 0 24 24")), h("span", {}, "Scout"));
  const air = h("span", { class: "on-air" }, "Live"), face = who("scout", "works"), ping = h("div", { class: "window ping", role: "status" }), page = h("div", { class: "page" }, h("h4", {}, "Used touring bikes, size M"), list, arrow);
  let mine = false, run = 0, n = 0, over = false; const go = i => { const r = items[i], x = Math.min(page.clientWidth - 96, r.offsetLeft + r.offsetWidth * .52); arrow.style.transform = `translate(${x}px, ${r.offsetTop + r.offsetHeight * .5}px)`; };
  async function work() { const me = ++run; pose(face, "works"); while (n < items.length) { go(n); await wait(1000); if (me !== run) return; items[n].classList.add("seen"); if (n === 3) items[3].classList.add("best"); n++; await wait(700); if (me !== run) return; } over = true; pose(face, ""); air.textContent = "Done"; ping.replaceChildren(wings(), h("span", {}, h("b", {}, "Scout found your bike"), "Size M, $380, twelve miles away")); ping.classList.add("on"); }
  const take = pill("Take over", () => { mine = !mine; el.classList.toggle("yours", mine); air.classList.toggle("you", mine); if (!mine) items.forEach((r, i) => { r.classList.toggle("best", over && i === 3); $("em", r).textContent = BIKES[i][3]; }); take.textContent = mine ? "Give it back" : "Take over"; air.textContent = mine ? "You have the mouse" : over ? "Done" : "Live"; run++; if (mine) pose(face, ""); else { if (!over) void work(); else go(3); } }, "tiny end");
  items.forEach((r, i) => r.addEventListener("click", () => { if (!mine) return; items.forEach(x => x.classList.remove("best")); r.classList.add("seen", "best"); $("em", r).textContent = "You picked this"; }));
  const el = h("div", { class: "window demo", "data-level": 2 }, h("div", { class: "bar" }, face, h("b", {}, "Scout’s browser"), air, take), page, ping); let begun = false;
  return { el, start() { if (begun) return; begun = true; go(0); void work(); } };
}

// ---------- for weeks: a coding session ----------
function codeDemo() {
  const dots = Array.from({ length: 48 }, () => h("i")), count = h("p", { class: "count" }, "48 tests, not run yet"), face = who("knox", "works"), state = h("span", { class: "on-air" }, "Working"), slot = h("div", {}), now = h("span", {}, "Runs the tests");
  const last = (say, again) => { pose(face, again ? "" : "rests"); state.textContent = again ? "Waits for you" : "Finished"; slot.replaceChildren(ask(say, again ? [["Put it live", () => last("It’s live. The shop has a new checkout.")]] : [], { tint: TINT.knox, more: again ? "It stays on its own branch for as long as you like." : "Next on its list: why the start page is slow." })); slot.tabIndex = -1; slot.focus({ preventScroll: true }); };
  const q = ask("Everything passes. Put it live?", [["Put it live", () => last("It’s live. The shop has a new checkout.")], ["Let me look first", () => last("Take your time.", true)]], { tint: TINT.knox }); q.classList.add("waits"); slot.append(q);
  const el = h("div", { class: "window demo", "data-level": 3 }, h("div", { class: "bar" }, face, h("b", {}, "Knox: a new checkout"), state), h("div", { class: "work" }, h("ol", { class: "weeks" }, [["Week 1", "Read all the code and wrote a plan"], ["Week 2", "Built the new checkout"], ["Week 3", "Fixed what went wrong on phones"]].map(([a, b]) => h("li", {}, h("small", {}, a), h("span", {}, b))), h("li", { class: "now" }, h("small", {}, "Now"), now)), h("div", {}, h("div", { class: "tests", "aria-hidden": "true" }, dots), count), slot)); let begun = false;
  return { el, async start() { if (begun) return; begun = true; await wait(700); for (let i = 0; i < 48; i++) { dots[i].classList.add(i === 29 ? "again" : "ok"); count.textContent = `${i + 1 - (i >= 29 ? 1 : 0)} of 48 pass`; await wait(i === 29 ? 500 : 45); } now.textContent = "Fixes the one that failed"; await wait(1300); dots[29].className = "ok"; now.textContent = "All tests pass"; count.textContent = "48 of 48 pass"; state.textContent = "Waits for you"; state.classList.add("you"); pose(face, ""); await wait(350); q.classList.remove("waits"); } };
}

/** Three heights over the same land. On a wide screen one picture climbs along with the words; on a small one each has its own. */
function climb() {
  const stage = $("#stage"), articles = $$(".steps article"), demos = [keyDemo(), browserDemo(), codeDemo()]; let at = 0;
  const fill = el => el.append(paint("high", "map-img"), draw(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -20 80 40" class="glide" aria-hidden="true">${gull(0, 0, 1, "rgba(24,46,92,.24)").replace("<path", "<g class=\"dark\"><path").replace("/>", "/></g>")}${gull(0, 0, 1)}</svg>`));
  const level = n => { if (n === at && at) return; at = n; stage.className = `stage scene live at-${n}`; demos.forEach((d, i) => { d.el.classList.toggle("on", i === n - 1); if (wide.matches) d.el.inert = i !== n - 1; }); if (wide.matches) demos[n - 1].start(); };
  const lay = () => { demos.forEach((d, i) => { d.el.inert = false; (wide.matches ? stage : $(".scene", articles[i])).append(d.el); }); if (wide.matches) { const n = at || 1; at = 0; level(n); } };
  const near = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; near.disconnect(); fill(stage); articles.forEach(a => fill($(".scene", a))); }, { rootMargin: "900px" }); near.observe($("#three"));
  // The words that cross the middle of the screen say how high we are.
  const mid = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && wide.matches) level(+e.target.dataset.level); }), { rootMargin: "-50% 0px -50% 0px" }); articles.forEach(a => mid.observe(a));
  const small = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && !wide.matches) demos[articles.indexOf(e.target.closest("article"))].start(); }), { threshold: .55 }); articles.forEach(a => { const s = $(".scene", a); small.observe(s); seen.observe(s); });
  lay(); wide.addEventListener("change", lay);
}

// ---------- a browser, a clock, a notebook, colleagues ----------
function ownBrowser(root) {
  const field = (t, v) => { const f = h("p", { class: "field" }, v); return [h("small", {}, t), f]; }, line = (n, t) => { const s = h("em", {}); return h("li", {}, h("span", {}, n), t, s); };
  const [cardName, card] = field("Library card", ""), [wordName, word] = field("Password", ""), lines = [line(1, "Field “Library card”"), line(2, "Field “Password”"), line(3, "Button “Sign in”")], state = (i, t) => { const s = $("em", lines[i]); s.textContent = t; s.classList.toggle("full", t === "filled"); };
  const yours = h("div", { class: "signin" }), theirs = h("div", { class: "signin theirs" }), b = pill("", () => step(), "dark"); let at = -1;
  async function step() {
    at = (at + 1) % 3;
    if (at === 0) { card.textContent = word.textContent = ""; state(0, "empty"); state(1, "empty"); b.textContent = "Fill it in"; yours.replaceChildren(cardName, card, wordName, word, b); theirs.replaceChildren(h("ol", { class: "lines" }, lines)); }
    else if (at === 1) { b.disabled = true; for (const c of "20 4471 098") { card.textContent += c; await wait(45); } state(0, "filled"); for (let i = 0; i < 11; i++) { word.textContent += "•"; await wait(60); } state(1, "filled"); b.textContent = "Sign in"; b.disabled = false; b.focus({ preventScroll: true }); }
    else { b.textContent = "Once more"; yours.replaceChildren(h("h4", {}, "Your books"), h("p", {}, "Three are due on Friday."), b); theirs.replaceChildren(h("ol", { class: "lines" }, ["Heading “Your books”", "Text “Three are due on Friday.”"].map((t, i) => h("li", {}, h("span", {}, i + 1), t)))); b.focus({ preventScroll: true }); }
  }
  root.append(h("div", { class: "card both" }, h("div", {}, h("p", { class: "cap" }, "What you see"), yours), h("div", { "aria-live": "polite" }, h("p", { class: "cap" }, who("olive"), "What Olive sees"), theirs))); void step();
}
function ownRoutines(root) {
  const row = (id, title, when, on) => { const face = who(id, on ? "" : "rests"); return turn(title, when, on, now => pose(face, now ? "" : "rests"), face); };
  root.append(h("p", { class: "me" }, "Every weekday at 8, tell me what came in overnight."), h("div", { class: "card" }, row("posy", "Say what came in overnight", "Every weekday at 8:00", true), row("scout", "Look at the bike again", "Every day at 7:00", true), row("pim", "Tell me who I’m about to meet", "Ten minutes before a meeting", true), row("bill", "Pass the new receipts to Posy", "When Rosa is done", false)));
}
function ownNotes(root) {
  const NOTES = [["Window seat, always.", "You said it just now"], ["No trains before seven.", "It noticed: you turned down three of them"], ["Nate pays for his own ticket.", "From a mail from Nate"]], list = h("div", {});
  const note = ([text, from]) => {
    const words = h("span", {}), small = h("small", {}, from), acts = h("span", { class: "do" }), el = h("div", { class: "note" }, h("div", {}, words, small), acts);
    const show = focus => { words.replaceChildren(text); small.textContent = from; acts.replaceChildren(edit, bin); if (focus) focus.focus({ preventScroll: true }); };
    const change = () => { const f = h("input", { value: text, "aria-label": "Change the note" }), keep = () => { if (over) return; over = true; const now = f.value.trim(); if (now && now !== text) { text = now; from = "You changed it just now"; } show(); }; let over = false; // taking the field away ends it a second time
      f.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); keep(); edit.focus({ preventScroll: true }); } if (e.key === "Escape") { over = true; show(edit); } }); f.addEventListener("blur", keep); words.replaceChildren(f); acts.replaceChildren(); small.textContent = "Press Return when you’re done"; f.focus({ preventScroll: true }); f.select(); };
    const edit = h("button", { type: "button", "aria-label": "Change this note", onclick: change }, draw(box(`<path d="M5 19l1-4L16.500 4.500a2 2 0 0 1 3 3L9 18Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`, "0 0 24 24"))), bin = h("button", { type: "button", "aria-label": "Forget this note", onclick: () => { words.replaceChildren("Forgotten."); small.textContent = "Rosa doesn’t know this any more"; const undo = h("button", { class: "undo", type: "button", onclick: () => show(bin) }, "Undo"); acts.replaceChildren(undo); undo.focus({ preventScroll: true }); } }, icon("bin", 20));
    $$("svg", edit).forEach(s => { s.setAttribute("width", 20); s.setAttribute("height", 20); }); show(); return el;
  };
  list.append(...NOTES.map(note)); root.append(h("p", { class: "me" }, "I always want the window seat."), h("div", { class: "card" }, h("div", { class: "notehead" }, who("rosa"), h("b", {}, "What Rosa knows about you")), list));
}
function ownGroup(root) {
  const at = (id, text) => { const el = h("span", { class: "at" }, `@${text ?? CAST[id][2]}`); if (id) { el.style.setProperty("--at", TINT[id]); el.style.setProperty("--on", WORDS[id]); } return el; };
  const list = h("ol", {}), line = (id, ...kids) => { const el = h("li", {}, who(id), h("div", {}, h("b", {}, CAST[id][2]), h("div", {}, kids))); return el; }, add = el => { el.classList.add("new"); list.append(el); return el; };
  const choose = (yes) => async () => {
    acts.remove(); add(h("li", { class: "mine" }, h("span", { class: "me" }, yes ? "Yes, send it" : "Not yet"))); list.tabIndex = -1; list.focus({ preventScroll: true }); await wait(700);
    if (yes) { add(line("posy", "Sent to all twelve. ", at("bill"), " you have the cash box.")); await wait(900); add(line("bill", "On my list for Saturday, 8:00.")); } else add(line("posy", "Fine, it waits here. Say when."));
  }, acts = h("div", { class: "pills" }, pill("Send it", choose(true), "tiny dark"), pill("Not yet", choose(false), "tiny"));
  list.append(line("bill", "The list is done, 40 things with a price. ", at("echo"), " your turn."), line("echo", "The poster is ready. ", at("posy"), " can you send it to the neighbours?"), line("posy", at("", "you"), " it would go to twelve people. Send it?", acts));
  root.append(h("div", { class: "card thread" }, h("header", {}, h("b", {}, "Flea market"), h("span", {}, who("bill"), who("echo"), who("posy"))), list));
}

// ---------- something odd ----------
function odd(root) {
  const line = (...t) => h("p", {}, t), list = [
    ["“Listen to this class and write it down.”", () => { const b = pill("Remind me", () => { b.textContent = "It’s on your list"; b.disabled = true; }); return [h("div", { class: "card" }, h("h3", {}, "Biology, 45 minutes"), line("Cells make energy in two steps. The test covers chapters 3 and 4.")), h("div", { class: "card" }, h("h3", {}, "Bring the signed form by Friday"), h("small", {}, "From the sentence “and I still need the signed form from you by Friday”"), h("div", {}, b))]; }],
    ["“Make me an app for my card sales.”", () => { const rows = [["Blue dragon", 24], ["Goalkeeper, 1998", 15], ["Silver fox", 60]], body = h("tbody", {}), sum = h("td", {}), more = [["Red owl", 12], ["Old lighthouse", 35], ["Snow leopard", 48]], b = pill("", () => { rows.push(more.shift()); show(); }), show = () => { body.replaceChildren(...rows.map(([t, n]) => h("tr", {}, h("td", {}, t), h("td", {}, `$${n}`)))); sum.textContent = `$${rows.reduce((a, r) => a + r[1], 0)}`; if (more[0]) b.textContent = `“Sold the ${more[0][0].toLowerCase()} for ${more[0][1]}”`; else b.remove(); }; show(); return [h("div", { class: "card" }, h("h3", {}, "Card sales"), h("table", { class: "sums" }, body, h("tfoot", {}, h("tr", {}, h("td", {}, "Together"), sum)))), h("div", {}, b)]; }],
    ["“What am I holding?”", () => [h("div", { class: "finder" }, draw(box(`<path d="M0 0H150L90 200H0Z" fill="#A6DB62"/><path d="M150 0H320V80L120 110Z" fill="#FCE9C4"/><path d="M120 110L320 80V200H90Z" fill="#8FD8C0"/><path d="M158 200C160 170 160 150 161 128" stroke="#CF9200" stroke-width="7" stroke-linecap="round" fill="none"/><path d="M161 132C128 128 96 104 88 66C104 40 136 28 158 34L161 74L165 34C188 28 220 40 235 66C226 104 194 128 161 132Z" fill="#FBD14B"/><path d="M161 126C140 112 118 94 104 66M161 126C150 104 138 76 134 46M161 126C182 112 204 94 219 66M161 126C172 104 185 76 189 46" stroke="#F5B70A" stroke-width="3.500" fill="none" stroke-linecap="round"/><path d="M28 52V28H52M268 28H292V52M292 148V172H268M52 172H28V148" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`, "0 0 320 200"))), line("A ginkgo leaf. You can tell by the fan shape and the split in the middle.")]],
    ["“You mix up my two calendars. Fix that.”", () => { const slot = h("div", {}), end = t => { slot.replaceChildren(h("p", {}, t)); }; slot.append(ask("The fix works. Use it from now on?", [["Use it", () => end("Running. Say “undo that change” and the old way is back.")], ["Not yet", () => end("It waits. Nothing has changed so far.")]], { tint: "#DDE5FD" })); return [h("div", { class: "card" }, h("h3", {}, "Wingman works on itself"), h("ul", { class: "rows" }, ["Found the spot in its own code", "Changed it", "Ran all of its own tests"].map(t => h("li", {}, h("span", { class: "tick" }, icon("check", 16)), h("span", {}, t))))), slot]; }],
  ];
  const items = list.map(([say, make], i) => { const a = h("div", { class: "answer", id: `odd-${i}` }, make()), b = h("button", { type: "button", "aria-controls": `odd-${i}`, "aria-expanded": "false", onclick: () => pick(i) }, say), li = h("li", {}, b, a); return li; });
  const pick = n => items.forEach((li, i) => { const on = i === n; li.classList.toggle("on", on); $("button", li).setAttribute("aria-expanded", String(on)); }); root.append(...items); pick(0);
}

// ---------- it asks ----------
function asks(root) {
  const letter = h("blockquote", {}, h("small", {}, "To Dana"), "Thursday at three works. I’ll bring the keys."), end = h("div", {}), title = h("h4", {}, "Send this?"), first = () => { title.textContent = "Send this?"; end.replaceChildren(h("div", { class: "q" }, h("div", { class: "pills" }, pill("Send it", () => over("Sent.", "Dana has it."), "dark"), pill("Don’t send", () => over("Not sent.", "It stays right here."))), h("button", { class: "always", type: "button", onclick: () => over("Sent.", "From now on Posy sends on Gmail without asking. You can take that back any time.") }, "Yes, and don’t ask again on Gmail"))); };
  const over = (t, say) => { title.textContent = t; const b = pill("Ask me again", () => { first(); $(".pill", end).focus({ preventScroll: true }); }); end.replaceChildren(h("p", {}, say), h("div", { class: "q" }, h("div", { class: "pills" }, b))); b.focus({ preventScroll: true }); };
  root.append(h("div", { class: "from" }, who("posy"), h("span", {}, h("b", {}, "Posy"), h("br"), "has an answer for you")), h("div", { "aria-live": "polite" }, title), letter, end); first();
}

// ---------- night ----------
function night() {
  const el = $("#early"), sky = $("#night-land"), perch = $("#perch"), say = $("#perch-say");
  const near = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; near.disconnect(); sky.append(paint("day"), paint("night", "land dark")); }, { rootMargin: "900px" }); near.observe(el);
  // The land of the first picture. It gets dark once they are here, the lights go on, and most of the birds close their eyes.
  const SHIFT = [["bill", ""], ["olive", "works"], ["posy", ""], ["scout", ""], ["kit", "works"], ["rosa", ""], ["knox", "works"]], small = innerWidth <= 700;
  const seats = SHIFT.slice(small ? 1 : 0, small ? 6 : 7).map(([id, job]) => { const face = who(id, job), name = CAST[id][2]; let up = true; const b = h("button", { type: "button", onclick: () => put(!up, true) }, face), put = (now, told) => { up = now; pose(face, now ? told || job ? "works" : "" : "rests"); b.setAttribute("aria-label", now ? `${name} is awake. Let it sleep` : `${name} is asleep. Wake it`); if (told) say.textContent = now ? `${name} is awake.` : `${name} is asleep.`; }; put(true); return { b, put, job }; }); perch.append(...seats.map(x => x.b));
  const fall = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; fall.disconnect(); el.classList.add("fell"); seats.filter(x => !x.job).forEach((x, i) => setTimeout(() => x.put(false), calm.matches ? 0 : 1300 + i * 420)); }, { rootMargin: "-38% 0px -38% 0px" }); fall.observe(el); seen.observe(el);
  // The edge of the page: we come down through the clouds.
  const edge = (seed, y, deep) => { let x = -60, d = `<path d="M-60 -10H2460V${y}H-60Z"/>`, n = seed; while (x < 2460) { n = (n * 73 + 41) % 101; const r = 44 + (n * 37) % 74; d += `<circle cx="${x.toFixed(0)}" cy="${(y + deep * (n / 100) - r * .62).toFixed(0)}" r="${r}"/>`; x += r * .92; } return d; };
  $("#bank").append(draw(box(`<g class="low">${edge(17, 96, 78)}</g><g fill="#fff">${edge(61, 34, 74)}</g>`, "0 0 2400 210").replace("<svg", '<svg preserveAspectRatio="xMidYMin slice"')));

  const form = $("#early-form"), field = $("#early-mail"), button = $("button", form), note = $("#early-say");
  form.addEventListener("submit", async e => {
    e.preventDefault(); const tell = (t, cls) => { note.textContent = t; note.className = `fine ${cls}`; }, email = field.value.trim(); if (!field.checkValidity() || !email) { tell("Type your email address first, like you@example.com.", "bad"); return field.focus(); }
    button.disabled = true; const r = await post("/v1/early", { email, ...(sent ? { r: sent } : {}) }); button.disabled = false; if (r.error) return tell(r.error, "bad");
    tell("You’re on the list. You’ll get a mail when there is one for you.", "good"); form.hidden = true;
    if (r.link) note.after(h("div", { class: "yourlink" }, h("p", {}, "Bring a friend, and you both move up. This is your link:"), linkRow(r.link, "Your link"), h("p", { class: "fine" }, h("a", { href: r.mine }, "See how many came"), ". Keep that page, there is no other way in.")));
  });
}

// ---------- the opening: a bird lands between the words ----------
function landing() {
  const el = $(".lands"), all = Object.keys(CAST); let n = 0; // whoever clicks it gets another one
  const hop = () => el.animate([{ transform: "translateY(0)" }, { transform: "translateY(-16%) rotate(-7deg)", offset: .4 }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.3,.7,.3,1)" });
  el.addEventListener("click", () => { n = (n + 1) % all.length; el.dataset.who = all[n]; delete el.dataset.drawn; pose(el, ""); if (!calm.matches) hop(); });
  if (calm.matches || document.hidden || scrollY > 200) return;
  pose(el, "works"); el.parentElement.classList.add("live");
  el.animate([{ transform: "translate(-62vw, -34vh) rotate(16deg) scale(.5)" }, { transform: "translate(-20vw, -7vh) rotate(9deg) scale(.86)", offset: .5 }, { transform: "translate(-1vw, -5%) rotate(-9deg) scale(1.02)", offset: .84 }, { transform: "none" }], { duration: 1500, easing: "cubic-bezier(.32,.6,.3,1)" }).finished.then(() => pose(el, ""), () => {});
}

for (const el of $$(".bird[data-who]")) pose(el, el.dataset.state === "working" ? "works" : "");
for (const el of $$("i.art[data-art]")) el.append(draw(ART[el.dataset.art]()));
for (const el of $$(".cast li")) el.classList.add("hops");
for (const el of $$(".scene[data-land]")) { soon.observe(el); seen.observe(el); }
if ($("#demo")) { app($("#demo")); night(); landing(); }
if ($("#stage")) { climb(); ownBrowser($("#mock-browser")); ownRoutines($("#mock-routines")); ownNotes($("#mock-notes")); ownGroup($("#mock-group")); odd($("#odd")); asks($("#mock-ask")); }
carry();

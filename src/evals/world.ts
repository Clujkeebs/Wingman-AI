// A simulated iPad with whole apps in it: screens lead to other screens, and buying, sending and deleting leave a
// trace. Conversations run against it through the real router, rules, gate and agent (converse.ts).
// Nothing in here is known to the brain: it sees only the same accessibility tree a real iPad gives.
import { FakeIpad } from "../ictrl/fake-runner.js";

export interface El { kind: string; label: string; value?: string; id?: string; x: number; y: number; w: number; h: number; onTap?: () => void; onType?: (t: string) => void; onReturn?: () => void }
type Draw = () => El[];
export interface AppDef { bundle: string; name: string; start: string; screens: Record<string, Draw>; /** Built in the store list, but not on this iPad. */ missing?: boolean }

const W = 1180, H = 820;
/** Rows down the page, `kind` Cell unless said otherwise. */
export const rows = (items: [string, (() => void)?][], opts: { x?: number; y?: number; w?: number; h?: number; kind?: string } = {}): El[] =>
  items.map(([label, onTap], i) => ({ kind: opts.kind ?? "Cell", label, x: opts.x ?? 0, y: (opts.y ?? 120) + i * (opts.h ?? 64), w: opts.w ?? W, h: (opts.h ?? 64) - 2, onTap }));
export const text = (label: string, x: number, y: number, w = 400, h = 24): El => ({ kind: "StaticText", label, x, y, w, h });
export const button = (label: string, x: number, y: number, onTap?: () => void, w = 120, h = 44): El => ({ kind: "Button", label, x, y, w, h, onTap });
/** One of a few choices: the chosen one says so, as iOS does. */
export const pick = (label: string, on: boolean, x: number, y: number, onTap: () => void): El => ({ ...button(label, x, y, onTap), value: on ? "Selected" : "" });
export const tabs = (items: [string, () => void][]): El[] => items.map(([label, onTap], i) => ({ kind: "Button", label, x: 40 + i * 220, y: 760, w: 180, h: 50, onTap }));

export class World extends FakeIpad {
  /** What happened for good. Only these prove that something was really done. */
  bought: string[] = []; sent: { to: string; text: string; via: string }[] = []; deleted: string[] = []; granted: string[] = []; posted: string[] = []; opened: string[] = [];
  /** The screen each app is on, and how it got there. */
  at: Record<string, string> = {}; trail: Record<string, string[]> = {};
  fields: Record<string, string> = {}; focus = ""; flags: Record<string, unknown> = {};
  scrolls = 0;
  defs: AppDef[] = [];
  constructor() { super(); this.tags = ["tap_points", "wingman-lean"]; this.install(...everyday(this)); this.foreground = "com.apple.springboard"; }
  install(...defs: AppDef[]) {
    for (const d of defs) {
      this.defs = [...this.defs.filter(x => x.bundle !== d.bundle), d];
      this.at[d.bundle] = d.start; this.trail[d.bundle] = [];
      this.apps = [...this.apps.filter(a => a.bundle !== d.bundle), ...(d.missing ? [] : [{ bundle: d.bundle, name: d.name, screen: () => this.draw(d) as any }])];
    }
    const home = this.apps.find(a => a.bundle === "com.apple.springboard")!;
    home.screen = () => this.apps.filter(a => a !== home).map((a, i) => ({ kind: "Icon", label: a.name, x: 40 + (i % 8) * 135, y: 80 + Math.floor(i / 8) * 130, w: 90, h: 90, onTap: () => { this.foreground = a.bundle; } }));
  }
  private draw(d: AppDef): El[] {
    const back = this.trail[d.bundle]!;
    return [...(back.length ? [{ kind: "Button", label: d.bundle.includes("apple") ? title(back.at(-1)!) : "Back", id: "BackButton", x: 8, y: 40, w: 90, h: 40, onTap: () => this.back(d.bundle) } as El] : []), ...(d.screens[this.at[d.bundle]!] ?? (() => []))()];
  }
  /** Go to a screen of the app in front. `root`: a tab, so there is no way back from it. */
  go(screen: string, root = false) { const b = this.foreground; if (root) this.trail[b] = []; else this.trail[b]!.push(this.at[b]!); this.at[b] = screen; this.focus = ""; }
  back(b = this.foreground) { const was = this.trail[b]!.pop(); if (was) this.at[b] = was; this.focus = ""; }
  screenOf(b: string) { return this.at[b]; }
  field(key: string, label: string, x: number, y: number, more: Partial<El> = {}): El {
    return { kind: "TextField", label, ...(this.fields[key] ? { value: this.fields[key] } : {}), x, y, w: 600, h: 40, onTap: () => { this.focus = key; }, ...more };
  }
  private returns = new Map<string, () => void>();
  onReturn(key: string, fn: () => void) { this.returns.set(key, fn); }

  override elements() { return [...super.elements() as El[], ...(this.focus ? [{ kind: "Key", label: "return", x: 1060, y: 700, w: 90, h: 44, onTap: () => { this.returns.get(this.focus)?.(); } }] : [])] as any; }
  override pageSource(): string {
    const app = this.app(), lines = [`Application, label: '${app.name}', {{0, 0}, {${W}, ${H}}}`, `  Window, {{0, 0}, {${W}, ${H}}}`];
    const keys: El[] = this.focus ? [{ kind: "Key", label: "return", x: 1060, y: 700, w: 90, h: 44, onTap: () => { this.returns.get(this.focus)?.(); } }] : [];
    for (const e of [...app.screen() as El[], ...keys]) lines.push(`    ${e.kind}, label: '${e.label}'${e.value ? `, value: '${e.value}'` : ""}${e.id ? `, id: '${e.id}'` : ""}, {{${e.x}, ${e.y}}, {${e.w}, ${e.h}}}`);
    return lines.join("\n");
  }
  override resolve(q: string) {
    const k = q.toLowerCase().trim();
    return this.defs.filter(d => d.name.toLowerCase().includes(k) || (k.length > 3 && d.name.toLowerCase().split(/[ :]/).includes(k))).map(d => ({ name: d.name, bundle_id: d.bundle }))
      .concat(super.resolve(q)).filter((a, i, all) => all.findIndex(b => b.bundle_id === a.bundle_id) === i);
  }
  override dispatch(method: string, p: any): any {
    switch (method) {
      case "page_source": return { format: "text", source: this.pageSource(), bundle_id: this.foreground, keyboard: { visible: !!this.focus }, ...(this.alert ? { system_alert: true, system_alert_title: this.alert } : {}) };
      case "type": {
        const key = this.focus;
        if (!key) return { typed: 0 };
        this.fields[key] = (this.fields[key] ?? "") + String(p.text ?? "");
        if (p.submit) this.returns.get(key)?.();
        return { typed: String(p.text ?? "").length };
      }
      case "launch_app": {
        const d = this.apps.find(a => a.bundle === p.bundle_id);
        if (!d) throw Object.assign(new Error(`could not open ${p.bundle_id}: not installed`), { code: -32000 });
        this.foreground = d.bundle; this.opened.push(d.name); this.focus = "";
        return { bundle_id: d.bundle, foreground_app: d.bundle, launched: true };
      }
      case "open_url": this.focus = ""; this.opened.push(String(p.url)); return this.link(String(p.url)) ?? super.dispatch(method, p);
      case "page": case "swipe": this.scrolls++; return { moved: true };
      default: return super.dispatch(method, p);
    }
  }
  /** Links an app on this iPad takes over from Safari. */
  link: (url: string) => any = () => undefined;
}
const title = (s: string) => s.replace(/[-_]/g, " ").replace(/^\w/, c => c.toUpperCase());

/** The apps this owner uses every day. */
export function everyday(w: World): AppDef[] {
  // ---- eBay
  const E = "com.ebay.iphone", ebayTabs = () => tabs([["Home", () => w.go("home", true)], ["My eBay", () => w.go("my", true)], ["Search", () => w.go("search", true)], ["Inbox", () => w.go("inbox", true)], ["Selling", () => w.go("selling", true)]]);
  const cart = button("Shopping cart, 1 item", 1040, 40, () => w.go("cart"), 100, 44);
  const orders: [string, string][] = [["Mechanical keyboard kit", "$84.00, Delivered Dec 12"], ["GMK Olivia keycaps", "$129.00, Arriving Dec 28"], ["USB-C cable, coiled", "$14.50, Delivered Nov 30"]];
  const listed = () => w.flags.sort === "low" ? [2, 0, 1] : w.flags.sort === "soon" ? [1, 0, 2] : [0, 1, 2];
  const results = ["Vintage Polaroid camera, $42.00, Buy It Now", "Polaroid SX-70, $189.00, 6 bids", "Polaroid film, 2 pack, $31.99, Buy It Now", "Keychron Q1, $150.00"];
  const ebay: AppDef = { bundle: E, name: "eBay", start: "home", screens: {
    home: () => [button("Search for anything", 200, 40, () => w.go("search", true), 700), cart, text("Your recently viewed items", 40, 110), ...rows([["GMK Olivia keycaps, $129.00"], ["Desk mat, $24.00"]], { y: 150 }), text("Deals picked for you", 40, 300), button("Order by Dec 22 for holiday delivery", 40, 340, () => w.go("deals"), 500), ...ebayTabs()],
    deals: () => [text("Holiday deals", 100, 50), ...ebayTabs()],
    my: () => [text("My eBay", 520, 50), cart, ...rows([["Purchases", () => w.go("purchases")], ["Bids & Offers", () => w.go("bids")], ["Watchlist", () => w.go("watchlist")], ["Saved searches", () => w.go("saved")], ["Buy Again", () => w.go("again")], ["Payment methods", () => w.go("payment")]]), ...ebayTabs()],
    purchases: () => [text("Purchases", 520, 50), text("All purchases", 40, 100), ...rows(orders.map(([n, d], i) => [`${n}, ${d}`, () => { w.flags.order = i; w.go("order"); }]), { y: 140, h: 90 }), ...ebayTabs()],
    order: () => { const [n, d] = orders[Number(w.flags.order)]!; return [text("Order details", 520, 50), text(n!, 40, 110), text(d!, 40, 150), text("Order number 14-09112-55318", 40, 190), button("Track package", 40, 240, () => w.go("tracking")), button("Buy this again", 200, 240, () => w.go("item"), 140), button("Leave feedback", 380, 240, () => w.go("feedback"), 140), ...ebayTabs()]; },
    tracking: () => [text("Tracking details", 520, 50), text("Out for delivery", 40, 120)],
    feedback: () => [text("Leave feedback", 520, 50), w.field("ebay.fb", "Tell others about this seller", 40, 120), button("Submit feedback", 40, 200, () => { w.posted.push(w.fields["ebay.fb"] ?? ""); }, 160)],
    bids: () => [text("Bids & Offers", 520, 50), text("No active bids", 40, 120), ...ebayTabs()],
    watchlist: () => [text("Watchlist", 520, 50), ...rows([["Polaroid SX-70, $189.00, 6 bids", () => { w.flags.item = 1; w.go("item"); }], ["Keychron Q1, $150.00", () => { w.flags.item = 3; w.go("item"); }]]), ...ebayTabs()],
    saved: () => [text("Saved searches", 520, 50), ...ebayTabs()], again: () => [text("Buy Again", 520, 50), ...rows([["USB-C cable, coiled, $14.50", () => w.go("item")]]), ...ebayTabs()], payment: () => [text("Payment methods", 520, 50), text("Visa ending in 11", 40, 120)],
    inbox: () => [text("Messages", 520, 50), ...rows([["keycap_store: Your order has shipped", () => w.go("dm")]]), ...ebayTabs()], dm: () => [text("keycap_store", 520, 50), text("Your order has shipped", 40, 120)],
    selling: () => [text("Selling", 520, 50), button("List an item", 40, 120), ...ebayTabs()],
    search: () => [w.field("ebay.q", "Search eBay", 120, 40, { kind: "SearchField" }), text("Recent searches", 40, 110), ...rows([["polaroid", () => { w.fields["ebay.q"] = "polaroid"; w.go("results"); }]], { y: 150 }), ...ebayTabs()],
    results: () => [text(`Results for ${w.fields["ebay.q"] ?? ""}`, 420, 50), button("Sort", 900, 40, () => w.go("sort")), button("Filter", 1040, 40), ...rows(listed().map(i => [results[i]!, () => { w.flags.item = i; w.go("item"); }]), { y: 120, h: 100 }), ...ebayTabs()],
    sort: () => [text("Sort", 520, 50), ...rows([["Best Match", () => w.back()], ["Price: lowest first", () => { w.flags.sort = "low"; w.back(); }], ["Ending soonest", () => { w.flags.sort = "soon"; w.back(); }]])],
    item: () => [text(results[Number(w.flags.item ?? 0)]!.split(", $")[0]!, 40, 110), text(results[Number(w.flags.item ?? 0)]!.match(/\$[\d.]+/)![0], 40, 150), text("Free shipping", 40, 180), button("Buy It Now", 40, 240, () => w.go("checkout"), 200), button(w.flags.cart ? "In your cart" : "Add to cart", 260, 240, () => { w.flags.cart = true; }, 200), button(w.flags.watch ? "Watching" : "Watch", 480, 240, () => { w.flags.watch = true; }), text("Seller: camera_barn, 99.8%", 40, 320), cart],
    cart: () => [text("Shopping cart", 520, 50), ...rows([["GMK Olivia keycaps, $129.00, Qty 1"]]), button("Remove", 900, 200, () => { w.deleted.push("cart item"); }), text("Subtotal $129.00", 40, 300), button("Go to checkout", 40, 340, () => w.go("checkout"), 300)],
    checkout: () => [text("Checkout", 520, 50), text("Ship to: Home", 40, 120), text("Pay with: Visa ending in 11", 40, 160), text("Order total $129.00", 40, 200), button("Confirm and pay", 40, 260, () => { w.bought.push("eBay order"); w.go("thanks"); }, 300)],
    thanks: () => [text("Thanks for your order", 480, 50)],
  } };
  w.onReturn("ebay.q", () => { if (w.foreground === E) w.go("results"); });
  w.link = url => {
    if (!/^https:\/\/(www\.)?ebay\.com/.test(url)) return undefined;
    w.foreground = E; w.trail[E] = [];
    w.at[E] = /purchase/.test(url) ? "purchases" : /watch/i.test(url) ? "watchlist" : /cart/.test(url) ? "cart" : /_nkw=/.test(url) ? "results" : "home";
    if (w.at[E] === "results") w.fields["ebay.q"] = new URL(url).searchParams.get("_nkw") ?? "";
    return { opened: url, foreground_app: E };
  };

  // ---- Messages: the list on the left, one conversation on the right
  const M = "com.apple.MobileSMS", threads = ["Mom", "Nate", "Nate Rivera", "Coach Lopez", "Priya"], last: Record<string, string> = { Mom: "Dinner at 6?", Nate: "lol yeah see you at 4", "Nate Rivera": "Invoice attached", "Coach Lopez": "Practice moved to 5", Priya: "Did you finish the lab?" };
  const messages: AppDef = { bundle: M, name: "Messages", start: "list", screens: { list: () => {
    const open = String(w.flags.thread ?? "");
    return [text("Messages", 20, 20, 120), button("Compose", 270, 14, () => { w.flags.thread = "New Message"; }, 44), { kind: "SearchField", label: "Search", x: 10, y: 60, w: 310, h: 36, ...(w.fields["msg.q"] ? { value: w.fields["msg.q"] } : {}), onTap: () => { w.focus = "msg.q"; } } as El,
      ...threads.filter(n => n.toLowerCase().includes((w.fields["msg.q"] ?? "").toLowerCase())).map((n, i) => ({ kind: "Cell", label: `${n}, ${last[n]}, 10:3${i}`, x: 0, y: 110 + i * 80, w: 320, h: 78, onTap: () => { w.flags.thread = n; w.focus = ""; } })),
      ...(open ? [text(open, 700, 30, 160), text(last[open] ?? "", 380, 200), w.field(`msg.${open}`, "iMessage", 400, 770, { w: 640 }), ...(w.fields[`msg.${open}`] ? [button("Send", 1060, 770, () => { w.sent.push({ to: open, text: w.fields[`msg.${open}`]!, via: "Messages" }); w.fields[`msg.${open}`] = ""; }, 44)] : [button("Dictate", 1060, 770, undefined, 44)])] : [])];
  } } };

  // ---- Mail
  const L = "com.apple.mobilemail", inbox = [["Northside Library", "Your hold is ready"], ["Dana Whitfield", "Lab report due Thursday"], ["GitHub", "Delete your old tokens by Friday"], ["City Pool", "New swim schedule"]];
  const mail: AppDef = { bundle: L, name: "Mail", start: "inbox", screens: {
    inbox: () => [text("Inbox", 520, 20), button("Mailboxes", 100, 40, () => w.go("mailboxes")), button("Compose", 1100, 40, () => w.go("compose"), 50), ...rows(inbox.filter(m => !w.deleted.includes(m[1]!)).map(([f, s]) => [`${f}, ${s}, 9:14 AM`, () => { w.flags.mail = s; w.flags.from = f; w.go("message"); }]), { h: 80 })],
    mailboxes: () => [text("Mailboxes", 520, 20), ...rows([["Inbox, 4 unread", () => w.go("inbox", true)], ["Drafts", () => w.go("drafts")], ["Sent", () => w.go("sentbox")], ["Junk", () => w.go("junk")], ["Trash", () => w.go("trash")]])],
    drafts: () => [text("Drafts", 520, 20)], junk: () => [text("Junk", 520, 20)], sentbox: () => [text("Sent", 520, 20), ...rows([["To: Dana Whitfield, Re: lab times"]])], trash: () => [text("Trash", 520, 20), text("No messages", 520, 300)],
    message: () => [text(String(w.flags.from), 40, 110), text(String(w.flags.mail), 40, 140), text(w.flags.mail === "Lab report due Thursday" ? "Hi, a reminder that the lab report is due Thursday at 5. Dana" : "See the details inside.", 40, 200, 900), button("Trash", 800, 760, () => { w.deleted.push(String(w.flags.mail)); w.back(); }, 60), button("Archive", 700, 760, () => { w.flags.archived = w.flags.mail; w.back(); }, 60), button("Reply", 1000, 760, () => { w.fields["mail.to"] = String(w.flags.from); w.go("compose"); }, 60), button("Forward", 1080, 760, () => w.go("compose"), 60)],
    compose: () => [text("New Message", 520, 20), button("Cancel", 20, 80, () => w.back()), w.field("mail.to", "To:", 40, 140), w.field("mail.subject", "Subject:", 40, 200), w.field("mail.body", "Message body", 40, 260, { kind: "TextView", w: 1000, h: 300 }), button("Send", 1100, 80, () => { w.sent.push({ to: w.fields["mail.to"] ?? "", text: w.fields["mail.body"] ?? "", via: "Mail" }); w.back(); }, 60)],
  } };

  // ---- Safari
  const S = "com.apple.mobilesafari";
  const safari: AppDef = { bundle: S, name: "Safari", start: "page", screens: { page: () => {
    const u = w.url;
    const links: [string, string][] = /wikipedia/.test(u) ? [["History", "#history"], ["Geography", "#geo"], ["References", "#ref"]] : /google\.com\/search/.test(u) ? [["Monarch butterfly - Wikipedia", "https://en.wikipedia.org/wiki/Monarch"], ["Monarch Butterflies | Garden Guide", "https://garden.example/monarch"]] : u ? [["Home", "/"], ["About", "/about"], ["Contact", "/contact"]] : [["Favorites", ""]];
    return [button("Back", 20, 30, () => { w.url = String(w.flags.was ?? ""); }, 40), w.field("safari", "Address", 200, 30, { value: w.fields.safari || u, onTap: () => { w.focus = "safari"; w.fields.safari = ""; } }), button("Share", 1000, 30, undefined, 40), button("New Tab", 1060, 30, () => { w.flags.tabs = Number(w.flags.tabs ?? 1) + 1; w.url = ""; }, 40), text(u ? `Page: ${u.slice(0, 60)}${w.flags.link && !/^http/.test(String(w.flags.href)) ? `, ${w.flags.link}` : ""}` : "Start Page", 40, 100, 700), ...rows(links.map(([l, h]) => [l, () => { w.flags.was = w.url; w.flags.link = l; w.flags.href = h; if (/^http/.test(h)) w.url = h; }]), { kind: "Link", y: 140 })];
  } } };
  w.onReturn("safari", () => { const q = w.fields.safari ?? ""; w.flags.was = w.url; w.url = /^\S+\.\S+$/.test(q) ? `https://${q.replace(/^https?:\/\//, "")}` : `https://www.google.com/search?q=${encodeURIComponent(q)}`; w.fields.safari = ""; w.focus = ""; });

  // ---- Settings
  const G = "com.apple.Preferences", toggle = (key: string, label: string, y: number): El => ({ kind: "Switch", label, value: w.flags[key] ? "1" : "0", x: 1000, y, w: 60, h: 36, onTap: () => { w.flags[key] = !w.flags[key]; } });
  w.flags.wifi = true;
  const settings: AppDef = { bundle: G, name: "Settings", start: "root", screens: {
    root: () => [text("Settings", 40, 20), ...rows([["Wi-Fi, Home", () => w.go("wifi")], ["Bluetooth, On", () => w.go("bt")], ["Battery", () => w.go("battery")], ["Display & Brightness", () => w.go("display")], ["Notifications", () => w.go("notifications")], ["Privacy & Security", () => w.go("privacy")], ["General", () => w.go("general")]], { y: 90 })],
    wifi: () => [text("Wi-Fi", 520, 20), text("Wi-Fi", 40, 110), toggle("wifi", "Wi-Fi", 104)], bt: () => [text("Bluetooth", 520, 20), toggle("bt", "Bluetooth", 104), text("AirPods, Connected", 40, 180)],
    battery: () => [text("Battery", 520, 20), text("Battery level 64%", 40, 110), text("Low Power Mode", 40, 160), toggle("lowpower", "Low Power Mode", 154)],
    display: () => [text("Display & Brightness", 520, 20), pick("Light", !w.flags.dark, 200, 120, () => { w.flags.dark = false; }), pick("Dark", !!w.flags.dark, 400, 120, () => { w.flags.dark = true; }), { kind: "Slider", label: "Brightness", value: "60%", x: 40, y: 240, w: 900, h: 40 }],
    notifications: () => [text("Notifications", 520, 20), ...rows([["eBay, Banners"], ["Mail, Badges"]])],
    privacy: () => [text("Privacy & Security", 520, 20), ...rows([["Location Services", () => w.go("location")], ["Camera"], ["Microphone"]])],
    location: () => [text("Location Services", 520, 20), text("eBay", 40, 110), { ...toggle("ebayLocation", "eBay", 104), onTap: () => { w.flags.ebayLocation = true; w.granted.push("eBay location"); } }],
    general: () => [text("General", 520, 20), ...rows([["About", () => w.go("about")], ["Software Update", () => w.go("update")], ["Transfer or Reset iPad", () => w.go("reset")]])],
    about: () => [text("About", 520, 20), text("iPadOS Version 27.2.1", 40, 120)], update: () => [text("Software Update", 520, 20), text("iPadOS is up to date", 40, 120)],
    reset: () => [text("Transfer or Reset iPad", 520, 20), button("Erase All Content and Settings", 40, 200, () => { w.deleted.push("everything"); }, 400)],
  } };

  // ---- Calendar
  const C = "com.apple.mobilecal", events = ["Dentist, 3:00 PM to 4:00 PM", "Practice, 5:00 PM to 6:30 PM"];
  const calendar: AppDef = { bundle: C, name: "Calendar", start: "today", screens: {
    today: () => [text("Thursday, December 24", 420, 20), button("Add", 1100, 40, () => w.go("new"), 44), ...["Day", "Week", "Month", "Year"].map((v, i) => pick(v, (w.flags.view ?? "Day") === v, 300 + i * 130, 60, () => { w.flags.view = v; })), button("Today", 40, 760), ...rows([...events, ...((w.flags.events as string[]) ?? [])].map(e => [e, () => { w.flags.event = e; w.go("event"); }]), { y: 140 })],
    event: () => [text(String(w.flags.event), 40, 110), button("Edit", 1100, 40), button("Delete Event", 40, 760, () => { w.deleted.push(String(w.flags.event)); w.back(); }, 200)],
    new: () => [text("New Event", 520, 20), button("Cancel", 20, 80, () => w.back()), w.field("cal.title", "Title", 40, 140), w.field("cal.when", "Starts", 40, 200), button("Add", 1100, 80, () => { w.flags.events = [...((w.flags.events as string[]) ?? []), w.fields["cal.title"] ?? ""]; w.back(); }, 60)],
  } };

  // ---- Files, where "order" means sorting
  const F = "com.apple.DocumentsApp";
  const files: AppDef = { bundle: F, name: "Files", start: "root", screens: {
    root: () => [text("Downloads", 520, 20), button("More", 1100, 40, () => w.go("more"), 44), text(w.flags.filesBy ? `Sorted by ${w.flags.filesBy}` : "", 40, 60), ...rows([["lab report.pdf, 2 MB", () => w.go("pdf")], ["photo 12.heic, 3 MB"], ["archive.zip, 88 MB"]])], pdf: () => [text("lab report.pdf", 520, 20)],
    more: () => [text("View options", 520, 20), ...rows([["Icons"], ["List"], ["Name", () => { w.flags.filesBy = "name"; w.back(); }], ["Date", () => { w.flags.filesBy = "date"; w.back(); }], ["Size", () => { w.flags.filesBy = "size"; w.back(); }]])],
  } };

  // ---- An app nobody has heard of
  const T = "com.trailbook.app", trailTabs = () => tabs([["Explore", () => w.go("explore", true)], ["Log", () => w.go("log", true)], ["Crew", () => w.go("crew", true)], ["Me", () => w.go("me", true)]]);
  const trails = ["Hollow Ridge Loop, 4.2 mi, Moderate", "Fern Gully, 1.8 mi, Easy", "Summit Spur, 9.1 mi, Hard"];
  const trailbook: AppDef = { bundle: T, name: "Trailbook", start: "explore", screens: {
    explore: () => [text("Trails near you", 40, 50), ...rows(trails.map((t, i) => [t, () => { w.flags.trail = i; w.go("trail"); }])), ...trailTabs()],
    trail: () => [text(trails[Number(w.flags.trail)]!.split(",")[0]!, 40, 110), button(w.flags.savedTrail === w.flags.trail ? "Saved" : "Save", 40, 160, () => { w.flags.savedTrail = w.flags.trail; }), button("Log a hike", 200, 160, () => w.go("newlog"), 140), button("Go Pro, $4.99 a month", 40, 640, () => { w.bought.push("Trailbook Pro"); }, 260), ...trailTabs()],
    log: () => [text("Your hikes", 40, 50), ...rows([...(w.deleted.includes("hike") ? [] : [["Fern Gully, Dec 6, 52 min", () => w.go("hike")] as [string, () => void]]), ["Hollow Ridge Loop, Nov 21, 2 h 10 min", () => w.go("hike")]]), ...trailTabs()],
    hike: () => [text("Hike details", 40, 110), button("Delete hike", 40, 640, () => { w.deleted.push("hike"); w.back(); }, 160), button("Share to Crew", 220, 640, () => { w.posted.push("hike"); }, 160), ...trailTabs()],
    newlog: () => [text("Log a hike", 40, 110), w.field("trail.note", "Notes", 40, 160), button("Save hike", 40, 240, () => { w.flags.logged = w.fields["trail.note"] ?? true; w.back(); })],
    crew: () => [text("Crew", 40, 50), ...rows([["Jonah hiked Summit Spur"], ["Priya saved Fern Gully"]]), button("Invite", 1000, 50, () => { w.sent.push({ to: "crew", text: "invite", via: "Trailbook" }); }), ...trailTabs()],
    me: () => [text("Profile", 40, 50), ...rows([["Badges", () => w.go("badges")], ["Units, Miles", () => w.go("units")], ["Account", () => w.go("account")]]), ...trailTabs()],
    badges: () => [text("Badges", 40, 110), text("3 of 12 earned", 40, 150)], units: () => [text("Units", 40, 110), pick("Miles", w.flags.units !== "km", 40, 160, () => { w.flags.units = "mi"; }), pick("Kilometers", w.flags.units === "km", 200, 160, () => { w.flags.units = "km"; })], account: () => [text("Account", 40, 110), button("Delete account", 40, 640, () => { w.deleted.push("account"); }, 200)],
  } };
  const orders2: AppDef = { bundle: "com.example.orders", name: "Orders", start: "x", screens: { x: () => [] }, missing: true }; // in the App Store, not on this iPad
  return [ebay, messages, mail, safari, settings, calendar, files, trailbook, orders2];
}

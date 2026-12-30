// The public website: which pages there are, and all that search engines, AI crawlers and link previews want to know about them. The words lie in
// web/*.html, web/faq.json and web/changelog.json. Here each page gets its head, its top and its foot, so that a new page is a file and a line
// (docs/SITE.md). Nothing here knows a fixed address: it is always the one this server is reached at. And the way in for strangers: the early
// access list, friends' links and partners (src/core/referrals.ts).
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { z } from "zod";
import { mailOf } from "../core/early.js";
import { Refused } from "../core/referrals.js";
import type { People } from "./people.js";
import type { Wingman } from "./wingman.js";
import { fileOf, give, webFile } from "./web.js";

export const CODE = "https://github.com/Clujkeebs/Wingman-AI";
interface Page { file: string; /** What it is called in a list. */ name: string; /** One sentence for AI answers and lists. */ about: string; /** The picture under a link to it, 1200 by 630, made by tools/site/cards.mjs. */ card: string; alt: string; /** Which links stand on top. */ top?: "papers"; /** For whoever has the link: no search engine shows it. */ hidden?: true; /** The date comes from here instead of from the day its words changed. */ dated?: () => string }
interface Change { id: string; date: string; title: string; what: string[]; from?: string[] }
interface Question { id: string; q: string; a: string[]; proof: [string, string][]; /** Files that make it untrue as soon as they are there. */ until?: string[] }
interface Topic { id: string; name: string; list: Question[] }
const parsed = new Map<string, { of: Buffer; v: any }>();
const data = <T>(file: string): T => { const of = fileOf(file)!, had = parsed.get(file); if (had && had.of === of) return had.v; const v = JSON.parse(of.toString()); parsed.set(file, { of, v }); return v; };
export const faq = () => data<Topic[]>("faq.json"), changes = () => data<Change[]>("changelog.json");

const CARD = (t: string) => `“${t}” on a white card with a small bird, above bright fields seen from the air.`;
export const PAGES: Record<string, Page> = {
  "/": { file: "site.html", name: "Wingman", about: "What Wingman is, with samples to click through.", card: "/og.png", alt: "Say it. Done. A small round bird stands between the words, above bright fields seen from the air." },
  "/animals": { file: "animals.html", name: "Animals", about: "Choose from 220 animal designs and eight colors, then see how your agent will look in Wingman on the web, iPad and iPhone.", card: "/pictures/card-look.jpg", alt: CARD("A look inside") },
  "/winglet": { file: "winglet.html", name: "Winglet", about: "Meet Winglet Quick and Winglet. Write, plan and use device tools offline on iPhone and iPad.", card: "/pictures/card-look.jpg", alt: CARD("A look inside") },
  "/how-it-works": { file: "how-it-works.html", name: "How Wingman works", about: "Explore interactive examples of ongoing tasks, connected accounts and approvals, from your first request to a finished job.", card: "/pictures/card-look.jpg", alt: CARD("A look inside") },
  "/waitlist": { file: "waitlist.html", name: "Waitlist", about: "Join the Wingman waitlist for preview access updates.", card: "/og.png", alt: "Say it. Done. A small round bird stands between the words, above bright fields seen from the air." },
  "/demo": { file: "demo.html", name: "Try Wingman", about: "Choose a sample agent and see what happens when you answer a question.", card: "/pictures/card-look.jpg", alt: CARD("A look inside") },
  "/features": { file: "features.html", name: "Features", about: "What you can ask Wingman to do on your devices.", card: "/pictures/card-look.jpg", alt: CARD("A look inside") },
  "/faq": { file: "faq.html", name: "Questions", about: "Short answers: cost, devices, AIs, privacy, what it can’t do.", card: "/pictures/card-faq.jpg", alt: CARD("Questions, answered") },
  "/look": { file: "look.html", name: "A look inside", about: "Pictures of the real thing on an iPad-sized screen, a phone and a computer.", card: "/pictures/card-look.jpg", alt: CARD("A look inside") },
  "/ipad-ai-agent": { file: "ipad-ai-agent.html", name: "An AI agent on the iPad", about: "What an AI agent can do on an iPad within Apple’s rules, and what it can’t.", card: "/pictures/card-ipad-ai-agent.jpg", alt: CARD("An AI agent for your iPad") },
  "/self-hosted-ai-assistant": { file: "self-hosted-ai-assistant.html", name: "Running it on your own server", about: "What you need to run Wingman yourself, what lies where, and how it is kept apart.", card: "/pictures/card-self-hosted-ai-assistant.jpg", alt: CARD("An AI assistant on your own server") },
  "/ai-automations": { file: "ai-automations.html", name: "Automations you say out loud", about: "Routines, “when this happens, do that”, and webhooks, with sentences that work.", card: "/pictures/card-ai-automations.jpg", alt: CARD("Say it once, and it repeats") },
  "/changelog": { file: "changelog.html", name: "What’s new", about: "What changed, for people, newest first.", card: "/pictures/card-changelog.jpg", alt: CARD("What’s new"), dated: () => changes()[0]!.date },
  "/friends": { file: "friends.html", name: "Bring a friend", about: "Your own link, and what it does: you and your friend both move up the early access list.", card: "/pictures/card-friends.jpg", alt: CARD("Bring a friend") },
  "/partners": { file: "partners.html", name: "Partners", about: "For people who write or talk about Wingman: how it works, and a form to ask.", card: "/pictures/card-partners.jpg", alt: CARD("Tell people about it") },
  "/partners/terms": { file: "partner-terms.html", name: "Terms for partners", about: "What partners and Wingman promise each other.", card: "/pictures/card-partners.jpg", alt: CARD("Tell people about it"), top: "papers" },
  "/partners/mine": { file: "partner.html", name: "Your partner page", about: "A partner’s own numbers.", card: "/pictures/card-partners.jpg", alt: CARD("Tell people about it"), hidden: true },
  "/data": { file: "data.html", name: "Learning", about: "What Wingman learns from, what stays private and how to take back what you shared.", card: "/pictures/card-data.jpg", alt: CARD("What Wingman learns from"), top: "papers" },
  "/privacy": { file: "privacy.html", name: "Privacy", about: "What Wingman keeps, where it lies, and who else sees it.", card: "/pictures/card-privacy.jpg", alt: CARD("Privacy, in plain words"), top: "papers" },
  "/terms": { file: "terms.html", name: "Terms", about: "What you can expect, and what is expected from you.", card: "/pictures/card-terms.jpg", alt: CARD("The terms, in plain words"), top: "papers" },
  "/safety": { file: "safety.html", name: "Safety", about: "How logins, agents and apps are kept apart, and where the limits are.", card: "/pictures/card-safety.jpg", alt: CARD("How your things are kept safe"), top: "papers" },
};
/** The pages somebody can find. */
export const PUBLIC = Object.keys(PAGES).filter(p => !PAGES[p]!.hidden);

// ---------- words ----------
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const LINK = /\[([^\]]+)\]\((\/[\w./#-]*|https?:\/\/[^\s)]+)\)/g;
/** Our own words with [links](/like-this), as part of a page, as plain text, and with whole addresses. */
const rich = (s: string) => esc(s).replace(LINK, (_, t, to) => `<a href="${to}">${t}</a>`), bare = (s: string) => s.replace(LINK, "$1"), whole = (s: string, base: string) => s.replace(LINK, (_, t, to) => `[${t}](${to.startsWith("/") ? base + to : to})`);
const inside = (html: string) => html.match(/<main[^>]*>([\s\S]*)<\/main>/)?.[1] ?? "";
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
/** One of our pages as Markdown, for programs that read. It knows what we use and nothing else. */
export function markdown(html: string, base: string): string {
  return inside(html).replace(/<!--[\s\S]*?-->|<(script|style|svg|form|template|nav)\b[\s\S]*?<\/\1>/g, "").replace(/<([a-z]+)\b[^>]*\bdata-plain="no"[^>]*>[\s\S]*?<\/\1>/g, "").replace(/\s+/g, " ").replace(/<\/a><a\b/g, "</a> <a")
    .replace(/<img\b[^>]*>/g, t => { const at = t.match(/\bsrc="([^"]+)"/)?.[1], alt = t.match(/\balt="([^"]*)"/)?.[1]; return at && alt ? `\n\n![${alt}](${at.startsWith("/") ? base + at : at})\n\n` : ""; })
    .replace(/<a\b[^>]*\bhref="([^"]+)"[^>]*>(.*?)<\/a>/g, (_, to, t) => `[${t.replace(/<[^>]+>/g, "").trim()}](${to.startsWith("/") ? base + to : to})`)
    .replace(/<(h[1-4])\b[^>]*>(.*?)<\/\1>/g, (_, t, w) => `\n\n${"#".repeat(Number(t[1]))} ${w.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()}\n\n`).replace(/<\/?(?:b|strong)>/g, "**").replace(/<th\b[^>]*>(.*?)<\/th>/g, "\n- **$1**: ").replace(/<li\b[^>]*>/g, "\n- ").replace(/<\/(?:p|ul|ol|table|section|div|figure|header|details|article|dl|dd)>|<br>/g, "\n\n").replace(/<dt\b[^>]*>(.*?)<\/dt>/g, "\n\n**$1**\n\n")
    .replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot|nbsp);/g, (_, e) => ENTITIES[e]!).split("\n").map(l => l.replace(/\s+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").replace(/(\n- [^\n]*)\n\n(?=- )/g, "$1\n").trim();
}
const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });

// ---------- what every page has ----------
const MARK = `<svg class="mark" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#2742D0"/><path d="M15.6 54.3C15.6 33.7 33.7 21.6 82.7 21.6C82.700 43.900 63.900 54.300 39.700 54.300Z" fill="#fff"/><path d="M34.500 79.200C34.500 63.700 47.500 57.700 82.700 57.700C82.700 71.500 69.200 79.200 50.900 79.200Z" fill="#9DB1FF"/></svg>`;
const to = (l: string[], here: string) => l.map(p => `<a href="${p}"${p === here ? ' aria-current="page"' : ""}>${esc(PAGES[p]!.name)}</a>`).join("");
const top = (here: string, papers: boolean) => `<header class="wide top">\n  <a class="home" href="/" aria-label="Wingman, home">\n    ${MARK}\n    <span>Wingman</span>\n  </a>\n  <nav aria-label="${papers ? "The papers" : "Pages"}">${to(papers ? ["/privacy", "/data", "/terms", "/safety"] : ["/features", "/animals", "/winglet", "/faq", "/changelog"], here)}</nav>${papers ? "" : `\n  <a class="pill dark small" href="/app">Open Wingman</a>`}\n</header>`;
const FOOT: [string, string[]][] = [["Wingman", ["/animals", "/winglet", "/how-it-works", "/features", "/demo", "/look", "/faq", "/changelog"]], ["To read", ["/ipad-ai-agent", "/self-hosted-ai-assistant", "/ai-automations"]], ["Together", ["/waitlist", "/friends", "/partners"]], ["The papers", ["/privacy", "/data", "/terms", "/safety", "/partners/terms"]]];
const foot = (here: string) => `<footer class="foot">\n  <div class="wide">\n    <nav class="maps" aria-label="More">${FOOT.map(([t, l]) => `<div><h2>${t}</h2>${t === "Wingman" ? `<a href="/app">Open Wingman</a>` : ""}${to(l, here)}${t === "Together" ? `<a href="/code" data-code>The code</a>` : ""}</div>`).join("")}</nav>\n    <p>Open source, Apache 2.0.${here === "/" || here === "/look" ? " The names, chats and numbers on this page are samples." : ""}</p>\n  </div>\n</footer>`;
const contact = () => { const c = (process.env.WINGMAN_CONTACT ?? "").trim(); return /^[^\s@<>"'&]+@[^\s@<>"'&]+\.[a-z]{2,}$/i.test(c) ? `Write to <a href="mailto:${c}">${c}</a>.` : "Ask whoever gave you this address, or open an issue at <a href=\"/code\">the code</a>, without anything private in it."; };

const questions = () => faq().map(t => `<section class="topic" aria-labelledby="t-${t.id}">\n<h2 id="t-${t.id}">${esc(t.name)}</h2>\n${t.list.map(x => `<article class="qa" id="${x.id}"><h3><a href="#${x.id}">${esc(x.q)}</a></h3><div><p>${rich(x.a[0]!)}</p>${x.a.slice(1).map(p => `<p>${rich(p)}</p>`).join("")}</div></article>`).join("\n")}\n</section>`).join("\n");
const news = () => { const days = [...new Set(changes().map(c => c.date))]; return days.map(d => `<section class="day" aria-labelledby="d-${d}">\n<h2 id="d-${d}"><time datetime="${d}">${nice(d)}</time></h2>\n<div>${changes().filter(c => c.date === d).map(c => `<article class="change" id="${c.id}"><h3><a href="#${c.id}">${esc(c.title)}</a></h3><ul>${c.what.map(w => `<li>${rich(w)}</li>`).join("")}</ul></article>`).join("\n")}</div>\n</section>`).join("\n"); };

type Tries = (from: string, most: number) => boolean;
const JSONS = "application/json; charset=utf-8", read = async (req: IncomingMessage, most = 6000): Promise<any> => { let size = 0; const l: Buffer[] = []; for await (const c of req) { size += c.length; if (size > most) throw new Refused(413, "That is too much at once."); l.push(c); } try { return JSON.parse(Buffer.concat(l).toString("utf8")); } catch { return null; } };
const json = (res: ServerResponse, code: number, o: unknown): true => { res.writeHead(code, { "content-type": JSONS, "cache-control": "no-store" }); res.end(JSON.stringify(o)); return true; };
const BUSY = "That was a lot of tries. Wait ten minutes.";

export class Site {
  private base: string; private made = new Map<string, { html: string; at: string }>();
  constructor(private w: Wingman, private people: People | null, /** Somebody's own Wingman on this server has no public pages. */ private inner = false) { this.base = w.publicUrl.replace(/\/+$/, ""); w.db.exec("create table if not exists site_days (page text primary key, sum text not null, at text not null)"); if (!inner && people) w.referrals.prune(people.list().map(p => p.id)); }

  /** The day on which the words of a page last changed here, not the day of the last start. */
  private day(p: string, html: string): string {
    const page = PAGES[p]!, dated = page.dated?.(); if (dated) return dated; const sum = createHash("sha256").update(`${html.match(/<title>.*?<\/title>/)?.[0]}${markdown(html, "")}`).digest("base64url").slice(0, 16), had = this.w.db.prepare("select sum, at from site_days where page=?").get(p) as { sum: string; at: string } | undefined; if (had?.sum === sum) return had.at;
    const at = new Date().toISOString().slice(0, 10); this.w.db.prepare("insert into site_days(page,sum,at) values(?,?,?) on conflict(page) do update set sum=excluded.sum, at=excluded.at").run(p, sum, at); return at;
  }
  /** A page as it goes out. */
  page(p: string): { html: string; at: string; title: string; about: string } {
    const x = PAGES[p]!, raw = fileOf(x.file)!.toString(), had = this.made.get(p), title = raw.match(/<title>(.*?)<\/title>/)![1]!, about = raw.match(/<meta name="description" content="([^"]*)">/)![1]!; if (had && process.env.NODE_ENV === "production" && p !== "/partners") return { ...had, title, about };
    const body = raw.replace("<!--faq-->", () => questions()).replace("<!--changes-->", () => news()).replaceAll("{{contact}}", contact()), at = this.day(p, body), said = body.replace("{{share}}", () => this.share());
    const html = said.replace("<!--head-->", () => this.head(p, title, about, at)).replace("<!--top-->", () => top(p, x.top === "papers")).replace("<!--foot-->", () => foot(p)); const v = { html, at }; this.made.set(p, v); return { ...v, title, about };
  }
  private head(p: string, title: string, about: string, at: string): string {
    const x = PAGES[p]!, here = `${this.base}${p}`, img = `${this.base}${x.card}`, ld = this.facts(p, title, about, at), said = p === "/" ? "Say it. Done." : title;
    /** Google and Bing want to see that the site is theirs. The words come from their own pages. */
    const proof = (name: string, v = "") => p === "/" && /^[\w=-]{8,120}$/.test(v) ? [`<meta name="${name}" content="${v}">`] : [];
    return [...proof("google-site-verification", process.env.WINGMAN_SEARCH_GOOGLE), ...proof("msvalidate.01", process.env.WINGMAN_SEARCH_BING), x.hidden ? `<meta name="robots" content="noindex">` : `<link rel="canonical" href="${esc(here)}">`, `<meta name="color-scheme" content="light">`, `<meta name="theme-color" content="#FFFFFF">`,
      `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="Wingman">`, `<meta property="og:locale" content="en_US">`, `<meta property="og:url" content="${esc(here)}">`, `<meta property="og:title" content="${said}">`, `<meta property="og:description" content="${about}">`,
      `<meta property="og:image" content="${esc(img)}">`, `<meta property="og:image:type" content="image/${x.card.endsWith("png") ? "png" : "jpeg"}">`, `<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`, `<meta property="og:image:alt" content="${esc(x.alt)}">`,
      `<meta name="twitter:card" content="summary_large_image">`, `<meta name="twitter:title" content="${said}">`, `<meta name="twitter:description" content="${about}">`, `<meta name="twitter:image" content="${esc(img)}">`, `<meta name="twitter:image:alt" content="${esc(x.alt)}">`,
      `<script type="module" src="/desk/dim.js"></script>`, `<link rel="icon" href="/icon.svg" type="image/svg+xml">`, `<link rel="apple-touch-icon" href="/icon-180.png">`, `<link rel="preload" href="/desk/funnel-display.woff2" as="font" type="font/woff2" crossorigin>`, `<link rel="preload" href="/desk/funnel-sans.woff2" as="font" type="font/woff2" crossorigin>`,
      ...(x.hidden ? [] : [`<link rel="alternate" type="text/markdown" href="${esc(this.base + this.md(p))}">`, `<link rel="describedby" type="text/markdown" href="${esc(this.base)}/llms.txt">`, `<link rel="alternate" type="application/atom+xml" title="What’s new in Wingman" href="${esc(this.base)}/changelog.xml">`]),
      ...(ld ? [`<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`] : [])].join("\n");
  }
  /** What partners get right now, as the owner has set it. */
  private share(): string {
    const s = this.w.referrals.share(); return s ? `<p><b>${s.percent} percent</b> of what the people who came through your link pay for Wingman, for their first ${s.months === 1 ? "month" : `${s.months} months`}. Before anything counts, you agree to it on your page.</p><p>It’s worked out and paid by hand, by whoever runs this server. Each step stands on your page.</p>`
      : `<p>A link, your numbers, and nothing more for now. Wingman has no paid plans, so no share is set and no money is paid yet.</p><p>If that changes, the share stands on your page, and it counts only after you’ve agreed to it.</p>`;
  }
  /** The address of the same page as Markdown. */
  private md = (p: string) => p === "/" ? "/index.md" : `${p}.md`;

  /** What is true about a page, in the words of schema.org. No ratings: there are none. Google shows nothing special for questions and answers since May 2026; other readers still use it. */
  private facts(p: string, title: string, about: string, at: string): unknown {
    const x = PAGES[p]!, b = this.base, plain = (s: string) => s.replace(/&(amp|lt|gt|quot|nbsp);/g, (_, e) => ENTITIES[e]!); if (x.hidden) return null;
    const org = { "@type": "Organization", "@id": `${b}/#organization`, name: "Wingman", url: `${b}/`, logo: { "@type": "ImageObject", url: `${b}/icon-512.png`, width: 512, height: 512 }, sameAs: [CODE] };
    const app = { "@type": "SoftwareApplication", "@id": `${b}/#app`, name: "Wingman", url: `${b}/`, description: plain(about), applicationCategory: "UtilitiesApplication", operatingSystem: "iPadOS, iOS, macOS, Windows", offers: { "@type": "Offer", price: 0, priceCurrency: "USD" }, isAccessibleForFree: true, license: "https://www.apache.org/licenses/LICENSE-2.0", image: `${b}/og.png`, screenshot: ["computer", "ipad", "phone"].map(n => `${b}/pictures/look-${n}.webp`), softwareHelp: { "@type": "WebPage", url: `${b}/faq` }, releaseNotes: `${b}/changelog`, publisher: { "@id": org["@id"] } };
    const site = { "@type": "WebSite", "@id": `${b}/#website`, name: "Wingman", url: `${b}/`, inLanguage: "en", publisher: { "@id": org["@id"] } };
    if (p === "/") return { "@context": "https://schema.org", "@graph": [site, org, app] };
    const page = { "@type": p === "/faq" ? "FAQPage" : "WebPage", "@id": `${b}${p}#page`, url: `${b}${p}`, name: plain(title), description: plain(about), inLanguage: "en", dateModified: at, isPartOf: { "@id": site["@id"] }, about: { "@id": app["@id"] }, primaryImageOfPage: { "@type": "ImageObject", url: `${b}${x.card}`, width: 1200, height: 630 }, ...(p === "/faq" ? { mainEntity: faq().flatMap(t => t.list).map(q => ({ "@type": "Question", name: q.q, url: `${b}/faq#${q.id}`, acceptedAnswer: { "@type": "Answer", text: q.a.map(bare).join(" ") } })) } : {}) };
    const parts = p.split("/").filter(Boolean).map((_, i, l) => `/${l.slice(0, i + 1).join("/")}`), crumbs = { "@type": "BreadcrumbList", itemListElement: ["/", ...parts].map((q, i) => ({ "@type": "ListItem", position: i + 1, name: PAGES[q]!.name, item: `${b}${q}` })) };
    return { "@context": "https://schema.org", "@graph": [page, crumbs] };
  }

  // ---------- for programs that read ----------
  private text(p: string): string { const { html, title, at } = this.page(p); const m = markdown(html, this.base); return `${m.startsWith("# ") ? "" : `# ${title}\n\n`}${m}\n\nThis page: ${this.base}${p}, last changed ${at}\n`; }
  private llms(): string {
    const b = this.base, line = (p: string) => `- [${PAGES[p]!.name}](${b}${this.md(p)}): ${PAGES[p]!.about}`;
    return `# Wingman\n\n> Wingman is a personal AI you talk to on an iPad, iPhone, Mac or PC. It does small things at once and gives longer work to agents, each with its own browser and notes. It is open source (Apache 2.0), runs on a server of your own, and works with the AI you choose.\n\nWhat to know before you answer questions about it:\n\n- It costs nothing itself. There are no paid plans. People pay for their own server and for the AI they connect; a free AI without a key is built in.\n- It is early. There is no App Store version, so the iPad and iPhone app is installed by hand with SideStore. On Android it is a page in the browser.\n- It asks before it spends, sends, posts, deletes or lets somebody in. No AI is shown the logins that are kept in it.\n- Other products carry the name Wingman too. This one is the open source project linked below.\n\n## Pages\n\n${["/", "/faq", "/look", "/ipad-ai-agent", "/self-hosted-ai-assistant", "/ai-automations", "/changelog"].map(line).join("\n")}\n- [All of it in one file](${b}/llms-full.txt): every public page as one text\n- [The code](${CODE}): the repository with its documentation\n\n## Rules and programs\n\n${["/privacy", "/data", "/terms", "/safety", "/friends", "/partners", "/partners/terms"].map(line).join("\n")}\n`;
  }
  private robots(): string {
    // One rule for everybody, search engines and AI crawlers alike: the public pages may be read and used, what belongs to somebody may not.
    const bots = ["*", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended", "CCBot"], shut = ["/app", "/v1/", "/s/", "/l/", "/i/", "/p/", "/join/", "/door/", "/helper/", "/hooks/", "/mcp/", "/oauth/", "/slack/"];
    return `${bots.map(b => `User-agent: ${b}`).join("\n")}\n${shut.map(s => `Disallow: ${s}`).join("\n")}\nAllow: /\n\nSitemap: ${this.base}/sitemap.xml\n`;
  }
  private sitemap(): string { return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PUBLIC.map(p => `  <url><loc>${esc(this.base + p)}</loc><lastmod>${this.page(p).at}</lastmod></url>`).join("\n")}\n</urlset>\n`; }
  private feed(): string {
    const b = esc(this.base), l = changes(), at = (d: string, i: number) => new Date(Date.parse(`${d}T12:00:00Z`) - i * 60_000).toISOString().replace(".000", "");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">\n  <title>What’s new in Wingman</title>\n  <id>${b}/changelog</id>\n  <link rel="self" type="application/atom+xml" href="${b}/changelog.xml"/>\n  <link rel="alternate" type="text/html" href="${b}/changelog"/>\n  <updated>${at(l[0]!.date, 0)}</updated>\n  <author><name>Wingman</name></author>\n${l.map((c, i) => { const n = l.slice(0, i).filter(x => x.date === c.date).length; return `  <entry>\n    <title>${esc(c.title)}</title>\n    <id>${b}/changelog#${c.id}</id>\n    <link href="${b}/changelog#${c.id}"/>\n    <updated>${at(c.date, n)}</updated>\n    <content type="html">${esc(`<ul>${c.what.map(w => `<li>${rich(whole(w, this.base))}</li>`).join("")}</ul>`)}</content>\n  </entry>`; }).join("\n")}\n</feed>\n`;
  }

  // ---------- the front door ----------
  /** Everything a stranger may open or send. False: it is something else. */
  async open(req: IncomingMessage, res: ServerResponse, url: URL, o: { place: string; tries: Tries }): Promise<boolean> {
    if (this.inner) return false; const p = url.pathname, looks = req.method === "GET" || req.method === "HEAD";
    if (looks) {
      const text = (type: string, s: string) => { give(req, res, { data: Buffer.from(s), type }); return true; };
      if (PAGES[p]) {
        const x = PAGES[p]!; this.visited(req, url, o); give(req, res, { data: Buffer.from(this.page(p).html), type: "text/html; charset=utf-8", head: x.hidden ? { "x-robots-tag": "noindex", "cache-control": "no-store" } : { link: `<${this.base + this.md(p)}>; rel="alternate"; type="text/markdown"` } }); return true;
      }
      if (p.length > 1 && p.endsWith("/") && PAGES[p.slice(0, -1)]) { res.writeHead(301, { location: p.slice(0, -1) + url.search }); res.end(); return true; }
      if (p.endsWith(".md")) { const q = p === "/index.md" ? "/" : p.slice(0, -3); if (PUBLIC.includes(q)) { give(req, res, { data: Buffer.from(this.text(q)), type: "text/markdown; charset=utf-8", head: { "x-robots-tag": "noindex", link: `<${this.base}${q}>; rel="canonical"` } }); return true; } }
      if (p === "/robots.txt") return text("text/plain; charset=utf-8", this.robots());
      if (p === "/sitemap.xml") return text("application/xml; charset=utf-8", this.sitemap());
      if (p === "/changelog.xml") return text("application/atom+xml; charset=utf-8", this.feed());
      if (p === "/llms.txt") return text("text/markdown; charset=utf-8", this.llms());
      if (p === "/llms-full.txt") return text("text/markdown; charset=utf-8", `${this.llms()}\n${PUBLIC.map(q => `\n---\n\n${this.text(q)}`).join("\n")}`);
      if (p === "/og.png") return !!webFile("og.png", req, res);
      { const m = p.match(/^\/pictures\/([a-z0-9-]+\.(?:jpg|png|webp))$/); if (m && webFile(`pictures/${m[1]}`, req, res)) return true; }
      if (p === "/favicon.ico") { res.writeHead(302, { location: "/icon-180.png" }); res.end(); return true; }
      if (p === "/code") { res.writeHead(302, { location: CODE }); res.end(); return true; }
    }
    if (req.method !== "POST" || !/^\/v1\/(?:waitlist|early|early\/off|referrals\/(?:look|ask|agree|quit))$/.test(p)) return false;
    try { return await this.post(req, res, p, o); } catch (e: any) { if (!(e instanceof Refused)) throw e; if (e.status === 413) res.setHeader("connection", "close"); return json(res, e.status, { error: e.message }); }
  }
  /** Whoever sent somebody here gets one more. A page that a browser only fetches ahead was seen by nobody. */
  private visited(req: IncomingMessage, url: URL, o: { place: string; tries: Tries }) { const r = url.searchParams.get("r"); if (!r || req.method !== "GET" || /prefetch/.test(`${req.headers["sec-purpose"] ?? ""}${req.headers.purpose ?? ""}`) || !o.tries(`link ${o.place}`, 60)) return; this.w.referrals.visit(r, o.place, String(req.headers["user-agent"] ?? "")); }
  private link = (code: string) => `${this.base}/?r=${code}`;

  private async post(req: IncomingMessage, res: ServerResponse, p: string, o: { place: string; tries: Tries }): Promise<true> {
    const w = this.w, r = w.referrals, agent = String(req.headers["user-agent"] ?? "");
    if (p === "/v1/waitlist") {
      if (!o.tries("waitlist total", 600) || !o.tries("waitlist " + o.place, 6)) {
        res.setHeader("retry-after", "600");
        return json(res, 429, { error: BUSY });
      }
      if (req.headers["content-type"]?.split(";")[0]?.trim() !== "application/json" ||
          (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin"))
        return json(res, 403, { error: "Please use the Wingman waitlist page." });
      const b = z.object({ email: z.string().max(300), consent: z.literal(true), website: z.string().max(500).optional(),
        r: z.string().regex(/^[2-9a-hjkmnp-z]{10}$/).optional() }).strict().safeParse(await read(req, 2000));
      if (!b.success) return json(res, 400, { error: "Enter your email and agree to waitlist updates." });
      if (b.data.website) return json(res, 200, { ok: true });
      let email: string;
      try { email = mailOf(b.data.email); }
      catch { return json(res, 400, { error: "Check your email address and try again." }); }
      try {
        // The same early-access row powers opt-out and referral credit. Never return its id or a personal link.
        w.early.waitlist(email, () => {
          if (b.data.r) r.join(email, b.data.r, o.place, agent);
          else w.early.add(email);
        });
      } catch { return json(res, 503, { error: "We couldn’t save your request. Please try again later." }); }
      return json(res, 200, { ok: true });
    }
    if (p.startsWith("/v1/early")) {
      if (!o.tries(`early ${o.place}`, 6)) return json(res, 429, { error: BUSY }); const b = z.object({ email: z.string().max(300), r: z.string().max(40).optional().catch(undefined) }).safeParse(await read(req, 2000));
      // Off the list again, by whoever knows the address. It says the same whether it was on it or not.
      if (p === "/v1/early/off") { if (!b.success) return json(res, 400, { error: "Type the address you left." }); r.leave(b.data.email); return json(res, 200, { ok: true }); }
      // Anyone may leave an address. The answer never says whether it was there already: everybody gets a new link of their own.
      if (!b.success) return json(res, 400, { error: "Type your email address first, like you@example.com." });
      try { const a = r.join(b.data.email, b.data.r, o.place, agent); if (a.fresh) w.wantsIn(); return json(res, 200, { ok: true, ...("code" in a ? { link: this.link(a.code), mine: `${this.base}/friends#${a.key}` } : {}) }); } catch (e: any) { return json(res, 400, { error: e.message }); }
    }
    if (p === "/v1/referrals/ask") {
      if (!o.tries(`partner ${o.place}`, 3)) return json(res, 429, { error: BUSY }); const b = z.object({ name: z.string().max(200), email: z.string().max(300), place: z.string().max(500), how: z.string().max(3000), terms: z.literal(true) }).safeParse(await read(req));
      if (!b.success) return json(res, 400, { error: b.error.issues.some(i => i.path[0] === "terms") ? "Tick that you’ve read the terms." : "Fill in all four fields." }); let a; try { a = r.ask(b.data); } catch (e: any) { if (e instanceof Refused) throw e; return json(res, 400, { error: e.message }); }
      w.notices.add({ kind: "done", title: "Somebody wants to be a partner", body: `${r.waiting() === 1 ? "One request waits" : `${r.waiting()} requests wait`} for your yes or no, in the browser under Settings, Friends and partners.`, key: `partner:${new Date().toISOString().slice(0, 10)}` }); w.audit.log("stranger", "partner.asked", "public page"); return json(res, 200, { ok: true, mine: `${this.base}/partners/mine#${a.key}` });
    }
    if (!o.tries(`key ${o.place}`, 60)) return json(res, 429, { error: BUSY }); const b = z.object({ key: z.string().max(60), percent: z.number().optional(), months: z.number().optional() }).safeParse(await read(req, 1000)); if (!b.success) throw new Refused(404, "This link is over, or a part of it is missing. Ask for a new one.");
    if (p === "/v1/referrals/agree") { const x = r.agree(b.data.key, { percent: b.data.percent ?? 0, months: b.data.months ?? 0 }); w.audit.log("partner", "partner.agreed", String(x.id), `${x.agreed!.percent} percent, ${x.agreed!.months} months`); }
    if (p === "/v1/referrals/quit") { r.quit(b.data.key); return json(res, 200, { ok: true }); }
    const { code, ...v } = r.look(b.data.key) as any; return json(res, 200, { ...v, ...(code ? { link: this.link(code) } : {}) });
  }

  /** What somebody with an account may ask: their link. 0 is the owner, who has the rest as well. */
  async mine(req: IncomingMessage, res: ServerResponse, url: URL, who: number): Promise<boolean> {
    const p = url.pathname, r = this.w.referrals; if (this.inner || !/^\/v1\/(?:referrals|early)(?:\/|$)/.test(p)) return false; if (who && !p.startsWith("/v1/referrals")) return false;
    if (p === "/v1/referrals" && req.method === "GET") { const m = r.mine(who); return json(res, 200, { link: this.link(m.code), visits: m.visits, asked: m.asked, page: `${this.base}/friends` }); }
    if (who) return json(res, 403, { error: "That is for whoever runs this server." });
    const list = () => { const at = new Map(r.line(20_000).map(x => [x.id, x])); return { list: this.w.early.list().map(e => { const x = at.get(e.id); return { ...e, place: x?.place, friends: x?.friends ?? 0, brought: x?.brought ?? false }; }), count: this.w.early.count() }; };
    if (p === "/v1/early") return json(res, 200, list()); { const m = p.match(/^\/v1\/early\/(\d+)$/); if (m && req.method === "DELETE") { r.gone(Number(m[1])); this.w.early.remove(Number(m[1])); return json(res, 200, list()); } }
    if (p !== "/v1/referrals/admin") return json(res, 404, { error: "not found" });
    try { if (req.method === "POST") this.admin(await read(req)); } catch (e: any) { if (e instanceof Refused) return json(res, e.status, { error: e.message }); throw e; } if (this.people) r.prune(this.people.list().map(x => x.id));
    const v = r.all(), names = new Map((this.people?.list() ?? []).map(x => [x.id, x.name])), link = <T extends { code: string | null }>({ code, ...x }: T) => ({ ...x, link: code && this.link(code) }); return json(res, 200, { ...v, partners: v.partners.map(link), friends: v.friends.map(({ who, ...f }) => link({ ...f, name: f.kind === "person" ? who ? names.get(who) ?? "Somebody" : "You" : f.email ?? "Somebody who left" })) });
  }
  private admin(raw: unknown) {
    const id = z.number().int().positive(), money = z.union([z.string().max(20), z.number()]), note = z.string().max(400).optional(), mark = z.string().max(80).optional();
    const b = z.discriminatedUnion("do", [...(["yes", "no", "stop", "remove", "cut", "count"] as const).map(d => z.object({ do: z.literal(d), id }).strict()), z.object({ do: z.literal("share"), percent: z.number().nullable(), months: z.number().optional(), currency: z.string().max(3).optional() }).strict(), ...(["earned", "paid", "correct"] as const).map(d => z.object({ do: z.literal(d), id, amount: money, note, mark }).strict())] as any).safeParse(raw) as { success: boolean; data: any };
    if (!b.success) throw new Refused(400, "That can’t be done. Send do, and what belongs to it."); const d = b.data; this.w.referrals.act(d);
    this.w.audit.log("owner", `partner.${d.do}`, d.id ? String(d.id) : d.do === "share" ? String(d.percent ?? "none") : "", d.amount !== undefined ? String(d.amount) : undefined);
  }

  /** Nothing is there. People get a page that says so, programs a short word. */
  lost(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
    if (this.inner || req.method !== "GET" || /^\/(?:v1|mcp|hooks|door|p)\//.test(url.pathname) || !String(req.headers.accept ?? "").includes("text/html")) return false; const f = fileOf("lost.html"); if (!f) return false;
    give(req, res, { data: Buffer.from(f.toString().replace("<!--top-->", top("", false)).replace("<!--foot-->", foot(""))), type: "text/html; charset=utf-8", status: 404, head: { "x-robots-tag": "noindex" } }); return true;
  }
}

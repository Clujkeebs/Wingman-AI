// An agent's own browser: a real Chromium on this server, one private window for each agent. It reads a page as numbered
// lines, the way the iPad's screen is read, and every step passes the same gate. The owner can watch it live in the app and
// take over, which is also how they sign in: passwords are typed by them and never by an agent. Everything it loads goes
// through gate.ts, which keeps it out of this server's own network.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser as Chrome, type BrowserContext, type Frame, type Page, type Request } from "playwright-core";
import { SECRET_FIELD } from "../core/effects.js";
import { siteOf } from "../core/vault.js";
import type { Element } from "../ictrl/pagesource.js";
import { Gate, publicAddress } from "./gate.js";

const SIZE = { width: 1180, height: 820 }, TABS = 3, IDLE = 10 * 60_000, STUCK = "This page has stopped answering. Open another one.";
export const CHANGED = "The page changed. Read it again.";
/** It was carried out, so it must not be tried again. */
/** Carried out, and then something was in the way of reading on. */
export const done = (why: string) => `(It was done. Do not do it again. ${why})`;
export const LATE = "(It was done, and the next page is still loading. Do not do it again: read the page in a moment.)";
/** Only the public internet: never this server's own network. */
export const reachable = async (host: string): Promise<boolean> => !!await publicAddress(host);
export interface Seen { url: string; title: string; /** What can be used or read, numbered. */ elements: Element[]; text: string; /** The page goes on below. */ more: boolean; /** Stands for everything that is written in its fields, whole. */ filled?: string }
/** A file that goes into a page. */
export interface Attached { name: string; type: string; data: Buffer }
/** What a control is right now. `names`: what it calls itself, which can be two different things, say a label for screen readers and the words on it. */
export interface Told { kind: string; names: string[]; /** It has no words, so its name is a guess from the page's code. */ guessed: boolean; /** It hands in a form that is not a search. */ submits: boolean; /** A password, a code, a card number, or something the owner typed. */ secret: boolean }
/** What has the cursor. `button`: the one that Return presses then, whatever has the cursor; null when there is none. */
export interface Focus { on: "control" | "field" | "nothing"; told?: Told; button?: Told | null; search?: boolean }
interface Spot { frame: Frame; i: number; kind: string; names: string[] }
interface Tab { ctx: BrowserContext; page: Page; at: number; seen: Seen | null; spots: Spot[]; field?: string; /** What the owner typed here, never shown to a model. */ typed: string[]; /** Passwords and codes that code typed here, from the logins they keep. */ kept: string[]; stuck?: boolean }
/** Where an agent's window was last, so that the owner can open it again. */
export interface Last { get(scope: string): { url: string; title: string } | null; set(scope: string, v: { url: string; title: string } | null): void }
/** Every way a page or its address can spell a secret: letter by letter as it is, percent-encoded (twice, too), as a plus, or as HTML writes it. */
const spelled = (k: string): RegExp => { const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&"), named: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;", " ": "&nbsp;" };
  return new RegExp([...k].map(c => { const pct = [...Buffer.from(c)].map(b => `%(?:25)*${[...b.toString(16).padStart(2, "0")].map(h => /\d/.test(h) ? h : `[${h}${h.toUpperCase()}]`).join("")}`).join(""); return /[A-Za-z0-9]/.test(c) ? `(?:${c}|${pct})` : `(?:${[quote(c), pct, `&#0*${c.codePointAt(0)};`, `&#[xX]0*${c.codePointAt(0)!.toString(16)};`, ...(named[c] ? [named[c]] : []), ...(c === " " ? ["\\+", "\\u00a0"] : [])].join("|")})`; }).join(""), "g"); };
/** Without the logins and codes that code typed in there. */
const hiding = (kept: string[]) => { const all = kept.filter(k => k.length > 3).map(spelled); return (s: string) => all.reduce((x, re) => x.replace(re, "(hidden)"), s); };
/** An address that carries one of them is shown without everything behind its path. */
const place = (kept: string[], url: string) => { const h = hiding(kept)(url); return h === url ? url : h.replace(/[?#].*$/s, ""); };
/** So many frames of a page can hold something that a login or a card goes into, and so many are looked at before there is a picture of it. */
const FRAMES = 24;
const inMemory = (): Last => { const m = new Map<string, { url: string; title: string }>(); return { get: s => m.get(s) ?? null, set: (s, v) => { if (v) m.set(s, v); else m.delete(s); } }; };

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
/** A page that never stops running answers nothing, and nothing may wait for it for ever. */
async function within<T>(p: Promise<T>, ms: number, say: string): Promise<T> {
  let late: NodeJS.Timeout | undefined; p.catch(() => {});
  try { return await Promise.race([p, new Promise<never>((_, no) => { late = setTimeout(() => no(new Error(say)), ms); })]); } finally { clearTimeout(late); }
}

/** A long text is shown cut, with a mark that says so. */
export const cut = (v: string) => v.length > 200 ? `${v.slice(0, 199)}…` : v;
/** The same for the same words in every field, and for nothing else. */
export const filled = (items: { k: string; v?: string }[]) => createHash("sha256").update(items.filter(x => /Field|TextView/.test(x.k)).map(x => x.v ?? "").join("\u0000")).digest("hex").slice(0, 16);

/** Runs in the page: what a control is and what it is called. */
const LIB = `
  const tidy = s => (s || "").replace(/\\s+/g, " ").trim(), letters = s => /[\\p{L}\\p{N}]/u.test(s), his = (window.__wmHis ??= new WeakSet());
  // A link leads somewhere. One that only runs something, or is dressed as a button, is a button.
  const acts = e => { const h = (e.getAttribute("href") || "").trim(); return !h || /^javascript:/i.test(h) || h === "#" || h[0] === "#" && !document.getElementById(h.slice(1)) || e.hasAttribute("onclick") || e.hasAttribute("data-method") || e.hasAttribute("data-confirm") || /(?:^|[\\s_-])(?:btn|button)(?:$|[\\s_-])/i.test(e.getAttribute("class") || "") };
  const kind = e => { const g = e.tagName, r = e.getAttribute("role"), y = (e.type || "").toLowerCase();
    if (g === "INPUT") return y === "file" ? "FileField" : y === "password" ? "SecureTextField" : y === "search" ? "SearchField" : /^(?:checkbox|radio)$/.test(y) ? "Switch" : /^(?:submit|button|image|reset)$/.test(y) ? "Button" : y === "hidden" ? "" : "TextField";
    if (g === "TEXTAREA" || e.isContentEditable && !e.parentElement?.isContentEditable) return "TextView"; if (g === "SELECT") return "PopUpButton";
    if (g === "BUTTON" || g === "SUMMARY" || r === "button" || r === "menuitem" || r === "option") return "Button"; if (r === "tab") return "Tab"; if (r === "checkbox" || r === "switch" || r === "radio") return "Switch"; if (/^(?:searchbox|textbox|combobox)$/.test(r) && !e.querySelector("input,textarea,select,[contenteditable]")) return r === "searchbox" ? "SearchField" : "TextField"; // else the real one is inside
    if (g === "A" && (e.hasAttribute("href") || e.hasAttribute("onclick")) || r === "link") return g === "A" && acts(e) ? "Button" : "Link"; return null };
  const names = e => { const out = [], add = s => { s = tidy(s).slice(0, 200); if (s && !out.some(x => x.toLowerCase() === s.toLowerCase())) out.push(s) };
    const y = (e.type || "").toLowerCase(), by = e.getAttribute("aria-labelledby"), push = e.tagName === "INPUT" && /^(?:submit|button|reset|image)$/.test(y), field = !push && (/^(?:INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable);
    add(e.getAttribute("aria-label")); if (by) add(by.split(/\\s+/).map(i => document.getElementById(i)?.textContent).join(" "));
    if (push) { add(y === "image" ? e.alt || "Submit" : e.value || (y === "submit" ? "Submit" : y === "reset" ? "Reset" : "")) } else if (field) { if (e.labels) add([...e.labels].map(l => l.innerText).join(" ")) } else add(e.innerText);
    if (!out.some(letters)) { add(e.getAttribute("placeholder")); add(e.getAttribute("alt")); add(e.getAttribute("title")); if (!field) { add(e.querySelector("img[alt]")?.alt); add(e.querySelector("svg title")?.textContent); add(e.querySelector("svg[aria-label],[role=img][aria-label]")?.getAttribute("aria-label")) } }
    if (!out.length && field) add(e.name); if (y === "file") { const a = e.getAttribute("accept") || "", n = (out[0] || "files") + (/image|jpe?g|png/i.test(a) ? " (pictures)" : /pdf/i.test(a) ? " (documents)" : "") + (e.multiple ? ", several" : ", one"); return [n] } return out };
  // An icon without a word: what the page's own code calls it. The last word is what it is: "post-menu" is a menu.
  const guess = e => { const known = /^(?:trash|delete|remove|discard|bin|pay|buy|checkout|purchase|send|submit|post|publish|share|close|menu|hamburger|search|cart|edit|like|heart|play|pause|next|prev|previous|back|more|settings|download|upload|copy|info|help|expand|collapse|filter|refresh|calendar|user|profile|login|logout)$/;
    const inner = [...e.querySelectorAll("svg,i,use,span,img")].slice(0, 6), from = [e.getAttribute("data-testid"), e.getAttribute("data-test"), e.getAttribute("data-action"), e.getAttribute("name"), e.id, e.getAttribute("class"), ...inner.flatMap(x => [x.getAttribute("data-icon"), x.getAttribute("class"), x.getAttribute("href") || x.getAttribute("xlink:href"), (x.getAttribute("src") || "").split("/").pop()])];
    for (const s of from) { const w = String(s || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(x => known.test(x)); if (w.length) return w[w.length - 1] === "hamburger" ? "menu" : w[w.length - 1] } return "" };
  const finds = f => f.getAttribute("role") === "search" || !!f.closest("[role=search]") || !!f.querySelector("input[type=search]") || (f.method || "get").toLowerCase() !== "post" && [...f.elements].some(x => /^(?:q|query|search|s|k|keywords?|search_query|term)$/i.test(x.name || ""));
  const isSubmit = e => (e.tagName === "BUTTON" && (e.type || "submit") === "submit" || e.tagName === "INPUT" && /^(?:submit|image)$/.test(e.type)) && !!e.form;
  // What Return presses with the cursor there: the button itself, else the first one that hands in the form around it, else that form.
  const pushes = e => { if (/^(?:BUTTON|A|SUMMARY)$/.test(e.tagName) || e.tagName === "INPUT" && /^(?:submit|button|reset|image)$/.test(e.type)) return e; if (e.tagName === "TEXTAREA" || e.isContentEditable) return null;
    const f = e.form || e.closest("form"); return f ? [...f.elements, ...f.querySelectorAll("input[type=image]")].find(x => isSubmit(x) && !x.disabled) || f : null };
  const secret = e => { if (e.tagName === "INPUT" && e.type === "password") his.add(e); return his.has(e) || /password|one-time-code|^cc-/i.test(e.getAttribute?.("autocomplete") || "") };
  const tell = e => { const n = names(e), k = kind(e) || "", g = n.some(letters) || !/^(?:Button|Link|Tab|Switch)$/.test(k) ? "" : guess(e); return { kind: k, names: g ? [g] : n, guessed: !!g, submits: isSubmit(e) && !finds(e.form), secret: secret(e) } };`;
export const run = (body: string) => `(() => { ${LIB} ${body} })()`;
/** What is there, in reading order. */
export const COLLECT = run(`
  const out = [], kept = [], typed = window.__wmTyped ? [...window.__wmTyped.values()].filter(x => x.length > 2) : [];
  // What they typed themselves stays theirs, also when the page puts it in another field.
  const theirs = v => { v = String(v).trim(); return v.length > 2 && typed.some(x => x.includes(v) || x.length > 3 && v.includes(x)) };
  const seen = e => { const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) return null; const s = getComputedStyle(e); if (s.visibility === "hidden" || s.display === "none" || +s.opacity < 0.05) return null; return b };
  const walk = n => { if (out.length >= 260) return;
    if (n.nodeType === 3) { const t = n.textContent.replace(/\\s+/g, " ").trim(); if (t.length > 1 && n.parentElement && seen(n.parentElement)) { const last = out[out.length - 1]; if (last && last.k === "StaticText" && last.p === n.parentElement.parentElement && last.t.length < 300) last.t += " " + t; else out.push({ k: "StaticText", t: t.slice(0, 400), p: n.parentElement.parentElement, b: n.parentElement.getBoundingClientRect() }); } return; }
    if (n.nodeType !== 1 || /^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IFRAME)$/i.test(n.tagName)) return;
    const k = kind(n); if (k === "") return;
    if (k) { const b = seen(n); if (b || n.type === "checkbox" || n.type === "radio" || k === "FileField") { const x = tell(n), v = k === "FileField" ? [...n.files].map(f => f.name).join(", ") : x.secret ? (n.value || n.innerText ? "(filled)" : "") : /Field|TextView/.test(k) ? (theirs(n.value ?? n.innerText ?? "") ? "(filled)" : n.value ?? n.innerText ?? "") : k === "PopUpButton" ? n.selectedOptions?.[0]?.text ?? "" : k === "Switch" ? ((n.checked ?? n.getAttribute("aria-checked") === "true") ? "on" : "off") : "";
      out.push({ k, names: x.names, guessed: x.guessed, v: String(v).slice(0, 6000), off: !!n.disabled || n.getAttribute("aria-disabled") === "true", b: b || { x: 0, y: 0, width: 0, height: 0 }, i: kept.push(n) - 1 }); } return; }
    for (const c of (n.shadowRoot ? [...n.shadowRoot.childNodes, ...n.childNodes] : n.childNodes)) walk(c); };
  walk(document.body || document.documentElement); window.__wm = kept;
  return { title: document.title, width: innerWidth, height: innerHeight, items: out.map(({ p, ...x }) => ({ ...x, b: [x.b.x, x.b.y, x.b.width, x.b.height].map(Math.round) })), more: document.documentElement.scrollHeight > scrollY + innerHeight + 40 };`);
const DEEP = `let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;`;
export const FOCUS = run(`${DEEP}
  if (!a || a === document.body || a === document.documentElement) return { on: "nothing", button: null }; if (/^I?FRAME$/.test(a.tagName)) return { on: "frame" };
  const t = tell(a), p = pushes(a), f = a.form || a.closest("form"), search = t.kind === "SearchField" || !!f && finds(f) || !!a.closest("[role=search]");
  const button = !p || p === a ? null : p !== f ? tell(p) : search ? null : { kind: "Button", names: ["Submit"], guessed: false, submits: true, secret: false };
  return { on: !t.kind ? "nothing" : /Field|TextView|PopUpButton/.test(t.kind) ? "field" : "control", told: t, search, button };`);
/** The fields of a sign-in on this page: the name, the password, the code. Only what can be seen and filled. */
const SIGNIN = run(`
  const open = e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 20 && b.height > 8 && s.visibility !== "hidden" && s.display !== "none" && +s.opacity > 0.05 && !e.disabled && !e.readOnly && b.right > 0 && b.left < innerWidth + 50 };
  const all = [], into = r => { for (const e of r.querySelectorAll("*")) { if (e.tagName === "INPUT") all.push(e); if (e.shadowRoot) into(e.shadowRoot) } }; into(document);
  const on = all.filter(e => /^(?:text|email|tel|password|number|)$/.test(e.getAttribute("type") || "") && open(e)), word = e => [e.autocomplete, e.name, e.id, ...names(e), e.placeholder].join(" ").toLowerCase();
  const pass = on.filter(e => e.type === "password"), code = on.filter(e => e.type !== "password" && !/search/.test(word(e)) && (/one-time-code/.test(e.autocomplete) || /\\b(?:otp|totp|2fa|mfa|verification|one[- ]?time|authenticator|security code|6[- ]digit)\\b|(?:^|[ _-])code(?:$|[ _-])/.test(word(e)) && !/zip|post|promo|coupon|country|area|discount|gift/.test(word(e))));
  const user = on.filter(e => e.type !== "password" && !code.includes(e) && !/search|\\bq\\b/.test(word(e)) && (/username|email/.test(e.autocomplete) || e.type === "email" || /user|e-?mail|log-?in|account|phone|member|identifier|\\bid\\b/.test(word(e)) || pass[0] && e.form && e.form === pass[0].form));
  const at = pass[0] || code[0] || user[0], f = at && (at.form || at.closest("form"));
  // Without a form, the button that belongs to it is the nearest one around it that isn't for something else.
  const near = e => { for (let p = e.parentElement, i = 0; p && i < 8; p = p.parentElement, i++) { const b = [...p.querySelectorAll("button,[role=button],input[type=submit],input[type=button]")].filter(x => open(x) && letters(names(x).join(" ")) && !/forgot|show|hide|reveal|google|apple|facebook|microsoft|github|passkey|sign ?up|create|register|back|cancel/i.test(names(x).join(" "))); if (b.length) return b.find(x => /log|sign|continue|next|submit|verify/i.test(names(x).join(" "))) || b[0] } return null };
  const push = at && (f ? pushes(at) : near(at)); window.__wmIn = { user: user[0], pass: pass[0], code: code[0], push: push && push !== f && push !== at ? push : null };
  return { user: !!user[0], has: !!(user[0] && user[0].value), pass: pass.length, fresh: pass.some(e => /new-password/.test(e.autocomplete)) || pass.length > 1, code: !!code[0], to: f && f.getAttribute("action") ? f.action : "", push: push && push !== f && push !== at ? names(push) : [], head: tidy([document.title, ...[...document.querySelectorAll("h1,h2,legend")].slice(0, 6).map(e => e.innerText)].join(" ")).slice(0, 400) };`);
/** A page that asks only for a name or an address: is that a sign-in, or their newsletter? */
const SIGNS = /\b(?:sign[ -]?in|log[ -]?in|log[ -]?on|signin|login|logon|auth|sso|welcome back|anmeld\w*|einloggen|connexion|connecter|identifi\w*|iniciar sesi[oó]n|acceder|accedi|entrar|inloggen|logga in|zaloguj\w*|account)\b/i;
/** The fields of a card form. A shop often puts them into frames of the company that handles its payments. */
const CARDS = run(`
  const open = e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 20 && b.height > 8 && s.visibility !== "hidden" && s.display !== "none" && +s.opacity > 0.05 && !e.disabled && !e.readOnly };
  const all = [], into = r => { for (const e of r.querySelectorAll("*")) { if (/^(?:INPUT|SELECT)$/.test(e.tagName) && open(e)) all.push(e); if (e.shadowRoot) into(e.shadowRoot) } }; into(document);
  const word = e => [e.autocomplete, e.name, e.id, e.getAttribute("data-elements-stable-field-name"), ...names(e), e.placeholder].join(" ").toLowerCase(), pick = (auto, re, not) => all.find(e => e.autocomplete === auto) || all.find(e => re.test(word(e)) && !(not && not.test(word(e))));
  const f = { number: pick("cc-number", /card.?(?:number|no\\b|num)|cc.?num|encryptedcardnumber|\\bpan\\b/, /gift|loyal|member|phone/), exp: pick("cc-exp", /expir|exp.?date|mm ?\\/ ?yy|valid (?:thru|until)/, /month|year/), month: pick("cc-exp-month", /exp\\w*[-_ ]?(?:month|mm)|(?:card|cc)[-_ ]?month/), year: pick("cc-exp-year", /exp\\w*[-_ ]?(?:year|yy)|(?:card|cc)[-_ ]?year/), code: pick("cc-csc", /cvc|cvv|csc|cvn|security.?code|card.?code/, /gift|promo/), name: pick("cc-name", /name.?on.?card|card.?holder|cc.?name/) };
  if (f.exp && (f.exp === f.month || f.exp === f.year || f.month && f.year)) f.exp = null; f.zip = f.number || f.exp || f.code ? all.find(e => /postal|zip/.test(word(e)) && !/shipping|delivery/.test(word(e)) && !e.value) : null; window.__wmCard = f; return Object.fromEntries(Object.entries(f).map(([k, e]) => [k, e ? e.tagName : ""]));`);
/** Companies that take card numbers for shops, in frames of their own. */
const PAYERS = /(?:^|\.)(?:stripe\.com|stripe\.network|adyen\.com|braintreegateway\.com|braintree-api\.com|paypal\.com|paypalobjects\.com|squareup\.com|squarecdn\.com|shopifycs\.com|shopify\.com|shop\.app|checkout\.com|worldpay\.com|cybersource\.com|authorize\.net|mollie\.com|klarna\.com|spreedly\.com|recurly\.com|chargebee\.com|bluesnap\.com|globalpay\.com|payments-amazon\.com|datatrans\.com|saferpay\.com|windcave\.com)$/;
export interface PayCard { number: string; month: string; year: string; code: string; name: string; zip: string }
/** While the owner types, whatever takes the words is his, also when the cursor jumps from box to box. */
const HIS = (on: boolean) => run(`window.__wmOn = ${on}; if (!window.__wmEar) { window.__wmEar = true; document.addEventListener("input", e => { if (window.__wmOn) his.add(e.composedPath()[0] || e.target) }, true); }`);

export class Browsers {
  private chrome: Promise<Chrome> | null = null;
  private tabs = new Map<string, Tab>();
  private timer?: NodeJS.Timeout;
  private gate: Gate;
  private waking = new Map<string, Promise<unknown>>();
  /** Told when a page opens or a window closes. */
  onChange: (scope: string) => void = () => {};
  /** Is this agent working, or waiting for the owner? Its window is the last to go. */
  busy: (scope: string) => boolean = () => false;
  last: Last = inMemory();
  constructor(private dir: string, private reach: (host: string) => Promise<string | null> = publicAddress, private zone: () => string | null = () => null) { this.gate = new Gate(h => this.reach(h)); }
  /** Is a browser installed here? */
  static get here(): boolean {
    if (process.env.WINGMAN_CHROMIUM) return existsSync(process.env.WINGMAN_CHROMIUM);
    try { if (existsSync(chromium.executablePath())) return true; } catch { /* not this one */ }
    // The image has only the part that runs without a window, which executablePath() does not name.
    try { return readdirSync(process.env.PLAYWRIGHT_BROWSERS_PATH || join(process.env.HOME ?? "", ".cache", "ms-playwright")).some(d => /^chromium_headless_shell-\d/.test(d)); } catch { return false; }
  }

  private launch(): Promise<Chrome> {
    if (this.chrome) return this.chrome;
    const mine: Promise<Chrome> = this.gate.start().then(server => chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}),
      // Nothing goes past the gate: not this machine's own addresses, and not the calls a page can make beside its proxy.
      args: ["--disable-dev-shm-usage", "--disable-gpu", "--mute-audio", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp"], proxy: { server, bypass: "<-loopback>" },
      // It gets nothing of the brain's environment.
      env: Object.fromEntries(["PATH", "HOME", "TMPDIR"].flatMap(k => process.env[k] ? [[k, process.env[k]!]] : [])) }))
      .then(b => { b.on("disconnected", () => { if (this.chrome !== mine) return; this.chrome = null; for (const s of [...this.tabs.keys()]) { this.tabs.delete(s); this.onChange(s); } }); return b; }, e => { if (this.chrome === mine) this.chrome = null; throw new Error(`The browser didn't start: ${String(e.message).split("\n")[0]}`); });
    return this.chrome = mine;
  }
  private file(scope: string) { return join(this.dir, `${scope.replace(/[^a-z0-9-]/gi, "")}.json`); }
  private async allowed(url: string): Promise<boolean> { try { const u = new URL(url); return /^https?:$/.test(u.protocol) && !!await this.reach(u.hostname.replace(/^\[|\]$/g, "")); } catch { return false; } }
  has(scope: string): boolean { return this.tabs.has(scope); }
  /** Where it is now, for the app. */
  where(scope: string): { url: string; title: string } | null { const t = this.tabs.get(scope); return t ? { url: place(t.kept, t.page.url()), title: t.seen?.title ?? "" } : null; }
  /** Opens the owner a window that was closed meanwhile, at the page where it was. False when there is none. */
  async wake(scope: string): Promise<boolean> {
    if (this.tabs.has(scope) && !this.waking.has(scope)) return true; const l = this.last.get(scope); if (!l) return false;
    const now = this.waking.get(scope) ?? this.open(scope, l.url).finally(() => this.waking.delete(scope)); this.waking.set(scope, now); await now; return true;
  }
  private async tab(scope: string): Promise<Tab> {
    const had = this.tabs.get(scope); if (had && !had.page.isClosed()) { had.at = Date.now(); return had; } await this.closing.get(scope); // its sign-ins are still being written
    // One that nobody is using makes room, the longest idle first. Its sign-ins are kept.
    while (this.tabs.size >= TABS) await this.close([...this.tabs].sort((a, b) => Number(this.busy(a[0])) - Number(this.busy(b[0])) || a[1].at - b[1].at)[0]![0]);
    this.starting++; try { return await this.fresh(scope); } finally { this.starting--; }
  }
  private starting = 0;
  private async fresh(scope: string): Promise<Tab> {
    const chrome = await this.launch(), saved = this.file(scope);
    const ctx = await chrome.newContext({ viewport: SIZE, acceptDownloads: false, serviceWorkers: "block", locale: "en-US", ...(this.zone() ? { timezoneId: this.zone()! } : {}), ...(existsSync(saved) ? { storageState: saved } : {}) });
    const page = await ctx.newPage(), t: Tab = { ctx, page, at: Date.now(), seen: null, spots: [], typed: [], kept: [] };
    page.setDefaultTimeout(10_000); page.on("dialog", d => void d.dismiss().catch(() => {}));
    // A link that opens a new window goes on in the same one.
    ctx.on("page", p => { if (p !== page) void p.waitForLoadState("domcontentloaded", { timeout: 10_000 }).catch(() => {}).then(async () => { const u = p.url(); await p.close().catch(() => {}); if (/^https?:/.test(u)) await page.goto(u, { waitUntil: "domcontentloaded" }).catch(() => {}); }); });
    this.tabs.set(scope, t); this.timer ??= setInterval(() => { for (const [s, x] of this.tabs) if (Date.now() - x.at > IDLE * (this.busy(s) ? 3 : 1)) void this.close(s); }, 60_000); this.timer.unref();
    return t;
  }
  private async settle(p: Page) { await p.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {}); await p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {}); }
  /** Does something that may lead to another page, and waits for that page. True when it was still on its way after 25 seconds: it is done all the same. */
  private async moving(t: Tab, act: (going: () => boolean) => Promise<void>): Promise<boolean> {
    const p = t.page, main = p.mainFrame(); let going: Request | null = null, there = () => {}; const done = new Promise<void>(r => (there = r));
    const asks = (r: Request) => { try { if (r.isNavigationRequest() && r.frame() === main) going = r; } catch { /* not a page's own */ } }, over = (r: Request) => { if (r === going) there(); }, moved = (f: Frame) => { if (f === main && going) there(); };
    p.on("request", asks); p.on("requestfailed", over); p.on("requestfinished", over); p.on("framenavigated", moved);
    try { await act(() => !!going); await sleep(150); return !!going && !await Promise.race([done.then(() => true), sleep(25_000).then(() => false)]); }
    finally { p.off("request", asks); p.off("requestfailed", over); p.off("requestfinished", over); p.off("framenavigated", moved); }
  }
  private async after(scope: string, t: Tab, slow: boolean): Promise<Seen> {
    this.onChange(scope); if (!slow) { await this.settle(t.page); const no = await this.read(scope).then(s => { t.seen = s; return null; }, e => e as Error); if (!no) return t.seen!; return t.seen = { url: place(t.kept, t.page.url()), title: t.seen?.title ?? "", elements: [], text: done(no.message), more: false }; }
    return t.seen = { url: place(t.kept, t.page.url()), title: t.seen?.title ?? "", elements: [], text: LATE, more: false };
  }

  async open(scope: string, url: string): Promise<Seen> {
    const u = /^[a-z][\w+.-]*:/i.test(url) ? url : `https://${url}`; if (!/^https?:/i.test(u) || !(await this.allowed(u))) throw new Error("That address can't be opened from here.");
    if (this.tabs.get(scope)?.stuck) await this.close(scope);
    const t = await this.tab(scope); t.field = undefined;
    await t.page.goto(u, { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(e => { throw new Error(`The page didn't open: ${String(e.message).split("\n")[0]!.replace(/^page\.goto: /, "").slice(0, 120)}`); });
    await this.settle(t.page); this.onChange(scope); return this.read(scope);
  }
  async read(scope: string): Promise<Seen> {
    const t = this.tabs.get(scope); if (!t) throw new Error("No page is open yet. Open one first."); const hide = hiding(t.kept);
    t.at = Date.now(); const elements: Element[] = [], lines: string[] = [], main = t.page.mainFrame(); t.spots = []; let more = false, size = 0;
    const look = (f: Frame) => within(f.evaluate(COLLECT) as Promise<any>, 5000, STUCK).catch(e => e.message === STUCK ? "stuck" : null), frames = t.page.frames().slice(0, 8);
    const got = await Promise.all(frames.map(async f => await look(f) ?? (f === main ? (await sleep(300), await look(f)) : null))), top = got[frames.indexOf(main)];
    if (top === "stuck") { t.stuck = true; throw new Error(STUCK); }
    for (const [k, frame] of frames.entries()) {
      const g = got[k]; if (!g || g === "stuck") continue;
      if (frame === main) more = g.more; else if (g.items.length) lines.push("(inside a frame)");
      for (const x of g.items) {
        if (t.kept.length) { x.t = hide(x.t ?? ""); x.v = hide(String(x.v ?? "")); x.names = (x.names ?? []).map(hide); }
        const words = x.k === "StaticText" ? x.t : /Field|TextView|PopUpButton/.test(x.k) ? x.names[0] ?? "" : x.names.join(" / "), v = x.v && x.v !== "(filled)" && /Field|TextView/.test(x.k) && (SECRET_FIELD.test(x.names.join(" ")) || this.his(t, x.v)) ? "(filled)" : cut(String(x.v ?? ""));
        const n = elements.length + 1, text = `${words}${v ? ` = ${v}` : ""}`; if (!text.trim() && x.k === "StaticText") continue;
        if ((size += text.length) > 14_000) { more = true; break; }
        elements.push({ n, kind: x.k, text: x.guessed ? "" : text, x: Math.round(x.b[0] + x.b[2] / 2), y: Math.round(x.b[1] + x.b[3] / 2), w: x.b[2], h: x.b[3] }); t.spots.push({ frame, i: x.i ?? -1, kind: x.k, names: x.names ?? [] });
        lines.push(x.k === "StaticText" ? text : `[${n}] ${x.k} ${x.guessed ? `(an icon, probably ${words})` : text || "(no name)"}${x.off ? " (off)" : ""}`);
      }
    }
    const url = place(t.kept, t.page.url()), title = hide(String(top?.title ?? "")).slice(0, 160); if (/^https?:/.test(url)) this.last.set(scope, { url, title });
    return t.seen = { url, title, elements, text: lines.join("\n"), more, filled: filled(got.flatMap(g => g && g !== "stuck" ? g.items : [])) };
  }
  /** Is this value something he typed himself? Pages often put a new field in place of the one he used. */
  private his(t: Tab, v: string): boolean { const all = t.typed.join(""); return v.length > 2 && all.includes(v) || t.typed.some(x => x.trim().length > 3 && v.includes(x.trim())); }
  /** What the number stands for on the page that was read last. */
  spot(scope: string, n: number): { element: Element; seen: Seen } { const t = this.tabs.get(scope), e = t?.seen?.elements[n - 1]; if (!t?.seen || !e || !(t.spots[n - 1]?.i! >= 0)) throw new Error(`There is nothing to use at ${n}. Read the page again.`); return { element: e, seen: t.seen }; }
  seen(scope: string): Seen | null { return this.tabs.get(scope)?.seen ?? null; }
  field(scope: string): string | undefined { return this.tabs.get(scope)?.field; }
  /** What it is at this moment, not when it was read. A page can put other words on the same button. */
  async look(scope: string, n: number): Promise<Told> {
    this.spot(scope, n); const s = this.tabs.get(scope)!.spots[n - 1]!, flat = (x: string[]) => x.join("|").toLowerCase().replace(/\d+/g, "#"); // a countdown on a button is still the same button
    const now = await within(s.frame.evaluate(run(`const e = window.__wm && window.__wm[${s.i}]; return e && e.isConnected ? tell(e) : null;`)) as Promise<Told | null>, 5000, STUCK).catch(e => { if (e.message === STUCK) throw e; return null; });
    if (!now || now.kind !== s.kind || flat(now.names) !== flat(s.names)) throw new Error(CHANGED); return now;
  }
  /** What has the cursor, wherever it is: Return does what that is for. */
  async focus(scope: string): Promise<Focus> {
    const t = this.tabs.get(scope); if (!t) throw new Error("No page is open yet. Open one first."); let f: Frame | null = t.page.mainFrame();
    for (let i = 0; f && i < 5; i++) {
      const at: any = await within(f.evaluate(FOCUS) as Promise<any>, 5000, STUCK); if (at.on !== "frame") return at;
      const h: any = await within(f.evaluateHandle(run(`${DEEP} return a;`)), 5000, STUCK); f = await h.asElement()?.contentFrame() ?? null;
    }
    return { on: "nothing" };
  }
  private async handle(scope: string, n: number) {
    await this.look(scope, n); const t = this.tabs.get(scope)!, s = t.spots[n - 1]!, h = (await within(s.frame.evaluateHandle(`window.__wm && window.__wm[${s.i}]`), 5000, STUCK)).asElement() as any;
    if (!h) throw new Error(CHANGED); return { t, h };
  }
  /** Only the position of a validated target. Never expose field contents or owner input. */
  point?: (scope: string, x: number, y: number, action: "click" | "type") => void;
  private async mark(scope: string, h: import("playwright-core").ElementHandle, action: "click" | "type") {
    if (!this.point || !scope.startsWith("agent-")) return;
    // Playwright returns main-frame positions even for elements inside an iframe.
    const box = await within(h.boundingBox(), 250, STUCK).catch(() => null);
    if (box) this.point(scope, (box.x + box.width / 2) / SIZE.width, (box.y + box.height / 2) / SIZE.height, action);
  }
  async click(scope: string, n: number): Promise<Seen> {
    const { t, h } = await this.handle(scope, n), e = this.spot(scope, n).element;
    await this.mark(scope, h, "click");
    const slow = await this.moving(t, async going => { try { await h.click({ timeout: 6000, noWaitAfter: true }); } catch (x: any) {
      const why = String(x?.message ?? x); if (going() || /click action done/.test(why)) return; // it was clicked, whatever came after
      if (/not enabled/.test(why)) throw new Error("That is switched off right now."); if (!/intercepts pointer|not visible|outside of the viewport|not stable/i.test(why)) throw new Error(/not attached|destroyed|closed/i.test(why) ? CHANGED : "That can't be clicked.");
      await within(h.evaluate((b: any) => b.click()), 5000, STUCK).catch((y: any) => { if (y.message === STUCK && !going()) throw y; }); // it lies under something, and a click still reaches it
    } });
    t.field = /Field|TextView/.test(e.kind) ? e.text.split(" = ")[0] : undefined; return this.after(scope, t, slow);
  }
  async type(scope: string, n: number, text: string): Promise<Seen> {
    const { t, h } = await this.handle(scope, n), e = this.spot(scope, n).element; t.field = e.text.split(" = ")[0]; const many = e.kind === "TextView", say = many ? text : text.replace(/[\r\n]+/g, " ").trimEnd(); // a line break in a single line would be Return
    await this.mark(scope, h, "type");
    const slow = await this.moving(t, async () => { if (e.kind === "PopUpButton") await h.selectOption({ label: text }, { noWaitAfter: true }).catch(() => { throw new Error(`"${text}" is not one of the choices.`); });
      else await h.fill(say, { noWaitAfter: true }).catch(async () => {
        // Never a click: what looks like a field can be a button.
        if (!await within(h.evaluate((e: any) => { e.focus(); return e.ownerDocument.activeElement === e || !!e.getRootNode().activeElement && e.getRootNode().activeElement === e; }), 5000, STUCK)) throw new Error("Nothing can be typed there."); for (const [i, l] of say.split(/\r?\n/).entries()) { if (i) await within(t.page.keyboard.press("Shift+Enter"), 5000, STUCK); await within(t.page.keyboard.type(l), 10_000, STUCK); } }); });
    return this.after(scope, t, slow);
  }
  async attach(scope: string, n: number, files: Attached[]): Promise<Seen> { const { t, h } = await this.handle(scope, n); const slow = await this.moving(t, async () => { await within(h.setInputFiles(files.map(f => ({ name: f.name, mimeType: f.type, buffer: f.data }))), 20_000, STUCK).catch((e: any) => { throw e.message === STUCK ? e : new Error(/multiple/i.test(e.message) ? "Only one file goes in there." : "Those files don't go in there."); }); }); return this.after(scope, t, slow); }
  async key(scope: string, key: string): Promise<Seen> { const t = await this.tab(scope); if (key === "Tab") t.field = undefined; return this.after(scope, t, await this.moving(t, () => within(t.page.keyboard.press(key), 8000, STUCK))); }
  async scroll(scope: string, down: boolean): Promise<Seen> { const t = await this.tab(scope); await within(t.page.mouse.wheel(0, down ? 700 : -700), 5000, STUCK); await sleep(400); return this.read(scope); }
  async back(scope: string): Promise<Seen> { const t = await this.tab(scope); t.field = undefined; await t.page.goBack({ waitUntil: "domcontentloaded" }).catch(() => {}); await this.settle(t.page); return this.read(scope); }

  /** How the page looks, for the agent: what is on it now, or all of it from the top. Not where the owner typed something, because that is theirs. */
  async picture(scope: string, whole = false): Promise<Buffer> {
    const t = this.tabs.get(scope); if (!t || t.page.url() === "about:blank") throw new Error("Open a page first."); t.at = Date.now(); if (t.typed.length) throw new Error("The owner typed something on this page, so there are no pictures of it.");
    if (t.kept.length) for (const f of t.page.frames().slice(0, FRAMES)) { const on = await within(f.evaluate(`[...document.querySelectorAll("input,textarea")].map(e => [e.type === "password" && !!e.value, e.value]).concat([[false, document.body ? document.body.innerText : ""]])`) as Promise<[boolean, string][]>, 5000, STUCK).catch(() => [] as [boolean, string][]); if (on.some(([p, v]) => p || hiding(t.kept)(String(v)) !== String(v))) throw new Error("There is a password on this page, so there are no pictures of it."); }
    if (!whole) return within(t.page.screenshot({ type: "jpeg", quality: 72, timeout: 12_000 }), 14_000, STUCK);
    // Pictures further down are loaded only once somebody gets there.
    const high = Math.min(5000, await within(t.page.evaluate(() => (globalThis as any).document.documentElement.scrollHeight as number), 5000, STUCK)), size = t.page.viewportSize() ?? { width: 1180, height: 820 }, was = await within(t.page.evaluate(() => (globalThis as any).scrollY as number), 5000, STUCK);
    for (let y = 0; y < high; y += size.height) { await within(t.page.evaluate(to => (globalThis as any).scrollTo(0, to), y), 5000, STUCK); await sleep(120); }
    await t.page.evaluate(() => (globalThis as any).scrollTo(0, 0)); await sleep(150);
    try { return await within(t.page.screenshot({ type: "jpeg", quality: 66, fullPage: true, clip: { x: 0, y: 0, width: size.width, height: Math.max(high, size.height) }, timeout: 20_000 }), 22_000, STUCK); } finally { await t.page.evaluate(to => (globalThis as any).scrollTo(0, to), was).catch(() => {}); }
  }

  // ---- the owner, watching and helping ----
  /** Watching it is using it. */
  async shot(scope: string): Promise<Buffer | null> { const t = this.tabs.get(scope); if (!t) return null; t.at = Date.now(); return t.page.screenshot({ type: "jpeg", quality: 55, timeout: 5000 }).catch(() => null); }
  /** What he does in it himself: a place from 0 to 1, words, or a key. Nothing of it is logged or shown to a model. */
  async hand(scope: string, o: { tap?: [number, number]; text?: string; key?: string; scroll?: number }): Promise<void> {
    const t = this.tabs.get(scope); if (!t) throw new Error("That window is closed."); t.at = Date.now();
    const his = (on: boolean) => Promise.all(t.page.frames().slice(0, FRAMES).map(f => within(f.evaluate(HIS(on)), 3000, STUCK).catch(() => {})));
    if (o.tap) await within(t.page.mouse.click(o.tap[0] * SIZE.width, o.tap[1] * SIZE.height), 8000, STUCK);
    if (o.text) { t.typed.push(o.text); if (t.typed.length > 60) t.typed.shift(); await his(true); try { await within(t.page.keyboard.type(o.text), 20_000, STUCK); } finally { await his(false); } }
    if (o.key) await within(t.page.keyboard.press(o.key), 8000, STUCK); if (o.scroll) await within(t.page.mouse.wheel(0, o.scroll * SIZE.height), 5000, STUCK);
    await this.settle(t.page); t.seen = null; await this.keep(scope, t);
  }
  /** Is this a page where a login may go: encrypted on its way. */
  secure = (u: URL): boolean => u.protocol === "https:";
  /** Types a login the owner keeps into the page that is open. `open` gives it out only for the site this page is really on, and is asked
   *  again at every step, because a sign-in can lead somewhere else. What is typed is never shown to a model, in no text and no picture. */
  async signIn(scope: string, open: (host: string, said: { head: string; push: string[] }) => { user: string; password: string; code?: () => string }): Promise<{ seen: Seen; how: "in" | "code" | "refused" }> {
    const t = this.tabs.get(scope); if (!t) throw new Error("No page is open yet. Open its sign-in page first."); t.at = Date.now(); let typed = false, coded = false;
    for (let step = 0; step < 5; step++) {
      const main = t.page.mainFrame(), at = new URL(main.url()); if (!this.secure(at)) throw new Error("This page isn't encrypted, so no password goes in there.");
      const f = await within(main.evaluate(SIGNIN) as Promise<{ user: boolean; has: boolean; pass: number; fresh: boolean; code: boolean; to: string; push: string[]; head: string }>, 6000, STUCK).catch(e => { if (e.message === STUCK) throw e; return null; }); if (!f) { await this.settle(t.page); continue; }
      const what = f.pass ? "pass" : f.code ? "code" : f.user ? "user" : null; if (!what || what === "user" && typed) { if (!typed && !coded) throw new Error("There is no sign-in on this page. Open its sign-in page first."); return { seen: await this.after(scope, t, false), how: "in" }; }
      if (f.fresh) throw new Error("This page wants a new password, it is no sign-in."); if (what === "pass" && typed) return { seen: await this.after(scope, t, false), how: "refused" }; if (what === "code" && coded) return { seen: await this.after(scope, t, false), how: "refused" };
      if (what === "user" && !SIGNS.test(`${f.head} ${f.push.join(" ")} ${at.pathname.replace(/[^a-z]+/gi, " ")} ${at.hostname.split(".")[0]}`)) throw new Error("There is no sign-in on this page. Open its sign-in page first.");
      const k = open(at.hostname, { head: f.head, push: f.push }); if (f.to) { const to = new URL(f.to, at); if (!this.secure(to) || siteOf(to.hostname) !== siteOf(at.hostname)) throw new Error("This page would send the password to another site, so it isn't typed."); }
      if (what === "code" && !k.code) return { seen: await this.after(scope, t, false), how: "code" };
      const field = async (n: "user" | "pass" | "code") => { const h = (await within(main.evaluateHandle(`window.__wmIn && window.__wmIn.${n}`), 5000, STUCK)).asElement(); if (!h) throw new Error(CHANGED); return h as any; }, put = async (n: "user" | "pass" | "code", v: string) => { const h = await field(n); if (n !== "user") { const own = String(await within(h.getAttribute("type"), 5000, STUCK) ?? ""); if (n === "pass" && own !== "password") throw new Error(CHANGED); t.kept.push(v); if (t.kept.length > 12) t.kept.shift(); } await h.fill(v, { noWaitAfter: true, timeout: 6000 }).catch(() => { throw new Error("The sign-in can't be filled in."); }); return h; };
      let last: any; if (f.user && what !== "code") last = await put("user", k.user); if (what === "pass") { last = await put("pass", k.password); typed = true; } if (what === "code") { last = await put("code", k.code!()); coded = true; }
      const was = main.url(); await this.moving(t, async () => { await sleep(120); await within(last.press("Enter", { noWaitAfter: true, timeout: 6000 }), 8000, STUCK).catch((e: any) => { if (e.message === STUCK) throw e; }); }); this.onChange(scope); await this.settle(t.page);
      // Many pages do it with their own code: the next field comes a moment later, and some want the button instead of Return.
      for (let i = 0; i < 12 && main.url() === was; i++) { const n = await within(main.evaluate(SIGNIN) as Promise<any>, 5000, STUCK).catch(() => null); if (!n || (what === "user" ? n.pass || n.code : what === "pass" ? !n.pass : !n.code)) break; if (i === 3) { const b = (await main.evaluateHandle("window.__wmIn && window.__wmIn.push").catch(() => null))?.asElement() as any; await b?.click({ timeout: 3000, noWaitAfter: true }).catch(() => {}); } await sleep(350); }
    }
    return { seen: await this.after(scope, t, false), how: "refused" };
  }
  /** Is there a card form on the page, and in which frames? Only the shop's own ones and those of companies that handle payments. */
  private async cardForm(t: Tab): Promise<{ f: Frame; has: Record<string, string> }[]> {
    const top = new URL(t.page.mainFrame().url()); if (!this.secure(top)) throw new Error("This page isn't encrypted, so no card goes in there."); const out: { f: Frame; has: Record<string, string> }[] = [];
    for (const f of t.page.frames().slice(0, FRAMES)) { let u: URL; try { u = new URL(f.url()); } catch { continue; } if (f !== t.page.mainFrame() && !(this.secure(u) && (siteOf(u.hostname) === siteOf(top.hostname) || PAYERS.test(u.hostname)))) continue; const has = await within(f.evaluate(CARDS) as Promise<Record<string, string>>, 4000, STUCK).catch(() => null); if (has && Object.values(has).some(Boolean)) out.push({ f, has }); } return out;
  }
  async takesCard(scope: string): Promise<boolean> { const t = this.tabs.get(scope); if (!t) throw new Error("No page is open yet. Open the checkout first."); return (await this.cardForm(t)).some(x => x.has.number); }
  /** Types the owner's card into the form in front of it. It presses nothing: paying is a step of its own. Nothing of the card is given back. */
  async card(scope: string, host: string, c: PayCard): Promise<{ seen: Seen; filled: string[] }> {
    const t = this.tabs.get(scope); if (!t) throw new Error("That window is closed, so nothing was paid."); t.at = Date.now(); if (new URL(t.page.url()).hostname !== host) throw new Error("The page changed meanwhile, so the card wasn't typed in."); const forms = await this.cardForm(t), done: string[] = []; if (!forms.some(x => x.has.number)) throw new Error("The card form is gone, so nothing was typed in.");
    const n = c.number.replace(/\D/g, ""), y2 = c.year.slice(-2), four = n.replace(/(.{4})(?=.)/g, "$1 "); t.kept.push(n, four, four.replace(/ /g, "-"), `${n.slice(0, 4)} ${n.slice(4, 10)} ${n.slice(10)}`); while (t.kept.length > 16) t.kept.shift();
    const say: Record<string, string> = { number: n, exp: `${c.month}${y2}`, month: c.month, year: c.year, code: c.code, name: c.name, zip: c.zip };
    for (const k of ["number", "exp", "month", "year", "code", "name", "zip"]) { const at = forms.find(x => x.has[k]); if (!at || !say[k]) continue;
      const h = (await within(at.f.evaluateHandle(`window.__wmCard && window.__wmCard.${k}`), 5000, STUCK)).asElement() as any; if (!h) { if (k === "number") throw new Error(CHANGED); continue; }
      try { if (at.has[k] === "SELECT") { const v = say[k]!, forms = k === "month" ? [v, String(Number(v))] : [c.year, y2]; let ok = false; for (const x of forms) { if (await h.selectOption({ value: x }, { timeout: 1500 }).then(() => true, () => false) || await h.selectOption({ label: x }, { timeout: 1500 }).then(() => true, () => false)) { ok = true; break; } } if (!ok) { const i = await within(h.evaluate((e: any, m: number) => [...e.options].findIndex((o: any) => Number.parseInt(o.value, 10) === m || Number.parseInt(o.text, 10) === m), k === "month" ? Number(v) : Number(y2)), 3000, STUCK) as number; if (i >= 0) await h.selectOption({ index: i }, { timeout: 1500 }); else continue; } }
        // Key by key, because many forms put in the gaps themselves and listen to keys only.
        else { await h.fill("", { timeout: 4000 }); await h.type(k === "year" && Number(await h.getAttribute("maxlength")) === 2 ? y2 : say[k]!, { delay: 15, timeout: 9000 }); }
        done.push(k); } catch (e: any) { if (k === "number") throw new Error("The card form can't be filled in here. They have to type it themselves in your browser."); } }
    await sleep(200); this.onChange(scope); return { seen: await this.after(scope, t, false), filled: done };
  }
  /** Its sign-ins stay for next time. */
  private async keep(scope: string, t: Tab) { mkdirSync(this.dir, { recursive: true, mode: 0o700 }); await within(t.ctx.storageState({ path: this.file(scope) }), 3000, STUCK).catch(() => {}); }
  private closing = new Map<string, Promise<void>>();
  /** Also waits for a close that is under way: its sign-ins are still being written then. */
  async close(scope: string): Promise<void> {
    if (!this.tabs.has(scope)) return this.closing.get(scope); const p = this.shut(scope).finally(() => { if (this.closing.get(scope) === p) this.closing.delete(scope); }); this.closing.set(scope, p); return p;
  }
  private async shut(scope: string): Promise<void> {
    const t = this.tabs.get(scope); if (!t) return; this.tabs.delete(scope); await this.keep(scope, t); await within(t.ctx.close(), 8000, STUCK).catch(() => {}); this.onChange(scope); await this.rest();
  }
  /** Nobody uses it: the whole browser goes. */
  private async rest(): Promise<void> {
    if (!this.tabs.size && !this.starting) { clearInterval(this.timer); this.timer = undefined; const c = this.chrome; this.chrome = null; await c?.then(b => within(b.close(), 8000, STUCK)).catch(() => {}); if (!this.chrome) this.gate.stop(); }
  }
  /** Something Wingman wrote itself, as a picture or a PDF: in a window of its own that keeps nothing, and no script in it runs. */
  async render(html: string, size: { width: number; height: number }, as: "jpeg" | "pdf" = "jpeg", /** How high its window is, when it goes on below. */ window = size.height): Promise<Buffer> {
    this.starting++;
    try {
      const ctx = await (await this.launch()).newContext({ viewport: { width: size.width, height: window }, javaScriptEnabled: false, acceptDownloads: false, serviceWorkers: "block" });
      try {
        const page = await ctx.newPage(); page.setDefaultTimeout(15_000); await page.setContent(html, { waitUntil: "load", timeout: 15_000 }).catch(() => {}); await sleep(250);
        return as === "pdf" ? await within(page.pdf({ width: `${size.width}px`, height: `${size.height}px`, printBackground: true, ...(window < size.height ? {} : { pageRanges: "1" }) }), 20_000, STUCK) : await within(page.screenshot({ type: "jpeg", quality: 78, ...(window < size.height ? { fullPage: true, clip: { x: 0, y: 0, ...size } } : {}) }), 15_000, STUCK);
      } finally { await within(ctx.close(), 8000, STUCK).catch(() => {}); }
    } finally { this.starting--; await this.rest(); }
  }
  /** Words of such a page that are cut off, by the edge of the paper or by a box around them. `tall`: the bottom is an edge too. */
  async cutOff(html: string, size: { width: number; height: number }, tall: boolean): Promise<string[]> {
    this.starting++;
    try {
      const ctx = await (await this.launch()).newContext({ viewport: size, javaScriptEnabled: false, acceptDownloads: false, serviceWorkers: "block" });
      try {
        const page = await ctx.newPage(); page.setDefaultTimeout(15_000); await page.setContent(html, { waitUntil: "load", timeout: 15_000 }).catch(() => {}); await sleep(250);
        return await within(page.evaluate(`(() => { const W = ${size.width}, H = ${tall ? size.height : 1e9}, out = [], walk = document.createTreeWalker(document.body, 4);
          for (let n; (n = walk.nextNode()) && out.length < 12;) { const say = n.textContent.replace(/\\s+/g, " ").trim(), e = n.parentElement; if (say.length < 2 || !e || e.closest("[aria-hidden=true],script,style,title,desc,noscript")) continue;
            const s = getComputedStyle(e); if (s.visibility === "hidden" || +s.opacity < 0.05) continue; const g = document.createRange(); g.selectNodeContents(n); const r = (e.closest("text") || g).getBoundingClientRect(); if (r.width < 3 || r.height < 3 || r.right <= 0 || r.bottom <= 0 || r.left >= W) continue; // out of sight on purpose
            const slack = e.closest("svg") ? Math.max(12, r.height * 0.15) : 4 + Math.max(0, parseFloat(s.letterSpacing) || 0); // letters on a curve stand in a wider box, and spacing goes on after the last one
            let l = 0, t = 0, rr = W, b = H, small = false; for (let a = e; a && a !== document.documentElement; a = a.parentElement) { const c = getComputedStyle(a); if (/hidden|clip/.test(c.overflowX + c.overflowY) && a !== document.body) { const x = a.getBoundingClientRect(); if (x.width < 4 || x.height < 4) small = true; l = Math.max(l, x.left); rr = Math.min(rr, x.right); t = Math.max(t, x.top); b = Math.min(b, x.bottom); } else if (/auto|scroll/.test(c.overflowX)) small = true; }
            if (!small && (r.left < l - slack || r.right > rr + slack || r.bottom > b + r.height * 0.3 || r.top < t - r.height * 0.3)) out.push(say.slice(0, 80)); }
          return out; })()`) as Promise<string[]>, 10_000, STUCK);
      } finally { await within(ctx.close(), 8000, STUCK).catch(() => {}); }
    } finally { this.starting--; await this.rest(); }
  }
  /** The agent is gone: so are its sign-ins. */
  async forget(scope: string): Promise<void> { await this.close(scope); rmSync(this.file(scope), { force: true }); this.last.set(scope, null); }
  async closeAll(): Promise<void> { for (const s of [...this.tabs.keys()]) await this.close(s); }
}

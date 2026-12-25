// Scores and headlines, read at the source: games on ESPN's public pages, news from the front pages of The New York Times and the BBC.
// They hear which team or that somebody wants the news, and nothing about who. What can't be read goes to a model, which searches the web.
import { scan } from "../core/firewall.js";
import { games, headlines, index, PATH, quote, teams, tellGame, tellGames, tellMarket, tellQuote, type Game, type Headline, type League, type Live as Ask, type Quote } from "../core/live.js";
import type { Wingman } from "./wingman.js";

const PAPERS: [string, string][] = [["The New York Times", "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml"], ["The BBC", "https://feeds.bbci.co.uk/news/rss.xml"]];
const YAHOO = "https://query1.finance.yahoo.com", ESPN = "https://site.api.espn.com/apis/site/v2/sports", MIN = 60_000;
interface Team { all: Game[]; record: string; place: string }

export class LiveFacts {
  private kept = new Map<string, { until: number; v: unknown }>();
  constructor(private w: Wingman) {}
  /** For the tests to stand in for. */
  get: (url: string) => Promise<string> = async url => { const r = await fetch(url, { headers: { "user-agent": "Wingman/1.0" }, signal: AbortSignal.timeout(6000) }); if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}`); return r.text(); };
  private async keep<T>(key: string, load: () => Promise<{ v: T; ms: number }>): Promise<T> {
    const had = this.kept.get(key); if (had && Date.now() < had.until) return had.v as T; const { v, ms } = await load(); if (this.kept.size > 60) this.kept.clear(); this.kept.set(key, { until: Date.now() + ms, v }); return v;
  }
  private board(league: League, day: string): Promise<any> { return this.keep(`${league} ${day}`, async () => { const v = JSON.parse(await this.get(`${ESPN}/${PATH[league]}/scoreboard?dates=${day}`)); return { v, ms: 30_000 }; }); }
  private team(league: League, id: string): Promise<Team> {
    return this.keep(`${league}/${id}`, async () => {
      const page = JSON.parse(await this.get(`${ESPN}/${PATH[league]}/teams/${id}/schedule`)), all = games(page, id), on = all.find(g => g.state === "in"), safe = (x: unknown) => { const s = String(x ?? "").slice(0, 60); return scan(s).flagged ? "" : s; };
      // While they play, the score of the moment stands on the page of the day.
      if (on) { const now = games(await this.board(league, date(on.at)).catch(() => null), id).find(g => g.state === "in" && (g.me.id === id || g.other.id === id)); if (now && now.me.id === id) Object.assign(on, { me: now.me, other: now.other, detail: now.detail }); }
      return { v: { all, record: safe(page?.team?.recordSummary), place: safe(page?.team?.standingSummary) }, ms: on ? 15_000 : 2 * MIN };
    });
  }
  private quote(sign: string): Promise<Quote | null> { return this.keep(`$${sign}`, async () => ({ v: quote(JSON.parse(await this.get(`${YAHOO}/v8/finance/chart/${encodeURIComponent(sign)}?range=1d&interval=1d`))), ms: MIN })); }
  /** "Nike" is NKE. Only one that trades in New York and really has that name. */
  private sign(name: string): Promise<string | null> {
    return this.keep(`?${name}`, async () => { const l: any[] = JSON.parse(await this.get(`${YAHOO}/v1/finance/search?q=${encodeURIComponent(name)}&quotesCount=6&newsCount=0`))?.quotes ?? [], word = name.split(" ")[0]!.replace(/[^a-z0-9]/g, ""), flat = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const hit = l.find(q => /^(?:EQUITY|ETF)$/.test(q?.quoteType) && /^(?:NYQ|NMS|NGM|NCM|ASE|PCX|BTS)$/.test(q?.exchange) && /^[A-Z][A-Z.-]{0,5}$/.test(q?.symbol) && !String(q.symbol).includes(".") && (flat(q.shortname).includes(word) || flat(q.longname).includes(word) || flat(q.symbol) === flat(name) || q === l[0] && Number(q.score) > 20_000)); return { v: hit ? String(hit.symbol) : null, ms: 24 * 60 * MIN }; });
  }
  /** Null: a model looks it up. */
  async answer(ask: Ask, task: number | null, zone?: string): Promise<string | null> {
    const tz = zone || this.w.ownerZone() || "America/New_York", now = Date.now();
    if (ask.what === "news") return this.news(task);
    if (ask.what === "market") return tellMarket((await Promise.all(["^GSPC", "^DJI", "^IXIC"].map(s => this.quote(s).catch(() => null)))).filter((q): q is Quote => !!q), tz, now);
    if (ask.what === "stock") { const s = index(ask.name) ?? await this.sign(ask.name), q = s ? await this.quote(s) : null; return q && !scan(q.name).flagged ? tellQuote(q, tz, now) : null; }
    if (ask.what === "games") {
      const l = games(await this.board(ask.league, date(now + (ask.day === "yesterday" ? -1 : ask.day === "tomorrow" ? 1 : 0) * 86_400_000))), t = tellGames(ask.league, ask.day, l, tz);
      if (t.rows) this.w.show({ kind: "table", title: "", columns: ["Game", ""], rows: t.rows.slice(0, 40) }, { task }); return t.say;
    }
    // The Giants play football and baseball: the ones that played last, or play next, are meant.
    const found = (await Promise.all(teams(ask.team).map(t => this.team(t.league, t.id).then(v => ({ ...v, league: t.league }), e => { this.w.log(`games: ${e.message}`); return null; })))).filter((x): x is Team & { league: League } => !!x?.all.length); if (!found.length) return null;
    const near = (t: Team) => { const l = t.all.map(g => g.state === "in" ? 0 : ask.about === "next" ? g.state === "pre" ? g.at - now : Infinity : g.state === "post" ? now - g.at : Infinity).filter(x => x >= 0); return Math.min(...l, Infinity); }, best = found.sort((a, b) => near(a) - near(b))[0]!;
    const say = tellGame(ask, best.all, best.record, best.place, tz, now); return say && found.length > 1 ? `${say} That is the ${best.league.toUpperCase()}.` : say;
  }
  private async news(task: number | null): Promise<string | null> {
    const read = await Promise.all(PAPERS.map(async ([name, url]) => ({ name, l: await this.keep<Headline[]>(url, async () => ({ v: headlines(await this.get(url), 8).filter(h => !scan(`${h.title} ${h.about}`).flagged), ms: 10 * MIN })).catch(e => { this.w.log(`news: ${e.message}`); return [] as Headline[]; }) }))), there = read.filter(p => p.l.length); if (!there.length) return null;
    const n = there.length > 1 ? 2 : 4, items = [0, 1, 2, 3].flatMap(i => there.flatMap(p => p.l[i] ? [{ title: p.l[i]!.title, note: `${p.name}. ${p.l[i]!.about}`.slice(0, 200), link: p.l[i]!.link }] : [])).slice(0, 6);
    if (items.length > 1) this.w.show({ kind: "choices", title: "", button: "Tell me more", items }, { task }); return there.map(p => `${p.name}: ${p.l.slice(0, n).map(h => /[.!?]['"’”]?$/.test(h.title) ? h.title : `${h.title}.`).join(" ")}`).join(" ");
  }
}
/** ESPN's days are those of New York. */
const date = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(t).replace(/-/g, "");

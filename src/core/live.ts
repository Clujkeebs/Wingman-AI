// "Did the Lakers win?", "when do the Bruins play next?", "what's the news?": looked up at the source and said, instead of searching the web.
export type Live = { what: "game"; /** past: how it went; next: when they play; season: how they stand. */ about: "past" | "next" | "season"; team: string; /** Only against them. */ against?: string; day?: "today" | "tomorrow" | "yesterday" | "tonight" | "last night"; /** "Do they play tonight" is answered with yes or no. */ yes?: true }
  | { what: "games"; league: League; day: "today" | "yesterday" | "tomorrow" } | { what: "news" } | { what: "stock"; name: string } | { what: "market" };
export type League = "nba" | "nfl" | "mlb" | "nhl" | "wnba";
export const PATH: Record<League, string> = { nba: "basketball/nba", nfl: "football/nfl", mlb: "baseball/mlb", nhl: "hockey/nhl", wnba: "basketball/wnba" };
const TEAMS: Record<League, string> = {
  nba: "hawks:atl celtics:bos nets:bkn hornets:cha bulls:chi cavaliers:cle mavericks:dal nuggets:den pistons:det warriors:gs rockets:hou pacers:ind clippers:lac lakers:lal grizzlies:mem heat:mia bucks:mil timberwolves:min pelicans:no knicks:ny thunder:okc magic:orl 76ers:phi suns:phx trail_blazers:por kings:sac spurs:sa raptors:tor jazz:utah wizards:wsh cavs:cle mavs:dal sixers:phi blazers:por wolves:min",
  nfl: "cardinals:ari falcons:atl ravens:bal bills:buf panthers:car bears:chi bengals:cin browns:cle cowboys:dal broncos:den lions:det packers:gb texans:hou colts:ind jaguars:jax chiefs:kc raiders:lv chargers:lac rams:lar dolphins:mia vikings:min patriots:ne saints:no giants:nyg jets:nyj eagles:phi steelers:pit 49ers:sf seahawks:sea buccaneers:tb titans:ten commanders:wsh niners:sf pats:ne bucs:tb",
  mlb: "diamondbacks:ari athletics:ath braves:atl orioles:bal red_sox:bos cubs:chc white_sox:chw reds:cin guardians:cle rockies:col tigers:det astros:hou royals:kc angels:laa dodgers:lad marlins:mia brewers:mil twins:min mets:nym yankees:nyy phillies:phi pirates:pit padres:sd giants:sf mariners:sea cardinals:stl rays:tb rangers:tex blue_jays:tor nationals:wsh",
  nhl: "ducks:ana bruins:bos sabres:buf flames:cgy hurricanes:car blackhawks:chi avalanche:col blue_jackets:cbj stars:dal red_wings:det oilers:edm panthers:fla kings:la wild:min canadiens:mtl predators:nsh devils:nj islanders:nyi rangers:nyr senators:ott flyers:phi penguins:pit sharks:sj kraken:sea blues:stl lightning:tb maple_leafs:tor mammoth:utah canucks:van golden_knights:vgk capitals:wsh jets:wpg leafs:tor habs:mtl",
  wnba: "dream:atl sky:chi wings:dal valkyries:gs comets:hou fever:ind aces:lv sparks:la lynx:min liberty:ny mercury:phx fire:por storm:sea tempo:tor mystics:wsh",
};
const ALL = (Object.entries(TEAMS) as [League, string][]).flatMap(([league, s]) => s.split(" ").map(t => { const [n, id] = t.split(":") as [string, string]; return { league, id, name: n.replace(/_/g, " ") }; }));
/** The teams that go by that name: the Giants play football and baseball. */
export const teams = (name: string): { league: League; id: string }[] => ALL.filter(t => t.name === name).map(({ league, id }) => ({ league, id }));
const NAMES = [...new Set(ALL.map(t => t.name))].sort((a, b) => b.length - a.length).join("|"), CITY = "(?:(?:new york|new england|new orleans|new jersey|los angeles|la|l\\.a\\.|san francisco|san antonio|san diego|san jose|golden state|oklahoma city|kansas city|green bay|tampa bay|st\\.? louis|las vegas|vegas|[a-z]+) )?", T = `(?:the )?${CITY}(${NAMES})`;
const TICKERS: Record<string, string> = { "s&p": "^GSPC", "s&p 500": "^GSPC", "s and p": "^GSPC", "s and p 500": "^GSPC", dow: "^DJI", "dow jones": "^DJI", nasdaq: "^IXIC" };
/** The sign of an index said by its name. */
export const index = (name: string) => Object.hasOwn(TICKERS, name) ? TICKERS[name]! : null;
/** What stands before "stock" and is no company. */
const NOT_STOCK = /\b(?:my|your|our|their|his|her|in|out of|out|of|the|this|that|it|a|new|chicken|beef|vegetable|veggie|fish|bone|soup|turkey|live|rolling|laughing|wood|gun|card|cards|what|which|any|some|best|good|penny)\b/;
const DAY = "(?: (today|tonight|tomorrow|yesterday|last night))?", LEAGUE = "(nba|nfl|mlb|nhl|wnba|football|basketball|baseball|hockey)", VS = "(?:and|vs\\.?|versus|against|-|@|at)";

/** `u`: lower case, without the full stop. Null: something else. */
export function live(u: string): Live | null {
  const s = u.replace(/[?,]/g, "").replace(/ (?:please|right now|now)$/, "").replace(/^(?:hey|so|do you know|can you tell me|tell me) (?=who|what|when|did|how|if)/, ""), m = (re: string) => s.match(new RegExp(`^(?:${re})$`)); let r: RegExpMatchArray | null;
  if (/^(?:what(?:'?s| is) (?:the |in the |new in the )?(?:latest |top |big |biggest )?news|(?:any |the |today'?s |the latest |latest |top )?(?:news|headlines)|what(?:'?s| is) (?:happening|going on) in the (?:world|news)|(?:tell|read|give|show) me (?:the |today'?s )?(?:latest |top )?(?:news|headlines))(?: today| this morning| tonight)?$/.test(s)) return { what: "news" };
  if ((r = m("how(?:'?s| is) the (?:stock )?market(?: doing| looking)?(?: today)?|how are (?:the )?(?:stocks|markets) (?:doing|looking)(?: today)?|what did the (?:stock )?market do(?: today)?|is the (?:stock )?market (?:up|down|open)(?: or down)?(?: today)?|what(?:'?s| is) the (?:stock )?market (?:at|doing)(?: today)?"))) return { what: "market" };
  if ((r = m("(?:how(?:'?s| is)|what(?:'?s| is)|check) (?:the )?(s&p(?: 500)?|s and p(?: 500)?|dow(?: jones)?|nasdaq)(?: (?:doing|at|today|looking))*"))) return { what: "stock", name: r[1]! };
  if ((r = m("(?:how(?:'?s| is| are)|what(?:'?s| is| are)|check|how much (?:is|are)) ([a-z0-9&.' -]{1,30}?)(?:'s)? (?:stocks?|shares?)(?: price)?(?: (?:doing|at|worth|trading at|going for|today|up|down|looking))*|([a-z0-9&.' -]{1,30}?)(?:'s)? (?:stock|share) price(?: today)?|(?:what(?:'?s| is) )?(?:the )?(?:stock |share )?price of ([a-z0-9&.' -]{1,30}?)(?:'s)? (?:stock|shares?)(?: today)?|what(?:'?s| is) the (?:stock|share) price (?:of|for) ([a-z0-9&.' -]{1,30}?)(?: today)?|how much (?:is|does) (?:one |a )?share of ([a-z0-9&.' -]{1,30}?)(?: cost| worth)?"))) { const name = (r[1] ?? r[2] ?? r[3] ?? r[4] ?? r[5])!.trim(); return NOT_STOCK.test(name) || name.split(" ").length > 4 ? null : { what: "stock", name }; }
  // Every remaining pattern contains a literal team name or a league schedule noun.
  // Avoid constructing and compiling the large team alternations on unrelated requests.
  if (!/games|scores|results/.test(s) && !ALL.some(team => s.includes(team.name))) return null;
  const game = (about: "past" | "next" | "season", team: string, day?: string, against?: string, yes?: true): Live => ({ what: "game", about, team, ...(against && against !== team ? { against } : {}), ...(day ? { day: day as any } : {}), ...(yes ? { yes } : {}) });
  if ((r = m(`who won (?:the )?(?:last )?${T}(?: ${VS}? ?${T})?(?: game| match)?${DAY}`))) return r[3] === "tomorrow" ? null : game("past", r[1]!, r[3], r[2]);
  if ((r = m(`did ${T} (?:win|lose|beat ${T}|play)(?: (?:their|the) (?:last )?game)?(?: against ${T})?${DAY}`))) return r[4] === "tomorrow" ? null : game("past", r[1]!, r[4], r[2] ?? r[3]);
  if ((r = m(`how did ${T} (?:do|play)(?: in (?:the|their) (?:last )?game)?(?: against ${T})?${DAY}`))) return game("past", r[1]!, r[3], r[2]);
  if ((r = m(`(?:(?:what(?:'?s| is| was)|check|show me) )?(?:the )?(?:final |latest )?score (?:of|in|for|from) ${T}(?: ${VS}? ?${T})?(?: game| match)?${DAY}`)) || (r = m(`(?:(?:what(?:'?s| is| was)|check|show me) )?${T}(?: ${VS}? ?${T})?(?: game)?(?:'?s)? (?:score|result)${DAY}`))) return game("past", r[1]!, r[3], r[2]);
  if ((r = m(`are ${T} (?:winning|losing|ahead|up|playing)`))) return game("past", r[1]!, "today");
  if ((r = m(`(?:when|what time|who|where) (?:do|are|is) ${T} (?:play|playing|up against)(?: (?:next|again|now))?(?: against ${T})?${DAY}(?: next)?`))) return r[3] === "yesterday" || r[3] === "last night" ? null : game("next", r[1]!, r[3], r[2]);
  if ((r = m(`(?:when|what time)(?:'?s| is) (?:the )?(?:next )?${T}(?: next)?(?: game| match)(?: on)?${DAY}`))) return r[2] === "yesterday" || r[2] === "last night" ? null : game("next", r[1]!, r[2]);
  if ((r = m(`(?:do|are) ${T} (?:play|playing|have a game)(?: against ${T})? (today|tonight|tomorrow)`)) || (r = m(`is there (?:a |an )?${T}( )?game (today|tonight|tomorrow)`))) return game("next", r[1]!, r[3], r[2]?.trim() || undefined, true);
  if ((r = m(`what(?:'?s| is) ${T}(?:'s?)? record(?: this season)?|how are ${T} doing(?: this season)?`))) return game("season", (r[1] ?? r[2])!);
  if ((r = m(`(?:(?:what|which|any|are there any|show me(?: the)?|what are the|what'?s the) )?${LEAGUE} (?:games|scores|games are|results)(?: (?:are )?(?:on|there))?${DAY}`))) { const l = ({ football: "nfl", basketball: "nba", baseball: "mlb", hockey: "nhl" } as Record<string, League>)[r[1]!] ?? r[1] as League; return { what: "games", league: l, day: /yesterday|last night/.test(r[2] ?? "") ? "yesterday" : r[2] === "tomorrow" ? "tomorrow" : "today" }; }
  return null;
}

export interface Side { name: string; score?: number; won?: boolean; home: boolean; id: string }
export interface Game { at: number; state: "pre" | "in" | "post"; /** "Final/OT", "4:12 - 3rd". */ detail: string; me: Side; other: Side; tv: string }
const side = (c: any): Side => ({ name: String(c?.team?.shortDisplayName ?? c?.team?.displayName ?? "").slice(0, 40), id: String(c?.team?.abbreviation ?? "").toLowerCase(), home: c?.homeAway === "home", won: typeof c?.winner === "boolean" ? c.winner : undefined, score: Number.isFinite(Number(c?.score?.value ?? c?.score)) && (c?.score?.value ?? c?.score) != null ? Number(c?.score?.value ?? c?.score) : undefined });
/** What ESPN's page has, as games. `id`: whose side it is seen from; else the home team's. Called off ones are left out. */
export function games(page: any, id = ""): Game[] {
  return (Array.isArray(page?.events) ? page.events : []).flatMap((e: any) => { const c = e?.competitions?.[0], t = c?.status?.type, l = (c?.competitors ?? []).map(side) as Side[], at = Date.parse(e?.date); if (l.length !== 2 || !l.every(x => x.name) || !Number.isFinite(at) || !/^(?:pre|in|post)$/.test(t?.state) || (t.state === "post" && t.completed !== true)) return [];
    const i = Math.max(0, id ? l.findIndex(x => x.id === id) : l.findIndex(x => x.home)), tv = (c.broadcasts ?? []).filter((b: any) => b?.market?.type === "National" || b?.market === "national").map((b: any) => b?.media?.shortName ?? b?.names?.[0]).filter((x: any) => typeof x === "string")[0] ?? ""; return [{ at, state: t.state, detail: String(t.shortDetail ?? t.detail ?? "").slice(0, 40), me: l[i]!, other: l[1 - i]!, tv: tv.slice(0, 24) }]; }).sort((a: Game, b: Game) => a.at - b.at);
}
const key = (t: number, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(t), hour = (t: number, tz: string) => Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(t)), clockAt = (t: number, tz: string) => new Date(t).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s/g, " ");
const DAYMS = 86_400_000;
/** "last night", "yesterday", "on Wednesday", "tonight", "on January 3". */
export function dayWord(t: number, tz: string, now: number): string {
  const k = key(t, tz), late = hour(t, tz) >= 18; if (k === key(now, tz)) return late ? "tonight" : "today"; if (k === key(now - DAYMS, tz)) return late ? "last night" : "yesterday"; if (k === key(now + DAYMS, tz)) return "tomorrow";
  return Math.abs(t - now) < 6 * DAYMS ? `on ${new Date(t).toLocaleDateString("en-US", { timeZone: tz, weekday: "long" })}` : `on ${new Date(t).toLocaleDateString("en-US", { timeZone: tz, month: "long", day: "numeric" })}`;
}
const the = (n: string) => `the ${n}`, The = (n: string) => `The ${n}`, cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const went = (g: Game, tz: string, now: number, who = The(g.me.name)) => { const a = g.me.score ?? 0, b = g.other.score ?? 0, over = /OT|SO|\/1\d/.test(g.detail) ? ", after overtime" : ""; const day = dayWord(g.at, tz, now).replace(/^tonight$/, "tonight"); return a === b ? `${who} and ${the(g.other.name)} tied ${a} to ${b} ${day}.` : `${who} ${a > b ? "beat" : "lost to"} ${the(g.other.name)} ${day}, ${Math.max(a, b)} to ${Math.min(a, b)}${over}.`; };
const goes = (g: Game) => { const a = g.me.score ?? 0, b = g.other.score ?? 0; return `${The(g.me.name)} ${a > b ? "lead" : a < b ? "are behind" : "are level with"} ${the(g.other.name)} ${Math.max(a, b)} to ${Math.min(a, b)} right now${g.detail ? ` (${g.detail})` : ""}.`; };
const comes = (g: Game, tz: string, now: number, who = The(g.me.name)) => `${who} play ${the(g.other.name)} ${dayWord(g.at, tz, now)} at ${clockAt(g.at, tz)}${g.me.home ? ", at home" : ""}${g.tv ? `, on ${g.tv}` : ""}.`;
/** Null: nothing in there answers it. */
export function tellGame(ask: Live & { what: "game" }, all: Game[], record: string, place: string, tz: string, now = Date.now()): string | null {
  const l = ask.against ? all.filter(g => teams(ask.against!).some(t => t.id === g.other.id)) : all, on = l.find(g => g.state === "in"), past = l.filter(g => g.state === "post").at(-1), next = l.find(g => g.state === "pre" && g.at > now - 3 * 3_600_000), name = (all[0]?.me.name) ?? "";
  if (ask.about === "season") return record ? `${The(name)} are ${record.replace(/-/g, " and ").replace(/^(\d+) and (\d+) and (\d+)$/, "$1, $2 and $3")}${place ? `, ${place.replace(/ in (?!the )(?=.* Division$)/, " in the ")}` : ""}.${past ? ` ${went(past, tz, now, "They")}` : ""}` : null;
  if (ask.about === "past") {
    if (on && ask.day !== "yesterday" && ask.day !== "last night") return goes(on); const want = ask.day === "today" || ask.day === "tonight" ? key(now, tz) : ask.day ? key(now - DAYMS, tz) : "";
    if (!past) return next ? `They haven't played yet this season. ${comes(next, tz, now)}` : null; if (want && key(past.at, tz) !== want) { const soon = want === key(now, tz) && next && key(next.at, tz) === want ? next : null; return soon ? `Not yet. ${comes(soon, tz, now)}` : `${The(name)} didn't play ${ask.day}. ${cap(went(past, tz, now, "They"))}`; } return went(past, tz, now);
  }
  if (on) return goes(on); if (!next) return past ? `There is no next game yet. ${went(past, tz, now)}` : null;
  if (ask.day) { const k = key(ask.day === "tomorrow" ? now + DAYMS : now, tz), hit = l.find(g => g.state === "pre" && key(g.at, tz) === k); return hit ? `${ask.yes ? "Yes. " : ""}${comes(hit, tz, now)}` : `${ask.yes ? "No. " : `Not ${ask.day}. `}${comes(next, tz, now)}`; } return comes(next, tz, now);
}
export function tellGames(league: League, day: string, l: Game[], tz: string): { say: string; rows?: string[][] } {
  if (!l.length) return { say: `No ${league.toUpperCase()} games ${day}.` }; const rows = l.map(g => g.state === "pre" ? [`${g.other.name} at ${g.me.name}`, clockAt(g.at, tz)] : [`${g.other.name} ${g.other.score ?? 0}, ${g.me.name} ${g.me.score ?? 0}`, g.state === "in" ? g.detail : "Final"]);
  const first = l.find(g => g.state === "pre"), n = l.length === 1 ? "One game" : `${l.length} games`; return { say: `${n} ${day}.${l.length <= 3 ? ` ${rows.map(r => `${r[0]}, ${r[1]}`).join(". ")}.` : first ? ` The ${l[0] === first ? "first" : "next"} is ${first.other.name} at ${first.me.name}, ${clockAt(first.at, tz)}.` : ""}`, rows: l.length > 1 ? rows : undefined };
}

export interface Quote { name: string; price: number; change: number; at: number; money: boolean }
/** What Yahoo's chart page says about one of them. */
export function quote(page: any): Quote | null {
  const q = page?.chart?.result?.[0]?.meta, price = Number(q?.regularMarketPrice), was = Number(q?.chartPreviousClose), at = Number(q?.regularMarketTime) * 1000, said = Number(q?.regularMarketChangePercent); if (!(price > 0) || !(at > 0)) return null;
  const known = ({ "^GSPC": "The S&P 500", "^DJI": "The Dow", "^IXIC": "The Nasdaq" } as Record<string, string>)[q.symbol];
  return { name: known ?? String(q.shortName ?? q.longName ?? q.symbol ?? "").replace(/,? (?:Inc|Corp|Corporation|Company|Co|Ltd|Limited|Holdings|Group|plc|N\.V|S\.A|SE|AG|Platforms)\.?(?=,|\.| |$).*$/i, "").slice(0, 40), price, change: Number.isFinite(said) ? said : was > 0 ? (price / was - 1) * 100 : 0, at, money: q.currency === "USD" && q.instrumentType !== "INDEX" };
}
const moved = (c: number) => Math.abs(c) < 0.05 ? "nearly unchanged" : `${c > 0 ? "up" : "down"} ${Math.abs(c).toFixed(1).replace(/\.0$/, "")} percent`;
export function tellQuote(q: Quote, tz: string, now = Date.now()): string { const day = dayWord(q.at, tz, now), p = q.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), open = now - q.at < 20 * 60_000; return `${q.name} ${open ? "is at" : "closed at"} ${q.money ? "$" : ""}${p}${open ? "" : ` ${day.replace(/^(?:tonight|last night)$/, x => x === "tonight" ? "today" : "yesterday")}`}, ${moved(q.change)}${open ? " today" : ""}.`; }
export function tellMarket(l: Quote[], tz: string, now = Date.now()): string | null { const f = l[0]; if (!f) return null; const up = l.filter(q => q.change > 0.05).length, down = l.filter(q => q.change < -0.05).length, open = now - f.at < 20 * 60_000; return `${open ? "The market is" : `${cap(dayWord(f.at, tz, now).replace("tonight", "today").replace("last night", "yesterday"))} the market was`} ${up && down ? "mixed" : up ? "up" : down ? "down" : "nearly unchanged"}. ${l.map((q, i) => `${i ? q.name.replace(/^The /, "the ") : q.name} ${moved(q.change)}`).join(", ")}.`; }

export interface Headline { title: string; about: string; link: string }
const text = (s = "") => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").replace(/<[^>]+>/g, " ").replace(/&(?:#(\d+)|#x([0-9a-f]+)|amp|lt|gt|quot|apos|nbsp);/gi, (all, d, h) => d ? String.fromCodePoint(Math.min(0x10ffff, Number(d))) : h ? String.fromCodePoint(Math.min(0x10ffff, parseInt(h, 16))) : ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " " } as Record<string, string>)[all.toLowerCase()] ?? " ").replace(/\s+/g, " ").trim();
/** The first ones of a news feed. */
export function headlines(xml: string, n = 6): Headline[] { return [...xml.slice(0, 600_000).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)].map(m => { const get = (t: string) => text(m[1]!.match(new RegExp(`<${t}(?: [^>]*)?>([\\s\\S]*?)</${t}>`))?.[1]); return { title: get("title").slice(0, 160), about: get("description").slice(0, 190), link: get("link") }; }).filter(h => h.title && /^https:\/\/\S+$/.test(h.link)).slice(0, n); }

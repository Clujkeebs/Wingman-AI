// Where they are (the town, never more), what the weather does there, what is near them, and how their device is doing. The place, the
// map and the battery come from the Wingman app; the forecast from two public weather services, which hear a rounded position and nothing else.
import { kvGet, kvSet } from "../core/db.js";
import { asData, scan } from "../core/firewall.js";
import { far, fromMet, fromNws, tellDevice, tellWeather, when, type Around as Ask, type Facts, type Hour, type Spot } from "../core/around.js";
import type { Wingman } from "./wingman.js";

export interface Near { name: string; address: string; phone?: string; url?: string; meters?: number; go?: string }
const HOUR = 3_600_000, one = (x: unknown, n = 80) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export class Around {
  private sky = new Map<string, { at: number; hours: Hour[] }>();
  private grid = new Map<string, string>();
  private named = new Map<string, Spot>();
  private shown: { at: number; list: Near[]; of: string } | null = null;
  constructor(private w: Wingman) {}
  /** The weather services, for the tests to stand in for. */
  get: (url: string) => Promise<any> = async url => { const r = await fetch(url, { headers: { "user-agent": "Wingman/1.0", accept: "application/geo+json, application/json" }, signal: AbortSignal.timeout(7000) }); if (!r.ok) throw new Error(`weather ${r.status}`); return r.json(); };

  /** The last town they were in, as far as the app told. */
  get here(): (Spot & { at: number }) | null { try { return JSON.parse(kvGet(this.w.db, "place:here") ?? "null"); } catch { return null; } }
  /** For the model: enough for "near me" and "what time does it get dark", and no address. */
  line(): string { const p = this.here; return p && Date.now() - p.at < 14 * 24 * HOUR ? `They are in or near ${[p.town, p.region, p.country].filter(Boolean).join(", ")}.` : ""; }
  private spot(v: any): Spot { const lat = Number(v?.lat), lon = Number(v?.lon); if (!v?.town || !Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("I can't tell where that is."); const tz = one(v.tz) || this.w.ownerZone() || "America/New_York"; try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { throw new Error("I can't tell where that is."); }
    return { town: one(v.town, 60), region: one(v.region, 60), country: one(v.country, 2).toUpperCase(), lat: Math.round(lat * 10) / 10, lon: Math.round(lon * 10) / 10, tz }; }
  async where(name = ""): Promise<Spot> {
    if (name) { const k = name.toLowerCase(), had = this.named.get(k); if (had) return had; const s = this.spot(await this.w.onDeviceApp("around", { do: "where", name }, 9000, this.w.device.name)); this.named.set(k, s); return s; }
    const had = this.here; if (had && Date.now() - had.at < 2 * HOUR) return had;
    try { const v: any = await this.w.onDeviceApp("around", { do: "where" }, 14_000, this.w.device.name), s = this.spot(v); kvSet(this.w.db, "place:here", JSON.stringify({ ...s, at: Number(v.at) > 0 ? Math.min(Date.now(), Number(v.at)) : Date.now() })); return s; }
    catch (e) { if (had && Date.now() - had.at < 14 * 24 * HOUR) return had; throw e; }
  }
  async hours(s: Spot): Promise<Hour[]> {
    const key = `${s.lat},${s.lon}`, had = this.sky.get(key); if (had && Date.now() - had.at < 20 * 60_000) return had.hours; let hours: Hour[] = [];
    if (s.country === "US") try { const at = this.grid.get(key) ?? one((await this.get(`https://api.weather.gov/points/${key}`))?.properties?.forecastHourly, 200); if (/^https:\/\/api\.weather\.gov\//.test(at)) { this.grid.set(key, at); hours = fromNws(await this.get(at)); } } catch (e: any) { this.w.log(`weather: ${e.message}`); }
    if (!hours.length) hours = fromMet(await this.get(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${s.lat}&lon=${s.lon}`)); if (!hours.length) throw new Error("The weather service doesn't answer right now.");
    this.sky.set(key, { at: Date.now(), hours }); if (this.sky.size > 40) this.sky.delete(this.sky.keys().next().value!); return hours;
  }
  /** Under the day in the app: "58°, rain until about 11 AM". From what is known, and it looks again for the next time. */
  short(): string {
    const s = this.here, had = s && this.sky.get(`${s.lat},${s.lon}`); if (!s || Date.now() - s.at > 3 * 24 * HOUR) return ""; if (!had || Date.now() - had.at > 20 * 60_000) void this.hours(s).catch(() => {}); if (!had || Date.now() - had.at > 3 * HOUR) return "";
    return tellWeather({ what: "weather", about: "sky", place: "", day: "today" }, had.hours, s)?.say.replace(/^It's (-?\d+) degrees(?:,| and)?/, "$1°,").replace(/\.$/, "") ?? "";
  }
  /** For the morning: only what one has to know before going out. Nothing is asked of the device for it. */
  async warn(): Promise<string> {
    const s = this.here; if (!s) return ""; try { const h = await this.hours(s), t = tellWeather({ what: "weather", about: "rain", place: "", day: "today" }, h, s)?.say ?? "", yes = t.match(/^Yes, (.+)\.$/)?.[1] ?? t.match(/^No rain today, but (.+)\.$/)?.[1]; return yes ? yes[0]!.toUpperCase() + yes.slice(1) : ""; } catch { return ""; }
  }
  async near(what: string, nearest = false): Promise<Near[]> {
    const v: any = await this.w.onDeviceApp("around", { do: "near", what: one(what, 60), nearest }, 12_000, this.w.device.name); if (!Array.isArray(v)) throw new Error("The map doesn't answer right now.");
    const list = v.slice(0, 8).map((x: any) => ({ name: one(x.name), address: one(x.address, 120), phone: one(x.phone, 30) || undefined, url: /^https?:\/\//.test(x.url ?? "") ? one(x.url, 300) : undefined, meters: Number.isFinite(x.meters) ? Number(x.meters) : undefined, go: /^https:\/\/maps\.apple\.com\//.test(x.go ?? "") ? one(x.go, 400) : undefined })).filter(x => x.name && !scan(`${x.name} ${x.address}`).flagged);
    this.shown = list.length ? { at: Date.now(), list, of: what } : null; return list;
  }
  async device(): Promise<Facts> { return await this.w.onDeviceApp("around", { do: "device" }, 5000, this.w.device.name) as Facts; }
  private lines(list: Near[]) { const c = this.here?.country || "US"; return list.map((p, i) => `${i + 1}. ${[p.name, p.address, p.phone, p.meters == null ? "" : `${far(p.meters, c)} away`, p.url, p.go ? `way there: ${p.go}` : ""].filter(Boolean).join(" | ")}`).join("\n"); }
  /** Something on the screen since then is what "the first one" is about. */
  places(touched = 0): number { return this.shown && this.shown.at > touched && Date.now() - this.shown.at < 15 * 60_000 ? this.shown.list.length : 0; }
  /** "Call them", "take me to the second one": what was on the card a moment ago. */
  recent(): string { return this.shown && Date.now() - this.shown.at < 15 * 60_000 ? `A moment ago they were shown these places for "${this.shown.of}":\n${asData("map", this.lines(this.shown.list)).text}` : ""; }

  /** Behind another app iOS wants one tap from them, on a note at the top. */
  async open(url: string | string[], name: string, done: string, not: string): Promise<string> {
    const r: any = await this.w.onDeviceApp("open", { urls: [url].flat(), name }, 8000, this.w.device.name); this.w.audit.log("owner", "app.open", name); return r?.how === "opened" ? done : r?.how === "waits" ? "Tap the note at the top of your screen and it opens." : not;
  }
  /** The whole answer. `task`: where a card goes. */
  async answer(ask: Ask, task: number | null): Promise<string | null> {
    if (ask.what === "pick") {
      const p = this.shown?.list[ask.i]; if (!p) throw new Error("Which place?"); if (ask.call && !p.phone) return `The map has no number for ${p.name}.`; const url = ask.call ? `tel:${p.phone!.replace(/[^\d+]/g, "")}` : p.go; if (!url) return `The map doesn't know the way to ${p.name}.`;
      this.shown!.at = Date.now(); return this.open(url, ask.call ? p.name : "the way there", ask.call ? `Tap Call to ring ${p.name}.` : `The way to ${p.name}.`, ask.call ? `This device can't make calls. The number is ${p.phone}.` : "Maps didn't open.");
    }
    if (ask.what === "way") {
      const last = this.shown && Date.now() - this.shown.at < 15 * 60_000 ? this.shown.list[0] : null; if (!ask.to && !last) return null;
      const v: any = await this.w.onDeviceApp("around", { do: "way", to: ask.to || `${last!.name}, ${last!.address}`, walking: ask.walk }, 15_000, this.w.device.name), min = Math.round(Number(v?.minutes)), name = one(v?.name, 60); if (!(min >= 0)) return null; const h = Math.floor(min / 60), time = h ? `${h} hour${h > 1 ? "s" : ""}${min % 60 ? ` ${min % 60} minutes` : ""}` : `${Math.max(1, min)} minute${min > 1 ? "s" : ""}`;
      return `${time} ${ask.walk ? "on foot" : "by car right now"}${Number(v.meters) > 0 ? `, ${far(Number(v.meters), this.here?.country || "US")}` : ""}.${name && !scan(name).flagged && !name.toLowerCase().includes((ask.to || name).toLowerCase()) ? ` That is ${name}${v.address ? ` on ${street(one(v.address, 100))}` : ""}.` : ""}`;
    }
    if (ask.what === "device") return tellDevice(ask.of, await this.device());
    if (ask.what === "weather") {
      const s = await this.where(ask.place), t = tellWeather(ask, await this.hours(s), s); if (!t) return "The forecast doesn't reach that far yet.";
      if (t.days && t.days.length > 2) this.w.show({ kind: "table", title: `${s.town} this week`, columns: ["Day", "High", "Low", "Sky"], rows: t.days.map(d => [d.name, d.high, d.low, d.sky]) }, { task }); return t.say;
    }
    const list = await this.near(ask.of, ask.nearest), c = this.here?.country || "US", top = list[0]; if (!top) return `The map finds no ${ask.of} near you.`;
    if (ask.go && top.go) return this.open(top.go, "the way there", `The way to ${top.name}${top.meters == null ? "" : `, ${far(top.meters, c)}`}.`, "Maps didn't open.");
    if (list.length > 1) this.w.show({ kind: "choices", title: "", button: "Take me there", items: list.slice(0, 6).map(p => ({ title: p.name, note: p.address || undefined, value: p.meters == null ? undefined : far(p.meters, c).replace(/ miles?$/, " mi").replace(/ kilometers?$/, " km").replace(/ meters$/, " m").replace(/ feet$/, " ft"), ...(p.url ? { link: p.url } : {}) })) }, { task });
    return ask.nearest || list.length === 1 ? `The nearest is ${top.name}${top.address ? ` on ${street(top.address)}` : ""}${top.meters == null ? "" : `, ${far(top.meters, c)} away`}.` : `${list.length} near you. The first is ${top.name}${top.meters == null ? "" : `, ${far(top.meters, c)} away`}.`;
  }
  /** The same for a model, with what it needs to go on. */
  async tool(a: { do: "weather" | "near" | "device" | "where" | "way"; when?: string; place?: string; what?: string }): Promise<string> {
    if (a.do === "device") { const d = await this.device(); return JSON.stringify(d); } if (a.do === "where") { const s = await this.where(a.place ?? ""); return `${[s.town, s.region, s.country].filter(Boolean).join(", ")}; time zone ${s.tz}`; }
    if (a.do === "way") { const v: any = await this.w.onDeviceApp("around", { do: "way", to: one(a.what ?? a.place, 120) }, 15_000, this.w.device.name); return asData("map", `${Math.round(Number(v?.minutes))} minutes by car, ${far(Number(v?.meters), this.here?.country || "US")}, to ${one(v?.name)}, ${one(v?.address, 120)}`).text; }
    if (a.do === "near") { if (!a.what) throw new Error("near needs what"); const l = await this.near(a.what); return l.length ? asData("map", this.lines(l)).text : "nothing like that near them"; }
    const s = await this.where(a.place ?? ""), h = await this.hours(s), at = when((a.when ?? "").toLowerCase()) ?? { day: "today" as const }, t = tellWeather({ what: "weather", about: "sky", place: a.place ?? "", ...at }, h, s), week = tellWeather({ what: "weather", about: "sky", place: a.place ?? "", day: "week" }, h, s);
    return [t?.say ?? "The forecast doesn't reach that far.", ...(week?.days ?? []).map(d => `${d.name}: ${d.low} to ${d.high}, ${d.sky.toLowerCase()}`)].join("\n");
  }
}
/** "12 Main St, Boston, MA 02110" is "12 Main St" when said. */
const street = (a: string) => a.split(",")[0]!.replace(/^\d+[a-z]? /i, "").trim() || a;

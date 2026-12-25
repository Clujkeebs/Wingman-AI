// The time in another town, the sun, a rate or a price, said at once. The rates are those of the European Central Bank (frankfurter.dev), the
// coins those of Coinbase's public page; both hear two currency names and nothing about who asks or how much.
import { tellCoin, tellDay, tellMoney, tellTime, todayIn, sun, zoneOf, type Clock } from "../core/clock.js";
import type { Wingman } from "./wingman.js";

const DAY = 86_400_000;
export class Clocks {
  private kept = new Map<string, { at: number; n: number }>();
  constructor(private w: Wingman) {}
  /** For the tests to stand in for. */
  get: (url: string) => Promise<any> = async url => { const r = await fetch(url, { headers: { "user-agent": "Wingman/1.0", accept: "application/json" }, signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error(`rate ${r.status}`); return r.json(); };
  private async rate(key: string, fresh: number, url: string, pick: (v: any) => unknown): Promise<number | null> {
    const had = this.kept.get(key); if (had && Date.now() - had.at < fresh) return had.n;
    try { const n = Number(pick(await this.get(url))); if (!(n > 0) || !Number.isFinite(n)) return null; this.kept.set(key, { at: Date.now(), n }); return n; } catch (e: any) { this.w.log(`rate: ${e.message}`); return null; }
  }
  /** Null: not known here, so a model looks it up. */
  async answer(ask: Clock, zone?: string): Promise<string | null> {
    const mine = zone || this.w.ownerZone() || "America/New_York";
    if (ask.what === "until" || ask.what === "weekday") return tellDay(ask, mine);
    if (ask.what === "time") { const z = zoneOf(ask.place) ?? (this.w.has("around") ? await this.w.world.where(ask.place).then(s => s.tz, () => null) : null); return z ? tellTime(ask.place, z, mine) : null; }
    if (ask.what === "sun") {
      const s = this.w.has("around") || !ask.place && this.w.world.here ? await this.w.world.where(ask.place).catch(() => null) : null; if (!s) return null; const now = Date.now(), at = sun(s.lat, s.lon, todayIn(s.tz) + (ask.day === "tomorrow" ? DAY : 0), ask.rise);
      if (at == null) return `The sun doesn't ${ask.rise ? "come up" : "go down"} ${ask.day} in ${s.town}.`; const time = new Date(at).toLocaleTimeString("en-US", { timeZone: s.tz, hour: "numeric", minute: "2-digit" }), left = Math.round((at - now) / 60_000);
      return `The sun ${at < now ? ask.rise ? "came up" : "went down" : ask.rise ? "comes up" : "goes down"} ${ask.day === "tomorrow" ? "tomorrow " : ""}at ${time}${ask.place ? ` in ${s.town}` : ""}${!ask.rise && left > 0 && left < 120 && !ask.place ? `, in ${left} minutes` : ""}.`;
    }
    if (ask.what === "coin") { const n = await this.rate(ask.coin, 60_000, `https://api.coinbase.com/v2/prices/${ask.coin}-USD/spot`, v => v?.data?.amount); return n == null ? null : tellCoin(ask, n); }
    const n = await this.rate(`${ask.from}${ask.to}`, 6 * 3_600_000, `https://api.frankfurter.dev/v1/latest?base=${ask.from}&symbols=${ask.to}`, v => v?.rates?.[ask.to]); return n == null ? null : tellMoney(ask, n);
  }
}

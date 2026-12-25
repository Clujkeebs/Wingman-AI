// The set that Wingman's own small model can be trained with: what somebody said, and what was right, one JSON object per line, in the form
// the model writes (handover/contract-mini.md). It is made only from lines whose owners said yes, goes through the gate once more on the way,
// and lies in one file on this server's own disk. When somebody takes a line back, the file is written anew without it, at once.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Lane } from "./router.js";
import { duration, when } from "./when.js";

import { flat } from "./signals.js";
import { DAY_RE, fit, type Line } from "./sharing.js";

/** What code did with a sentence, as the small model would have written it. Null: nothing it has to learn, or nothing that may be used. */
export function actionOf(lane: Lane, said: string, now = Date.now(), tz = "America/New_York"): string | null {
  const o = (x: object) => JSON.stringify(x), has = (s: string) => ` ${flat(said).replace(/[^\p{L}\p{N}]+/gu, " ")} `.includes(` ${flat(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `);
  switch (lane.lane) {
    case "dial": { const d = lane.dial; if (d.what === "sound") return o({ do: "music", turn: d.play ? "play" : "pause", what: "" }); if (d.what === "light") return o({ do: "dial", what: "light", to: d.on ? "on" : "off" });
      const to = d.mute !== undefined ? d.mute ? "off" : "on" : d.by !== undefined ? d.by > 0 ? "up" : d.by < 0 ? "down" : "" : d.to === 1 && !has("100") ? "max" : d.to !== undefined ? String(Math.round(d.to * 100)) : ""; return to ? o({ do: "dial", what: d.what, to }) : null; }
    case "music": return lane.tune.do === "now" ? null : lane.tune.do === "play" ? has(lane.tune.what) ? o({ do: "music", turn: "play", what: lane.tune.what }) : null : o({ do: "music", turn: lane.tune.do, what: "" });
    // Only a bare time: what a reminder is for is their own business.
    case "remind": { if (lane.kind === "reminder" || !has(lane.text)) return null; const t = lane.kind === "timer" ? duration(lane.text) : when(/^\d/.test(lane.text) ? `at ${lane.text}` : lane.text, now, tz, true); return t && (typeof t === "number" || !t.rest && !t.every) ? o({ do: "alarm", when: lane.text, title: "" }) : null; }
    case "direct": { const s = lane.steps.length === 1 ? lane.steps[0]! : null, what = s?.tool === "open_app" ? String(s.args.app ?? "") : s?.tool === "open_site" ? String(s.args.name ?? "") : ""; return what && has(what) ? o({ do: "open", what }) : null; }
    case "around": return lane.ask.what === "near" && has(lane.ask.of) ? o({ do: "find", what: lane.ask.of }) : lane.ask.what === "weather" ? o({ do: "pass", why: "web" }) : null;
    case "rings": return lane.ask.what === "list" ? o({ do: "alarms" }) : null;
    case "live": return o({ do: "pass", why: "web" });
    case "hire": case "autopilot": return o({ do: "pass", why: "hard" });
    default: return null;
  }
}

/** One line of the file. Nothing in it says who it is from. */
export function row(l: Line): string | null {
  const b = fit("examples", l.body); if (l.level !== "examples" || !b || !("said" in b) || !DAY_RE.test(l.yes) || l.yes > l.day) return null;
  return JSON.stringify({ messages: [{ role: "user", content: b.said }, { role: "assistant", content: b.right }], from: b.by, consent: l.yes });
}
/** In an order that doesn't tell which lines belong together, and each only once. */
export function trainingSet(lines: Line[]): string[] { const seen = new Set<string>(); return lines.map(row).filter((r): r is string => { if (!r) return false; const k = JSON.stringify(JSON.parse(r).messages); if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => sha(a) < sha(b) ? -1 : 1); }
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

const at = (dir: string) => join(dir, "training", "winglet.jsonl");
export function writeSet(dir: string, lines: Line[]): { file: string; lines: number; sha256: string } {
  const all = trainingSet(lines), text = all.length ? `${all.join("\n")}\n` : "", file = at(dir); mkdirSync(join(dir, "training"), { recursive: true, mode: 0o700 }); chmodSync(join(dir, "training"), 0o700);
  // Half a file is never there: it is written beside it and put in its place.
  writeFileSync(`${file}.new`, text, { mode: 0o600 }); renameSync(`${file}.new`, file); return { file, lines: all.length, sha256: sha(text) };
}
export const setThere = (dir: string): { file: string; lines: number } | null => existsSync(at(dir)) ? { file: at(dir), lines: readFileSync(at(dir), "utf8").split("\n").filter(Boolean).length } : null;
export const dropSet = (dir: string) => { for (const f of [at(dir), `${at(dir)}.new`]) rmSync(f, { force: true }); };

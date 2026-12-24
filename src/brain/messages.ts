// Opens one person's texts with no model: open Messages, find the row, tap it, check the name at the top.
// It never types into a conversation and never sends. Whatever it cannot read for sure goes back to the screen model.
import { Hands, type Screen } from "../hands/hands.js";
import type { Element } from "../ictrl/pagesource.js";
import { near, tier } from "../core/names.js";
import { asData } from "../core/firewall.js";
import { label } from "../core/steps.js";

const APP = "com.apple.MobileSMS";
const pause = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export interface ThreadDeps {
  hands: Hands;
  gate: (tool: "open_app" | "tap" | "type", args: any, about: string) => Promise<{ allow: boolean; reason?: string; asked?: boolean }>;
  /** Called with every screen before anything on it is used. */
  saw: (s: { flagged: boolean; reasons: string[]; counts: object }) => void;
  onStatus?: (text: string, phase: "doing" | "done") => void;
  signal?: AbortSignal;
}
/** `fallback`: nothing wrong happened, but the screen model has to take it from here. */
export type ThreadResult = { kind: "open"; say: string } | { kind: "ask" | "stop"; say: string } | { kind: "fallback"; why: string };
interface Row { name: string; at: Element }

/** The rows of the conversation list. A row's name is the label in its upper part, or the words before the first comma. */
export function rows(s: Screen): Row[] {
  const cells = s.elements.filter(e => e.kind === "Cell" && e.text), left = Math.min(...cells.map(c => c.x - c.w / 2));
  return cells.filter(c => c.x - c.w / 2 <= left + 40).map(c => {
    const own = s.elements.filter(e => e.kind === "StaticText" && Math.abs(e.x - c.x) * 2 <= c.w && e.y < c.y && e.y > c.y - c.h / 2).sort((a, b) => a.y - b.y || a.x - b.x)[0];
    return { name: (own?.text ?? c.text.split(", ")[0]!).replace(/\s+/g, " ").trim(), at: c };
  });
}
/** Whether the open conversation is this person's: exactly that name stands at the top, outside the list. */
export function openIs(s: Screen, name: string): boolean {
  const height = Math.max(...s.elements.map(e => e.y + e.h / 2)), cells = s.elements.filter(e => e.kind === "Cell");
  const inRow = (e: Element) => cells.some(c => Math.abs(e.x - c.x) * 2 <= c.w && Math.abs(e.y - c.y) * 2 <= c.h);
  const title = (t: string) => t.replace(/,? (?:contact |more )?(?:info|details)$/i, "");
  return s.app === APP && s.elements.some(e => !/^(Cell|TextField|TextView|SearchField)$/.test(e.kind) && e.y < height * 0.25 && !inRow(e) && tier(name, title(e.text)) === 4)
    && s.elements.some(e => /^(TextField|TextView)$/.test(e.kind) && /message/i.test(e.text));
}

export async function openThread(heard: string, d: ThreadDeps): Promise<ThreadResult> {
  const { hands } = d;
  hands.newJob();
  const stop = (reason?: string): ThreadResult => ({ kind: "stop", say: reason ?? "It needs your OK." });
  const look = async () => {
    d.signal?.throwIfAborted();
    const { screen } = await hands.read();
    d.saw(asData("iPad screen", screen.text));
    return screen;
  };
  /** Look until the screen is what we wait for, but not for long. */
  const wait = async (ok: (s: Screen) => boolean, ms = 1500) => {
    const end = performance.now() + ms;
    let s = await look();
    while (!ok(s) && performance.now() < end) { await pause(150); s = await look(); }
    return s;
  };
  /** One approved action on the screen we just read. */
  const act = async (tool: "tap" | "type", s: Screen, about: string, target?: Element): Promise<ThreadResult | null> => {
    const g = await d.gate(tool, tool === "tap" ? { targets: [target!.n] } : { text: about }, about);
    if (!g.allow) return stop(g.reason);
    let at: number | { x: number; y: number } = target ? { x: target.x, y: target.y } : 0;
    if (g.asked) {
      const now = await hands.backTo(s, target ? [target.n] : []);
      if (!now) return stop("The screen changed while I waited, so I stopped.");
      if (target) at = now[0]!;
    }
    d.signal?.throwIfAborted();
    if (tool === "tap") await hands.tap([at as number]); else await hands.type(about);
    return null;
  };

  const g = await d.gate("open_app", { app: "Messages" }, "Messages");
  if (!g.allow) return stop(g.reason);
  d.signal?.throwIfAborted();
  d.onStatus?.("Opening Messages", "doing");
  await hands.openApp("Messages");
  let s = await wait(x => x.app === APP && rows(x).length > 0);
  if (s.app !== APP || !rows(s).length) return { kind: "fallback", why: "no list" };
  d.onStatus?.("Opened Messages", "done");

  const best = (all: Row[]) => {
    const scored = all.map(r => ({ r, t: tier(heard, r.name) })).filter(x => x.t), top = Math.max(0, ...scored.map(x => x.t));
    return scored.filter(x => x.t === top).map(x => x.r);
  };
  const seen = rows(s);
  let hits = best(seen);
  if (!hits.length) {
    const box = s.elements.find(e => /^(SearchField|TextField)$/.test(e.kind) && /^search/i.test(e.text));
    if (!box) return { kind: "fallback", why: "no search" };
    const no = await act("tap", s, "Search", box);
    if (no) return no;
    // Without the keyboard the tap missed, and the name could end up in an open conversation.
    s = await wait(x => x.app === APP && x.keyboard);
    if (s.app !== APP || !s.keyboard) return { kind: "fallback", why: "search did not open" };
    const not = await act("type", s, heard);
    if (not) return not;
    s = await wait(x => best(rows(x)).length > 0);
    hits = best(rows(s));
  }
  if (!hits.length) {
    const maybe = [...new Set([...seen, ...rows(s)].filter(r => near(heard, r.name)).map(r => label(r.name)))].filter(Boolean).slice(0, 2);
    return { kind: "ask", say: `I don't see texts with ${heard}.${maybe.length ? ` Did you mean ${maybe.join(" or ")}?` : ""}` };
  }
  if (hits.length > 1) {
    const names = [...new Set(hits.map(h => label(h.name)))].filter(Boolean);
    return names.length > 1 ? { kind: "ask", say: `Which one: ${names.slice(0, 3).join(" or ")}? Say the full name.` } : { kind: "fallback", why: "same name twice" };
  }
  const { name, at } = hits[0]!, shown = label(name) || heard;
  const done: ThreadResult = { kind: "open", say: `Your texts with ${shown} are open.` };
  if (openIs(s, name)) return done;
  d.onStatus?.(`Opening ${shown}`, "doing");
  const no = await act("tap", s, name, at);
  if (no) return no;
  if (!openIs(await wait(x => openIs(x, name)), name)) return { kind: "fallback", why: "name not at the top" };
  d.onStatus?.(`Opened ${shown}’s texts`, "done");
  return done;
}

// The addresses for how it did, what is learned from it, and the owner's own page. Everything here needs the key of whoever it is about: a guest's
// requests end in their own process, and that one doesn't know the owner's page at all.
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { LEVELS, PAPER, tells } from "../core/sharing.js";
import { WHYS } from "../core/signals.js";
import { adminRoutes } from "./admin.js";
import type { People } from "./people.js";
import type { Wingman } from "./wingman.js";

export interface Tools { body: (req: IncomingMessage, most?: number) => Promise<string>; json: (res: ServerResponse, code: number, o: unknown) => void; /** This is the process of a guest. */ inner: boolean }
const TAP = z.object({ task: z.number().int().positive().optional(), agent: z.string().max(60).optional(), msg: z.number().int().positive().optional(), good: z.boolean().nullable(), why: z.array(z.enum(WHYS)).max(5).optional(), words: z.string().max(500).optional(), right: z.string().max(2000).optional(), fix: z.boolean().optional(), said: z.string().max(400).optional(), did: z.record(z.string().max(20), z.unknown()).optional() }).strict();

/** What it learns from, for the page about it. */
export function learnView(w: Wingman) {
  const l = w.learning, v = l.sharing.view(), all = l.sharing.list(); return { paper: PAPER, feedback: v.feedback, examples: v.examples, asks: !l.quiet, guest: l.guest, lines: all.map(x => ({ id: x.id, level: x.level, day: x.day, there: x.there, ...tells(x) })),
    said: l.feedback.list(60, "src<>'seen'").map(s => ({ id: s.id, ts: s.ts, sign: s.sign, whys: s.whys, words: s.words, right: s.right, about: s.ask })), counts: l.feedback.counts(Date.now() - 30 * 86_400_000) };
}
/** True: it was one of these, and is answered. */
export async function learnRoutes(w: Wingman, people: People | null, req: IncomingMessage, res: ServerResponse, url: URL, t: Tools): Promise<boolean> {
  const p = url.pathname, l = w.learning, ok = (o: unknown) => { t.json(res, 200, o); return true; }, no = (code: number, error: string) => { t.json(res, code, { error }); return true; }; if (!/^\/v1\/(?:feedback|learning|admin)(?:\/|$)/.test(p)) return false; res.setHeader("cache-control", "no-store");
  res.setHeader("Cache-Control", "no-store");
  if (/^\/v1\/admin(?:\/|$)/.test(p)) return t.inner ? no(404, "not found") : adminRoutes(w, people, req, res, url, t);
  const read = async <T>(s: z.ZodType<T>, most = 20_000): Promise<T | null> => { try { const r = s.safeParse(JSON.parse((await t.body(req, most)) || "{}")); return r.success ? r.data : null; } catch (e: any) { if (e.message === "body too large") throw e; return null; } };
  if (p === "/v1/feedback" && req.method === "POST") { const b = await read(TAP); if (!b) return no(400, "Say which answer, and whether it was good."); try { return ok(l.tap(b)); } catch (e: any) { return no(404, e.message); } }
  if (p === "/v1/feedback" && req.method === "GET") {
    // What was said about these answers, so that a page can show it.
    const list = (k: string) => (url.searchParams.get(k) ?? "").split(",").map(Number).filter(n => Number.isSafeInteger(n) && n > 0).slice(0, 100), show = (ids: number[], k: "task" | "msg") => Object.fromEntries(ids.flatMap(id => { const s = l.feedback.about({ [k]: id }); return s && s.src === "tap" ? [[id, { good: s.sign === "good", why: s.whys, words: s.words }]] : []; })); return ok({ tasks: show(list("tasks"), "task"), msgs: show(list("msgs"), "msg") });
  }
  { const m = p.match(/^\/v1\/feedback\/(\d+)$/); if (m && req.method === "DELETE") return l.drop(Number(m[1])) ? ok({ ok: true }) : no(404, "That is gone already."); }
  if (p === "/v1/feedback/wish" && req.method === "POST") { const b = await read(z.object({ words: z.string().trim().min(3).max(500) }).strict()); return b ? ok(l.wish(b.words)) : no(400, "Say what it should do."); }
  if (p === "/v1/feedback/ask" && req.method === "GET") return ok({ ask: l.question() });
  if (p === "/v1/feedback/ask" && req.method === "POST") { const b = await read(z.union([z.object({ answer: z.enum(["good", "bad", "never", "later"]) }).strict(), z.object({ on: z.boolean() }).strict()])); if (!b) return no(400, "Say good, bad, later or never."); if ("on" in b) { l.asks(b.on); return ok({ on: b.on }); } return ok(l.answer(b.answer)); }
  if (p === "/v1/learning" && req.method === "GET") return ok(learnView(w));
  if (p === "/v1/learning" && req.method === "POST") {
    // A yes counts only for the words that were on the page: their number comes along.
    const b = await read(z.object({ level: z.enum(LEVELS as ["feedback", "examples"]), on: z.boolean(), paper: z.number().int().optional() }).strict()); if (!b) return no(400, "Say what, and yes or no."); try { l.choose(b.level, b.on, b.paper ?? 0); await l.sync(); return ok(learnView(w)); } catch (e: any) { return no(409, e.message); }
  }
  if (p === "/v1/learning/back" && req.method === "POST") { const b = await read(z.object({ ids: z.union([z.literal("all"), z.array(z.string().regex(/^[0-9a-f]{16}$/)).min(1).max(1000)]) }).strict(), 40_000); if (!b) return no(400, "Say which lines."); l.back(b.ids); await l.sync(); return ok(learnView(w)); }
  return no(404, "not found");
}

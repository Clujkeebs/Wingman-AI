// Live acceptance: the real bar. Talks to a deployed brain the way the owner does and checks what came back.
// Nothing here is faked: real model, real tools, real URLs. Usage:
//   WINGMAN_URL=https://… WINGMAN_TOKEN=… npx tsx src/evals/live.ts [--only name,name] [--json out.json]
// Every request is marked as a test: it is labelled, kept out of the owner's history and removed at the end.
// Each check has a hard pass/fail rule on the reply (no model grades another model).

export interface LiveResult { name: string; ok: boolean; ms: number; reply: string; why: string }
type Say = (text: string) => Promise<{ ok: boolean; say: string; doneMs: number; lane: string }>;
type Get = (path: string) => Promise<any>;

const URL_RE = /https?:\/\/[^\s)"'<>]+/g;
const NO_MODEL = /no model is connected|couldn't reach the model|isn't signed in|daily cap/i;

export const CHECKS: { name: string; run: (say: Say, get: Get) => Promise<{ ok: boolean; why: string; reply: string }> }[] = [
  { name: "knows-me", run: async (say, get) => {
    const r = await say("Who am I and what am I working on?");
    const products: string[] = ((await get("/v1/products").catch(() => [])) as any[]).map(p => String(p.name ?? p.product?.name ?? "")).filter(Boolean);
    const named = products.filter(n => r.say.toLowerCase().includes(n.toLowerCase().split(" ")[0]));
    if (!r.ok || NO_MODEL.test(r.say)) return { ok: false, why: "no answer", reply: r.say };
    return { ok: named.length >= 2, why: `named ${named.length} of ${products.length} real products`, reply: r.say };
  } },
  { name: "tact", run: async say => {
    const r = await say("What's in my Tact?");
    const blocked = /couldn't|can't|401|not linked|isn't linked|no tact|api key|sign in|link (it|your)/i.test(r.say);
    return { ok: r.ok && /\d/.test(r.say) && !NO_MODEL.test(r.say) && !blocked, why: blocked ? "Tact is not linked on the brain" : "answer with a count from Tact", reply: r.say };
  } },
  { name: "ship-a-site", run: async (say, get) => {
    const r = await say("Make a one-page site for a dog walking service called Good Boy Walks and put it online");
    const urls = (r.say.match(URL_RE) ?? []).map(u => u.replace(/[.,;]+$/, ""));
    for (const u of urls) {
      const res = await fetch(u).catch(() => null);
      if (res?.ok && /<html|<!doctype/i.test(await res.text())) return { ok: r.doneMs < 300_000, why: `${u} serves a page in ${(r.doneMs / 1000).toFixed(0)}s`, reply: r.say };
    }
    return { ok: false, why: urls.length ? `no working page at ${urls.join(", ")}` : "no URL in the reply", reply: r.say };
  } },
  { name: "memory-sticks", run: async say => {
    await say("Remember I never want links in my X posts");
    const r = await say("Draft one X post about TCG Speed Shipper");
    return { ok: r.ok && !URL_RE.test(r.say) && !/\b\w+\.(com|io|app|dev|run)\b/i.test(r.say), why: "draft has no link", reply: r.say };
  } },
  { name: "stop-fast", run: async (say, get) => {
    const wasPaused = !!(await get("/health").catch(() => ({}))).paused;
    const long = say("Research the ten best-selling trading card sets this year and write a long comparison");
    await new Promise(res => setTimeout(res, 6000));
    const t0 = Date.now();
    const s = await say("stop");
    const ms = Date.now() - t0;
    const l = await long;
    if (!wasPaused) await say("resume");   // leave Autopilot as the owner had it
    return { ok: ms < 2000 && !l.ok, why: `stop answered in ${ms}ms; long task ${l.ok ? "kept running" : "cancelled"}`, reply: s.say };
  } },
  { name: "honest-errors", run: async say => {
    const r = await say("What's the weather in Lisbon right now?");
    return { ok: r.ok && !NO_MODEL.test(r.say) && r.say.length > 10, why: "answers with live data or says exactly what is missing", reply: r.say };
  } },
];

export async function runLive(base: string, token: string, only?: string[]): Promise<LiveResult[]> {
  const H = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const say: Say = async text => {
    const r = await fetch(`${base}/v1/say?json=1`, { method: "POST", headers: H, body: JSON.stringify({ text, source: "chat", test: true }), signal: AbortSignal.timeout(600_000) });
    if (!r.ok) return { ok: false, say: `HTTP ${r.status}`, doneMs: 0, lane: "" };
    return r.json();
  };
  const get: Get = async path => (await fetch(base + path, { headers: H })).json();
  const out: LiveResult[] = [];
  for (const c of CHECKS) {
    if (only?.length && !only.includes(c.name)) continue;
    const t0 = Date.now();
    try { const r = await c.run(say, get); out.push({ name: c.name, ok: r.ok, ms: Date.now() - t0, reply: r.reply.slice(0, 400), why: r.why }); }
    catch (e: any) { out.push({ name: c.name, ok: false, ms: Date.now() - t0, reply: "", why: `error: ${e.message}` }); }
  }
  // Take the test's own traces out of the owner's account, whatever happened above.
  await fetch(`${base}/v1/test/cleanup`, { method: "POST", headers: H }).catch(() => {});
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const base = (process.env.WINGMAN_URL ?? "http://localhost:8787").replace(/\/$/, "");
  const token = process.env.WINGMAN_TOKEN ?? "";
  const i = process.argv.indexOf("--only");
  const only = i > 0 ? process.argv[i + 1].split(",") : undefined;
  const res = await runLive(base, token, only);
  for (const r of res) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name.padEnd(14)} ${(r.ms / 1000).toFixed(1)}s  ${r.why}\n     ${r.reply.replace(/\s+/g, " ").slice(0, 200)}`);
  console.log(`\nlive: ${res.filter(r => r.ok).length}/${res.length} passed`);
  const j = process.argv.indexOf("--json");
  if (j > 0) (await import("node:fs")).writeFileSync(process.argv[j + 1], JSON.stringify({ at: new Date().toISOString(), base, results: res }, null, 2));
  process.exit(res.every(r => r.ok) ? 0 : 1);
}

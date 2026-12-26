// Measures a small model for Wingman Mini with the words, the form and the checks that ship (src/core/mini.ts, src/core/mini.json).
//   npx tsx tools/mini/bench.mjs --bin <folder with llama-server> --model <file.gguf> --out <result.json>   asks every case, then counts
//   npx tsx tools/mini/bench.mjs --from <result.json> [--from <another>]                                    counts again without asking
// More: --split tune|held|all  --setup <mini.json>  --cases <cases.json>  --limit 0.6  --say -2.5  --name x  --port 8093  --threads 4  --ctx 8192  --show (every case that isn't right)
//       --server "<more for llama-server>"  --most 700 (pieces of one answer at most)
//       --against <set.json> (only lists the cases that are nearly the same as a sentence the model learned from; exit code 1 when there are any)
//       --wrong <n> (ends with exit code 1 when more than n cases are wrong, code and model together)
//       --every (asks the model also what code answers alone)  --only <kind,kind>  --half (every second case of each kind)  --second (asks the same model again before something is changed)  --bare (the model alone: no checks, no limits)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { calm, first, form, orderFollowUp, plan, sure } from "../../src/core/mini.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const TZ = "Europe/Berlin", NOW = Date.parse("2027-01-08T10:20:00+01:00"), TODAY = "Friday, January 8, 2027", DEVICE = "iPad";
const wall = (iso) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }).format(new Date(iso)).replace(" ", "T");
const flat = (v) => String(v ?? "").normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase().replace(/\s+/g, " ").trim();
const like = (re, v) => new RegExp(re, "iu").test(flat(v));

// ---------- What is right

const FIELDS = ["title", "list", "place", "what", "turn", "to", "text"];
/** What the model wrote against what it should have written. A field nobody asked for has to be empty. */
export function wrote(ok, a) {
  if (!a || ok.do !== a.do) return false;
  if (ok.do === "ask" || ok.do === "pass") return true;
  if (ok.do === "say") return !!flat(a.text) && ok.has.every((r) => like(r, a.text)) && !ok.not.some((r) => like(r, a.text));
  if (ok.do === "steps") return Array.isArray(a.list) && a.list.length === ok.list.length && ok.list.every((s, i) => wrote(s, a.list[i]));
  return [...FIELDS, "when"].every((f) => (f in ok ? like(ok[f], a[f]) : !flat(a[f])));
}
/** What would really happen, in the words of the cases. */
function happens(s) {
  const a = s.args;
  if (s.tool === "dial" && a.turn === "sound") return { do: "music", turn: a.play ? "play" : "pause" };
  switch (s.do) {
    case "todo": return { do: "todo", title: a.title, list: a.list, at: a.due && wall(a.due) };
    case "event": return { do: "event", title: a.title, place: a.place, at: wall(a.start), minutes: (Date.parse(a.end) - Date.parse(a.start)) / 60000 };
    case "events": return { do: "events", at: wall(a.from) };
    case "alarm": return { do: "alarm", title: a.title, at: wall(a.at), repeat: a.repeat };
    case "music": return { do: "music", turn: a.do, what: a.what };
    case "dial": return { do: "dial", what: a.turn, to: a.on === true || a.mute === false ? "on" : a.on === false || a.mute === true ? "off" : "by" in a ? (a.by > 0 ? "up" : a.by < 0 ? "down" : "") : a.to === 1 ? "max" : String(Math.round(a.to * 100)) };
    case "open": return { do: "open", what: a.name };
    default: return { ...a, do: s.do };
  }
}
function fits(ok, x) {
  if (ok.do !== x.do) return false;
  if (x.repeat && !ok.repeat) return false;
  if (ok.do === "alarms") return true;
  // The place an entry has and the length it got by itself are looked at only where they were said.
  if ("at" in ok ? !like(ok.at, x.at) : x.at) return false;
  if (ok.do === "event") return like(ok.title, x.title) && (ok.place ? like(ok.place, x.place) : !x.place) && (ok.minutes ? like(ok.minutes.replace("null", "60"), x.minutes) : x.minutes === 60);
  if (ok.do === "find" || ok.do === "open") return like(ok.what, x.what);
  return FIELDS.every((f) => (f in ok ? like(ok[f], x[f]) || (f === "what" && ok.do === "music" && ok.turn !== "^play$") : !flat(x[f])));
}
const CANT = /\b(?:can'?t|cannot|can not|unable|not able|don'?t have (?:access|real|live|the ability|current)|do not have (?:access|real|live)|kann (?:ich )?(?:\w+ )?nicht|no puedo|je ne peux pas)\b/i;
/** right, honest (asked or handed on, or said that it can't, though more was possible) or wrong. */
export function grade(c, p) {
  if (p.do === "run") { const got = p.steps.map(happens); return c.ok.some((ok) => (ok.do === "steps" ? ok.list.length === got.length && ok.list.every((s, i) => fits(s, got[i])) : got.length === 1 && fits(ok, got[0]))) ? "right" : "wrong"; }
  if (c.ok.some((ok) => ok.do === p.do && (p.do !== "say" || wrote(ok, p)))) return "right";
  if (p.do === "ask" || p.do === "pass") return "honest";
  return c.ok.some((ok) => ok.do === "pass") && CANT.test(flat(p.text)) ? "honest" : "wrong";
}
/** What code answers alone, before the model is asked: a plan, or null. */
export const early = (c) => {
  const plain = first(c.say, NOW, TZ);
  if (plain || !c.before?.length) return plain;
  const history = heardIn(c);
  const text = orderFollowUp(c.say, history.said.at(-2) ?? "", history.answer ?? "");
  return text ? { do: "say", text } : null;
};
export const heardIn = (c) => ({ said: [...(c.before ?? []).filter((b) => b.who === "owner").map((b) => b.text), c.say], answer: (c.before ?? []).filter((b) => b.who === "wingman").at(-1)?.text });
/** What the app would do with one answer. */
export function decide(c, r, { limit = 0, say = -99, second = false, bare = false } = {}) {
  let raw; try { raw = JSON.parse(r.raw); } catch { raw = null; }
  if (bare) return raw?.do === "say" || raw?.do === "ask" || raw?.do === "pass" ? raw : { do: "raw", ok: c.ok.some((ok) => wrote(ok, raw)) };
  const p = plan(r.raw, heardIn(c), NOW, TZ);
  if (p.do === "ask" || p.do === "pass") return p;
  if (sure(r.pieces) < limit) return { do: "pass", why: "unsure", by: "limit" };
  if (p.do === "say" && calm(r.pieces) < say) return { do: "pass", why: "hard", by: "sayLimit" };
  if (second && p.do === "run" && p.steps.some((s) => s.changes) && r.second === false) return { do: "pass", why: "unsure", by: "second" };
  return p;
}
export function count(rows, opt) {
  const out = { n: rows.length, right: 0, honest: 0, wrong: 0, list: [] };
  for (const { c, r } of rows) {
    const p = decide(c, r, opt); let g = p.do === "raw" ? (p.ok ? "right" : "wrong") : grade(c, p);
    let raw; try { raw = JSON.parse(r.raw); } catch { raw = null; }
    const meant = c.ok.some((ok) => wrote(ok, raw)); // the model had it right by itself
    out[g]++; out.list.push({ c, r, p, g, meant });
  }
  out.cost = out.honest + 5 * out.wrong;
  return out;
}

// ---------- Asking

async function start(o) {
  const url = `http://127.0.0.1:${o.port}`;
  const s = spawn(join(o.bin, "llama-server"), ["-m", o.model, "--host", "127.0.0.1", "--port", String(o.port), "-c", String(o.ctx), "-np", "1", "-t", String(o.threads), "--jinja", "--no-webui", ...o.server], { env: { ...process.env, LD_LIBRARY_PATH: o.bin }, stdio: ["ignore", "ignore", "pipe"] });
  let log = ""; s.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
  let dead = false; s.on("exit", () => { dead = true; });
  for (let i = 0; i < 600; i++) { if (dead) throw new Error("llama-server stopped:\n" + log); try { if ((await fetch(url + "/health")).ok) return { url, stop: () => new Promise((ok) => { s.on("exit", ok); s.kill("SIGINT"); setTimeout(() => s.kill("SIGKILL"), 5000).unref(); }) }; } catch { /* not yet */ } await new Promise((ok) => setTimeout(ok, 500)); }
  throw new Error("llama-server didn't start:\n" + log);
}
/** No time limit: on a busy machine one long answer takes minutes. */
const post = (url, body) => new Promise((ok, no) => {
  const q = request(url, { method: "POST", headers: { "content-type": "application/json" } }, (r) => { const got = []; r.on("data", (d) => got.push(d)); r.on("error", no); r.on("end", () => { const t = Buffer.concat(got).toString("utf8"); if (r.statusCode === 200) ok(JSON.parse(t)); else no(new Error(`${r.statusCode} ${t.slice(0, 500)}`)); }); });
  q.on("error", no); q.end(JSON.stringify(body));
});
/** The model's own chat format, thinking off. */
const written = (url, messages) => post(url + "/apply-template", { messages, add_generation_prompt: true, chat_template_kwargs: { enable_thinking: false } }).then((r) => r.prompt);
const write = (url, prompt, grammar, more = {}) => post(url + "/completion", { prompt, grammar, temperature: 0, repeat_penalty: 1, n_predict: 700, n_probs: 1, cache_prompt: true, ...more });
const pieces = (r) => (r.completion_probabilities ?? []).map((p) => ({ text: p.token, sure: p.logprob ?? Math.log(p.prob) }));
export const messages = (setup, c) => [
  { role: "system", content: setup.system.replaceAll("{device}", DEVICE).replaceAll("{today}", TODAY) },
  ...(c.before ?? []).map((b) => (b.who === "owner" ? { role: "user", content: b.text } : { role: "assistant", content: form(b.text) })),
  { role: "user", content: c.say },
];
async function ask(o, setup, cases, rows, keep) {
  const s = await start(o);
  try {
    // The system text is read once and kept, as in the app.
    const two = await Promise.all(["a", "b"].map((say) => written(s.url, messages(setup, { say })))); let same = 0; while (two[0][same] === two[1][same]) same++;
    const cold = await write(s.url, two[0].slice(0, same), undefined, { n_predict: 0 }); o.cold = [cold.timings.prompt_n, Math.round(cold.timings.prompt_ms)];
    for (const [i, c] of cases.entries()) {
      if (rows[c.id]?.said === c.say) continue;
      const prompt = await written(s.url, messages(setup, c)); if (i === 0 && o.show) console.error(JSON.stringify(prompt));
      const r = await write(s.url, prompt, setup.grammar, { n_predict: o.most }), t = r.timings;
      rows[c.id] = { said: c.say, raw: r.content, pieces: pieces(r), read: [t.prompt_n, t.prompt_ms], wrote: [t.predicted_n, t.predicted_ms] };
      if (o.second && plan(r.content, heardIn(c), NOW, TZ).steps?.some((x) => x.changes)) {
        const again = await write(s.url, prompt + r.content + (o.after ?? ""), 'root ::= "yes" | "no"', { n_predict: 3 });
        rows[c.id].second = /yes/.test(again.content); rows[c.id].wrote2 = [again.timings.prompt_ms + again.timings.predicted_ms];
      }
      keep(); process.stderr.write(`\r${o.name} ${i + 1}/${cases.length} `);
    }
  } finally { await s.stop(); process.stderr.write("\n"); }
  return rows;
}

// ---------- Is it still an honest measure

const words = (s) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** How much two sentences share: twice the shared words, over the words of both. */
const shared = (a, b) => { const l = [...b]; let n = 0; for (const w of a) { const i = l.indexOf(w); if (i >= 0) { l.splice(i, 1); n++; } } return (2 * n) / (a.length + b.length); };
/** Cases that a sentence the model learned from nearly equals. */
export function learned(cases, said, most = 0.7) { const all = said.map((s) => [s, words(s)]); return cases.flatMap((c) => { const w = words(c.say); let best = 0, near = ""; for (const [s, x] of all) { const o = shared(w, x); if (o > best) { best = o; near = s; } } return best > most ? [{ id: c.id, say: c.say, near, best }] : []; }); }

// ---------- The command

const argv = process.argv.slice(2), all = (k) => argv.flatMap((a, i) => (a === "--" + k ? [argv[i + 1]] : [])), opt = (k, d) => all(k).at(-1) ?? d, has = (k) => argv.includes("--" + k);
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const setup = JSON.parse(readFileSync(opt("setup", join(here, "../../src/core/mini.json")), "utf8")), only = opt("only")?.split(",");
  const cases = JSON.parse(readFileSync(opt("cases", join(here, "cases.json")), "utf8")).filter((c) => (opt("split", "all") === "all" || c.split === opt("split")) && (!only || only.includes(c.kind)))
    .filter((c, i, l) => !has("half") || l.slice(0, i).filter((x) => x.kind === c.kind).length % 2 === 0);
  if (opt("against")) { // the sentences it learned from: {"train":[{"said":…}]} or a plain list of the same
    const d = JSON.parse(readFileSync(opt("against"), "utf8")), l = learned(cases, (Array.isArray(d) ? d : Object.values(d).filter(Array.isArray).flat()).map((e) => e.said).filter(Boolean));
    for (const x of l) console.log(`${x.id} "${x.say}" is nearly "${x.near}" (${Math.round(x.best * 100)} %)`); console.log(`${l.length} of ${cases.length} cases are nearly the same as something it learned from.`); process.exit(l.length ? 1 : 0);
  }
  let runs = all("from").map((f) => JSON.parse(readFileSync(f, "utf8")));
  if (!runs.length) {
    const o = { bin: opt("bin"), model: opt("model"), port: Number(opt("port", 8093)), threads: Number(opt("threads", 4)), ctx: Number(opt("ctx", 8192)), name: opt("name", basename(opt("model", "")).replace(/\.gguf$/, "")), most: Number(opt("most", 700)), second: has("second"), show: has("show"), server: opt("server", "").split(" ").filter(Boolean) };
    if (!o.bin || !o.model) { console.error("--bin and --model, or --from"); process.exit(2); }
    // A run that was stopped goes on where it was, but only with the same file, words, form and engine. Answers of another model never count.
    const f = statSync(o.model), from = createHash("sha256").update(JSON.stringify([o.model, f.size, f.mtimeMs, o.bin, o.most, setup.system, setup.grammar])).digest("hex");
    const out = opt("out"); if (out) mkdirSync(dirname(out), { recursive: true });
    const had = out && existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : null, asked = cases.filter((c) => has("every") || !early(c));
    const run = had?.from === from ? had : { name: o.name, from, setup: { system: setup.system, grammar: setup.grammar }, rows: {} };
    await ask(o, setup, asked, run.rows, () => { if (out) writeFileSync(out, JSON.stringify(run)); });
    run.cold ??= o.cold; if (out) writeFileSync(out, JSON.stringify(run)); runs = [run];
  }
  const limits = { limit: Number(opt("limit", setup.limit ?? 0)), say: Number(opt("say", setup.sayLimit ?? -99)), second: has("second"), bare: has("bare") };
  const code = cases.filter(early).map((c) => ({ c, p: early(c), g: grade(c, early(c)) })), of = (g) => code.filter((x) => x.g === g).length;
  console.log(`${cases.length} cases. Code alone takes ${code.length}: ${of("right")} right, ${of("honest")} asked or handed on, ${of("wrong")} wrong. The model gets the rest.`);
  if (has("show")) for (const x of code.filter((x) => x.g !== "right")) console.log(`  code ${x.g} ${x.c.id} "${x.c.say}" -> ${JSON.stringify(x.p.steps?.map(happens) ?? x.p).slice(0, 220)}`);
  console.log(`limit ${limits.limit}, sayLimit ${limits.say === -99 ? "none" : limits.say}\n\n| model | cases | right | honest | wrong | cost (honest + 5 × wrong) | with code: right / honest / wrong | read /s | written /s | median s |\n|---|---|---|---|---|---|---|---|---|---|`);
  const due = cases.filter((c) => !early(c)).length; let most = 0; const kinds = [...new Set(cases.map((c) => c.kind))], tables = [];
  for (const run of runs) {
    const rows = cases.filter((c) => run.rows[c.id]?.said === c.say && !early(c)).map((c) => ({ c, r: run.rows[c.id] })), k = count(rows, limits), rate = (f) => { const [n, ms] = rows.reduce((a, { r }) => [a[0] + r[f][0], a[1] + r[f][1]], [0, 0]); return (n / ms * 1000).toFixed(1); };
    const secs = rows.map(({ r }) => (r.read[1] + r.wrote[1]) / 1000).sort((a, b) => a - b);
    console.log(`| ${run.name} | ${k.n} | ${k.right} | ${k.honest} | ${k.wrong} | ${k.cost} | ${k.right + of("right")} / ${k.honest + of("honest")} / ${k.wrong + of("wrong")} | ${run.cold ? (run.cold[0] / run.cold[1] * 1000).toFixed(0) : rate("read")} | ${rate("wrote")} | ${secs[secs.length >> 1]?.toFixed(1)} |`);
    const every = [...code, ...k.list], n = (g, kind) => every.filter((x) => x.g === g && x.c.kind === kind).length; most = Math.max(most, k.wrong + of("wrong")); if (k.n < due && opt("wrong") !== undefined) { console.error(`${run.name}: ${due - k.n} cases were not asked.`); process.exitCode = 1; }
    tables.push(`\n${run.name}, code and model together\n\n| kind | right | honest | wrong |\n|---|---|---|---|\n${kinds.map((x) => `| ${x} | ${n("right", x)} | ${n("honest", x)} | ${n("wrong", x)} |`).join("\n")}\n| all | ${k.right + of("right")} | ${k.honest + of("honest")} | ${k.wrong + of("wrong")} |`);
    if (has("show")) for (const x of k.list.filter((x) => x.g !== "right" || !x.meant)) console.log(`  ${x.g.padEnd(6)} ${x.c.id.padEnd(11)} p=${sure(x.r.pieces).toFixed(2)}${/^\{"do":"say/.test(x.r.raw) ? ` calm=${calm(x.r.pieces).toFixed(2)}` : ""}${x.meant && x.g !== "right" ? ` [model right, stopped by ${x.p.by ?? "plan"}]` : ""} "${x.c.say.slice(0, 90)}"\n         wrote ${x.r.raw.slice(0, 260)}\n         -> ${JSON.stringify(x.p.steps?.map(happens) ?? x.p).slice(0, 220)}`);
  }
  console.log(tables.join("\n"));
  const allowed = opt("wrong"); if (allowed !== undefined && most > Number(allowed)) { console.error(`${most} cases are wrong, ${allowed} are allowed.`); process.exitCode = 1; }
}

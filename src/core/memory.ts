// Layered memory (after Kestrel memory.rs + embed.rs, Apache-2.0).
//   working    — this conversation (kept in process, not here)
//   episodic   — past runs, summarized
//   semantic   — me, my apps, accounts, preferences, projects
//   procedural — skills / recipes (recipes table) and how-tos
// Recall fuses FTS5 BM25 and embedding cosine rankings with reciprocal-rank fusion and falls back
// to FTS5 alone when embeddings are off or failing. Scope is 'me' (shared) or a project slug: a
// project never sees another project's memory.
import { DB } from "./db.js";
import { redact, sensitiveFact } from "./redact.js";

export type Layer = "episodic" | "semantic" | "procedural";
export interface Mem { id: number; layer: Layer; scope: string; key: string | null; body: string; tags: string; score?: number }

export interface Embedder { name: string; dim: number; embed(texts: string[]): Promise<Float32Array[]> }

/** Zero-cost local embedder: signed feature hashing of word unigrams+bigrams. Not great, never down. */
export class HashEmbedder implements Embedder {
  name = "hash256"; dim = 256;
  async embed(texts: string[]) {
    return texts.map(t => {
      const v = new Float32Array(this.dim);
      const ws = t.toLowerCase().match(/[a-z0-9]+/g) ?? [];
      const feats = [...ws, ...ws.slice(1).map((w, i) => ws[i] + "_" + w)];
      for (const f of feats) { let h = 2166136261; for (let i = 0; i < f.length; i++) { h ^= f.charCodeAt(i); h = Math.imul(h, 16777619); } v[(h >>> 0) % this.dim] += (h & 1) ? 1 : -1; }
      let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1;
      for (let i = 0; i < v.length; i++) v[i] /= n;
      return v;
    });
  }
}

/** OpenRouter (OpenAI-compatible) embeddings. */
export class RemoteEmbedder implements Embedder {
  constructor(public name: string, public dim: number, private url: string, private key: string) {}
  async embed(texts: string[]) {
    const r = await fetch(this.url, { method: "POST", headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" }, body: JSON.stringify({ model: this.name, input: texts }), signal: AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error(`embed ${r.status}`);
    const j: any = await r.json();
    return j.data.map((d: any) => Float32Array.from(d.embedding));
  }
}

// SQLite already supplies bytes. Read only this blob, even when the driver
// returns a subview. Preserve the existing fallback for malformed widths.
function readVector(bytes: Uint8Array): Float32Array {
  if (bytes instanceof Uint8Array && bytes.byteOffset % 4 === 0 && bytes.byteLength % 4 === 0)
    return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  return new Float32Array(new Uint8Array(bytes).buffer);
}

const cos = (a: Float32Array, b: Float32Array) => { let s = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) s += a[i] * b[i]; return s; };
const ftsQuery = (q: string) => (q.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []).map(w => `"${w}"*`).join(" OR ");

/** Words that say nothing about what somebody means. */
const COMMON = new Set("the and for you your are was what when where who how why can could would should will please just not now this that these those with from into about have has had get got give make made open opening show tell say said want need like use using app apps ipad new all any some one two it's its does did done doing don't dont let lets there here then than them they him her his out off over under more most much many very really also too see look find take put set start stop close back next last first time today tomorrow okay hey hello wingman".split(" "));

export class Memory {
  /** Set by Wingman: labels what a test run stores, so it never passes for the owner's. */
  origin: () => string | null = () => null;
  constructor(private db: DB, private embedder: Embedder = new HashEmbedder(), private fallback: Embedder = new HashEmbedder()) {}

  async add(layer: Layer, body: string, opts: { scope?: string; key?: string; tags?: string[] } = {}): Promise<number> {
    const clean = redact(body);
    const now = Date.now();
    const scope = opts.scope ?? "me";
    if (opts.key) {
      const ex = this.db.prepare("select id from memory where scope=? and key=?").get(scope, opts.key) as any;
      if (ex) { this.db.prepare("update memory set body=?, tags=?, vec=?, updated=? where id=?").run(clean, (opts.tags ?? []).join(" "), await this.vec(clean), now, ex.id); return ex.id; }
    }
    return Number(this.db.prepare("insert into memory(layer,scope,key,body,tags,vec,created,updated,origin) values(?,?,?,?,?,?,?,?,?)").run(layer, scope, opts.key ?? null, clean, (opts.tags ?? []).join(" "), await this.vec(clean), now, now, this.origin()).lastInsertRowid);
  }

  private async vec(text: string): Promise<Uint8Array | null> {
    try { const [v] = await this.embedder.embed([text]); return new Uint8Array(v.buffer); }
    catch { const [v] = await this.fallback.embed([text]); return new Uint8Array(v.buffer); }
  }

  /** RRF of BM25 and cosine. scopes: which walls this caller may see (e.g. ['me', 'project-x']). */
  async recall(query: string, scopes: string[] = ["me"], k = 6, layers?: Layer[]): Promise<Mem[]> {
    if (sensitiveFact(query)) return [];
    const ph = scopes.map(() => "?").join(",");
    const layerSql = layers?.length ? ` and m.layer in (${layers.map(() => "?").join(",")})` : "";
    const args = [...scopes, ...(layers ?? [])];
    const fq = ftsQuery(query);
    let sem: Mem[] = [];
    try {
      const [qv] = await this.embedder.embed([query]).catch(() => this.fallback.embed([query]));
      const rows = this.db.prepare(`select m.id, m.layer, m.scope, m.key, m.body, m.tags, m.vec from memory m where m.scope in (${ph})${layerSql} and m.vec is not null order by m.updated desc limit 2000`).all(...args) as unknown as (Mem & { vec: Uint8Array })[];
      const matches: { row: Mem; score: number }[] = [];
      for (const row of rows) {
        const score = cos(qv, readVector(row.vec));
        if (score > 0.05) matches.push({ row, score });
      }
      sem = matches.sort((a, b) => b.score - a.score).slice(0, 30)
        .map(({ row: { id, layer, scope, key, body, tags } }) => ({ id, layer, scope, key, body, tags }));
    } catch { /* FTS only */ }
    // A preference can be changed or forgotten while the encoder runs.
    // Read both indexes after that await, including on encoder failure,
    // before attributing any use to a row whose id could be reused.
    const bm: Mem[] = fq ? (this.db.prepare(`select m.id, m.layer, m.scope, m.key, m.body, m.tags from memory_fts f join memory m on m.id=f.rowid where memory_fts match ? and m.scope in (${ph})${layerSql} order by bm25(memory_fts) limit 30`).all(fq, ...args) as any) : [];
    const fused = new Map<number, Mem & { score: number }>();
    const add = (list: Mem[]) => list.forEach((m, rank) => { const cur = fused.get(m.id); const s = 1 / (60 + rank + 1); fused.set(m.id, { ...m, score: (cur?.score ?? 0) + s }); });
    add(bm); add(sem);
    const out = [...fused.values()].sort((a, b) => b.score - a.score).slice(0, k);
    if (out.length) this.db.prepare(`update memory set uses=uses+1 where id in (${out.map(() => "?").join(",")})`).run(...out.map(m => m.id));
    return out;
  }

  /** Is this memory about what was said? The six nearest of hundreds are always found, and mostly have nothing to do with it. With only words
   *  to go by, they share one that means something; a real embedding finds what is said differently, so its nearest three stay. */
  about(said: string, found: Mem[]): Mem[] {
    const words = (t: string) => new Set((t.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter(w => !COMMON.has(w)).map(w => w.replace(/(?<=[a-z]{2}[^s])s$/, "").slice(0, 5))), mine = words(said);
    return found.filter((m, i) => (i < 3 && !(this.embedder instanceof HashEmbedder)) || [...words(m.body)].some(w => mine.has(w)));
  }

  forget(id: number) { this.db.prepare("delete from memory where id=?").run(id); }
  list(scope = "me", layer?: Layer) { return this.db.prepare(`select id, layer, scope, key, body, tags from memory where scope=?${layer ? " and layer=?" : ""} order by updated desc limit 200`).all(...(layer ? [scope, layer] : [scope])) as unknown as Mem[]; }
}

export function makeEmbedder(): Embedder {
  if (process.env.OPENROUTER_API_KEY && process.env.WINGMAN_EMBED_MODEL) return new RemoteEmbedder(process.env.WINGMAN_EMBED_MODEL, 1536, "https://openrouter.ai/api/v1/embeddings", process.env.OPENROUTER_API_KEY);
  if (process.env.OPENAI_API_KEY) return new RemoteEmbedder("text-embedding-3-small", 1536, "https://api.openai.com/v1/embeddings", process.env.OPENAI_API_KEY);
  return new HashEmbedder();
}

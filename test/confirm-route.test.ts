import { test } from "node:test";
import assert from "node:assert/strict";
import { local } from "./audit-rig.ts";

type Rig = Awaited<ReturnType<typeof local>>;
async function answer(f: Rig, id: string, ok: boolean) {
  const r = await f.request("confirm", { id, ok });
  assert.equal(r.status, 200);
  return r.data.ok;
}

// Reproduce a possible pre-prefix ID deterministically in an isolated in-memory
// fixture. Keep the real waiter, timeout, HTTP handler and SQLite question.
function legacy(f: Rig, id: string) {
  const w = f.w, active = (w as any).confirms as Map<string, unknown>;
  const decision = w.askConfirm("Keep the short version?", [], false);
  const key = [...active.keys()][0]!;
  assert.equal(active.size, 1);
  active.set(id, active.get(key));
  active.delete(key);
  return { decision, clean: () => (w as any).closeConfirm(id, "stopped") };
}

test("a chat prompt with an old a-plus-digits ID can be declined without waiting for timeout", async t => {
  const f = await local();
  t.after(f.close);
  const id = "a43526178901", x = legacy(f, id);
  try {
    assert.equal(await answer(f, id, false), true);
    assert.equal(f.w.pendingApprovals().length, 0);
    assert.equal(await x.decision, "declined");
    assert.equal(await answer(f, id, true), false);
    assert.equal(f.starts(), 0);
  } finally { x.clean(); }
});

test("answering an exact chat ID leaves the other question open, including after replay", async t => {
  const f = await local();
  t.after(f.close);
  const q = f.w.agents.ask(null, "fixture", "Review the trip?", []);
  const key = "a" + q.id, id = "a" + String(q.id).padStart(11, "0");
  const x = legacy(f, id);
  try {
    const ok = await answer(f, id, true);
    assert.equal(f.w.agents.asked(q.id)?.status, "open");
    assert.equal(ok, true);
    assert.deepEqual(f.w.pendingApprovals().map(c => c.id), [key]);
    assert.equal(await x.decision, "approved");
    assert.equal(await answer(f, id, true), false);
    assert.equal(f.w.agents.asked(q.id)?.status, "open");
    assert.equal(await answer(f, key, false), true);
    assert.equal(f.w.agents.asked(q.id)?.status, "no");
    assert.equal(await answer(f, key, true), false);
    assert.equal(f.starts(), 0);
  } finally { x.clean(); }
});

test("an old padded chat ID cannot answer a saved question after server reopen", async () => {
  const f = await local(), q = f.w.agents.ask(null, "fixture", "Review the draft?", []);
  await f.close();
  const g = await local(f.dataDir);
  try {
    assert.equal(await answer(g, "a" + String(q.id).padStart(11, "0"), true), false);
    assert.equal(g.w.agents.asked(q.id)?.status, "open");
    assert.equal(await answer(g, "a" + q.id, false), true);
    assert.equal(g.starts(), 0);
  } finally { await g.close(); }
});

test("new chat confirmations use distinct IDs outside the durable question namespace", async t => {
  const f = await local();
  t.after(f.close);
  const a = new AbortController(), b = new AbortController();
  const w = f.w;
  const first = w.under(a.signal, () => w.askConfirm("Use the summary?", [], false));
  const second = w.under(b.signal, () => w.askConfirm("Use the table?", [], false));
  try {
    const ids = w.pendingApprovals().map(c => c.id);
    assert.equal(new Set(ids).size, 2);
    for (const id of ids) assert.match(id, /^c[0-9a-f]{12}$/);
    a.abort();
    assert.equal(await first, "stopped");
    assert.equal(await answer(f, ids[0]!, true), false);
    assert.deepEqual(w.pendingApprovals().map(c => c.id), [ids[1]]);
    assert.equal(await answer(f, ids[1]!, false), true);
    assert.equal(await second, "declined");
    assert.equal(f.starts(), 0);
  } finally { a.abort(); b.abort(); }
});

test("a conflicting exact live chat and durable ID must not choose either target", async t => {
  const f = await local();
  t.after(f.close);
  const q = f.w.agents.ask(null, "fixture", "Review the map?", []);
  const key = "a" + q.id;
  const x = legacy(f, key);
  try {
    assert.equal(await answer(f, key, true), false);
    assert.equal(f.w.agents.asked(q.id)?.status, "open");
    assert.equal(f.w.pendingApprovals().length, 2);
    assert.equal(f.starts(), 0);
  } finally { x.clean(); }
});

// Other people on the server: real processes under real system users. What must never happen is that one of them reaches the
// owner's data, keys or plan, or each other.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { openDb } from "../src/core/db.ts";
import { apart, cacheOf, uidOf } from "../src/brain/apart.ts";
import { lockDown, People, UID } from "../src/brain/people.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_TACT = "optional"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_TOKEN = "owner-token-that-is-long-enough-for-this-test";
process.env.CLAUDE_CODE_OAUTH_TOKEN = "the-owners-plan"; process.env.GITHUB_TOKEN = "the-owners-github";
const dir = mkdtempSync(join(tmpdir(), "wm-ppl-")), root = process.getuid?.() === 0, w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) });
/** Their processes are started from here. A session's own closed folder doesn't let them; the copy that ship.ts checks does. */
const skip = root && spawnSync("test", ["-r", join(import.meta.dirname, "../src/brain/main.ts")], { uid: UID, gid: UID }).status !== 0 ? "this folder is closed to other users" : false;
const people = new People(w.db, dir, { publicUrl: "https://brain.example", command: [process.execPath, "--no-warnings", "--import", import.meta.resolve("tsx"), join(import.meta.dirname, "../src/brain/main.ts")] }), srv = startServer(w, 0, people);
await new Promise<void>(r => srv.listening ? r() : srv.once("listening", () => r())); const at = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
after(() => { people.stopAll(); srv.close(); srv.closeAllConnections(); });
const call = async (path: string, token = "", o: any = {}) => { const r = await fetch(at + path, { method: o.method ?? (o.body ? "POST" : "GET"), headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" }, body: o.body ? JSON.stringify(o.body) : undefined, redirect: "manual" }); return { code: r.status, body: r.headers.get("content-type")?.includes("json") ? await r.json() as any : await r.text() }; };
const owner = process.env.WINGMAN_TOKEN!, come = async (name: string) => { const i = await call("/v1/people", owner, { body: { name } }), path = new URL(i.body.link).pathname; return { id: i.body.id as number, path, token: (await call(path, "", { method: "POST" })).body.token as string }; };

test("an invitation works once; looking at it uses nothing up, and nobody else can make one", async () => {
  const i = (await call("/v1/people", owner, { body: { name: "Dana <b>" } })).body, path = new URL(i.link).pathname; assert.match(i.link, /^https:\/\/brain\.example\/join\//);
  for (let n = 0; n < 2; n++) { const page = await call(path); assert.equal(page.code, 200); assert.match(page.body, /Hi Dana &#60;b&#62;, meet your Wingman/); }
  const j = await call(path, "", { method: "POST" }); assert.equal(j.code, 200); assert.equal((await call(path, "", { method: "POST" })).code, 410); assert.match((await call(path)).body, /invitation is over/);
  assert.doesNotMatch(JSON.stringify([w.db.prepare("select * from people").all(), (await call("/v1/people", owner)).body]), new RegExp(j.body.token), "the key itself is not kept"); assert.equal((await call("/v1/people", "wrong")).code, 401);
  for (let n = 0; n < 12; n++) await call("/join/aaaaaaaaaaaaaaaaaaaaaaaa"); assert.equal((await call("/join/aaaaaaaaaaaaaaaaaaaaaaaa")).code, 429); (people as any).tries.clear(); await people.remove(i.id);
});

test("each has a Wingman of their own, without the owner's plan, keys, memory or files", { skip, timeout: 90_000 }, async () => {
  await w.memory.add("semantic", "The owner's secret is a blue door"); writeFileSync(join(dir, "private.txt"), "owner only"); mkdirSync(join(dir, "home"), { recursive: true }); lockDown(dir);
  const [a, b] = await Promise.all([come("Ana"), come("Ben")]); const [sa, sb] = await Promise.all([call("/v1/home", a.token), call("/v1/home", b.token)]); assert.equal(sa.code, 200); assert.equal(sa.body.guest, true); assert.equal(sa.body.needsAi, true, "the owner's plan is not theirs"); assert.equal(sb.code, 200);
  await call("/v1/say?json=1", a.token, { body: { text: "remember that my cat is called Miso" } }); const mem = async (t: string) => JSON.stringify((await call("/v1/memory", t)).body); assert.match(await mem(a.token), /Miso/); assert.doesNotMatch(await mem(a.token), /blue door/); assert.doesNotMatch(await mem(b.token), /Miso|blue door/); assert.doesNotMatch(await mem(owner), /Miso/);
  assert.match((await call("/v1/say?json=1", a.token, { body: { text: "why is the sky so blue in the summer" } })).body.say, /no AI is connected yet/); assert.match((await call("/v1/say?json=1", a.token, { body: { text: "Wingman is really slow at opening things" } })).body.say, /Only the person who runs this server/);
  // Their keys open nothing of the owner's, and the other way round their own process has a key they never see.
  assert.equal((await call("/v1/people", a.token)).code, 404); assert.equal((await call("/v1/people", a.token, { body: { name: "Eve" } })).code, 404); const run = (people as any).awake.get(a.id), port = run.port; assert.equal((await fetch(`http://127.0.0.1:${port}/v1/home`, { headers: { authorization: `Bearer ${a.token}` } })).status, 401); assert.equal((await fetch(`http://127.0.0.1:${port}/v1/home`, { headers: { authorization: `Bearer ${owner}` } })).status, 401);
  const env = readFileSync(`/proc/${run.child.pid}/environ`, "utf8"); assert.doesNotMatch(env, /owners-plan|owners-github|owner-token|ANTHROPIC|RAILWAY/); assert.match(env, /WINGMAN_GUEST=1/);
  if (root) {
    const uid = UID + a.id, as = (cmd: string, id = uid) => { try { return execFileSync("setpriv", [`--reuid=${id}`, `--regid=${id}`, "--clear-groups", "sh", "-c", cmd], { stdio: ["ignore", "pipe", "pipe"] }).toString(); } catch (e: any) { return `refused: ${e.stderr}`; } };
    assert.match(readFileSync(`/proc/${run.child.pid}/status`, "utf8"), new RegExp(`Uid:\\s+${uid}\\s`)); assert.equal(statSync(people.home(a.id)).mode & 0o777, 0o700);
    for (const f of ["w.db", "private.txt", "home", `people/${b.id}`, "people"]) assert.match(as(`ls ${join(dir, f)}/ 2>&1 >/dev/null || cat ${join(dir, f)}`), /refused/, f); assert.match(as(`cat /proc/${process.pid}/environ`), /refused/, "nor the environment of this server"); assert.match(as(`ls ${people.home(a.id)}`), /home/, "their own folder is theirs");
  }
  // Their app's open connection reaches their own process.
  const ws = new WebSocket(`${at.replace("http", "ws")}/v1/dot?device=ipad`, { headers: { authorization: `Bearer ${b.token}` } }), got: any[] = []; await new Promise<void>((r, x) => { ws.on("error", x); ws.on("message", m => { got.push(JSON.parse(String(m))); if (got.length === 2) r(); }); }); assert.deepEqual(got.map(m => m.type), ["status", "approvals"]);
  await call("/v1/reminders/1", b.token, { method: "DELETE" }); await new Promise(r => setTimeout(r, 200)); assert.ok(got.some(m => m.type === "reminders")); ws.close();
  // Something Ben's agents started goes on writing. It must not outlive him, or his files would come back.
  if (root) { const h = join(people.home(b.id), "home", "busy"); execFileSync("sh", ["-c", `mkdir -p ${h}; (trap "" TERM; while :; do i=$((i+1)); mkdir -p ${h}/$((i%50)); echo x > ${h}/$((i%50))/$i; done) >/dev/null 2>&1 &`], { uid: UID + b.id, gid: UID + b.id, cwd: "/", stdio: "ignore" }); await new Promise(r => setTimeout(r, 300)); assert.ok(existsSync(h)); }
  // Blocked at once; removed with everything; the others go on.
  await call(`/v1/people/${b.id}`, owner, { body: { blocked: true } }); assert.equal((await call("/v1/home", b.token)).code, 401); await call(`/v1/people/${b.id}`, owner, { body: { blocked: false } }); assert.equal((await call("/v1/home", b.token)).code, 200);
  assert.equal((await call("/v1/me", b.token, { method: "DELETE" })).code, 200, "they can leave by themselves"); assert.equal((await call("/v1/home", b.token)).code, 401); assert.equal(existsSync(people.home(b.id)), false); assert.match(await mem(a.token), /Miso/);
  assert.equal((await call(`/p/${a.id}/v1/home`)).code, 401); assert.equal((await call(`/p/${a.id}/s/nothing/`)).code, 404); assert.equal((await call(`/p/999/oauth/callback?state=x`)).code, 404);
});

test("nobody can keep the others out with what is their own, or be first with a name that Wingman needs", { skip: skip || (root ? false : "needs root"), timeout: 90_000 }, async () => {
  const was = process.env.TMPDIR, shared = mkdtempSync(join(tmpdir(), "wm-shared-")); chmodSync(shared, 0o1777); process.env.TMPDIR = shared;
  try {
    const [a, b] = await Promise.all([come("Cleo"), come("Dan")]), uid = UID + a.id, as = (cmd: string) => execFileSync("sh", ["-c", cmd], { uid, gid: uid, cwd: "/", env: { PATH: process.env.PATH } }).toString();
    writeFileSync(join(dir, "old.txt"), "the owner's", { mode: 0o600 }); as(`mkdir -p ${shared}/wingman-cache/0 && ln -s ${join(dir, "old.txt")} ${shared}/wingman-cache/0/npm`);
    lockDown(dir); assert.equal(statSync(join(shared, "wingman-cache")).uid, 0); assert.equal(statSync(join(shared, "wingman-cache")).mode & 0o777, 0o711); assert.ok(!existsSync(join(cacheOf(0), "npm"))); assert.throws(() => as(`touch ${shared}/wingman-cache/x 2>/dev/null`));
    assert.equal((await call("/v1/home", a.token)).code, 200); assert.equal(statSync(cacheOf(uid)).uid, uid); as(`chmod 755 ${people.home(a.id)}; echo ok > ${cacheOf(uid)}/mine`);
    lockDown(dir); assert.equal((await call("/v1/home", b.token)).code, 200, "the other one comes in"); const scout = w.agents.create({ name: "Scout", role: "x" }); assert.equal((await apart(w, scout))!.uid, uidOf(scout), "and the owner's agents stay who they are");
    people.stopAll(); await new Promise(r => setTimeout(r, 500)); assert.equal((await call("/v1/home", a.token)).code, 200, "so does the one whose folder it was"); assert.equal(statSync(people.home(a.id)).mode & 0o777, 0o700);
  } finally { if (was === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = was; }
});
test("a port that somebody else took meanwhile costs one more try, and only the process itself says that it is up", async () => {
  const other = mkdtempSync(join(tmpdir(), "wm-pp2-")), start = (then: string) => new People(w.db, other, { publicUrl: "https://brain.example", command: [process.execPath, "-e", `const fs = require("node:fs"), n = fs.existsSync("tried"); fs.writeFileSync("tried", "1"); ${then}`] }) as any;
  const a = start(`if (!n) process.exit(1); process.send({ up: true }); setInterval(() => {}, 1000);`); const r = await a.run(901); assert.equal(r.child.exitCode, null); assert.equal(a.awake.get(901), r); a.stopAll();
  const b = start("process.exit(1);"); await assert.rejects(b.run(902), /stopped while starting/); assert.equal(b.awake.size, 0);
});

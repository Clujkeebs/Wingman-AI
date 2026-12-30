import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { Early } from "../src/core/early.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

test("an existing list upgrades without consenting for anyone, and partial writes roll back", () => {
  const db = openDb(":memory:");
  db.exec("create table early(id integer primary key, email text not null unique, at integer not null)");
  db.prepare("insert into early(email,at) values(?,1)").run("prior@example.com");
  const e = new Early(db);
  assert.deepEqual(e.waitlistExport(), []);
  assert.throws(() => e.waitlist("retry@example.com", () => { e.add("retry@example.com"); throw Error("interrupted"); }));
  assert.equal(e.count(), 1);
  e.waitlist("prior@example.com", () => assert.fail("duplicate"));
  assert.equal(e.waitlistExport().length, 1);
  assert.equal(e.find("prior@example.com")?.at, 1);
  db.close();
});

test("waitlist requires permission, deduplicates concurrent requests and only exports to the owner", async t => {
  const key = randomBytes(32).toString("hex");
  Object.assign(process.env, { WINGMAN_QUIET: "1", WINGMAN_WARM: "0", WINGMAN_TOKEN: key });
  const dir = mkdtempSync(join(tmpdir(), "wm-wait-")), file = join(dir, "w.db");
  const w = new Wingman({ dataDir: dir, db: openDb(file) }), srv = startServer(w, 0);
  await new Promise<void>(resolve => srv.address() ? resolve() : srv.once("listening", resolve));
  t.after(() => { srv.close(); w.kill.abort(); });
  const at = "http://127.0.0.1:" + (srv.address() as any).port;
  const post = (body: object, ip = "192.0.2.1", site = "same-origin") => fetch(at + "/v1/waitlist", {
    method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip, "sec-fetch-site": site },
    body: JSON.stringify(body)
  });
  const valid = { email: " Example@Example.com ", consent: true };
  for (const data of [{ email: valid.email }, { ...valid, consent: false }, { ...valid, consent: "true" },
    { ...valid, email: "abc" }, { ...valid, extra: true }]) assert.equal((await post(data)).status, 400);
  assert.equal((await post(valid, "192.0.2.1", "cross-site")).status, 403);
  assert.equal((await post(valid)).status, 429);
  assert.deepEqual(await (await post({ ...valid, website: "spam" }, "192.0.2.2")).json(), { ok: true });
  assert.equal(w.early.count(), 0);
  const results = await Promise.all(Array.from({ length: 16 }, (_, i) =>
    post({ ...valid, email: i % 2 ? "example@example.com" : valid.email }, "192.0.2." + (i + 10))));
  for (const res of results) {
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(res.headers.get("cache-control"), "no-store");
  }
  assert.equal(w.early.count(), 1);
  const exportUrl = at + "/v1/admin/waitlist";
  for (const path of ["/v1/waitlist", "/v1/admin/waitlist", "/v1/admin/early", "/v1/early"])
    assert.equal((await fetch(at + path)).status, 401);
  assert.equal((await fetch(exportUrl, { headers: { authorization: "Bearer invalid" } })).status, 401);
  assert.equal((await fetch(exportUrl + "?token=" + key)).status, 403);
  const owner = await fetch(exportUrl, { headers: { authorization: "Bearer " + key } });
  assert.equal(owner.headers.get("cache-control"), "no-store");
  const { list } = await owner.json();
  assert.equal(list.length, 1);
  assert.equal(list[0].email, "example@example.com");
  assert.ok(list[0].consentedAt > 0);
  const reopened = openDb(file);
  assert.deepEqual(JSON.parse(JSON.stringify(new Early(reopened).waitlistExport())), list);
  reopened.close();
  await fetch(at + "/v1/early/off", { method: "POST", body: JSON.stringify({ email: valid.email }) });
  assert.equal(w.early.count(), 0);
  assert.deepEqual(w.early.waitlistExport(), []);
});

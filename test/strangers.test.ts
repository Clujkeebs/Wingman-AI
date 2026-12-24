// What anybody on the internet can send to this server. The answer is an error for them; the server goes on.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { People } from "../src/brain/people.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TOKEN = "owner-token-that-is-long-enough-for-this-test"; process.env.SLACK_SIGNING_SECRET = "s";
const dir = mkdtempSync(join(tmpdir(), "wm-str-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) });
const people = new People(w.db, dir, { publicUrl: "https://brain.example", command: ["false"] }), srv = startServer(w, 0, people);
await new Promise<void>(r => srv.listening ? r() : srv.once("listening", () => r())); const port = (srv.address() as AddressInfo).port;
after(() => { people.stopAll(); srv.close(); srv.closeAllConnections(); });
/** Sends these bytes and gives back the first line of the answer. */
const send = (bytes: string | Buffer, cut = false) => new Promise<string>(done => { const s = connect(port, "127.0.0.1", () => { s.write(bytes); if (cut) s.resetAndDestroy(); }); let got = ""; s.on("data", d => { got += d; s.destroy(); }); s.on("error", () => {}); s.on("close", () => done(got.split("\r\n")[0]!)); setTimeout(() => s.destroy(), 1500).unref(); });
const well = async () => assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status, 200);
const UP = "Host: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n";

test("requests that are nonsense get an error and nothing else happens", async () => {
  assert.match(await send("GET // HTTP/1.1\r\nHost: x\r\n\r\n"), / 400 /); assert.match(await send(`GET // HTTP/1.1\r\n${UP}`), / 400 /); await well();
  // As many letters as the real key has, but more bytes.
  const odd = "%C3%A9".repeat(process.env.WINGMAN_TOKEN!.length); assert.match(await send(`GET /v1/dot?token=${odd} HTTP/1.1\r\n${UP}`), / 401 /); assert.match(await send(`GET /v1/home?token=${odd} HTTP/1.1\r\nHost: x\r\n\r\n`), / 401 /); await well();
  for (let i = 0; i < 5; i++) await send(`GET /v1/dot HTTP/1.1\r\n${UP}`, true); await well();
  assert.equal((await fetch(`http://127.0.0.1:${port}/slack/events`, { method: "POST", body: "x".repeat(1_200_000) }).catch(() => ({ status: 413 }))).status, 413); await well();
});

test("a stranger who looks at someone's page sends nobody's Wingman to sleep", async () => {
  const awake = (people as any).awake as Map<number, unknown>; for (let i = 101; i < 108; i++) awake.set(i, { at: i, ready: Promise.resolve(), child: { kill() {}, exitCode: 0 } });
  const { link } = people.invite("Ana"); people.join(link.split("/").at(-1)!); const id = people.list()[0]!.id;
  assert.equal((await fetch(`http://127.0.0.1:${port}/p/${id}/s/cakes/`)).status, 503); assert.equal(awake.size, 7); awake.clear();
});

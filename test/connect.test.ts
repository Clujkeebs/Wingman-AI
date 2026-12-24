// Connecting accounts from the app: the whole sign-in against a real (local) OAuth + MCP server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Wingman } from "../src/brain/wingman.ts";
import { startServer } from "../src/brain/server.ts";
import { openDb } from "../src/core/db.ts";
import { GitHubSignIn } from "../src/core/github.ts";

process.env.WINGMAN_QUIET = "1";
process.env.WINGMAN_TOKEN = "test-owner-token";
process.env.GH_BIN = "/nonexistent/gh";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "GITHUB_TOKEN", "RAILWAY_API_TOKEN", "SLACK_BOT_TOKEN", "GMAIL_CLIENT_ID"]) delete process.env[k];

const read = async (req: any) => { let s = ""; for await (const c of req) s += c; return s; };
/** An OAuth server with self-registration and PKCE, guarding an MCP server with one tool. */
async function service() {
  const codes = new Map<string, string>(), tokens = new Set<string>();
  let base = "";
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url!, base), send = (c: number, o: unknown, h = {}) => { res.writeHead(c, { "content-type": "application/json", ...h }); res.end(JSON.stringify(o)); };
    if (u.pathname.startsWith("/.well-known/oauth-protected-resource")) return send(200, { resource: `${base}/mcp`, authorization_servers: [base] });
    if (u.pathname.startsWith("/.well-known/oauth-authorization-server")) return send(200, { issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register`, response_types_supported: ["code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"] });
    if (u.pathname === "/register") return send(201, { ...JSON.parse(await read(req)), client_id: randomUUID() });
    if (u.pathname === "/authorize") { const code = randomUUID(); codes.set(code, u.searchParams.get("code_challenge")!); res.writeHead(302, { location: `${u.searchParams.get("redirect_uri")}?code=${code}&state=${u.searchParams.get("state")}` }); return res.end(); }
    if (u.pathname === "/token") {
      const b = new URLSearchParams(await read(req)), want = codes.get(b.get("code") ?? "");
      if (!want || createHash("sha256").update(b.get("code_verifier") ?? "").digest("base64url") !== want) return send(400, { error: "invalid_grant" });
      codes.delete(b.get("code")!); const t = randomUUID(); tokens.add(t);
      return send(200, { access_token: t, token_type: "Bearer", expires_in: 3600, refresh_token: randomUUID() });
    }
    if (u.pathname === "/mcp") {
      if (!tokens.has((req.headers.authorization ?? "").replace("Bearer ", ""))) return send(401, { error: "sign in" }, { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` });
      const m = new McpServer({ name: "notes", version: "1" }); m.tool("list_notes", "Notes.", {}, async () => ({ content: [{ type: "text", text: "one" }] }));
      const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await m.connect(t); return t.handleRequest(req, res);
    }
    send(404, {});
  });
  await new Promise<void>(r => srv.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(srv.address() as any).port}`;
  return { url: `${base}/mcp`, tokens, close: () => { srv.closeAllConnections(); srv.close(); } };
}
async function brain() {
  const d = mkdtempSync(join(tmpdir(), "wm-")), w = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) });
  const srv = startServer(w, 0); await new Promise(r => srv.once("listening", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  w.publicUrl = base;
  const api = async (p: string, body?: unknown) => (await fetch(base + p, { method: body ? "POST" : "GET", headers: { authorization: "Bearer test-owner-token" }, body: body ? JSON.stringify(body) : undefined })).json() as any;
  return { w, base, api, close: () => { srv.closeAllConnections(); srv.close(); } };
}
const follow = async (page: string) => (await fetch(page, { redirect: "manual" })).headers.get("location")!;

test("sign-in from the app: page, return to the app, live tools, then disconnect", async () => {
  const s = await service(), b = await brain();
  const page = (await b.w.beginSignIn("notes", s.url, true))!;
  assert.deepEqual(b.w.mcpList(), [], "an unfinished sign-in is not a connection");
  const back = await fetch(await follow(page), { redirect: "manual" });
  assert.equal(back.headers.get("location"), "wingman://signed-in?name=notes");
  const row = (await b.api("/v1/services")).find((x: any) => x.id === "notes");
  assert.equal(row.state, "connected"); assert.equal(row.detail, "1 tools ready");
  s.tokens.clear();
  assert.equal((await b.api("/v1/services")).find((x: any) => x.id === "notes").state, "broken", "a revoked sign-in shows as broken");
  await b.api("/v1/oauth/notes/signout", {});
  assert.deepEqual(b.w.mcpList(), []);
  s.close(); b.close();
});

test("a cancelled, replayed or abandoned sign-in changes nothing that works", async () => {
  const s = await service(), b = await brain();
  const first = await follow((await b.w.beginSignIn("notes", s.url, true))!);
  await fetch(first, { redirect: "manual" });
  const again = (await b.w.beginSignIn("notes", s.url, true))!; // started, never finished
  assert.equal((await b.w.mcpTest("notes")).ok, true);
  const state = new URL(again).searchParams.get("state");
  const no = await fetch(`${b.base}/oauth/callback?error=access_denied&state=${state}`, { redirect: "manual" });
  assert.match(no.headers.get("location")!, /^wingman:\/\/signed-in\?error=/);
  const replay = await fetch(first, { redirect: "manual" });
  assert.equal(replay.status, 200); assert.match(await replay.text(), /expired/);
  assert.equal((await b.w.mcpTest("notes")).ok, true);
  s.close(); b.close();
});

test("nothing is offered that cannot work", async () => {
  const b = await brain(), list = await b.api("/v1/services");
  const by = (id: string) => list.find((x: any) => x.id === id);
  assert.equal(by("vercel").state, "blocked");
  assert.equal(by("github").state, "blocked", "no GitHub CLI on this brain");
  for (const x of list) { if (x.state === "blocked") assert.ok(x.detail, x.id); assert.doesNotMatch(x.detail, /[A-Z]+_(TOKEN|KEY|ID|SECRET)/); }
  assert.equal(by("railway").state, "available");
  b.close();
});

test("GitHub: one code to type, then connected; a declined code says so", async () => {
  const d = mkdtempSync(join(tmpdir(), "gh-")), bin = join(d, "gh");
  writeFileSync(bin, `#!/bin/sh
case "$1 $2" in
  "auth login") echo "! First copy your one-time code: AB12-CD34" >&2; echo "Open this URL to continue in your web browser: https://github.com/login/device" >&2
    while [ ! -f ${d}/go ] && [ ! -f ${d}/no ]; do sleep 0.05; done; [ -f ${d}/no ] && exit 1; echo stored > ${d}/tok ;;
  "auth token") cat ${d}/tok 2>/dev/null || exit 1 ;;
  "auth logout") rm -f ${d}/tok ;;
esac`); chmodSync(bin, 0o755);
  let changes = 0; const gh = new GitHubSignIn(bin, () => changes++);
  const until = async (f: () => boolean) => { for (let i = 0; i < 100 && !f(); i++) await new Promise(r => setTimeout(r, 30)); assert.ok(f()); };
  assert.equal((await gh.start()).code, "AB12-CD34");
  assert.equal((await gh.start()).code, "AB12-CD34", "a second tap shows the same code");
  writeFileSync(join(d, "go"), ""); await until(() => gh.token === "stored");
  assert.equal(changes, 1); assert.equal(gh.pending, "");
  await gh.signOut(); assert.equal(gh.token, "");
  chmodSync(bin, 0o755); writeFileSync(join(d, "no"), ""); await gh.start().catch(() => {}); await until(() => /expired or was declined/.test(gh.error));
});

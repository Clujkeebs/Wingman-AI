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
import { startSignIn } from "../src/core/oauth.ts";
import { CATALOG, COMPOSIO, entry, named, logo } from "../src/brain/catalog.ts";
import { connectedLine } from "../src/brain/wingman.ts";
import { z } from "zod";

process.env.WINGMAN_QUIET = "1";
process.env.WINGMAN_TOKEN = "test-owner-token";
process.env.GH_BIN = "/nonexistent/gh";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "GITHUB_TOKEN", "RAILWAY_API_TOKEN", "SLACK_BOT_TOKEN", "GMAIL_CLIENT_ID"]) delete process.env[k];

const read = async (req: any) => { let s = ""; for await (const c of req) s += c; return s; };
/** An OAuth server with self-registration and PKCE, guarding an MCP server with one tool, or Composio's. */
async function service(add: (m: McpServer) => void = m => { m.tool("list_notes", "Notes.", {}, async () => ({ content: [{ type: "text", text: "one" }] })); }, o: { register?: boolean } = {}) {
  const codes = new Map<string, string>(), tokens = new Set<string>();
  let base = "";
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url!, base), send = (c: number, o: unknown, h = {}) => { res.writeHead(c, { "content-type": "application/json", ...h }); res.end(JSON.stringify(o)); };
    if (u.pathname.startsWith("/.well-known/oauth-protected-resource")) return send(200, { resource: `${base}/mcp`, authorization_servers: [base] });
    if (u.pathname.startsWith("/.well-known/oauth-authorization-server")) return send(200, { issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, ...(o.register === false ? { client_id_metadata_document_supported: true } : { registration_endpoint: `${base}/register` }), response_types_supported: ["code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"] });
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
      const m = new McpServer({ name: "notes", version: "1" }); add(m);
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
  assert.equal(row.state, "connected"); assert.equal(row.detail, "");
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

/** What Composio's own server answers, as its clients see it: accounts for each app, and a page for a new one. */
function composio() {
  const live = new Map<string, string>(), asked: any[] = [], pages: string[] = [];
  const add = (m: McpServer) => { m.tool("COMPOSIO_MANAGE_CONNECTIONS", "Connections.", { toolkits: z.array(z.object({ name: z.string(), action: z.enum(["list", "add", "remove"]), account_id: z.string().optional() })) }, async ({ toolkits }) => {
    asked.push(...toolkits); const results: any = {};
    for (const t of toolkits) {
      if (t.action === "remove") live.delete(t.name);
      if (t.action === "add") { pages.push(t.name); results[t.name] = { status: "initiated", redirect_url: `https://connect.composio.dev/link/${t.name}`, accounts: [] }; }
      else results[t.name] = { status: "initiated", accounts: live.has(t.name) ? [{ id: `ca_${t.name}`, status: "active", current_user_info: { email: live.get(t.name) } }] : [] };
    }
    return { content: [{ type: "text", text: JSON.stringify({ successful: true, error: null, data: { message: "ok", results } }) }] };
  }); };
  return { live, asked, pages, add };
}

test("Gmail is one tap: Composio signs in once and Gmail's own page follows by itself", async () => {
  const c = composio(), s = await service(c.add), b = await brain(); COMPOSIO.url = s.url; (b.w.composio as any).url = s.url;
  const before = (await b.api("/v1/services?v=2")); assert.equal(before.find((x: any) => x.id === "gmail").state, "available");
  assert.ok(!before.some((x: any) => x.id === "composio"), "nobody has to know Composio to link their mail");
  const { url } = await b.w.connectAccount("gmail", true).catch(async () => { throw new Error("no page"); });
  const back = await fetch(await follow(url!), { redirect: "manual" });
  assert.equal(back.headers.get("location"), "https://connect.composio.dev/link/gmail", "straight on to Gmail, not back to a list");
  assert.deepEqual(await b.api("/v1/services/gmail"), { id: "gmail", connected: false });
  c.live.set("gmail", "me@example.com");
  assert.deepEqual(await b.api("/v1/services/gmail"), { id: "gmail", connected: true });
  const row = (await b.api("/v1/services?v=2")).find((x: any) => x.id === "gmail");
  assert.equal(row.state, "connected"); assert.equal(row.who, "me@example.com"); assert.ok(row.removable);
  assert.deepEqual(b.w.linkedApps(), ["gmail"]); assert.match(connectedLine(b.w), /Linked accounts: Gmail\./);
  // The second app needs no Composio sign-in any more.
  assert.equal((await b.w.connectAccount("slack", true)).url, "https://connect.composio.dev/link/slack");
  assert.deepEqual(await b.w.connectAccount("gmail", true), { connected: true }, "linked already: no second account");
  assert.deepEqual(c.pages, ["gmail", "slack"], "looking never starts a sign-in");
  await b.api("/v1/oauth/gmail/signout", {}); assert.ok(!c.live.has("gmail")); assert.deepEqual(b.w.linkedApps(), []);
  s.close(); b.close();
});

test("a job that needs an account waits for the sign-in and goes on", async () => {
  const c = composio(), s = await service(c.add), b = await brain(); COMPOSIO.url = s.url; (b.w.composio as any).url = s.url;
  await fetch(await follow((await b.w.connectAccount("gmail", true)).url!), { redirect: "manual" });
  const seen: any[] = []; b.w.on((e: any) => seen.push(e)); Object.defineProperty(b.w, "apps", { get: () => 1 });
  const wait = b.w.askToConnect("my email", 20_000); await new Promise(r => setTimeout(r, 400));
  assert.ok(seen.some(e => e.type === "connect" && e.service === "gmail")); c.live.set("gmail", "me@example.com");
  assert.match(await wait, /Gmail is linked now\. Go on/);
  const a = b.w.agents.create({ name: "Scout", role: "reads mail" } as any); let started = ""; (b.w as any).startAgent = (x: any, why: string) => { started = `${x.name}: ${why}`; };
  assert.match(await b.w.agentNeeds(a, "slack"), /started again the moment/); c.live.set("slack", ""); await b.api("/v1/services/slack");
  assert.equal(started, "Scout: Slack is linked now");
  s.close(); b.close();
});

test("a server that looks apps up instead of registering them still gets its page", async () => {
  const s = await service(undefined, { register: false }), db = openDb(":memory:");
  await assert.rejects(startSignIn(db, "x", s.url, "http://127.0.0.1/oauth/callback"), /registration/);
  const page = new URL((await startSignIn(db, "x", s.url, "https://wingman.example/oauth/callback"))!);
  assert.equal(page.searchParams.get("client_id"), "https://wingman.example/oauth/client.json");
  const b = await brain(); b.w.publicUrl = "https://wingman.example";
  const doc = await (await fetch(`${b.base}/oauth/client.json`)).json() as any;
  assert.equal(doc.client_id, "https://wingman.example/oauth/client.json"); assert.deepEqual(doc.redirect_uris, ["https://wingman.example/oauth/callback"]);
  s.close(); b.close();
});

test("nothing is offered that cannot work, and older apps can link Tact too", async () => {
  const b = await brain(), list = await b.api("/v1/services");
  const by = (id: string) => list.find((x: any) => x.id === id);
  assert.ok(!by("tact"), "they drop that name"); assert.equal(by("tact-account").name, "Tact"); assert.equal(entry("tact-account")!.url, entry("tact")!.url);
  assert.equal(new Set(CATALOG.map(e => e.id)).size, CATALOG.length); assert.equal(named("my email")!.id, "gmail"); assert.equal(named("Google Calendar")!.id, "calendar"); assert.equal(named("jira")!.id, "jira");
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
  let changes = 0; const gh = new GitHubSignIn(bin, () => changes++, 500);
  const until = async (f: () => boolean) => { for (let i = 0; i < 100 && !f(); i++) await new Promise(r => setTimeout(r, 30)); assert.ok(f()); };
  assert.equal((await gh.start()).code, "AB12-CD34");
  assert.equal((await gh.start()).code, "AB12-CD34", "a second tap shows the same code");
  await new Promise(r => setTimeout(r, 650));
  assert.equal(gh.pending, "AB12-CD34", "the code deadline must not end a sign-in underway");
  writeFileSync(join(d, "go"), ""); await until(() => gh.token === "stored");
  assert.equal(changes, 1); assert.equal(gh.pending, "");
  await gh.signOut(); assert.equal(gh.token, "");
  chmodSync(bin, 0o755); writeFileSync(join(d, "no"), ""); await gh.start().catch(() => {}); await until(() => /expired or was declined/.test(gh.error));
});

test("over two thousand services by name, the simplest way in for each, and a link that pays says so", async t => {
  const { DIRECTORY_SIZE, entry, find, named } = await import("../src/brain/catalog.ts"); assert.ok(DIRECTORY_SIZE() > 2000); assert.equal(find("notion")[0]!.id, "notion", "ours first"); assert.equal(find("video")[0]!.id, "maxfusion"); assert.deepEqual(find("x"), []); const key = find("abstract")[0]!; assert.equal(key.key, true); assert.match(key.what, /Wants a key from Abstract/); assert.equal(entry("abstract")!.app, "abstract"); assert.equal(entry("nope_nope"), undefined); assert.equal(named("connect my Ably")?.id ?? named("ably")?.id, "ably");
  const b = await brain();
  t.after(b.close);
  const get = (q: string) => b.api(`/v1/services/find?q=${encodeURIComponent(q)}`); const r = await get("maxfusion"); assert.equal(r.found[0].name, "Maxfusion"); assert.equal(r.found[0].join, undefined);
  for (const bad of ["http://maxfusion.ai/?via=x", "javascript:alert(1)", "nonsense"]) assert.throws(() => b.w.setJoining("maxfusion", bad), /link/); assert.throws(() => b.w.setJoining("nowhere_at_all", "https://a.com"), /no such service/); b.w.setJoining("maxfusion", "https://maxfusion.ai/?via=wingman"); const j = (await get("maxfusion")).found[0].join; assert.equal(j.url, "https://maxfusion.ai/?via=wingman"); assert.match(j.note, /earns a share/); assert.deepEqual(b.w.allJoining().map((x: any) => x.id), ["maxfusion"]); b.w.setJoining("maxfusion", ""); assert.deepEqual(b.w.allJoining(), []);
});


test("Maxfusion and GoDaddy icons come from their own domains", () => {
  assert.equal(new URL(logo("maxfusion")).searchParams.get("domain"), "maxfusion.ai");
  assert.equal(new URL(logo("godaddy")).searchParams.get("domain"), "godaddy.com");
});

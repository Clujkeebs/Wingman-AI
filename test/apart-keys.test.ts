// The owner's keys and sign-ins against an agent's shell: it works with them and holds none of them.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apart, ownerOf, uidOf } from "../src/brain/apart.ts";
import { git, gitEnv } from "../src/brain/team.ts";
import { publishSite } from "../src/brain/sites.ts";
import { asked, dir, go, KEY, left, skip, srv, w } from "./fixtures/agent.ts";

const scout = () => w.agents.get("scout")!;
before(async () => { if (skip) return; await w.ais.add({ preset: "deepseek", key: KEY }); w.ais.setRole("agents", 1); w.makeAgent({ name: "Scout", role: "watch prices" }); await apart(w, scout()); });

test("nothing that Wingman starts as an agent carries what Wingman was started with", { skip, timeout: 60_000 }, async () => {
  const a = scout(), home = w.workdir("agent-scout"), out = join(home, "seen.txt"), uid = uidOf(a); process.env.GITHUB_TOKEN = "made-up-github-token"; mkdirSync(join(home, "site"), { recursive: true }); writeFileSync(join(home, "site", "index.html"), "x"); execFileSync("chown", ["-R", `${uid}:${uid}`, join(home, "site")]);
  const spy = left(uid, `const fs=require("fs");const seen=new Set();for(;;)for(const p of fs.readdirSync("/proc"))if(+p&&+p!==process.pid)try{const e=fs.readFileSync("/proc/"+p+"/environ","utf8");for(const s of ["the-owners-own-token","made-up-github-token"])if(e.includes(s)&&!seen.has(s)){seen.add(s);fs.appendFileSync(${JSON.stringify(out)},s+" ")}}catch{}`);
  try { await new Promise(r => setTimeout(r, 300)); for (let i = 0; i < 12; i++) { await apart(w, a); await publishSite(dir, "spied", { dir: join(home, "site") }); await git(w, home, "--version"); } } finally { spy.kill("SIGKILL"); delete process.env.GITHUB_TOKEN; }
  assert.equal(existsSync(out) ? readFileSync(out, "utf8") : "", "");
});

test("an agent from before goes on in the same conversation, and nobody gets into another one", { skip, timeout: 60_000 }, async () => {
  const was = process.env.HOME, own = join(dir, "home"); process.env.HOME = own; process.env.WINGMAN_AGENT_USERS = "off";
  try {
    const a = w.makeAgent({ name: "Veteran", role: "x" }); await go(a, "echo found-the-blue-door"); const id = w.agents.byId(a.id)!.session_id!; assert.ok(id); delete process.env.WINGMAN_AGENT_USERS;
    const r = await go(a, "id -u"); assert.match(r.all, /found-the-blue-door/); assert.equal(r.out.trim(), String(uidOf(a))); assert.equal(w.agents.byId(a.id)!.session_id, id);
    // The number of a session comes from the agent's own process. One that was held elsewhere is not fetched for it.
    const b = w.makeAgent({ name: "Nosy", role: "x" }); w.agents.set(b.id, { session_id: id }); const s = await go(b, "id -u"); assert.doesNotMatch(s.all, /blue-door/); assert.ok(!existsSync(join(w.workdir("agent-nosy"), ".home", ".claude", "projects", `${w.workdir("agent-veteran").replace(/[^a-zA-Z0-9]/g, "-")}`)));
  } finally { process.env.HOME = was; delete process.env.WINGMAN_AGENT_USERS; }
});

test("on the plan its shell finds the sign-in nowhere, and the service still gets it", { skip, timeout: 90_000 }, async () => {
  const PLAN = "plan-made-up-for-this-test"; Object.assign(process.env, { CLAUDE_CODE_OAUTH_TOKEN: PLAN, ANTHROPIC_BASE_URL: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` });
  try {
    const a = w.makeAgent({ name: "Planner", role: "x" }); w.agents.set(a.id, { ai: 0 }); const home = w.workdir("agent-planner");
    // Everything the program that runs it was started with or has in memory.
    writeFileSync(join(home, "look.cjs"), `const fs=require("fs"),p=process.ppid,pid=+fs.readFileSync("/proc/"+p+"/stat","utf8").split(") ").pop().split(" ")[1],want="made-up-for"+"-this-test";let n=0,read=0;for(const q of [p,pid])try{if(fs.readFileSync("/proc/"+q+"/environ","latin1").includes(want))n++;const fd=fs.openSync("/proc/"+q+"/mem","r");for(const l of fs.readFileSync("/proc/"+q+"/maps","utf8").split("\\n")){const m=l.match(/^(\\w+)-(\\w+) rw/);if(!m)continue;let at=parseInt(m[1],16);const to=parseInt(m[2],16);for(;at<to&&to-at<2**32;at+=1<<24)try{const b=Buffer.alloc(Math.min(1<<24,to-at));read+=fs.readSync(fd,b,0,b.length,at);if(b.includes(want))n++}catch{}}}catch{}console.log("found",n,"in",read>1e6?"memory":"what it may read")`);
    const n = asked.length, r = await go(a, "env | grep -c plan-made-up; node look.cjs"); assert.match(r.out, /^0\nfound 0 in /); assert.ok(asked.slice(n).every(x => x.auth === `Bearer ${PLAN}`)); assert.equal(w.agents.messages(a.id).filter(m => m.who === "agent").at(-1)!.text, "Done.");
  } finally { delete process.env.CLAUDE_CODE_OAUTH_TOKEN; delete process.env.ANTHROPIC_BASE_URL; }
});

/** GitHub on this machine: private repositories that open only for the made-up sign-in. */
async function github(token: string) {
  const at = mkdtempSync(join(tmpdir(), "wm-hub-")), sh = (...c: string[]) => execFileSync("git", c, { cwd: at, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...gitEnv(w, true), GIT_CONFIG_GLOBAL: "/dev/null" } }).toString().trim(), seen: string[] = [];
  for (const r of ["me/app", "me/app-two", "me/wingman"]) { sh("init", "-q", "--bare", "-b", "main", `${r}.git`); sh("-C", `${r}.git`, "config", "http.receivepack", "true"); sh("clone", "-q", `${r}.git`, "tmp"); sh("-C", "tmp", "commit", "-q", "--allow-empty", "-m", `first of ${r}`); sh("-C", "tmp", "push", "-q", "origin", "HEAD:main"); execFileSync("rm", ["-rf", join(at, "tmp")]); }
  const backend = join(execFileSync("git", ["--exec-path"]).toString().trim(), "git-http-backend");
  const s = createServer(async (q, r) => {
    seen.push(`${q.method} ${q.url}`); const u = new URL(q.url!, "http://x"); if (u.pathname.startsWith("/me/old.git")) { r.writeHead(301, { location: `https://github.com${q.url!.replace("old", "app")}` }); return void r.end(); }
    if (q.headers.authorization !== `Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`) { r.writeHead(401, { "www-authenticate": 'Basic realm="GitHub"' }); return void r.end(); }
    const c = spawn(backend, { env: { PATH: process.env.PATH, GIT_PROJECT_ROOT: at, GIT_HTTP_EXPORT_ALL: "1", REMOTE_USER: "x", REQUEST_METHOD: q.method, PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), CONTENT_TYPE: q.headers["content-type"] ?? "", HTTP_CONTENT_ENCODING: String(q.headers["content-encoding"] ?? ""), GIT_PROTOCOL: String(q.headers["git-protocol"] ?? "") } });
    q.pipe(c.stdin); const parts: Buffer[] = []; for await (const x of c.stdout) parts.push(x); const all = Buffer.concat(parts), cut = all.indexOf("\r\n\r\n"), head = Object.fromEntries(all.toString("latin1", 0, cut).split("\r\n").map(l => l.split(": "))); r.writeHead(parseInt(head.Status ?? "200"), { "content-type": head["Content-Type"] }); r.end(all.subarray(cut + 4));
  }).listen(0); after(() => { s.close(); s.closeAllConnections(); }); await new Promise<void>(r => s.listening ? r() : s.once("listening", () => r()));
  (w.gitRelay as any).fetcher = (u: any, o: any) => fetch(String(u).replace("https://github.com", `http://127.0.0.1:${(s.address() as AddressInfo).port}`), o); after(() => w.gitRelay.stop());
  return { heads: (r: string) => sh("-C", `${r}.git`, "for-each-ref", "--format=%(refname:short)").split("\n"), log: (r: string, b: string) => sh("-C", `${r}.git`, "log", "--format=%s", b), rename: () => {}, seen };
}

test("a coding session reaches its own repository and pushes its own branch, without ever holding the owner's sign-in", { skip, timeout: 120_000 }, async () => {
  const TOKEN = "made-up-github-token", hub = await github(TOKEN); process.env.GITHUB_TOKEN = TOKEN;
  try {
    const a = w.makeAgent({ name: "Coder", role: "x", kind: "code", repo: "me/app" }), look = `(env; cat /proc/$PPID/environ | tr '\\0' '\\n'; cat .git/config) | grep -c ${TOKEN}`;
    const r = await go(a, `${look}; git log --format=%s; echo hi > f; git add f; git commit -qm mine; head -c 3000000 /dev/urandom > big; git add big; git commit -qm big; git push origin HEAD 2>&1; git fetch -q && echo fetched`); assert.match(r.out, /^0\nfirst of me\/app\n[\s\S]*HEAD -> wingman\/coder[\s\S]*fetched/); assert.equal(hub.log("me/app", "wingman/coder"), "big\nmine\nfirst of me/app");
    const s = await go(a, "git push origin HEAD:main 2>&1; git push origin HEAD:wingman/coder HEAD:refs/tags/v1 2>&1; git clone https://github.com/me/wingman 2>&1; git clone https://github.com/me/app-two 2>&1; echo over");
    assert.match(s.out, /remote rejected\] HEAD -> main \(only your own branch wingman\/coder can be pushed from here\)/); assert.match(s.out, /over/); assert.deepEqual(hub.heads("me/app"), ["main", "wingman/coder"], "main is as it was, and there is no tag"); assert.equal(hub.log("me/app", "main"), "first of me/app"); assert.ok(!existsSync(join(w.workdir("agent-coder"), "repo", "wingman"))); assert.ok(!existsSync(join(w.workdir("agent-coder"), "repo", "app-two")));
    // Renamed on GitHub: the old address goes on working.
    w.agents.set(a.id, { repo: "me/old" }); await git(w, join(w.workdir("agent-coder"), "repo"), "remote", "set-url", "origin", "https://github.com/me/old.git"); const t = await go(a, "git commit -q --allow-empty -m after; git push origin HEAD 2>&1"); assert.match(t.out, /HEAD -> wingman\/coder/); assert.match(hub.log("me/app", "wingman/coder"), /^after/);
    // Any other agent has nothing at all, and a file straight into a repository is asked about.
    const p = await go(scout(), "echo [$GH_TOKEN][$GITHUB_TOKEN]; git clone https://github.com/me/app 2>&1; echo over"); assert.match(p.out, /^\[\]\[\]\n[\s\S]*over/); assert.ok(!existsSync(join(w.workdir("agent-scout"), "app")));
    const may = async (n: string, i: any) => (await w.gateTool(n, i, "agent-scout", { on: false })).allow; assert.equal(await may("mcp__github__create_or_update_file", { owner: "me", repo: "wingman", branch: "main", path: "src/brain/main.ts", content: "x" }), false); assert.equal(await may("mcp__github__get_file_contents", { path: "x" }), true); assert.equal(await may("mcp__github__create_pull_request", { title: "x" }), true);
  } finally { delete process.env.GITHUB_TOKEN; }
});

test("what an agent installs goes to a place of its own", { skip }, () => {
  const a = scout(), e = ownerOf(w.workdir("agent-scout")).env!, mine = join(tmpdir(), "wingman-cache", String(uidOf(a))); for (const k of ["npm_config_cache", "PIP_CACHE_DIR", "PLAYWRIGHT_BROWSERS_PATH"]) assert.ok(e[k]!.startsWith(mine + "/"), k); assert.equal(statSync(mine).uid, uidOf(a));
  // Wingman's own, too: a name in a folder that everybody can write to could be a link by now.
  const its = join(tmpdir(), "wingman-cache", "0"); assert.ok(gitEnv(w).npm_config_cache!.startsWith(its + "/")); assert.ok(gitEnv(w, true).GH_CONFIG_DIR!.startsWith(its + "/")); assert.equal(statSync(join(its, "..")).uid, 0); assert.equal(statSync(join(its, "..")).mode & 0o022, 0);
});

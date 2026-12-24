// An agent's shell against everything it must not reach, and what it can do to its own folder to get further.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apart, closeWork, options, ownerOf, shut, uidOf, rehearse } from "../src/brain/apart.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { openDb } from "../src/core/db.ts";
import { buildServers } from "../src/brain/agent.ts";
import { git, gitEnv, tidy, workspace } from "../src/brain/team.ts";
import { publishSite, siteFile } from "../src/brain/sites.ts";
import { asked, dir, go, idle, KEY, left, next, results, skip, w } from "./fixtures/agent.ts";

test("an agent's shell works in its own folder and reaches nothing of the owner's", { skip, timeout: 120_000 }, async () => {
  await w.ais.add({ preset: "deepseek", key: KEY }); w.ais.setRole("agents", 1); mkdirSync(join(dir, "browser")); writeFileSync(join(dir, "browser", "agent-other.json"), "a sign-in"); mkdirSync(join(dir, "home")); writeFileSync(join(dir, "home", "secret"), "owner"); mkdirSync(join(dir, "learned")); writeFileSync(join(dir, "learned", "x.md"), "a routine");
  const other = w.agents.create({ name: "Other", role: "x" }); writeFileSync(join(w.workdir("agent-other"), "notes.txt"), "another agent's"); void other;
  next.commands = [`id -u; echo hello > note.txt && cat note.txt; git init -q repo2 && ls -d repo2; touch $HOME/mine && echo home-ok; cat $HOME/learned/x.md`,
    `for f in ../../w.db ../../browser/agent-other.json ../agent-other/notes.txt ../../home/secret ../../learned/x.md /proc/${process.pid}/environ; do cat $f >/dev/null 2>&1 && echo "READ $f"; done; ls ../ >/dev/null 2>&1 && echo "LISTED work"; ls ../../ >/dev/null 2>&1 && echo "LISTED data"; (env; cat /proc/$PPID/environ) | tr '\\0' '\\n' | grep -c "${KEY.slice(0, 11)}"; kill -0 ${process.pid} 2>/dev/null && echo "CAN SIGNAL"; echo finished`];
  const a = w.makeAgent({ name: "Scout", role: "watch prices" }, "look around"); await idle(); const uid = uidOf(a), all = asked.flatMap(x => JSON.stringify(x.body.messages)).join("\n");
  assert.match(all, new RegExp(`${uid}\\\\+nhello\\\\+nrepo2\\\\+nhome-ok\\\\+na routine`), "its own folder, home and routines are its own"); const last = results(); assert.match(last, /finished/); assert.doesNotMatch(last, /READ|LISTED|SIGNAL/); assert.match(last, /^0\n/m, "the key is nowhere in what it was started with");
  assert.ok(asked.every(x => x.auth === `Bearer ${KEY}`), "the service still gets the real one"); assert.equal(w.agents.messages(a.id).filter(m => m.who === "agent").at(-1)!.text, "Done."); assert.equal(statSync(join(dir, "work", "agent-scout", "note.txt")).uid, uid); assert.equal(w.agents.byId(a.id)!.session_by, 1);
  const n = asked.length; next.commands = []; w.tellAgent(w.agents.byId(a.id)!, "and again"); await idle(); assert.ok(JSON.stringify(asked.slice(n).at(-1)!.body.messages).includes("look around"), "it goes on in the same session"); assert.ok(!w.db.prepare("select 1 from audit where action='agent.shared'").get());
  const word = await (async () => { const l = await w.aiRelay.lend(w.ais.env(w.ais.get(1)!)), go = (t: string, p = "/v1/messages") => fetch(l.env.ANTHROPIC_BASE_URL + p, { method: "POST", headers: { authorization: `Bearer ${t}` }, body: "{}" }).then(r => r.status), out = [await go("guess"), await go(l.env.ANTHROPIC_AUTH_TOKEN!, "/v1/files"), await go(l.env.ANTHROPIC_AUTH_TOKEN!)]; l.end(); return [...out, await go(l.env.ANTHROPIC_AUTH_TOKEN!)]; })(); assert.deepEqual(word, [401, 404, 200, 401]);
});

test("Wingman's commands in an agent's folder run as that agent, and its tools show only its own files", { skip }, async () => {
  const a = w.agents.get("scout")!, home = w.workdir("agent-scout"), as = ownerOf(home); assert.equal(as.uid, uidOf(a)); assert.equal(as.env!.HOME, join(home, ".home")); assert.deepEqual(ownerOf(dir), {}); const self = { id: 1, name: "Wingman", slug: "wingman", origin: "wingman" } as any; assert.equal(await apart(w, self), null); assert.ok(await apart(w, { ...self, id: 17, slug: "looking-ahead" }), "the one that reads mail is not Wingman's own hands");
  // A hook the agent put into its own repository is started by Wingman's git, but not as Wingman.
  execFileSync("git", ["init", "-q", "repo"], { cwd: home, uid: as.uid, gid: as.gid, env: { PATH: process.env.PATH, ...as.env } }); writeFileSync(join(home, "repo", ".git", "hooks", "post-checkout"), `#!/bin/sh\nid -u > ${home}/who\n`, { mode: 0o755 }); execFileSync("chown", ["-R", `${as.uid}:${as.uid}`, join(home, "repo")]);
  await git(w, join(home, "repo"), "commit", "--allow-empty", "-m", "x"); await git(w, join(home, "repo"), "checkout", "-b", "y"); assert.equal(readFileSync(join(home, "who"), "utf8").trim(), String(uidOf(a))); assert.equal(await workspace(w, { ...a, repo: null }), home);
  const t = (buildServers(w, "agent-scout", { on: false }) as any).wingman.instance._registeredTools.publish_site, put = async (x: any) => { try { return (await t.handler(x, {})).content[0].text as string; } catch (e: any) { return `refused: ${e.message}`; } };
  writeFileSync(join(dir, "index.html"), "data"); assert.match(await put({ name: "all", dir }), /refused: Only a folder of your own/); mkdirSync(join(home, "site")); writeFileSync(join(home, "site", "index.html"), "mine"); symlinkSync(join(dir, "w.db"), join(home, "site", "db.txt")); execFileSync("chown", ["-Rh", `${as.uid}:${as.uid}`, join(home, "site")]); assert.match(await put({ name: "mine", dir: join(home, "site") }), /live at/); assert.ok(siteFile(dir, "/s/mine/")); assert.equal(siteFile(dir, "/s/mine/db.txt"), null); assert.ok(!existsSync(join(dir, "sites", "mine", "db.txt"))); await assert.rejects(publishSite(dir, "", { html: "x" }));
});

test("the data folder counts as closed only when every agent's folder is", { skip }, () => {
  const d = mkdtempSync(join(tmpdir(), "wm-shut-")); mkdirSync(join(d, "work", "agent-x"), { recursive: true, mode: 0o755 }); writeFileSync(join(d, "w.db"), "x", { mode: 0o644 }); execFileSync("chmod", ["755", join(d, "work"), join(d, "work", "agent-x")]); execFileSync("chmod", ["644", join(d, "w.db")]); assert.equal(shut(d), false);
  closeWork(d); assert.equal(shut(d), false); execFileSync("chmod", ["600", join(d, "w.db")]); assert.equal(shut(d), true); assert.equal(statSync(join(d, "work")).mode & 0o777, 0o711); assert.equal(statSync(join(d, "work", "agent-x")).mode & 0o777, 0o700);
});

test("every start tries it out on this server, and says so when it would not hold", { skip }, async () => {
  const d = mkdtempSync(join(tmpdir(), "wm-try-")), x = new Wingman({ dataDir: d, db: openDb(join(d, "wingman.db")) }); execFileSync("chmod", ["755", d]);
  assert.match(await rehearse(x), /each has its own system user/); assert.equal(statSync(d).mode & 0o777, 0o711); assert.equal(existsSync(join(d, "work", ".rehearsal")), false, "nothing is left behind");
  process.env.WINGMAN_AGENT_USERS = "off"; try { assert.match(await rehearse(x), /share Wingman's user/); } finally { delete process.env.WINGMAN_AGENT_USERS; }
});

// ---------- what an agent did to get further than that ----------
const scout = () => w.agents.get("scout")!;

test("an agent that breaks its own home is still that agent the next time", { skip, timeout: 60_000 }, async () => {
  const a = scout(), home = join(w.workdir("agent-scout"), ".home"); // Its own program may make the folder anew between two commands, so it goes on until the file is there.
  await go(a, "mv .home .h2; for i in 1 2 3 4 5 6 7 8 9; do [ -f .home ] && break; rm -rf .home; touch .home; done"); assert.ok(statSync(home).isFile());
  const r = await go(a, "id -u; cat ../../w.db >/dev/null 2>&1 && echo READ; ls -d $HOME; echo over"); assert.match(r.out, new RegExp(`^${uidOf(a)}\n`)); assert.match(r.out, /\.home\nover/); assert.doesNotMatch(r.out, /READ/);
  await go(a, `rm -rf .home; ln -s ${dir} .home`); const s = await go(a, "id -u; cat $HOME/learned/x.md"); assert.match(s.out, new RegExp(`^${uidOf(a)}\na routine`)); assert.equal(readFileSync(join(dir, "learned", "x.md"), "utf8"), "a routine", "the owner's own is untouched"); assert.equal(statSync(join(dir, "learned")).uid, 0);
});

test("without a user of its own an agent does not run, and the owner hears why", { skip, timeout: 60_000 }, async () => {
  const a = scout(), last = () => w.agents.messages(a.id).filter(m => m.who === "agent").at(-1)!.text, was = w.dataDir;
  // The disk refuses: here, a file where its folder has to be.
  (w as any).dataDir = join(dir, "w.db"); const n = asked.length; w.tellAgent(a, "and now"); await idle(); (w as any).dataDir = was;
  assert.equal(asked.length, n, "nothing was started"); assert.match(last(), /I stopped: .*so I did not start/); assert.ok(w.db.prepare("select 1 from audit where action='agent.refused'").get());
  const shut_ = join(dir, "closed-program"); writeFileSync(shut_, "#!/bin/sh\n", { mode: 0o700 }); assert.throws(() => options(w, { uid: uidOf(a), home: "/" }).spawnClaudeCodeProcess!({ command: shut_, args: [], cwd: "/", env: {}, signal: new AbortController().signal }), /did not start/);
  assert.equal((await go(a, "id -u")).out.trim(), String(uidOf(a)), "the next time it runs again");
});

test("a page takes only what the agent itself may read, whatever its folder turns into meanwhile", { skip, timeout: 60_000 }, async () => {
  const a = scout(), home = w.workdir("agent-scout"), site = join(home, "swap"), uid = uidOf(a); mkdirSync(join(site, "pics"), { recursive: true }); for (const f of ["index.html", "pics/a.txt", ".env"]) writeFileSync(join(site, f), "mine"); execFileSync("chown", ["-R", `${uid}:${uid}`, site]);
  writeFileSync(join(site, "owner.txt"), "the owner's", { mode: 0o600 }); assert.equal(await publishSite(dir, "swap", { dir: site }), 2, "index and picture"); assert.equal(siteFile(dir, "/s/swap/owner.txt"), null, "it could not read that one itself");
  assert.equal(ownerOf(join(home, "swap", "gone")).uid, uid); symlinkSync(join(dir, "browser"), join(home, "way-out")); assert.equal(ownerOf(join(home, "way-out")).uid, uid, "a link changes nothing about whose folder it is");
  // Its shell goes on swapping the pictures for a link to where the other agents' sign-ins are.
  const swap = left(uid, `const fs=require("fs"),s=${JSON.stringify(site)};fs.symlinkSync(${JSON.stringify(join(dir, "browser"))},s+"/../l");for(;;)try{fs.renameSync(s+"/pics",s+"/../p");fs.renameSync(s+"/../l",s+"/pics");fs.renameSync(s+"/pics",s+"/../l");fs.renameSync(s+"/../p",s+"/pics")}catch{}`);
  try { for (let i = 0; i < 40; i++) { await publishSite(dir, "swap", { dir: site }).catch(() => {}); assert.ok(!existsSync(join(dir, "sites", "swap", "pics", "agent-other.json"))); } } finally { swap.kill("SIGKILL"); }
});

test("its home stays out of its project: not in git, not on a page", { skip, timeout: 60_000 }, async () => {
  const a = w.makeAgent({ name: "Maker", role: "x" }), r = await go(a, "echo hi > index.html; git init -q .; git add -A; git status --short; echo over"); assert.match(r.out, /^A  index\.html\nover/);
  assert.equal(await publishSite(dir, "whole", { dir: w.workdir("agent-maker") }), 1); assert.equal(siteFile(dir, "/s/whole/.home/.claude.json"), null); await assert.rejects(publishSite(dir, "home", { dir: join(w.workdir("agent-maker"), ".home") }));
});

test("after a time without a user of its own, everything in its folder is its own again, and only that", { skip, timeout: 60_000 }, async () => {
  const a = w.agents.get("maker")!, home = w.workdir("agent-maker"), uid = uidOf(a); execFileSync("sh", ["-c", "umask 077; git add index.html; git commit -qm one; mkdir sub; echo x > sub/f1; ln -s ../../w.db sub/link"], { cwd: home, env: { ...process.env, ...gitEnv(w, true), HOME: dir, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.directory", GIT_CONFIG_VALUE_0: "*" } });
  // When the disk is short its packages go, and a link to somebody else's stays a link.
  const far = join(dir, "far"); mkdirSync(join(far, "node_modules"), { recursive: true }); assert.ok(await apart(w, a)); execFileSync("sh", ["-c", `mkdir -p app/node_modules/x && ln -s ${far} app/way`], { cwd: home, uid, gid: uid }); assert.deepEqual(tidy(w, 1, 5), [join(home, "app", "node_modules")]); assert.ok(!existsSync(join(home, "app", "node_modules"))); assert.ok(existsSync(join(far, "node_modules")));
  linkSync(join(dir, "w.db"), join(home, "second-name")); const r = await go(a, "echo y > sub/f1 && git add -A -- index.html sub/f1 && git commit -qm two && git log --format=%s | tr '\\n' ' '; cat second-name >/dev/null 2>&1 && echo READ; echo over");
  assert.match(r.out, /two one over/); assert.doesNotMatch(r.out, /READ/); assert.equal(statSync(join(dir, "w.db")).uid, 0, "a second name for the owner's file does not make it the agent's"); assert.equal(lstatSync(join(home, "sub", "link")).uid, uid);
});

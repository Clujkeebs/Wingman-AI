// Apps for the iPhone and iPad that an agent writes. This server is no Mac, so GitHub's Macs build them: the agent's folder goes into a private
// repository of the owner's, on a branch for that app alone, with our build script. What comes out is a file without a signature, and the owner
// installs it from Wingman with one tap; SideStore signs it as theirs. No agent gets the GitHub sign-in, and none can change the script.
import { timingSafeEqual } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { kvGet, kvSet } from "../core/db.js";
import type { Agent } from "../core/agents.js";
import { redact } from "../core/redact.js";
import { ownerOf, runAs } from "./apart.js";
import { readAs, siteName } from "./sites.js";
import { git, scopeOf } from "./team.js";
import type { Taint } from "./agent.js";
import type { Wingman } from "./wingman.js";

const sh = promisify(execFile), /** Beside the program, also when that is the compiled one: see "build" in package.json. */ KIT = join(import.meta.dirname, "appkit"), REPO = "wingman-apps", WAIT = 2 * 3_600_000, MB = 1 << 20;
/** One file out of a zip, read and never written: whoever changed the build could have put a link to a file of this server under that name. */
export const entry = async (zip: string, name: string, most: number): Promise<Buffer | null> => { const b = await sh("unzip", ["-p", zip, name], { timeout: 60_000, maxBuffer: most, encoding: "buffer" }).then(r => r.stdout, () => null); return b?.length ? b : null; };
interface Build { agent: number; slug: string; name: string; sha: string; at: number; folder: string; look: boolean }
const PUT = `const fs = require("fs"), path = require("path"); let s = ""; process.stdin.on("data", c => s += c).on("end", () => { for (const [n, b] of JSON.parse(s)) { const at = path.join(process.argv[1], n); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, Buffer.from(b, "base64")); } })`;
const files = (dir: string, at = dir): { name: string; body: Buffer }[] => readdirSync(at, { withFileTypes: true }).flatMap(e => /^(?:\.git|node_modules|\.home|\.env.*)$/.test(e.name) ? [] : e.isDirectory() ? files(dir, join(at, e.name)) : e.isFile() ? [{ name: relative(dir, join(at, e.name)).split(sep).join("/"), body: readFileSync(join(at, e.name)) }] : []);

export class Apps {
  constructor(private w: Wingman, private fetcher: typeof fetch = fetch) {}
  private get token() { return process.env.GITHUB_TOKEN || this.w.github.token; }
  private api(path: string, init: RequestInit = {}) { return this.fetcher(path.startsWith("http") ? path : `https://api.github.com/${path}`, { ...init, headers: { accept: "application/vnd.github+json", "user-agent": "Wingman/1.0", authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(60_000) }); }
  private builds(): Build[] { return (this.w.db.prepare("select v from kv where k like 'appbuild:%'").all() as { v: string }[]).flatMap(r => { try { return [JSON.parse(r.v) as Build]; } catch { return []; } }); }
  private drop(b: Build) { this.w.db.prepare("delete from kv where k=?").run(`appbuild:${b.agent}:${b.slug}`); }
  /** Its folder, seen with its own rights only. */
  private place(a: Agent, folder: string): { dir: string; uid?: number } { const home = resolve(this.w.workdir(scopeOf(a))), dir = resolve(home, folder || "."); if (dir !== home && !dir.startsWith(home + sep)) throw new Error("Only a folder of your own."); return { dir, uid: ownerOf(home).uid }; }
  private async put(dir: string, uid: number | undefined, all: [string, Buffer][]) { if (uid) { await runAs(uid, process.execPath, ["-e", PUT, dir], { input: Buffer.from(JSON.stringify(all.map(([n, b]) => [n, b.toString("base64")]))) }); return; } for (const [n, b] of all) { const at = join(dir, n); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, b); } }

  /** A small app that builds and runs, to go on from. */
  async start(a: Agent, title: string): Promise<string> {
    const name = title.replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 40), slug = siteName(name), code = slug.split("-").map(s => s[0]!.toUpperCase() + s.slice(1)).join("").replace(/^(\d)/, "App$1"); if (!slug) throw new Error("What is the app called? name"); const { dir, uid } = this.place(a, slug); if (existsSync(dir)) throw new Error(`There is a folder ${slug} already. Go on in it.`);
    await this.put(dir, uid, files(join(KIT, "starter")).map(f => [f.name.replace("MyApp", code), Buffer.from(f.body.toString("utf8").replaceAll("made.with.wingman.myapp", `made.with.wingman.${slug.replace(/-/g, "")}`).replaceAll("MyApp", code).replaceAll("My app", name))])); return slug;
  }
  /** The one private repository all of them lie in. Made once, after a yes. */
  private async home(scope: string, taint: Taint): Promise<string> {
    if (!this.token) throw new Error("Building an iPad app needs GitHub, and it isn't linked. End with QUESTION: ask them to connect GitHub in Settings, Apps and accounts."); const kept = kvGet(this.w.db, "apps:repo"); if (kept) return kept;
    const me = await this.api("user"); if (!me.ok) throw new Error("GitHub doesn't answer to the owner's sign-in. They have to connect it again in Settings."); const login = String((await me.json() as any).login), full = `${login}/${REPO}`, there = await this.api(`repos/${full}`);
    if (there.ok && !(await there.json() as any).private) throw new Error(`There is a repository ${full} already, and everybody can see it. Ask them to make it private first.`);
    const yes = await this.w.siteAsk("apps", "grant", `Build apps on GitHub's Macs, in a private folder ${REPO} of your account?`, scope, taint, "GitHub gives free minutes each month, and on a Mac each one counts ten times: enough for a few dozen builds. It charges nothing unless you added a way to pay there."); if (!yes.allow) throw new Error(yes.reason ?? "The owner has to say yes first.");
    if (!there.ok) { const made = await this.api("user/repos", { method: "POST", body: JSON.stringify({ name: REPO, private: true, auto_init: true, description: "Apps my agents build. Wingman writes this.", has_issues: false, has_wiki: false, has_projects: false }) }); if (!made.ok) throw new Error(`GitHub didn't make the folder (${made.status}).`); }
    kvSet(this.w.db, "apps:repo", full); this.w.audit.log("owner", "apps.repo", full); return full;
  }
  /** Hands the folder to a Mac. The agent is woken when it is through. */
  async build(a: Agent, folder: string, title: string | undefined, look: boolean, scope: string, taint: Taint): Promise<string> {
    const { dir, uid } = this.place(a, folder); if (!existsSync(dir)) throw new Error("There is no such folder."); const all = (uid ? await readAs(uid, dir) : files(dir)).filter(f => !/^(?:\.github|build|DerivedData|out|Payload)\/|(?:^|\/)(?:\.DS_Store|xcuserdata\/.*)$|\.ipa$/.test(f.name));
    if (!all.some(f => f.name === "project.yml" || /^[^/]+\.xcodeproj\//.test(f.name))) throw new Error("There is no project.yml or .xcodeproj right in that folder. do: start makes a folder that builds."); if (all.length > 3000 || all.reduce((n, f) => n + f.body.length, 0) > 40 * MB) throw new Error("That is too much for an app: at most 40 MB and 3000 files. Leave out what doesn't belong to it.");
    const full = await this.home(scope, taint), slug = siteName(folder.split("/").filter(Boolean).at(-1) ?? "") || siteName(title ?? "") || "app", branch = `app/${a.slug}-${slug}`.slice(0, 80), tmp = mkdtempSync(join(tmpdir(), "wm-app-"));
    try {
      for (const f of [...all, ...["build.sh", "workflow.yml"].map(n => ({ name: n === "build.sh" ? ".github/build.sh" : ".github/workflows/app.yml", body: readFileSync(join(KIT, n)) })), ...(look ? [{ name: ".look", body: Buffer.from("1\n") }] : [])]) { if (!look && f.name === ".look") continue; const at = resolve(tmp, f.name); if (!at.startsWith(tmp + sep)) continue; mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, f.body); }
      await git(this.w, tmp, "init", "-q", "-b", "app"); await git(this.w, tmp, "add", "-A", "-f"); await git(this.w, tmp, "commit", "-q", "-m", `${title ?? slug}, from ${a.name}`); const sha = await git(this.w, tmp, "rev-parse", "HEAD");
      await git(this.w, tmp, "push", "-q", "--force", `https://github.com/${full}.git`, `HEAD:refs/heads/${branch}`).catch((e: any) => { const why = redact(String(e.stderr ?? e.message)); this.w.log(`app push: ${why.slice(0, 300)}`); throw new Error(/workflow/i.test(why) ? "GitHub doesn't let this sign-in add build files. Ask them to connect GitHub again in Settings; the newer sign-in may." : "GitHub didn't take the files. Try again in a minute."); });
      const b: Build = { agent: a.id, slug, name: (title ?? slug.replace(/-/g, " ").replace(/^./, c => c.toUpperCase())).replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 40) || "App", sha, at: Date.now(), folder, look }; kvSet(this.w.db, `appbuild:${a.id}:${slug}`, JSON.stringify(b)); this.w.audit.log(`autopilot:${scope}`, "app.build", `${full}@${branch}`); return b.name;
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  waiting(a: Agent) { return this.builds().filter(b => b.agent === a.id); }
  private busy = false;
  /** Looks how far the Macs are. */
  async tick(): Promise<void> { if (this.busy) return; const all = this.builds(), full = kvGet(this.w.db, "apps:repo"); if (!all.length || !full || !this.token) return; this.busy = true; try { for (const b of all) await this.check(full, b).catch(e => this.w.log(`app ${b.slug}: ${e.message}`)); } finally { this.busy = false; } }
  private async check(full: string, b: Build) {
    const a = this.w.agents.byId(b.agent); if (!a?.active) return this.drop(b); const say = (text: string) => { this.drop(b); this.w.tellAgent(a, text, "note", "a build"); };
    const r = await this.api(`repos/${full}/actions/runs?head_sha=${b.sha}&per_page=5`), run = r.ok ? ((await r.json() as any).workflow_runs ?? [])[0] : null;
    if (!run || run.status !== "completed") { if (Date.now() - b.at > WAIT) say(`The build of ${b.name} didn't start or end within two hours. GitHub may be out of Macs, or the free minutes of this month are used up. Tell the owner in one sentence.`); return; }
    if (run.conclusion !== "success") {
      const jobs = await this.api(`repos/${full}/actions/runs/${run.id}/jobs`).then(async x => x.ok ? (await x.json() as any).jobs ?? [] : []), job = jobs.find((j: any) => j.conclusion !== "success"), log = job ? await this.api(`repos/${full}/actions/jobs/${job.id}/logs`).then(x => x.ok ? x.text() : "", () => "") : "", lines = redact(log).split("\n").map(l => l.replace(/^\S+Z /, "")), at = lines.findIndex(l => /== what failed ==/.test(l)), bad = (at >= 0 ? lines.slice(at + 1, at + 45) : lines.filter(l => /error/i.test(l))).filter(l => !/^##\[|Process completed/.test(l)).slice(0, 40).join("\n").slice(0, 5000);
      return say(`The Mac couldn't build ${b.name} (folder ${b.folder || "."}). ${bad ? `What it said:\n${bad}\nFix it and build again.` : "It gave no reason; GitHub may have been short of Macs. Build it once more."}`);
    }
    const art = ((await (await this.api(`repos/${full}/actions/runs/${run.id}/artifacts`)).json() as any).artifacts ?? []).find((x: any) => x.name === "app"); if (!art) return say(`The build of ${b.name} worked, but its file is gone. Build it again.`); if (art.size_in_bytes > 60 * MB) return say(`${b.name} is larger than 40 MB, and that can't be handed over. Make its pictures and sounds smaller.`);
    const zip = await this.api(`repos/${full}/actions/artifacts/${art.id}/zip`), tmp = mkdtempSync(join(tmpdir(), "wm-ipa-")); if (!zip.ok) { rmSync(tmp, { recursive: true, force: true }); throw new Error(`artifact ${zip.status}`); }
    try {
      writeFileSync(join(tmp, "a.zip"), Buffer.from(await zip.arrayBuffer())); const got = (p: string, most: number) => entry(join(tmp, "a.zip"), p, most), ipa = await got("app.ipa", 60 * MB); if (ipa?.subarray(0, 2).toString() !== "PK") return say(`The build of ${b.name} ended without an app in it. Build it once more.`);
      const f = this.w.shelf.made(`${b.name}.ipa`, ipa!, a.id), shots = (await Promise.all(["iPad.png", "iPhone.png"].map(async p => [p, await got(p, 20 * MB)] as const))).filter((x): x is readonly [string, Buffer] => !!x[1]), pics = shots.map(x => x[0]), { dir, uid } = this.place(a, b.folder); if (pics.length) await this.put(dir, uid, shots.map(([p, data]) => [`look/${p}`, data] as [string, Buffer])).catch(e => this.w.log(`app pictures: ${e.message}`));
      this.w.show({ kind: "file", id: f.id }, { agent: a }); this.w.emit({ type: "agents" });
      say(`${b.name} is built, ${(f.size / MB).toFixed(1)} MB, and the owner has it as a file with an Install button.${pics.length ? ` How it looks right after it starts: ${pics.map(p => `${b.folder ? `${b.folder}/` : ""}look/${p}`).join(" and ")}. Look at them with Read first; when something is off, fix it and build again before you tell them.` : ""} Tell them in one or two sentences what it can do and that they tap Install; SideStore on their iPad does the rest.`);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  // ---------- installing ----------
  private mark(id: number, day: number) { return this.w.derivedSecret(`install:${id}:${day}`).slice(0, 32); }
  /** SideStore fetches the file itself and has no key, so the address is one that can't be guessed and ends after a day or two. */
  install(f: { id: number; name: string }): string | undefined { return /\.ipa$/i.test(f.name) && this.w.publicUrl.startsWith("https://") ? `sidestore://install?url=${encodeURIComponent(`${this.w.publicUrl}/i/${f.id}/${this.mark(f.id, Math.floor(Date.now() / 86_400_000))}/${encodeURIComponent(f.name)}`)}` : undefined; }
  open(id: number, mark: string) { const today = Math.floor(Date.now() / 86_400_000), ok = [today, today - 1].some(d => { const m = Buffer.from(this.mark(id, d)), g = Buffer.from(mark); return m.length === g.length && timingSafeEqual(m, g); }), f = ok ? this.w.shelf.open(id) : null; return f && /\.ipa$/i.test(f.name) ? f : null; }
}

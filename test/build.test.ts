// The program as it runs on the server: compiled, in a folder that has only what the Dockerfile puts there. What is no TypeScript is not
// compiled, so nobody notices in the other tests when it stays behind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dirname, "..");
const all = (dir: string, at = ""): string[] => readdirSync(join(dir, at), { withFileTypes: true }).flatMap(e => e.isDirectory() ? all(dir, join(at, e.name)) : [join(at, e.name)]);

test("everything the compiled program needs is beside it, and an agent can start an iPad app with it", t => {
  const app = mkdtempSync(join(tmpdir(), "wm-img-")), docker = readFileSync(join(REPO, "Dockerfile"), "utf8"); t.after(() => rmSync(app, { recursive: true, force: true }));
  // The same COPY lines and the same command as in the image.
  for (const [, from, to] of docker.matchAll(/^COPY (.+) (\.\/\S*)$/gm)) for (const f of from!.split(" ")) cpSync(join(REPO, f), join(app, statSync(join(REPO, f)).isDirectory() || to !== "./" ? to! : f), { recursive: true });
  symlinkSync(resolve(REPO, "node_modules"), join(app, "node_modules")); const build = docker.match(/^RUN ((?:npm run build|npx tsc)\b.*?) && npm prune/m)?.[1]; assert.ok(build, "the image compiles the program"); execFileSync("sh", ["-c", build!], { cwd: app, stdio: "pipe" });
  const missing = all(join(app, "src")).filter(f => !/\.ts$/.test(f) && !existsSync(join(app, "dist", f))); assert.deepEqual(missing, [], "files that stay behind");
  for (const f of all(join(app, "src")).filter(f => !/\.ts$/.test(f))) if (statSync(join(app, "src", f)).mode & 0o100) assert.ok(statSync(join(app, "dist", f)).mode & 0o100, `${f} can still be run`);
  assert.match(docker, /^CMD .*"dist\/brain\/main\.js"/m); assert.ok(existsSync(join(app, "dist/brain/main.js"))); rmSync(join(app, "src"), { recursive: true }); // nothing may lean on the sources
  const go = join(app, "go.mjs"); writeFileSync(go, `import { Wingman } from "./dist/brain/wingman.js"; import { webFile } from "./dist/brain/web.js"; import { openDb } from "./dist/core/db.js"; import { readdirSync } from "node:fs";
    const w = new Wingman({ dataDir: "data", db: openDb("data/w.db") }), a = w.agents.create({ name: "Maker", role: "x" }); w.workdir("agent-maker"); const slug = await w.ipadApps.start(a, "Water log"); let page = 0; webFile("index.html", { headers: {} }, { writeHead: s => { page = s; }, end() {} });
    console.log(JSON.stringify({ slug, files: readdirSync("data/work/agent-maker/" + slug), page })); process.exit(0);`);
  const said = JSON.parse(execFileSync(process.execPath, ["--no-warnings=ExperimentalWarning", go], { cwd: app, env: { PATH: process.env.PATH, HOME: app, WINGMAN_QUIET: "1", WINGMAN_WARM: "0" } }).toString().trim().split("\n").at(-1)!); assert.deepEqual(said, { slug: "water-log", files: ["App", "project.yml"], page: 200 });
});

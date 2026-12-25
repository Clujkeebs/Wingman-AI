// The whole way on a real Mac or PC, as a person goes it: the line is pasted, the program comes, is checked, joins, starts by itself, does what it
// is asked, takes a new version, and takes itself off when it is signed out. The server is a small stand-in; the line is the real one.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { WebSocketServer } from "ws";

const win = process.platform === "win32", mac = process.platform === "darwin", port = 8799, at = `http://127.0.0.1:${port}`, word = "w".repeat(24), key = "k".repeat(43), dir = process.argv[2];
process.env.WINGMAN_COMPUTER_RELEASES = `${at}/releases/`; const { script } = await import("../src/brain/helper.ts");
const name = win ? "wingman-windows-amd64.exe" : process.arch === "arm64" ? "wingman-darwin-arm64" : "wingman-darwin-amd64"; let build = "1";
const file = () => readFileSync(join(dir, build, name)), need = (ok, what) => { if (!ok) { console.error(`FAILED: ${what}`); process.exit(1); } console.log(`ok   ${what}`); };
let line = null, hello = null, got = null, n = 0; const waits = new Map(), arrived = [];
const srv = createServer(async (q, a) => {
  const parts = []; for await (const c of q) parts.push(c); const body = Buffer.concat(parts), p = q.url, yes = (v, t = "application/octet-stream") => { a.writeHead(200, { "content-type": t }); a.end(v); };
  if (p === `/releases/${name}`) return yes(file()); if (p === "/releases/sums.txt") return yes(`${createHash("sha256").update(file()).digest("hex")}  ${name}\n`);
  if (p === `/helper/${word}` || p === `/helper/${word}.ps1`) return yes(script(at, word, p.endsWith(".ps1")), "text/plain; charset=utf-8");
  if (p === "/door/helper" && q.method === "POST") { const b = JSON.parse(body); if (b.ticket !== word) { a.writeHead(410); return a.end('{"error":"over"}'); } return yes(JSON.stringify({ key }), "application/json"); }
  if (q.headers.authorization !== `Door ${key}`) { a.writeHead(401); return a.end(); }
  if (p.startsWith("/v1/computer/") && q.method === "POST") { got = { name: decodeURIComponent(q.headers["x-name"]), body: body.toString() }; return yes("{}", "application/json"); } if (p.startsWith("/v1/computer/")) return yes("from Wingman"); a.writeHead(404); a.end();
}).listen(port, "127.0.0.1");
let signedOut = false; const wss = new WebSocketServer({ noServer: true });
srv.on("upgrade", (q, s, h) => { if (signedOut || q.headers.authorization !== `Door ${key}`) { s.write("HTTP/1.1 401 Unauthorized\r\n\r\n"); return s.destroy(); } wss.handleUpgrade(q, s, h, ws => { line = ws; ws.on("message", raw => { const m = JSON.parse(raw); if (m.hello) { hello = m.hello; arrived.push(m.hello.version); return; } waits.get(m.id)?.(m); waits.delete(m.id); }); }); });
const ask = (what, args = {}, ms = 60_000) => new Promise((yes, no) => { const id = String(++n), t = setTimeout(() => no(new Error(`${what}: no answer`)), ms); waits.set(id, m => { clearTimeout(t); m.ok ? yes(m.value) : no(new Error(m.error)); }); line.send(JSON.stringify({ id, do: what, args })); });
const until = async (ok, what, s = 60) => { for (let i = 0; i < s * 4; i++) { if (ok()) return need(true, what); await new Promise(r => setTimeout(r, 250)); } need(false, what); };
const sh = (cmd, args) => new Promise(r => execFile(cmd, args, { timeout: 180_000 }, (e, out, err) => r({ ok: !e, out: `${out}${err}` })));

const pasted = win ? await sh("powershell.exe", ["-NoProfile", "-Command", `irm ${at}/helper/${word}.ps1 | iex`]) : await sh("/bin/sh", ["-c", `curl -fsSL ${at}/helper/${word} | sh`]);
console.log(pasted.out.trim()); need(/can use this computer now/.test(pasted.out), "the line brings it in"); await until(() => hello, "it runs by itself, on its own"); need(hello.version === "1" && hello.os === process.platform.replace("win32", "windows"), `it says what it is: ${hello.name}, version ${hello.version}`);
const docs = join(homedir(), "Documents"); mkdirSync(docs, { recursive: true }); writeFileSync(join(docs, "Trip plan ü.txt"), "Boston"); mkdirSync(join(homedir(), ".ssh"), { recursive: true }); writeFileSync(join(homedir(), ".ssh", "wingman_try"), "KEY");
const f = (await ask("find", { words: "trip plan" })).files[0]; need(f?.name.normalize() === "Trip plan ü.txt", `finds a file: ${f?.path}`); await ask("send", { path: f.path, to: "t".repeat(24) }); need(got?.body === "Boston" && got.name.normalize() === "Trip plan ü.txt", "sends it");
const s = await ask("save", { to: "t".repeat(24), name: "List.txt" }); need(readFileSync(join(homedir(), "Downloads", s.path.split(/[\\/]/).at(-1)), "utf8") === "from Wingman", `keeps one in Downloads: ${s.path}`);
need(await ask("read", { path: "~/.ssh/wingman_try" }).then(() => false, e => /private/.test(e.message)), "stays away from keys"); need(await ask("open", { path: win ? "C:\\Windows\\System32\\calc.exe" : "/bin/ls" }).then(() => false, () => true), "starts no program by its path"); need(Array.isArray((await ask("apps")).apps), "says what is open");
const started = win ? await sh("reg.exe", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "Wingman"]) : await sh("/bin/launchctl", ["print", `gui/${process.getuid()}/app.wingman.computer`]); need(started.ok, "starts again when they sign in");
const first = join(homedir(), ".wingman", "wingman"), was = mac ? createHash("sha256").update(readFileSync(first)).digest("hex") : "";
build = "2"; hello = null; await ask("update", {}, 120_000); await until(() => hello?.version === "2", `takes a new version (${arrived.join(", ")})`); need(await ask("update", {}, 120_000).then(() => false, e => /newest/.test(e.message)), "and knows when it has the newest"); await ask("apps"); if (mac) need(createHash("sha256").update(readFileSync(first)).digest("hex") === was && existsSync(join(homedir(), ".wingman", "newer")), "inside the program that has the permissions");
if (process.env.WINGMAN_REAL_HANDS) { const s = await ask("scene", {}, 60_000); need(s.w > 100 && s.app, `and may read the screen from there: ${s.app}, ${s.things?.length ?? 0} things`); }
signedOut = true; line.close(4001, "signed out"); const conf = join(homedir(), ".wingman", "computer.json"); await until(() => !existsSync(conf), "takes itself off when it is signed out");
// macOS takes a moment to forget it after its file is gone.
const still = () => win ? sh("reg.exe", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "Wingman"]) : sh("/bin/launchctl", ["print", `gui/${process.getuid()}/app.wingman.computer`]);
let after = await still(); for (let i = 0; i < 40 && after.ok; i++) { await new Promise(r => setTimeout(r, 500)); after = await still(); } need(!after.ok, "and doesn't start again"); console.log("ALL GOOD"); process.exit(0);

// Entry point: the always-on brain (Railway). Boots the orchestrator, HTTP/WS server, Telegram,
// the scheduler heartbeat and a warm Claude session so the first request has no cold start.
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { Wingman } from "./wingman.js";
import { startServer } from "./server.js";
import { startTelegram } from "./telegram.js";

export function seedProjects(w: Wingman, path = process.env.WINGMAN_SEED ?? "config/projects.json") {
  if (!existsSync(path) || w.db.prepare("select count(*) n from projects").get() && (w.db.prepare("select count(*) n from projects").get() as any).n) return 0;
  const { projects } = JSON.parse(readFileSync(path, "utf8"));
  for (const p of projects) { w.autopilot.upsert(p); if (p.active === false) w.db.prepare("update projects set active=0 where slug=?").run(p.slug); }
  return projects.length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.env.HOME) mkdirSync(process.env.HOME, { recursive: true });
  const w = new Wingman();
  const n = seedProjects(w);
  if (n) w.log(`seeded ${n} projects`);
  startServer(w);
  startTelegram(w);
  if (process.env.WINGMAN_WARM !== "0") w.ensureWarm();
  const beat = () => w.tick().catch(e => w.log("tick: " + e.message));
  setInterval(beat, Number(process.env.WINGMAN_TICK_MS ?? 30_000));
  setTimeout(beat, 2_000);
  for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => { w.log(`${s}: checkpointed, exiting`); process.exit(0); });
}

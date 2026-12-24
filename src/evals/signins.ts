// Does every service we offer really open a sign-in page? Asks the live servers; signs in to nothing.
//   npx tsx src/evals/signins.ts [--return https://host/oauth/callback]
import { CATALOG, SIGN_IN } from "../brain/connectors.js";
import { startSignIn } from "../core/oauth.js";
import { openDb } from "../core/db.js";

const i = process.argv.indexOf("--return");
const back = i > 0 ? process.argv[i + 1] : "https://example.com/oauth/callback";
const rows = await Promise.all(SIGN_IN.map(async s => {
  try {
    const page = await Promise.race([startSignIn(openDb(":memory:"), s.id, s.url, back), new Promise<never>((_, no) => setTimeout(() => no(new Error("no answer in 25s")), 25_000).unref())]);
    if (!page) return { s, ok: false, why: "let us in without a sign-in" };
    const r = await fetch(page, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
    return { s, ok: r.status < 400, why: `${new URL(page).host} answered ${r.status}` };
  } catch (e: any) { return { s, ok: false, why: String(e.message).slice(0, 160) }; }
}));
const apps = await Promise.all(CATALOG.filter(e => e.app).map(async e => { const t = await fetch(`https://docs.composio.dev/toolkits/${e.app}.md`, { signal: AbortSignal.timeout(20_000) }).then(r => r.text()).catch(() => ""); return { s: e, ok: /managed OAuth available\?\*\* Yes/.test(t), why: `through Composio as ${e.app}` }; }));
rows.push(...apps as any);
for (const r of rows) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.s.name.padEnd(24)} ${r.why}`);
process.exit(rows.every(r => r.ok) ? 0 : 1);

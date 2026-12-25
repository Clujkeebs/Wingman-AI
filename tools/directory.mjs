// Every service Composio can link, as one small list: node tools/directory.mjs. Read from their public page, written to src/brain/directory.ts.
// Where a service is there twice (its own app and its own MCP server), the one with the simplest sign-in stays. Left out: those that only work with a developer's app of one's own.
import { writeFileSync } from "node:fs";
const page = process.argv[2] ? (await import("node:fs")).readFileSync(process.argv[2], "utf8") : await (await fetch("https://docs.composio.dev/toolkits.md", { headers: { "user-agent": "Wingman/1.0" } })).text(), best = new Map();
for (const l of page.split("\n")) {
  const m = l.match(/^\| \[(.+?)\]\(\/toolkits\/.+?\.md\) \| `(.+?)` \| (\d+) \| \d+ \| (.*?) \| (.*?) \|/); if (!m || m[3] === "0") continue; const [, name, slug, , auth, managed] = m;
  // s: their sign-in page. n: nothing at all. k: a key or password of theirs, asked for on Composio's page.
  const kind = managed === "Yes" ? "s" : /DCR_OAUTH/.test(auth) ? "s" : auth === "NO_AUTH" ? "n" : /API_KEY|BEARER|BASIC/.test(auth) ? "k" : ""; if (!kind) continue; const own = managed === "Yes" ? 0 : kind === "s" ? 1 : kind === "n" ? 2 : 3;
  const plain = name.replace(/\s+MCP$/i, "").replace(/[|\n]/g, " ").trim(), key = plain.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""), had = best.get(key); if (!had || own < had.own) best.set(key, { slug: slug.toLowerCase(), name: plain, kind, own });
}
const list = [...best.values()].sort((a, b) => a.name.localeCompare(b.name, "en")); if (list.length < 1000) throw new Error(`only ${list.length}: their page looks different now`);
writeFileSync(new URL("../src/brain/directory.ts", import.meta.url), `// Made by tools/directory.mjs from docs.composio.dev/toolkits on ${new Date().toISOString().slice(0, 10)}. Don't change it by hand.\n// address|name|how: s their own sign-in page, n nothing needed, k a key or password of theirs, asked for on Composio's page\nexport const DIRECTORY = ${JSON.stringify(list.map(x => `${x.slug}|${x.name}|${x.kind}`).join("\n"))};\n`); console.log(list.length, "services", ["s", "n", "k"].map(k => `${k} ${list.filter(x => x.kind === k).length}`).join(", "));

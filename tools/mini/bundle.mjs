// Puts src/core/mini.ts and what it needs into one file that the iPad app runs with Apple's JavaScriptCore: node tools/mini/bundle.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const root = join(dirname(fileURLToPath(import.meta.url)), "../.."), out = join(root, "ios/Wingman/Local/mini.js");
const r = await build({ entryPoints: [join(root, "src/core/mini.ts")], bundle: true, write: false, format: "iife", globalName: "Mini", target: "safari17", charset: "utf8", minifySyntax: true, minifyWhitespace: true, banner: { js: "// Made from src/core/mini.ts by tools/mini/bundle.mjs. Change it there." } });
const made = r.outputFiles[0].text;
if (process.argv.includes("--check")) { let had = ""; try { had = readFileSync(out, "utf8"); } catch { /* not there yet */ } if (had !== made) { console.error("ios/Wingman/Local/mini.js is not what src/core/mini.ts makes. Run: node tools/mini/bundle.mjs"); process.exit(1); } } else { writeFileSync(out, made); console.log(`${out} ${made.length} characters`); }

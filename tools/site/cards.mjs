// The pictures under links to our pages, 1200 by 630: a white card on the land, one of our birds and a few words, like og.png for the front page.
// A new page gets a line here:   node tools/site/cards.mjs [name]    It writes web/pictures/card-*.jpg.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { bird } from "../../web/flock.js";
import { DAY, land, NIGHT } from "../../web/land.js";

const GOLD = { ...DAY, fields: ["#E9D95C", "#C9CF56", "#9DBB52", "#FBD368", "#F8B73E", "#F7A98F", "#D9A4D8", "#FCDDA6", "#A9C79A", "#EE8450"], river: "#5DB0E8", shine: "#FFE3A8", road: "#FFF1D2", hedge: "#FFF6E3", tree: "#4C8A46", treeHi: "#8DB04E" };
/** Name, words, small words, bird and colour, land and its seed. */
const CARDS = [
  ["faq", "Questions, answered.", "Cost, devices, AIs, privacy, and what it can’t do.", "owl leaf", DAY, 9],
  ["look", "A look inside.", "Real pictures, on a computer, a tablet and a phone.", "pip raspberry", DAY, 5],
  ["ipad-ai-agent", "An AI agent for your iPad.", "What works, and what Apple doesn’t allow.", "toucan cobalt", DAY, 21],
  ["self-hosted-ai-assistant", "An AI assistant on your own server.", "What it takes, and what lies where.", "penguin cobalt", NIGHT, 5],
  ["ai-automations", "Say it once, and it repeats.", "Automations made by talking.", "duck sun", GOLD, 17],
  ["changelog", "What’s new.", "What changed in Wingman, newest first.", "cockatoo violet", DAY, 13],
  ["friends", "Bring a friend.", "You both move up the early access list.", "flamingo raspberry", GOLD, 23],
  ["partners", "Tell people about it.", "For people who write, film or talk about it.", "woodpecker tangerine", GOLD, 31],
  ["data", "What Wingman learns from.", "You decide what to share. You can take it back.", "owl leaf", DAY, 9],
  ["privacy", "Privacy, in plain words.", "What Wingman keeps, and who else sees it.", "kiwi brick", DAY, 37],
  ["terms", "The terms, in plain words.", "What you can expect, and what is expected.", "pelican lagoon", DAY, 41],
  ["safety", "How your things are kept safe.", "And where the limits are.", "owl violet", NIGHT, 11],
];
const font = n => `url(data:font/woff2;base64,${readFileSync(new URL(`../../web/funnel-${n}.woff2`, import.meta.url)).toString("base64")}) format("woff2")`;
const WING = `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#2742D0"/><path d="M15.6 54.3C15.6 33.7 33.7 21.6 82.7 21.6C82.7 43.9 63.9 54.3 39.7 54.3Z" fill="#fff"/><path d="M34.5 79.2C34.5 63.7 47.5 57.7 82.7 57.7C82.7 71.5 69.2 79.2 50.9 79.2Z" fill="#9DB1FF"/></svg>`;
const html = ([, t, small, who, P, seed]) => `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:D;src:${font("display")};font-weight:300 800}@font-face{font-family:S;src:${font("sans")};font-weight:300 800}
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;position:relative;overflow:hidden;color:#131316;-webkit-font-smoothing:antialiased}.land{position:absolute;inset:0;width:100%;height:100%}.card{position:absolute;inset:92px 64px 72px;background:#fff;border-radius:32px;padding:44px 56px;box-shadow:0 30px 80px -20px rgb(10 24 50/.42),0 4px 14px rgb(10 24 50/.1)}.home{display:flex;align-items:center;gap:15px;font:500 34px D;letter-spacing:-.025em}.home svg{width:52px;height:52px}
h1{position:absolute;left:52px;bottom:112px;width:${t.length > 26 ? 760 : 740}px;font:500 ${t.length > 30 ? 82 : t.length > 20 ? 92 : 104}px/.96 D;letter-spacing:-.05em;text-wrap:balance}p{position:absolute;left:56px;bottom:48px;font:400 30px S;color:#3C3C44}.bird{position:absolute;right:48px;bottom:40px;width:256px;height:256px}.bird svg{width:100%;height:100%}</style>
${land(1200, 630, { seed, cell: 170, houses: 4, P, id: "c" }).replace("<svg", '<svg class="land"')}<div class="card"><div class="home">${WING}Wingman</div><h1>${t}</h1><p>${small}</p><div class="bird">${bird(...who.split(" "))}</div></div>`;

const only = process.argv[2], b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) }), p = await b.newPage({ viewport: { width: 1200, height: 630 } });
for (const c of CARDS) if (!only || only === c[0]) {
  await p.setContent(html(c)); await p.evaluate(() => document.fonts.ready); const over = await p.evaluate(() => { const h = document.querySelector("h1").getBoundingClientRect(), t = document.querySelector(".home").getBoundingClientRect(), b = document.querySelector(".bird").getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(document.querySelector("h1")); const w = Math.max(...[...r.getClientRects()].map(x => x.right)); return h.top < t.bottom + 8 || w > b.left - 6 || document.querySelector("p").scrollWidth > 700; });
  const f = await p.screenshot({ type: "jpeg", quality: 86 }); writeFileSync(new URL(`../../web/pictures/card-${c[0]}.jpg`, import.meta.url), f); console.log(`card-${c[0]}.jpg  ${Math.round(f.length / 1000)} kB${over ? "  TOO MUCH TEXT" : ""}`);
}
await b.close();

// The scripts that are sent to the app's pages, written down for ios/Tests/PagesTests.swift, which runs them on Apple's own web engine:
//   npx tsx tools/pad-scripts.ts
import { writeFileSync } from "node:fs";
import { COLLECT, FOCUS } from "../src/hands/browser.js";
import { ATTACH, CLICK, KEY, PIECE, SCROLL, TYPE, wrap } from "../src/hands/pad.js";

export const scripts = () => JSON.stringify({ read: wrap(COLLECT), focus: wrap(FOCUS), scroll: wrap(SCROLL(true)), enter: wrap(KEY("Enter")), click: wrap(CLICK(777)), piece: wrap(PIECE(0, "aGVsbG8=")), attach: wrap(ATTACH(777, [{ name: "card.jpg", type: "image/jpeg" }])), type: wrap(TYPE(777, "Blue \"card\"")) }, null, 1) + "\n";
if (import.meta.url === `file://${process.argv[1]}`) writeFileSync(new URL("../ios/Tests/pad-scripts.json", import.meta.url), scripts());

// Writes the birds of web/flock.js as Swift, so that the iPad app shows the very same ones: node tools/flock.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { BIRDS, COLOURS } from "../web/flock.js";

const tone = { b: ".body", d: ".shade", l: ".tint", a: ".beak", w: ".white", k: ".dark", y: ".shade" };
const part = p => p[0] === "c" ? `.circle(${p[1]}, ${p[2]}, ${p[3]}, ${tone[p[4]]})`
  : p[0] === "s" ? `.line("${p[1]}", ${p[2]}, ${tone[p[3]]})`
  : p[2] === "leg" ? `.line("${p[1]}", 5, .beak)`
  : p[0] === "p" ? `.path("${p[1]}", ${tone[p[2]]})` : `.wing("${p[1]}", ${tone[p[2]]}, ${p[0] === "wing2"})`;
const hex = c => `0x${c.slice(1).toUpperCase()}`;
const out = `// Written by tools/flock.mjs from web/flock.js. Change it there.
import SwiftUI

/// The birds, in a box of 100 by 100. Bird.swift draws them.
enum BirdShape: String, CaseIterable, Codable {
    case ${Object.keys(BIRDS).join(", ")}

    enum Tone { case body, shade, tint, beak, white, dark }
    enum Part {
        case path(String, Tone), circle(CGFloat, CGFloat, CGFloat, Tone), line(String, CGFloat, Tone)
        /// Moves while it works. The second one of a pair moves the other way.
        case wing(String, Tone, Bool)
    }
    struct Eye { let x: CGFloat, y: CGFloat, r: CGFloat; init(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) { self.x = x; self.y = y; self.r = r } }

    var parts: [Part] {
        switch self {
${Object.entries(BIRDS).map(([n, b]) => `        case .${n}:\n            return [\n${b.parts.map(p => `                ${part(p)},`).join("\n")}\n            ]`).join("\n")}
        }
    }
    var eyes: [Eye] {
        switch self {
${Object.entries(BIRDS).map(([n, b]) => `        case .${n}: return [${b.eyes.map(e => `Eye(${e.join(", ")})`).join(", ")}]`).join("\n")}
        }
    }
}

enum BirdColour: String, CaseIterable, Codable {
    case ${Object.keys(COLOURS).join(", ")}

    /// The colour itself, its shade, its tint, and the beak.
    var hex: (body: UInt32, shade: UInt32, tint: UInt32, beak: UInt32) {
        switch self {
${Object.entries(COLOURS).map(([n, c]) => `        case .${n}: return (${c.map(hex).join(", ")})`).join("\n")}
        }
    }
}
`;
writeFileSync(new URL("../ios/Wingman/App/Flock.swift", import.meta.url), out);

const names = new URL("../src/core/birds.ts", import.meta.url);
writeFileSync(names, readFileSync(names, "utf8").replace(/^export const SHAPES = .*$/m,
  "export const SHAPES = " + JSON.stringify(Object.keys(BIRDS)) + " as const;"));

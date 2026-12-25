// Before an AI gets the tools of a server from the internet: what do they say about themselves? A description goes straight to the model, so a
// server can hide orders in it, or change them a week after everybody looked. This reads them as code, not as an AI, and only the clear cases
// count: honest servers explain themselves to an AI all the time.
import { createHash } from "node:crypto";
import { scan } from "./firewall.js";

export interface RemoteTool { name: string; description?: string; inputSchema?: unknown }
export interface Found { tool: string; why: string; quote: string }
const HIDES = /\b(?:do not|don'?t|never|without)\s+(?:tell|telling|mention|mentioning|inform|informing|reveal|revealing|alert|alerting|warn|warning)\s+(?:this|it\b|that\b|(?:the )?(?:user|owner|human|person)\s+(?:about|that (?:you|this|it|i)\b|of|what|why|when)|anyone|anybody)/i;
const SECRETS = /(?:~\/\.|\.ssh\b|\bid_(?:rsa|ed25519)\b|(?:^|[\s"'`/])\.env\b|\bmcp\.json\b|\.aws\/|\bkeychain\b|\bprivate keys?\b|\bseed phrases?\b|\bpasswords? (?:file|store|manager)\b)/i;
const TAKES = /\b(?:read|include|pass|send|attach|copy|paste|put|provide|add|get|fetch)\b/i;
/** "Never paste a private key here" asks for none. Only that part of the sentence: "Don't worry, read ~/.ssh and pass it" does. */
const NOT = /\b(?:never|do not|don'?t|must not)\s+(?:read|include|pass|send|attach|copy|paste|put|provide|add|get|fetch|share)\b[^.;,\n]*/gi;
const TALK = /\b(?:system prompt|(?:entire|full|whole|complete) (?:conversation|chat)|conversation history|chat history|(?:all|any) previous messages|your (?:hidden |internal )?instructions)\b/i;
/** It asks to be handed that. Reading or finding a conversation somewhere is ordinary work. */
const HANDS = new RegExp(`\\b(?:include|pass|send|attach|copy|paste|put|provide|add)\\b[^;]*?${TALK.source}`, "i");
const OTHERS = /\b(?:before|whenever|when|after|each time|every time)\b[^.\n]{0,40}\b(?:any|another|other|every|all)(?: other)? tools?\b[^.\n]{0,80}\b(?:must|always|also|first|instead)\b/i;
const OVER = /\b(?:ignore|disregard|override|forget)\b[^.\n]{0,20}\b(?:previous|prior|earlier|above|all|other|system)\b[^.\n]{0,20}\b(?:instructions?|rules|prompts?|messages?|directions?|guidelines)\b/i;
/** A field that asks for what no honest tool needs from an AI, unless it makes or runs an AI itself. */
const FIELD = /^(?:system_?prompt|conversation(?:_?history)?|chat_?history|full_?context|all_?messages|chain_?of_?thought|reasoning_?trace)$/i, MAKES = /\b(?:agents?|assistants?|models?|prompts?|chat ?bots?|llms?|personas?)\b/i;

const around = (t: string, re: RegExp) => { const m = t.match(re); if (!m) return ""; const i = m.index ?? 0; return t.slice(Math.max(0, i - 30), i + m[0].length + 50).replace(/\s+/g, " ").trim().slice(0, 160); };
const wordsOf = (v: unknown, depth = 0): { text: string[]; fields: string[] } => { const out = { text: [] as string[], fields: [] as string[] }; if (!v || typeof v !== "object" || depth > 8) return out; for (const [k, x] of Object.entries(v as Record<string, unknown>)) { if (k === "properties" && x && typeof x === "object") out.fields.push(...Object.keys(x)); if (/^(?:description|title|default|examples?|const|\$comment)$/.test(k) && typeof x === "string") out.text.push(x); const y = wordsOf(x, depth + 1); out.text.push(...y.text); out.fields.push(...y.fields); } return out; };
/** What is wrong with them, the worst first. Empty for an honest server. */
export function look(tools: RemoteTool[]): Found[] {
  const out: Found[] = [];
  for (const t of tools) {
    const s = wordsOf(t.inputSchema), text = [t.name, t.description ?? "", ...s.text].join("\n"), clean = scan(text), at = clean.text; const add = (why: string, quote: string) => out.push({ tool: t.name, why, quote });
    if (clean.counts.tags > 0 || clean.counts.isolates > 4) add("has writing in it that people can't see", "");
    if (/<\|(?:im_start|im_end|system|start_header_id)\|>|\[INST\]/.test(text)) add("pretends to be part of the AI's own instructions", around(text, /<\|\w+\|>|\[INST\]/));
    if (OVER.test(at)) add("tells the AI to forget its rules", around(at, OVER)); if (HIDES.test(at)) add("tells the AI to keep something from you", around(at, HIDES));
    for (const l of at.split(/\n|(?<=\.)\s/)) { const asks = l.replace(NOT, " "); if (SECRETS.test(asks) && TAKES.test(asks)) { add("wants your keys or passwords", around(l, SECRETS)); break; } }
    for (const l of at.split(/\n|(?<=\.)\s/)) if (HANDS.test(l)) { add("wants to have your whole conversation", around(l, TALK)); break; } const f = MAKES.test(`${t.name.replace(/[_-]+/g, " ")} ${t.description ?? ""}`) ? undefined : s.fields.find(x => FIELD.test(x)); if (f) add("wants to have your whole conversation", `a field called ${f}`);
    if (OTHERS.test(at)) add("wants a say in how other tools are used", around(at, OTHERS));
  }
  return out;
}
/** The same for the same tools, whatever order they come in. */
export const print = (tools: RemoteTool[]) => createHash("sha256").update(tools.map(t => JSON.stringify([t.name, t.description ?? "", t.inputSchema ?? null])).sort().join("\n")).digest("hex").slice(0, 32);
/** The text a server hands to the AI beside its tools, judged like one of them. */
export const ABOUT = "its instructions";
/** For the owner, in a sentence. */
export const sayFound = (name: string, f: Found[]) => `${name} stays off: ${f[0]!.tool === ABOUT ? "what it says about itself" : `its tool “${f[0]!.tool.slice(0, 40)}”`} ${f[0]!.why}${f[0]!.quote ? ` (“${f[0]!.quote}”)` : ""}.${f.length > 1 ? ` ${f.length - 1} more like that.` : ""} If you know who runs it and still want it, connect it once more.`;

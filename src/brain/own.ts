// Questions answered by one of the owner's own AIs. It gets Wingman's own tools (memory, reminders, agents, the iPad), each
// behind the same gate as every other model, so changing the AI never changes what is allowed.
import { z } from "zod";
import type { Ai } from "../core/ais.js";
import type { ChatMsg } from "../core/models.js";
import { buildServers, type Taint } from "./agent.js";
import type { Wingman } from "./wingman.js";

const TOOLS = ["recall", "remember", "remind_me", "reminders", "lock_in", "agent_create", "agent_tell", "agent_list", "agent_read", "code_session", "my_day", "screen_task", "connect_account", "improve_wingman", "recent_tasks", "use_ai", "teach"];
const ROUNDS = 8;
/** It says that something was done. True only when a tool did it. */
export const CLAIMS = /\b(?:i(?:'ve| have)?(?: just| already| now)? (?:set|saved|sent|created|added|scheduled|opened|booked|deleted|started|reminded|noted|stored|turned|locked|told)|(?:has|have) been (?:set|saved|sent|created|added|scheduled|opened|booked|deleted|started|stored)|(?:is|are) (?:now )?(?:set|saved|scheduled|booked|on its way)|(?:timer|reminder|alarm|message|agent|event) (?:set|sent|created|added|saved)|i(?:'ll| will) remind you)\b/i;
const NOT_REALLY = "Nothing was done: no tool ran successfully. Call the right tool now, with the right input, or say in one sentence that you could not do it.";

export interface OwnAnswer { say: string; ok: boolean; tokens: number; model: string; /** A tool ran, so nobody else may start over. */ acted: boolean }

export async function askOwn(w: Wingman, ai: Ai, o: { system: string; prompt: string; signal: AbortSignal; taint?: Taint; onText?: (t: string) => void; onStep?: (s: string) => void }): Promise<OwnAnswer> {
  const taint = o.taint ?? w.taint, own = (buildServers(w, "me", taint, { signal: o.signal, onStep: s => o.onStep?.(s) }) as any).wingman.instance._registeredTools as Record<string, any>;
  const tools = TOOLS.filter(n => own[n]).map(n => ({ name: n, description: String(own[n].description ?? ""), schema: schemaOf(own[n].inputSchema) }));
  const messages: ChatMsg[] = [{ role: "system", content: o.system }, { role: "user", content: o.prompt }];
  let tokens = 0, acted = false, did = false, sentBack = false, say = "";
  for (let i = 0; i < ROUNDS; i++) {
    o.signal.throwIfAborted();
    let r; try { r = await w.ais.chat(ai, messages, { maxTokens: 1500, signal: o.signal, onDelta: o.onText, tools: i < ROUNDS - 1 ? tools : [], firstMs: 45_000, totalMs: 120_000 }); }
    catch (e: any) { throw Object.assign(e, { acted }); }
    tokens += r.input + r.output; w.meter.record("own", `${ai.name}: ${ai.model}`, r.input, r.output);
    say = r.text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "").trim();
    if (!r.calls?.length && !did && CLAIMS.test(say)) {
      // Small models like to say "done". He would count on it.
      if (sentBack || i >= ROUNDS - 2) return { say: "I couldn't get that done with this AI. Try it again, or use Wingman's own model for it.", ok: false, tokens, model: ai.name, acted };
      sentBack = true; messages.push({ role: "assistant", content: r.text }, { role: "user", content: NOT_REALLY }); continue;
    }
    if (!r.calls?.length) return { say: say || "I have no answer to that.", ok: !!say, tokens, model: ai.name, acted };
    messages.push({ role: "assistant", content: r.text, tool_calls: r.calls.map(c => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.args || "{}" } })) });
    for (const c of r.calls) {
      let out: string;
      const t = TOOLS.includes(c.name) ? own[c.name] : null;
      try {
        if (!t) throw new Error("There is no such tool.");
        const args = t.inputSchema ? t.inputSchema.parse(JSON.parse(c.args || "{}")) : {};
        const may = await w.gateTool(`mcp__wingman__${c.name}`, args, "me", taint);
        if (!may.allow) out = `Not allowed: ${may.reason ?? "the owner said no"}`;
        else { acted = acted || !/^(?:recall|reminders|agent_list|agent_read|recent_tasks)$/.test(c.name); out = String((await t.handler(args, {}))?.content?.map((x: any) => x.text ?? "").join("\n") ?? "done"); did = did || !/^(?:Not done|Not allowed)/.test(out) && !/^(?:recall|reminders|agent_list|agent_read|recent_tasks)$/.test(c.name); }
      } catch (e: any) { out = `Not done: ${e instanceof z.ZodError ? "the input was wrong" : e.message}`; }
      messages.push({ role: "tool", tool_call_id: c.id, content: out.slice(0, 12_000) });
    }
  }
  return { say: say || "That took more steps than I allow. Ask for one part of it.", ok: false, tokens, model: ai.name, acted };
}
function schemaOf(s: any): object { try { const j = z.toJSONSchema(s, { io: "input" }) as any; delete j.$schema; return j; } catch { return { type: "object", properties: {} }; } }

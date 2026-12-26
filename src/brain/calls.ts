// Voice-only conversations have no tools, owner history, or ability to approve work.
// Only the authenticated owner client can send a meeting participant.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { kvGet, kvSet, type DB } from "../core/db.js";

const number = /^\+[1-9]\d{7,14}$/;
export function lineConfig(env = process.env) {
  const { WINGMAN_PHONE_NUMBER: to = "", WINGMAN_PHONE_OWNER: from = "", WINGMAN_PHONE_PIN: pin = "",
    WINGMAN_PHONE_TOKEN: token = "", WINGMAN_PHONE_URL: url = "" } = env;
  return number.test(to) && number.test(from) && /^\d{6,12}$/.test(pin) && token.length >= 24 &&
    /^https:\/\/[a-z0-9.-]+\/voice\/incoming$/.test(url) ? { to, from, pin, token, url } : null;
}
type Line = NonNullable<ReturnType<typeof lineConfig>>;
const same = (a: string, b: string) => Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const xml = (s: string) => s.replace(/[\u0000-\u001f]/g, " ").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const bye = "<Response><Say>Goodbye.</Say><Hangup/></Response>";
type Answer = (question: string, prior: string) => Promise<string>;
export class Phone {
  private sessions = new Map<string, { expires: number; turns: number; nonce: string; prior: string }>();
  constructor(private line: Line | null, private answer: Answer) {}
  get number() { return this.line?.to ?? ""; }
  async receive(path: string, raw: string, signature: string) {
    const c = this.line;
    if (!c || !/^\/voice\/incoming(?:\/[a-f0-9-]{36})?$/.test(path)) return null;
    const params = new URLSearchParams(raw);
    const entries = [...params].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    if (new Set(params.keys()).size !== entries.length) return null;
    const signed = new URL(path, c.url).href + entries.map(([a,b]) => a + b).join("");
    if (!same(createHmac("sha1", c.token).update(signed).digest("base64"), signature)
        || params.get("From") !== c.from || params.get("To") !== c.to) return null;
    const id = params.get("CallSid") ?? "";
    if (!/^CA[0-9a-f]{32}$/i.test(id)) return null;
    for (const [key, value] of this.sessions) if (value.expires < Date.now()) this.sessions.delete(key);
    const active = this.sessions.get(id);
    if (path === "/voice/incoming") {
      if (active || this.sessions.size >= 20) return bye;
      const nonce = randomUUID();
      this.sessions.set(id, { expires: Date.now() + 600_000, turns: 0, nonce, prior: "" });
      return `<Response><Gather input="dtmf" numDigits="${c.pin.length}" action="${c.url}/${nonce}" method="POST"><Say>Wingman. Enter your phone PIN.</Say></Gather><Hangup/></Response>`;
    }
    if (!active || path !== "/voice/incoming/" + active.nonce) return null;
    active.nonce = ""; // consume before any async work
    if (active.turns >= 12) return bye;
    let words = "What would you like to talk about? This call is for conversation only.";
    if (active.turns === 0) {
      if (!same(c.pin, params.get("Digits") ?? "")) return bye;
    } else {
      const text = (params.get("SpeechResult") ?? "").trim().slice(0, 800);
      if (!text || /^(?:goodbye|hang up|end call)[.!]?$/i.test(text)) return bye;
      try { words = (await this.answer(text, active.prior)).slice(0, 650); active.prior = (active.prior + "\nCaller: " + text + "\nWingman: " + words).slice(-2200); }
      catch { words = "I couldn't get an answer in time. Try again."; }
    }
    active.turns++;
    active.nonce = randomUUID();
    return `<Response><Say>${xml(words)}</Say><Gather input="speech" speechTimeout="auto" timeout="7" action="${c.url}/${active.nonce}" method="POST"><Say>Go ahead.</Say></Gather><Hangup/></Response>`;
  }
}

export function meetingLink(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash) return false;
    if (u.hostname === "meet.google.com") return /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/.test(u.pathname);
    if (/^(?:[a-z\d-]+\.)?zoom\.us$/.test(u.hostname)) return /^\/j\/\d{9,11}\/?$/.test(u.pathname);
    return u.hostname === "teams.microsoft.com" && /^\/(?:l\/meetup-join\/[^/]+\/\d+|meet\/\d+)\/?$/.test(u.pathname);
  } catch { return false; }
}
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("join"), url: z.string().max(3000).refine(meetingLink), approved: z.literal(true) }).strict(),
  z.object({ action: z.literal("leave") }).strict(),
  z.object({ action: z.literal("message"), text: z.string().trim().min(1).max(1000) }).strict(),
]);
const key = "calls:participant";
export class Meeting {
  private busy = false;
  constructor(private db: DB, private token = process.env.WINGMAN_RECALL_KEY, private request = fetch) {}
  private get id() { return kvGet(this.db, key) || ""; }
  // A lost response can still mean a billable join. Block immediate retries, including across restarts.
  private get pending() { return Number(kvGet(this.db, key + ":wait") || 0) > Date.now(); }
  get enabled() { return !!this.token; }
  private async api(path: string, payload?: object) {
    const response = await this.request("https://us-east-1.recall.ai/api/v1/bot/" + path, {
      method: payload ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(9000),
      headers: { Authorization: this.token!, "content-type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined
    });
    if (!response.ok) throw new Error("Meeting provider rejected the request");
    const body = await response.text();
    return body ? JSON.parse(body) : {};
  }
  async status() {
    const id = this.id;
    if (this.pending && !id) return { enabled: this.enabled, active: false, status: "check_recall_dashboard_before_retrying" };
    if (!id || !this.enabled) return { enabled: this.enabled, active: false, status: "" };
    const bot = await this.api(id + "/");
    const status = String(bot.status_changes?.at(-1)?.code || "joining");
    const ended = ["done", "call_ended", "fatal"].includes(status);
    if (ended && this.id === id) kvSet(this.db, key, "");
    return { enabled: true, active: !ended, status };
  }
  async perform(input: unknown) {
    const parsed = command.safeParse(input);
    if (!parsed.success || !this.enabled || this.busy) throw new Error("Unavailable");
    const action = parsed.data;
    this.busy = true;
    try {
      const id = this.id;
      if (action.action === "join") {
        if (id || this.pending) throw new Error("Already joined");
        kvSet(this.db, key + ":wait", String(Date.now() + 120_000));
        const bot = await this.api("", { meeting_url: action.url, bot_name: "Wingman (AI assistant)", recording_config: null });
        if (!z.string().uuid().safeParse(bot.id).success) throw new Error("No participant id");
        kvSet(this.db, key, bot.id);
        kvSet(this.db, key + ":wait", "");
      } else {
        if (!id) throw new Error("No meeting");
        if (action.action === "leave") await this.api(id + "/leave_call/", {});
        else await this.api(id + "/send_chat_message/", { to: "everyone", message: action.text });
      }
    } finally { this.busy = false; }
  }
}

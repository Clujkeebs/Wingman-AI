// Gmail, Slack and the other apps that only let approved partners sign you in. Composio is such a partner: the owner
// signs in to Composio once (OAuth, no key), and after that each app is one page of its own. This asks Composio's own
// MCP server which apps are linked and for the page that links one. The apps' tools reach the agents through the same
// server. Answers are data: only the state, an https page and an account name are read out of them.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export const COMPOSIO_URL = process.env.COMPOSIO_MCP_URL || "https://connect.composio.dev/mcp";
const MANAGE = "COMPOSIO_MANAGE_CONNECTIONS", KEEP_MS = 60_000;

export interface AppState { state: "connected" | "waiting" | "none"; who?: string; accounts: string[] }
type Row = Record<string, any>;
const rec = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const low = (v: unknown) => String(v ?? "").toLowerCase();

/** The tool's own JSON, wherever this version of it put it. */
function answer(r: any): Row {
  if (rec(r?.structuredContent)) return r.structuredContent;
  const text = (r?.content ?? []).filter((c: any) => c?.type === "text").map((c: any) => c.text).join("\n");
  try { const j = JSON.parse(text); return typeof j === "string" ? JSON.parse(j) : j; } catch { return { error: text.slice(0, 200) }; }
}
function entry(a: Row, app: string): Row | undefined {
  const all = rec(a.data) ? a.data.results : a.results;
  if (Array.isArray(all)) return all.find(x => low(x?.toolkit ?? x?.name) === app);
  if (!rec(all)) return undefined;
  const k = Object.keys(all).find(x => low(x) === app);
  return k && rec(all[k]) ? all[k] : undefined;
}
const whoOf = (x: Row | undefined): string | undefined => { const u = x?.current_user_info ?? x?.user ?? x; const v = u?.email ?? u?.emailAddress ?? u?.alias ?? u?.username ?? u?.name; return typeof v === "string" && v.length < 80 ? v : undefined; };

export function readState(e: Row | undefined): AppState {
  const accounts = Array.isArray(e?.accounts) ? e!.accounts.filter(rec) : [], live = accounts.filter(a => low(a.status) === "active");
  // An entry's own status says "initiated" even for an app nobody ever linked, so the accounts decide when there are any.
  if (live.length || (!Array.isArray(e?.accounts) && (/^(?:active|connected)$/.test(low(e?.status)) || e?.has_active_connection === true)))
    return { state: "connected", who: whoOf(live[0]) ?? whoOf(e), accounts: live.map(a => String(a.id ?? a.connected_account_id ?? "")).filter(Boolean) };
  return { state: accounts.some(a => /^(?:initiated|initializing|pending)$/.test(low(a.status))) ? "waiting" : "none", accounts: [] };
}
export function readLink(a: Row, app: string): string | null {
  const e = entry(a, app), url = e?.redirect_url ?? e?.redirectUrl ?? e?.auth_url ?? e?.url;
  try { return new URL(String(url)).protocol === "https:" ? String(url) : null; } catch { return null; }
}

export class Composio {
  private known = new Map<string, { at: number; s: AppState }>();
  /** Older servers take app names, newer ones an action for each app. Asked once per sign-in. */
  private actions: boolean | null = null;
  constructor(private token: () => string | undefined, private url = COMPOSIO_URL) {}
  get linked() { return !!this.token(); }
  reset() { this.known.clear(); this.actions = null; }

  private async with<T>(run: (c: Client) => Promise<T>): Promise<T> {
    const token = this.token(); if (!token) throw new Error("Composio is not signed in");
    const c = new Client({ name: "wingman", version: "1" });
    try {
      await c.connect(new StreamableHTTPClientTransport(new URL(this.url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }), { timeout: 12_000 });
      if (this.actions === null) {
        const t = (await c.listTools(undefined, { timeout: 12_000 })).tools.find(x => x.name === MANAGE);
        if (!t) throw new Error("Composio did not offer its connections");
        this.actions = JSON.stringify((t.inputSchema as any)?.properties?.toolkits ?? {}).includes('"action"');
      }
      return await run(c);
    } finally { c.close().catch(() => {}); }
  }
  private ask = async (c: Client, toolkits: unknown[]) => {
    const a = answer(await c.callTool({ name: MANAGE, arguments: { toolkits } }, undefined, { timeout: 25_000 }));
    if (!rec(a.data) && !a.results) throw new Error(String(a.error || "Composio did not answer").slice(0, 200));
    return a;
  };

  /** Which of these apps are linked. Only reads: asking never starts a sign-in. */
  async states(apps: string[], fresh = false): Promise<Record<string, AppState>> {
    const out: Record<string, AppState> = {}, now = Date.now(), want = apps.filter(a => { const k = this.known.get(a); if (!fresh && k && now - k.at < KEEP_MS) out[a] = k.s; return !out[a]; });
    if (!want.length) return out;
    await this.with(async c => {
      // The old form would open a sign-in for every app it does not know, so there the names already asked for decide.
      if (!this.actions) { for (const a of want) out[a] = this.known.get(a)?.s ?? { state: "none", accounts: [] }; return; }
      const a = await this.ask(c, want.map(name => ({ name, action: "list" })));
      for (const app of want) { out[app] = readState(entry(a, app)); this.known.set(app, { at: now, s: out[app]! }); }
    });
    return out;
  }
  /** The page where the owner links this app, or null when it is linked already. */
  async link(app: string): Promise<string | null> {
    return this.with(async c => {
      if (this.actions && readState(entry(await this.ask(c, [{ name: app, action: "list" }]), app)).state === "connected") { this.known.delete(app); return null; }
      const a = await this.ask(c, [this.actions ? { name: app, action: "add" } : app]), url = readLink(a, app), s = readState(entry(a, app));
      this.known.delete(app);
      if (url) return url;
      if (s.state === "connected") { this.known.set(app, { at: Date.now(), s }); return null; }
      throw new Error(String(entry(a, app)?.message ?? entry(a, app)?.error ?? "Composio sent no sign-in page").slice(0, 200));
    });
  }
  /** One tool of a linked app, by its name. Throws with the app's own reason when it did not work. */
  async run(tool: string, args: object): Promise<any> {
    return this.with(async c => {
      const a = answer(await c.callTool({ name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: tool, arguments: args }], sync_response_to_workbench: false } }, undefined, { timeout: 60_000 }));
      const one = (a.data?.results ?? a.results)?.[0]?.response ?? a.data ?? a;
      if (a.successful === false || one?.successful === false) throw new Error(String(one?.error ?? a.error ?? "it did not work").slice(0, 300));
      return one?.data ?? one;
    });
  }
  async unlink(app: string): Promise<void> {
    await this.with(async c => {
      if (!this.actions) throw new Error("Remove it on composio.dev");
      const s = readState(entry(await this.ask(c, [{ name: app, action: "list" }]), app));
      for (const account_id of s.accounts) await this.ask(c, [{ name: app, action: "remove", account_id }]);
    });
    this.known.delete(app);
  }
}

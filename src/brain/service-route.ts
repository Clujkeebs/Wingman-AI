import { entry, serviceSite } from "./catalog.js";
import type { Wingman } from "./wingman.js";

export const MCP_FIRST = "Before using any service website, check its MCP tools first, including deferred tools with ToolSearch and linked apps with COMPOSIO_SEARCH_TOOLS. Use MCP whenever it can perform the step. Use the browser only for the missing capability, then return to MCP. Never switch to a website, shell or screen to bypass a refusal, missing permission or approval. If a write times out or might already have happened, verify it by reading before doing anything else. Opening a link for the owner to see is different from working on the site.";

/** One SDK run. The warm conversation serves multiple requests, so evidence expires at each task boundary. */
export class ServiceRoute {
  private checked = new Set<string>();
  private blocked = new Set<string>();
  private task?: number | null;
  constructor(private w: Wingman, private scope: string, private external = true) {}

  private resetIfNeeded() {
    if (this.scope !== "me" || this.task === this.w.warmTask) return;
    this.task = this.w.warmTask;
    this.checked.clear(); this.blocked.clear();
  }

  observed(name: string, input: any, failed = false) {
    this.resetIfNeeded();
    if (name === "ToolSearch" && !failed) {
      const query = String(input?.query ?? "").toLowerCase();
      for (const id of Object.keys(this.w.mcpAll())) {
        if (query.includes("mcp__" + id + "__") || query.split(/[^a-z0-9_-]+/).includes(id)) this.checked.add(id);
      }
    }
    if (/^mcp__composio__COMPOSIO_SEARCH_TOOLS$/i.test(name) && !failed) {
      const query = JSON.stringify(input ?? {}).toLowerCase().replace(/[^a-z0-9]/g, "");
      for (const id of this.w.linkedApps()) {
        const app = entry(id);
        if ([id, app?.name, app?.app].some(v => v && query.includes(v.toLowerCase().replace(/[^a-z0-9]/g, "")))) this.checked.add("app:" + id);
      }
    }
    for (const { id, reads } of this.w.appOf(name, input)) {
      this.checked.add((name.startsWith("mcp__composio__") ? "app:" : "") + id);
      if (failed && !reads) this.blocked.add(id);
    }
  }

  reason(input: any, fetch = false): string | undefined {
    const op = fetch ? "open" : input?.do;
    if (op === "close") return;
    const web = input?.on === "ipad" ? this.w.pad : this.w.web;
    const target = op === "open" ? input?.url : web.where(this.scope)?.url;
    if (!target) return;
    let site: URL; try { site = new URL(target); } catch { return; }
    this.resetIfNeeded();
    const direct = this.w.mcpAll(), linked = this.w.linkedApps();
    const agent = this.scope.startsWith("agent-") && this.w.agents.get(this.scope.slice(6));
    const access = agent ? this.w.appsFor(agent) : [];
    const changes = !["open", "read", "scroll", "picture"].includes(op);
    for (const id of new Set([...Object.keys(direct), ...linked])) {
      if (id === "composio" || !serviceSite(id, site)) continue;
      const use = access.find(x => x.id === id)?.use, service = entry(id)?.name ?? id;
      if (use === "off" || (changes && use === "read")) return `The owner restricted ${service}. Do not work around that on its website.`;
      if (changes && this.blocked.has(id)) return `A ${service} action was refused or may already have happened. Do not retry it here. Check the result with a read or ask the owner.`;
      if (!this.external) continue;
      const routes: [string, string][] = [];
      if (Object.hasOwn(direct, id)) routes.push([id, `ToolSearch for mcp__${id}__ tools`]);
      if (linked.includes(id) && direct.composio) routes.push(["app:" + id, `COMPOSIO_SEARCH_TOOLS for ${service}`]);
      if (!routes.length) continue;
      const missing = routes.filter(([key]) => !this.checked.has(key));
      if (missing.length) return `Check MCP first. Use ${missing.map(r => r[1]).join(" and ")}. If supported, do the work there. Only use browser for an unsupported step with mcpGap.`;
      if (fetch || !/^unsupported: .{8,180}$/i.test(input?.mcpGap ?? "") || /denied|forbidden|approval|permission|timeout|timed out|uncertain|rate limit|unauthori[sz]ed/i.test(input.mcpGap)) {
        return `Use the linked ${service} MCP. Only for a missing capability, use browser and give mcpGap as “unsupported: ” followed by the specific missing step. No fallback for denied or uncertain actions.`;
      }
    }
  }
}

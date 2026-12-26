import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { baseOptions } from "../src/brain/agent.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { Browsers } from "../src/hands/browser.js";
import { serviceSite } from "../src/brain/catalog.ts";
import { ServiceRoute } from "../src/brain/service-route.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0";
function rig(t: any) {
  const dir = mkdtempSync(join(tmpdir(), "wm-route-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) });
  t.after(() => w.kill.abort());
  const a = w.agents.create({ name: "Scout", role: "Help" });
  w.mcpAll = () => ({ github: {}, notion: {}, composio: {} });
  w.linkedApps = () => ["gmail", "sheets", "docs"];
  w.web.where = () => ({ url: "https://github.com/example/repo", title: "" });
  w.pad.where = () => ({ url: "https://mail.google.com/mail", title: "" });
  return { w, a, route: new ServiceRoute(w, "agent-scout") };
}
const gap = { mcpGap: "unsupported: inspect visual layout in the published UI" };
const site = { do: "open", url: "https://github.com/pulls" };
test("service matching respects host boundaries, subdomains, aliases and shared Google sites", () => {
  for (const [id,url,ok] of [
    ["github","api.github.com./a",true], ["github","github.com.example.org",false], ["github","example.org/?github.com",false],
    ["github","github.com@outside.example",false], ["github","somebody.github.io",false], ["notion","app.notion.so",true],
    ["docs","docs.google.com/spreadsheets/d/1",false], ["sheets","docs.google.com/spreadsheets/d/1",true],
    ["gmail","calendar.google.com",false], ["github","notgithub.com",false], ["twitter","x.com",true],
  ] as const) assert.equal(serviceSite(id,new URL("https://" + url)),ok,url);
});

test("real SDK browser and WebFetch require discovery for this service before a capability fallback", async t => {
  const { w } = rig(t), opts: any = baseOptions(w, "agent-scout");
  const browser = opts.mcpServers.wingman.instance._registeredTools.browser;
  const go = async (a: any) => (await browser.handler(a, {})).content[0].text;
  const search = (query: string) => opts.hooks.PostToolUse[0].hooks[0]({ hook_event_name: "PostToolUse", tool_name: "ToolSearch", tool_input: { query }, tool_response: {} });
  let calls = 0;
  // This test supplies its own browser transport, including on runners without Chromium.
  t.mock.getter(Browsers, "here", () => true);
  w.browse = async () => { calls++; return null; };
  assert.match(await go(site), /ToolSearch for mcp__github/);
  assert.match(await go({ do: "click", n: 1, url: "https://elsewhere.example", ...gap }), /Check MCP/);
  assert.equal((await opts.canUseTool("WebFetch", site)).behavior, "deny");
  assert.equal((await opts.hooks.PreToolUse[0].hooks[0]({ hook_event_name: "PreToolUse", tool_name: "WebFetch", tool_input: site })).hookSpecificOutput.permissionDecision, "deny");
  await search("notion"); assert.match(await go({ ...site, ...gap }), /Check MCP/);
  await search("select:mcp__github__list_issues");
  assert.match(await go(site), /missing capability/);
  assert.match(await go({ ...site, mcpGap: "unsupported: permission denied by owner" }), /No fallback/);
  assert.equal(calls, 0);
  assert.equal(await go({ ...site, ...gap }), "closed"); assert.equal(calls, 1);
  assert.equal(await go({ do: "open", url: "https://github.com.example.org" }), "closed");
  await opts.hooks.PostToolUseFailure[0].hooks[0]({ hook_event_name: "PostToolUseFailure", tool_name: "mcp__github__create_issue", tool_input: {}, error: "timed out" });
  assert.match(await go({ do: "click", n: 1, ...gap }), /Do not retry/);
  assert.equal(calls, 2);
});

test("Composio search precedes iPad use and neither refusals nor unknown writes are browser fallbacks", t => {
  const { w, route, a } = rig(t), write = { do: "press", key: "Enter", on: "ipad", ...gap };
  assert.match(route.reason(write)!, /COMPOSIO_SEARCH_TOOLS/);
  route.observed("mcp__composio__COMPOSIO_SEARCH_TOOLS", { queries: [{ use_case: "Read Gmail threads" }] });
  assert.equal(route.reason(write), undefined);
  assert.match(route.reason({ ...site, url: "https://docs.google.com/spreadsheets" })!, /Google Sheets/);
  w.setApps(a, { gmail: "read", github: "off" });
  assert.match(route.reason(write)!, /restricted/);
  assert.match(route.reason({ ...site, ...gap })!, /restricted/);
  assert.equal(route.reason({ do: "read", on: "ipad", ...gap }), undefined);
  w.setApps(a, { gmail: "all", github: "all" });
  route.observed("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_SEND_EMAIL" }] }, true);
  assert.match(route.reason(write)!, /Do not retry/);
  assert.equal(route.reason({ do: "close", on: "ipad" }), undefined);
  route.observed("mcp__github__make_payment", {}, true);
  assert.match(route.reason({ do: "card", ...gap })!, /Do not retry/);
});

test("a fresh owner task cannot reuse another task's check", t => {
  const { w } = rig(t), route = new ServiceRoute(w, "me");
  let task = 1;
  Object.defineProperty(w, "warmTask", { get: () => task });
  route.observed("ToolSearch", { query: "github" });
  assert.equal(route.reason({ ...site, ...gap }), undefined);
  task++;
  assert.match(route.reason({ ...site, ...gap })!, /Check MCP/);
});

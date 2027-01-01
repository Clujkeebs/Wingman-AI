import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { Wingman } from "../src/brain/wingman.ts";
import { ChatGPT } from "../src/core/chatgpt.ts";
import { startServer } from "../src/brain/server.ts";
import { openDb } from "../src/core/db.ts";

process.env.WINGMAN_TOKEN = "test-token";
process.env.WINGMAN_QUIET = "1";
delete process.env.TACT_MCP_URL;

// The Codex child can flush a result and a notification in the same pipe write.
// Give account/read separate visibility. A notification alone is never a login.
const cases = ["same", "early", "denied", "stale", "mixed", "duplicate", "invalid", "cancelled", "settled", "malformed"] as const;
for (const which of cases) test("native device-code ordering / "+which, async t => {
  const dataDir = mkdtempSync(join(tmpdir(), "wm-login-order-"));
  const bin = join(dataDir, "fake-codex.cjs");
  writeFileSync(bin, `#!/usr/bin/env node
if (process.argv[2] !== "app-server") process.exit(12);
const mode = "${which}";
let starts = 0, reads = 0, cancelled = false;
const emit = (...messages) => process.stdout.write(messages.map(x=>JSON.stringify(x)).join("\\n")+"\\n");
require("node:readline").createInterface({input:process.stdin}).on("line", line => {
  const {method,id,params} = JSON.parse(line);
  if (!id) return;
  const done = (loginId,success) => ({method:"account/login/completed", params:{loginId,success}});
  if (method==="initialize") return emit({id,result:{}});
  if (method==="account/read") {
    const visible = starts===1 && !cancelled && ++reads>=3 && !["invalid","denied","stale","cancelled","malformed"].includes(mode);
    return emit({id,result:{account:visible?{type:"chatgpt",planType:"plus",email:"synthetic@example.test"}:null}});
  }
  if (method==="account/login/cancel") {
    cancelled = true;
    return emit(done("first",true),{id,result:{}});
  }
  if (method!=="account/login/start" || params.type!=="chatgptDeviceCode") process.exit(13);
  const loginId = ++starts===1?"first":"second";
  const response = {id,result:{type:params.type, verificationUrl:"https://auth.openai.com/codex/device",
    loginId,userCode:mode==="invalid"?["TEST-1234"]:starts===1?"TEST-1234":"TEST-5678"}};
  if (starts>1) return emit(response,done("first",true));
  if (mode==="early") return emit(done(loginId,true),response);
  if (mode==="denied") return emit(response,done(loginId,false));
  if (mode==="malformed") return emit(response,done(loginId,"true"));
  if (mode==="stale") return emit(response,done("earlier",true));
  if (mode==="mixed") return emit(done("earlier",true),response,done(loginId,true));
  if (mode==="duplicate") return emit(response,done(loginId,true),done(loginId,false));
  emit(response,done(loginId,true));
});
`, {mode:0o700});
  const w = new Wingman({dataDir,db:openDb(":memory:")});
  w.chatgpt = new ChatGPT(dataDir,bin);
  let approvals = 0;
  w.chatgpt.onLogin = () => { approvals++; };
  const server = startServer(w,0);
  await once(server,"listening");
  t.after(()=>{server.close();w.chatgpt.close();w.db.close()});
  const base = "http://127.0.0.1:"+(server.address() as any).port+"/v1/codex/";
  const request = async (name:string) => {
    const r=await fetch(base+name,{method:name==="status"?"GET":"POST",headers:{authorization:"Bearer test-token"}});
    assert.equal(r.status,200);
    assert.equal(r.headers.get("cache-control"),"no-store");
    const body = await r.json() as Record<string,unknown>;
    assert.doesNotMatch(JSON.stringify(body),/example\.test|loginId|verificationUrl/);
    assert.equal(w.settings().use,false);
    assert.equal(w.settings().active,false);
    return body;
  };
  const start = await request("login");
  const check = await request("status");
  const state = (v:Record<string,unknown>) => v.connected?"connected":v.verifying?"verifying":v.message?"error":v.userCode?"code":"absent";
  console.log("ORDER", JSON.stringify({which,start:state(start),check:state(check),approvals}));
  assert.equal(start.connected,false);
  if (which==="invalid" || which==="denied") {
    assert.equal(approvals,0);
    assert.equal(start.userCode,undefined);
    assert.equal(check.userCode,undefined);
    assert.match(String(check.message),which==="denied"?/device code login/i:/couldn.t start Codex/i);
    return;
  }
  if (which==="stale" || which==="malformed") {
    assert.equal(approvals,0);
    assert.deepEqual(check,{connected:false,userCode:"TEST-1234"});
  } else {
    assert.equal(approvals,1);
    assert.deepEqual(check,{connected:false,verifying:true});
  }
  if (which==="settled") {
    // A cancel cannot undo approval already accepted by the other service.
    // Report a real later read truthfully without ever selecting the account.
    assert.deepEqual(await request("cancel"),{connected:false});
    assert.deepEqual(await request("status"),{connected:true,plan:"plus"});
    assert.equal(approvals,1);
  } else if (which==="cancelled" || which==="stale" || which==="malformed") {
    assert.deepEqual(await request("cancel"),{connected:false});
    assert.deepEqual(await request("login"),{connected:false,userCode:"TEST-5678"});
    assert.deepEqual(await request("status"),{connected:false,userCode:"TEST-5678"});
    assert.equal(approvals,which==="cancelled"?1:0);
  } else {
    assert.deepEqual(await request("login"),{connected:false,verifying:true});
    assert.deepEqual(await request("status"),{connected:true,plan:"plus"});
    assert.equal(approvals,1);
  }
});

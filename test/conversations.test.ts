import { test } from "node:test";
import { createHmac, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { lineConfig, Phone, Meeting, meetingLink } from "../src/brain/calls.ts";
import { openDb } from "../src/core/db.ts";

test("meeting invites are explicit, single and nonrecording, and leave survives a restart", async () => {
  const db = openDb(":memory:"), id = randomUUID(), seen: any[] = [];
  const fake: typeof fetch = async (url, options) => {
    assert.equal(options?.redirect, "error");
    seen.push([String(url), options?.body ? JSON.parse(String(options.body)) : null]);
    return Response.json({id, status_changes:[{code:seen.length > 4 ? "done" : "in_call_not_recording"}]});
  };
  const m = new Meeting(db, "example", fake), url = "https://meet.google.com/abc-defg-hij";
  for (const invalid of ["https://meet.google.com.example/abc-defg-hij", "https://other@zoom.us/j/123456789", "https://127.0.0.1", "http://zoom.us/j/123456789"]) assert.equal(meetingLink(invalid), false);
  await assert.rejects(m.perform({action:"join",url}));
  assert.equal(seen.length, 0);
  const join = {action:"join",url,approved:true};
  await m.perform(join);
  assert.equal(seen[0][1].recording_config, null);
  assert.equal(seen[0][1].meeting_url, url);
  await assert.rejects(m.perform(join));
  assert.equal((await m.status()).active, true);
  await m.perform({action:"message",text:"Hello"});
  assert.deepEqual(seen[2][1], {to:"everyone",message:"Hello"});
  const after = new Meeting(db,"example",fake);
  await after.perform({action:"leave"});
  assert.ok(seen[3][0].endsWith(id+"/leave_call/"));
  assert.equal((await after.status()).active, false);
  await assert.rejects(after.perform({action:"message",text:"too late"}));
  db.close();
});

test("phone checks signed callbacks, number, one-time turn, PIN and escapes spoken answers", async () => {
  const c = { from:"+12025550100", to:"+12025550101", pin:"123456", token:"fixture".repeat(5), url:"https://example.org/voice/incoming" };
  assert.equal(lineConfig({}), null);
  let turns = 0;
  const line = new Phone(c, async () => { turns++; return "R&D </Say><Dial>555</Dial>"; });
  const start = "/voice/incoming", fields = {From:c.from, To:c.to, CallSid:"CA"+"a".repeat(32)};
  const send = (path: string, extra: Record<string,string> = {}) => {
    const data = {...fields,...extra};
    const sig = createHmac("sha1",c.token).update("https://example.org"+path+Object.entries(data).sort().flat().join("")).digest("base64");
    return line.receive(path,new URLSearchParams(data).toString(),sig);
  };
  const next = (r: string|null) => new URL(r!.match(/action="([^"]+)"/)![1]!).pathname;
  assert.equal(await line.receive(start,"","bad"),null);
  assert.equal(await send(start,{From:c.to}),null);
  const bad = next(await send(start));
  assert.match((await send(bad,{Digits:"123457"}))!,/Hangup/);
  fields.CallSid = "CA"+"c".repeat(32);
  const code = next(await send(start)), first = next(await send(code,{Digits:c.pin}));
  assert.equal(turns,0);
  const result = await send(first,{SpeechResult:"hello"});
  assert.match(result!, /R&amp;D &lt;\/Say/);
  assert.doesNotMatch(result!, /<Dial>/);
  assert.equal(await send(first,{SpeechResult:"hello"}),null);
  assert.equal(turns,1);
});

test("a lost join response cannot trigger a second paid bot on retry", async () => {
  const db = openDb(":memory:");
  let sent = 0;
  const fake: typeof fetch = async () => { sent++; throw new Error("timeout"); };
  const action = {action:"join",url:"https://us01.zoom.us/j/123456789",approved:true};
  await assert.rejects(new Meeting(db,"example",fake).perform(action));
  const again = new Meeting(db,"example",fake);
  await assert.rejects(again.perform(action));
  assert.equal(sent, 1);
  assert.match((await again.status()).status, /check_recall/);
  db.close();
});

test("a phone or meeting credential cannot appear in log output", async () => {
  const { redact } = await import("../src/core/redact.ts");
  assert.doesNotMatch(redact('WINGMAN_PHONE_PIN=8675309 "WINGMAN_RECALL_KEY":"example-credential" WINGMAN_PHONE_TOKEN=example'), /8675309|example/);
});

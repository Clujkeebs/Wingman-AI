// A call or a text by the name they say: ready at once, with the last tap theirs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { fits, reach } from "../src/core/reach.ts";
import { route } from "../src/core/router.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
test("who is meant, and what a model has to put into words first", () => {
  const yes: [string, string, string, string][] = [["call Nate", "call", "Nate", ""], ["can you call my mom please", "call", "mom", ""], ["give Dana a call", "call", "Dana", ""], ["call Nate on FaceTime", "facetime", "Nate", ""], ["FaceTime Lena", "facetime", "Lena", ""], ["call 617 555 0199", "call", "6175550199", ""], ["call Nate back", "call", "Nate", ""], ["FaceTime audio Nate", "facetime", "Nate", ""], ["Call: Nate Alvarez", "call", "Nate Alvarez", ""], ["text Nate I'm on my way", "text", "Nate", "I'm on my way"], ["Text Nate Alvarez I'm late.", "text", "Nate Alvarez", "I'm late"], ["text Dana that the Luka is sold", "text", "Dana", "The Luka is sold"], ["text dad: dinner at 7?", "text", "dad", "Dinner at 7?"], ["text Nate Good luck today", "text", "Nate", "Good luck today"]];
  for (const [q, how, who, words] of yes) assert.deepEqual(reach(q), { how, who, words }, q);
  for (const q of ["call it a day", "call an uber", "call me when it's done", "call back", "call customer support", "call Nate and tell him I'm late", "text my mom I love her", "text Lena if she's coming", "text Nate to bring milk", "text everyone that the show is off", "text this to Nate", "text Lena and Nate that we're here", "tell Nate I'm late", "call", "text Nate the address", "what do you call a baby goat", "call Nate later", "phone case ideas"]) assert.equal(reach(q), null, q);
  assert.equal(route("call Scout", { reach: true, agents: [{ slug: "scout", name: "Scout" }] }).lane === "reach", false, "an agent has no phone"); assert.notEqual(route("call Nate", {}).lane, "reach");
  const all = [{ name: "Nathan Cole" }, { name: "Nate Alvarez" }, { name: "Anna Nate" }]; assert.deepEqual(fits("nate", all).map(p => p.name), ["Nate Alvarez"]); assert.equal(fits("alvarez", all)[0]!.name, "Nate Alvarez");
});
test("it opens filled in, asks which one when there are two, and leaves the rest to a model", async () => {
  const d = mkdtempSync(join(tmpdir(), "wm-reach-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), opened: string[][] = [], cards: any[] = []; let models = 0, how = "opened", book: any[] = [{ name: "Nate Alvarez", phones: ["(617) 555-0142"], emails: [] }]; w.quick = async () => { models++; return { say: "model", ok: true, tokens: 0, model: "x" }; }; w.on((e: any) => { if (e.type === "card") cards.push(e.card); });
  w.canDo({}, "ipad", ["open", "contacts"], (o: any) => setTimeout(() => { if (o.do === "open") opened.push(o.args.urls); w.answered(o.id, true, o.do === "open" ? { how, url: o.args.urls[0] } : book); }));
  assert.equal((await w.handle("Call Nate")).say, "Tap Call to ring Nate Alvarez."); assert.deepEqual(opened.at(-1), ["tel:6175550142", "facetime-audio:6175550142"]); assert.equal((await w.handle("text Nate I'm on my way")).say, "Your text to Nate Alvarez is ready. Tap Send."); assert.deepEqual(opened.at(-1), ["sms:6175550142&body=I'm%20on%20my%20way"]);
  how = "none"; assert.match((await w.handle("call Nate")).say, /can't make calls\. The number is \(617\) 555-0142/); how = "waits"; assert.match((await w.handle("call Nate")).say, /Tap the note/); how = "opened";
  book = [{ name: "Nate Alvarez", phones: ["1234567"], emails: [] }, { name: "Nate Brown", phones: ["7654321"], emails: [] }]; assert.equal((await w.handle("call nate")).say, "Which Nate?"); assert.equal(cards.at(-1).button, "Call"); assert.equal(models, 0); assert.equal((await w.handle("Call: Nate Brown")).say, "Tap Call to ring Nate Brown."); book = []; await w.handle("call the landlord"); assert.equal(models, 1, "it may know who that is");
});

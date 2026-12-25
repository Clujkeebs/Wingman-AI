// What is written for them stands on a card, whole and ready to copy, and an older app gets it as a file.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildServers } from "../src/brain/agent.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { openDb } from "../src/core/db.ts";

function rig() {
  const dir = mkdtempSync(join(tmpdir(), "wwr-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }) as any, seen: any[] = []; w.on((e: any) => { if (e.type === "card") seen.push(e.card); });
  const t = (buildServers(w, "me", { on: false }) as any).wingman.instance._registeredTools.show; return { w, seen, show: async (card: object) => (await t.handler({ card }, {})).content[0].text as string };
}

test("a written text is a card to copy, in plain text", async () => {
  const { w, seen, show } = rig(); w.canDo({}, "ipad", ["open", "texts"], () => {});
  assert.match(await show({ kind: "text", title: "Your listing", text: "# Charizard 4/102\n\n**Condition:** [condition]\n* Ships with tracking\n5 * 3 = 15" }), /button to copy it/);
  assert.deepEqual(seen, [{ kind: "text", title: "Your listing", text: "Charizard 4/102\n\nCondition: [condition]\n- Ships with tracking\n5 * 3 = 15" }]);
});
test("an app that can't draw it yet gets a file, also while it is closed", async () => {
  const { w, seen, show } = rig(), app = {}; w.canDo(app, "ipad", ["open"], () => {});
  assert.match(await show({ kind: "text", title: "A letter: to the landlord!", text: "Dear landlord" }), /handed over as a file/); assert.equal(seen[0].kind, "file"); const f = w.shelf.open(seen[0].id); assert.equal(f.name, "A letter to the landlord.txt"); assert.equal(readFileSync(f.path, "utf8"), "Dear landlord");
  w.cantDo(app); await show({ kind: "text", text: "Hello" }); assert.equal(seen[1].kind, "file"); assert.equal(w.shelf.open(seen[1].id).name, "Text.txt");
  const now = {}; w.canDo(now, "ipad", ["open", "texts"], () => {}); w.cantDo(now); await show({ kind: "text", text: "Hello" }); assert.equal(seen[2].kind, "text", "the new one was there last");
});

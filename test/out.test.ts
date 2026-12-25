// What goes to Apple's print, sign and share sheets, and the signed copy that comes back.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { onPaper } from "../src/brain/out.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { openDb } from "../src/core/db.ts";

test("words on paper are words: nothing in them loads or runs", () => {
  const h = onPaper("# To pack\n- **Boots**\n- [ ] Hat <script>alert(1)</script>\n\n1. First\n2) Second\nSee [the page](https://example.com/a)", "Boston & back");
  assert.match(h, /<h1 [^>]*>Boston &amp; back<\/h1><h2>To pack<\/h2><ul><li><b>Boots<\/b><\/li><li>Hat &lt;script&gt;alert\(1\)&lt;\/script&gt;<\/li><\/ul><ol><li>First<\/li><li>Second<\/li><\/ol><p>See the page \(https:\/\/example\.com\/a\)<\/p>/); assert.doesNotMatch(h, /<(?:script|img|a|iframe)\b/);
});
test("a file waits for the device under a ticket, and the signed copy lies next to it", async () => {
  const d = mkdtempSync(join(tmpdir(), "wou-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), got: any[] = [], pdf = Buffer.from("%PDF-1.4 contract"); w.shelf.take("Contract.pdf", pdf, true); w.shelf.take("Sales.csv", Buffer.from("a,b"), true);
  await assert.rejects(() => w.out.hand("print", { file: "Contract.pdf" }), /isn't open/); w.canDo({}, "ipad", ["open"], () => {}); await assert.rejects(() => w.out.hand("print", { file: "Contract.pdf" }), /too old/);
  w.canDo({}, "ipad", ["open", "out"], (o: any) => { got.push(o.args); setTimeout(() => w.answered(o.id, true, "shown"), 1); });
  assert.match(await w.out.hand("sign", { file: "Contract.pdf" }), /open to sign/); const t = got[0].ticket; assert.deepEqual(got[0].names, ["Contract.pdf"]); assert.equal(w.out.get(t, 0).data.toString(), pdf.toString()); assert.equal(w.out.get(t, 1), null); assert.equal(w.out.get("other", 0), null);
  assert.equal(w.out.signed(t, 0, Buffer.from("%PDF-1.4 with a name")), "Contract signed.pdf"); assert.equal(w.out.signed(t, 5, pdf), null); assert.deepEqual(w.shelf.list().map((f: any) => f.name).sort(), ["Contract signed.pdf", "Contract.pdf", "Sales.csv"]);
  const real = Date.now; Date.now = () => real() + 3 * 3_600_000; try { await w.out.hand("print", { text: "x" }); assert.equal(w.out.signed(t, 0, Buffer.from("%PDF late")), "Contract signed.pdf"); } finally { Date.now = real; } // called away with the pen in their hand
  await assert.rejects(() => w.out.hand("sign", { file: "Sales.csv" }), /only a PDF/); await assert.rejects(() => w.out.hand("print", {}), /say what/); await w.out.hand("print", { text: "- Milk", title: "Groceries" }); assert.match(got.at(-1).html, /<li>Milk<\/li>/); assert.deepEqual(got.at(-1).names, []);
});

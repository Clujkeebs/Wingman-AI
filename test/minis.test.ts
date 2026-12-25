// The owner's small apps: a description in, a working app out, and every number worked out here and never by a model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/core/db.ts";
import { checkMini, formula, Minis } from "../src/core/minis.ts";

const CARDS = { title: "Card inventory", icon: "shippingbox", one: "card", fields: [
  { key: "name", label: "Card", type: "text", need: true }, { key: "paid", label: "Paid", type: "money" }, { key: "price", label: "Sold for", type: "money" }, { key: "fees", label: "Fees", type: "money", sum: "price > 0 ? round(price * 0.13 + 0.3, 2) : 0" },
  { key: "profit", label: "Profit", type: "money", sum: "sold ? price - paid - fees : 0" }, { key: "sold", label: "Sold", type: "check" }, { key: "shipped", label: "Shipped", type: "check" }, { key: "day", label: "Bought", type: "date", start: "today" }, { key: "state", label: "Condition", type: "choice", options: ["Mint", "Played"], start: "Mint" }],
  totals: [{ label: "Stock value", sum: "sum(paid, !sold)", type: "money" }, { label: "Profit", sum: "sum(profit)", type: "money" }, { label: "To ship", sum: "count(sold && !shipped)" }, { label: "This month", sum: "count(month(day) == month(today()))" }],
  show: { title: "name", under: ["state", "day"], value: "profit", done: "shipped", sort: "day", down: true } };
const rig = () => new Minis(openDb(":memory:"), () => "2026-12-24");

test("sums: order, brackets, conditions, dates and totals", () => {
  const f = (s: string, d: any = {}) => formula(s, new Set(["a", "b", "s", "d"]), false)({ field: k => d[k] ?? "", today: "2026-12-24" });
  assert.equal(f("2 + 3 * 4"), 14); assert.equal(f("(2 + 3) * -4"), -20); assert.equal(f("a / b", { a: 10, b: 0 }), 0, "never infinity"); assert.equal(f("a - b", { a: "$1,200.50", b: "200" }), 1000.5);
  assert.equal(f('s == "SOLD" ? 1 : 2', { s: "sold" }), 1); assert.equal(f("!a && b >= 2 || false", { a: 0, b: 2 }), true); assert.equal(f("days(d, today())", { d: "2026-12-20" }), 4); assert.equal(f("round(10 / 3, 2)"), 3.33); assert.equal(f("max(a, 5)", { a: 7 }), 7);
  for (const bad of ["a +", "nope * 2", "a ** 2", "process.exit()", "constructor", "a; b", "eval(a)", "(a", ""]) assert.throws(() => f(bad), Error, bad);
  assert.throws(() => formula("a + 1", new Set(["a"]), true), /inside sum/);
});

test("an app from a description: add, change, find, totals, and a change of the app that keeps the entries", () => {
  const m = rig(); let a = m.save(CARDS); assert.equal(a.slug, "card-inventory");
  m.add(a, { name: "Charizard", paid: "40", state: "mint" }); m.add(a, { Card: "Blastoise", paid: 12.5, state: "Played" }); m.add(a, { name: "Pikachu", paid: 3 });
  const row = m.match(a, "the charizard")[0]!; assert.equal(row.data.day, "2026-12-24"); assert.equal(row.data.state, "Mint");
  m.set(a, row.id, { sold: true, price: "80" }); a = m.get(a.slug)!;
  const v = m.view(a); assert.deepEqual(v.totals.map(t => t.value), [15.5, 29.3, 1, 3]); assert.equal(v.rows!.find(r => r.id === row.id)!.data.profit, 29.3);
  assert.throws(() => m.add(a, { paid: 3 }), /Card is missing/); assert.throws(() => m.add(a, { name: "x", colour: 1 }), /has no field colour/); assert.throws(() => m.set(a, row.id, { paid: "lots" }), /has to be a number/); assert.throws(() => m.set(a, row.id, { state: "Burnt" }), /one of Mint, Played/);
  assert.equal(m.set(a, row.id, { profit: 999 } as any).data.profit, 29.3, "nobody writes over a sum");
  const wider = m.save({ ...CARDS, fields: [...CARDS.fields, { key: "grade", label: "Grade", type: "number" }] }); assert.equal(wider.slug, a.slug); assert.equal(wider.rows, 3); assert.ok(wider.undo); assert.equal(m.undo(a.slug).spec.fields.length, CARDS.fields.length);
  assert.equal(m.find("my cards")?.slug ?? m.find("card inventory")!.slug, "card-inventory"); m.drop(a, row.id); assert.equal(m.get(a.slug)!.rows, 2); m.remove(a.slug); assert.equal(m.list().length, 0);
});

test("an app from somebody else comes in new, empty and checked", () => {
  const m = new Minis(openDb(":memory:"), () => "2026-12-24"), a = m.save(CARDS); m.add(a, { name: "Mew", paid: 5 });
  const b = m.bring(JSON.parse(JSON.stringify(a.spec))); assert.notEqual(b.slug, a.slug); assert.equal(b.spec.title, `${CARDS.title} 2`); assert.equal(b.rows, 0); assert.equal(m.get(a.slug)!.rows, 1, "the owner's own is untouched");
  assert.throws(() => m.bring({ ...CARDS, onOpen: "fetch('https://evil.example')" })); assert.throws(() => m.bring({ ...CARDS, totals: [{ label: "x", sum: "process.exit()" }] }));
});

test("what cannot work is refused in words a model can act on", () => {
  assert.throws(() => checkMini({ ...CARDS, totals: [{ label: "x", sum: "sum(cost)" }] }), /there is no field cost/);
  assert.throws(() => checkMini({ ...CARDS, show: { title: "nome" } }), /there is no field nome/); assert.throws(() => checkMini({ ...CARDS, show: { title: "name", done: "name" } }), /check field/);
  assert.throws(() => checkMini({ ...CARDS, fields: [...CARDS.fields, CARDS.fields[0]] }), /same key/); assert.throws(() => checkMini({ title: "x" }), /fields/);
});

test("every entry as a spreadsheet, sums worked out, and no entry becomes a formula", () => {
  const m = rig(), a = m.save({ title: "Sales", one: "card", fields: [{ key: "name", label: "Name", type: "text", need: true }, { key: "paid", label: "Paid", type: "money" }, { key: "sold", label: "Sold for", type: "money" }, { key: "gain", label: "Gain", type: "money", sum: "sold - paid" }, { key: "gone", label: "Shipped", type: "check" }], show: { title: "name" } });
  m.add(a, { name: 'Mew, "promo"', paid: 5, sold: 12.5, gone: true }); m.add(a, { name: "=HYPERLINK(1)", paid: 3 });
  assert.equal(m.sheet(m.get("sales")!), "\ufeffName,Paid,Sold for,Gain,Shipped\r\n\"Mew, \"\"promo\"\"\",5,12.5,7.5,Yes\r\n'=HYPERLINK(1),3,,-3,No\r\n");
});

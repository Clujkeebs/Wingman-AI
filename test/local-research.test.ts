import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as source from "../src/core/mini.ts";

const app = runInNewContext(readFileSync("ios/Wingman/Local/mini.js", "utf8") + "\n;Mini") as typeof source;
for (const [label, m] of [["source", source], ["app bundle", app]] as const) {
  test(label + " routes questions before any generated tool plan", () => {
    for (const text of ["Can i make money in NFTs.", "Can I make money selling art?", "Can I lose money trading stocks?"]) {
      assert.equal(m.first(text, Date.UTC(2026,11,28), "UTC"), null);
      assert.equal(m.conversation(text), "question");
    }
    for (const text of ["How much is bitcoin today?", "Search the internet for recent auctions", "Look up recent NFT sales"]) {
      assert.equal(m.conversation(text), "lookup");
    }
    for (const text of ["Buy an NFT", "Send my wallet address", "Can you check my account?", "Stop everything"]) {
      assert.equal(m.conversation(text), "other");
    }
  });
  test(label + " editable query suggestions draw from this question only and preserve acronyms", () => {
    assert.equal(m.topic("Can i make money in NFTs."), "NFTs");
    assert.equal(m.topic("Can I make money writing songs?"), "writing songs");
    assert.equal(m.topic("What's the latest on lunar missions?"), "lunar missions");
    assert.equal(m.topic("Search the web for C++ basics"), "C++ basics");
    assert.equal(m.topic("How does Wi-Fi work?"), "Wi-Fi");
    assert.equal(m.topic("What is the price of ETH today?"), "ETH");
    assert.equal(m.topic("Look up the latest news about urban farming."), "urban farming");
    for (const s of ["", "How about it?", "And today?", "What about that?", "x".repeat(1024)]) assert.equal(m.topic(s), "");
  });
  test(label + " article excerpts are bounded, deduplicated, inert and traceable to fixed page IDs", () => {
    const hits = m.references("reference", {pages: [
      {id:41,title:"Tokens",excerpt:'A <span class="searchmatch">token</span> &amp; its contract.'},
      {id:41,title:"Repeated",excerpt:"duplicate"}, {id:-8,title:"Bad",excerpt:"x"},
      {id:1,title:"Empty",excerpt:"  "}, {id:27,title:"History",excerpt:"x".repeat(3000)}]});
    assert.ok(hits);
    assert.equal(hits.length, 2);
    assert.equal(hits[0].url, "https://en.wikipedia.org/?curid=41");
    assert.equal(hits[0].detail, "A token & its contract.");
    assert.ok(hits[1].detail.length <= 480);
    assert.equal(m.references("reference", {pages: []}).length,0);
    assert.equal(m.references("reference", {error: "timeout"}), null);
  });
  test(label + " news headlines only, unsafe source links and redirected credentials rejected", () => {
    const urls = ["javascript:alert(1)","https://x@example.org/a","https://localhost/a","https://127.0.0.1/a",
      "https://192.168.1.1/a","https://intranet.local/a","https://unsafe.example\\@other.test/a","file:///private/data","http://news.test/x",
      "https://news.example/a","https://news.example/a"];
    const news = m.references("news", {articles: urls.map(url=>({url,title:"Auction closes",seendate:"20261201T132000Z"}))});
    assert.ok(news);
    assert.equal(news.length,1);
    assert.equal(news[0].url,"https://news.example/a");
    assert.equal(news[0].detail,"Indexed 2026-12-01 UTC");
    assert.equal(m.references("news", {articles: [null, {}, {title: "missing URL"}]})?.length,0);
    assert.equal(m.references("news", {pages:[]}),null);
  });
}

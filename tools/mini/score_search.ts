// Compare the displayed first source, on questions which can actually reach
// the lookup UI through Mini's deterministic first pass (no generated plans).
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as source from "../../src/core/mini.ts";
import assert from "node:assert/strict";

const app = runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8") + ";Mini") as typeof source;
const rows = JSON.parse(readFileSync(process.argv[2],"utf8")) as Record<string,string[]>;
const evaluated = Object.entries(rows).flatMap(([expected, questions]) => questions.map(text => {
  const first = source.first(text, 1798416000000, "UTC");
  const kind = source.conversation(text);
  const reachable = first === null && kind !== "other" && !source.privateTerms(text);
  const initial = kind === "lookup" ? "news" : "reference";
  const suggestion = source.preferredSource(text);
  assert.equal(suggestion, app.preferredSource(text),text);
  const final = suggestion ?? initial;
  return {text,expected,reachable,first:first?.do ?? "",kind,initial,suggestion,final};
}));
const relevant = evaluated.filter(r=>r.reachable);
function score(items: typeof relevant) {
  return {
    n: items.length,
    before: items.filter(r => r.initial===r.expected).length,
    after: items.filter(r => r.final===r.expected).length,
    helped: items.filter(r => r.final===r.expected && r.initial!==r.expected).length,
    hurt: items.filter(r => r.final!==r.expected && r.initial===r.expected).length,
    suggested:items.filter(r => r.suggestion).length,
    wrongSuggestions:items.filter(r=>r.suggestion && r.suggestion!==r.expected).length,
    abstained: items.filter(r=>!r.suggestion).length
  };
}
console.log(JSON.stringify({total: evaluated.length,unreachable: evaluated.length-relevant.length,reachable:score(relevant),
  classes: Object.fromEntries(Object.keys(rows).map(x=>[x,score(relevant.filter(r=>r.expected===x))])),evaluated},null,2));

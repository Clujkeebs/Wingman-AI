// Local sample state only. No account, stored drafts, network actions or device capabilities.
import { bird } from "./flock.js";
import { h } from "./dom.js";

import { companion } from "./sample.js";
const picked = companion();
const team = [
  ["Rosa", picked.shape, picked.kin, "Plan a trip", "Find a way to Montreal for under $100.", "The morning train arrives at 3 PM and costs $79. The flight is $164. Want me to add the train to your plan?", "Add the train", "Added the $79 train to your sample itinerary. No ticket purchased."],
  ["Scout", "toucan", "cobalt", "Watch prices", "Keep an eye on the blue bike.", "I checked ten shops. The best price is $419, down $30 this week. Should I let you know when it falls below $400?", "Yes, watch it", "Watching for a price below $400 in this sample."],
  ["Posy", "pelican", "lagoon", "Sort mail", "Which messages need an answer?", "The venue asked for a headcount. I found 14 confirmed guests on your list. Would you like a draft?", "Write a draft", "Draft · Hi! We have 14 confirmed guests for Friday. Thanks for checking in."]
];
const root = document.querySelector("#samples"), done = new Set();
function show(selected, focus = "choice") {
  const list = h("nav", { "aria-label": "Sample agents" });
  const pane = h("section", { "aria-live": "polite" });
  for (const row of team) {
    const [name, shape, colour, role, request, answer, action, result] = row;
    const face = h("span");
    face.innerHTML = bird(shape, colour, {size: 48});
    list.append(h("button", { onclick: () => show(row), "aria-pressed": String(row === selected) }, face, h("span", {}, name, h("small", {}, role))));
    if (row === selected) pane.append(h("h2", {}, name), h("p", {class:"mine"}, request), h("p", {}, answer),
      done.has(row) ? h("p", {class:"result"}, result) : h("button", {class:"pill dark", onclick: () => { done.add(row); show(row, "result"); }}, action));
  }
  list.append(h("button", {onclick: () => show(null), "aria-pressed": String(!selected)}, "Board · " + done.size + " of 3"));
  if (!selected) {
    pane.append(h("h2", {}, "Team board"));
    for (const row of team) pane.append(h("button", {onclick: () => show(row)}, row[0] + " · " + (done.has(row) ? row[7] : "Needs your answer")));
    pane.append(h("button", {class:"pill", onclick: () => {done.clear(); show(team[0]);}}, "Reset sample"));
  }
  root.replaceChildren(list, pane);
  if (focus === "result") {
    const result = pane.querySelector(".result");
    result.tabIndex = -1;
    result.focus();
  } else if (focus === "choice") list.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
}
show(team[0], null);

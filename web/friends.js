// In the settings: your own link for friends, and for whoever runs the server the partners: who asks, who is one, what they get and what is owed.
// What strangers wrote is shown as text and nothing else.
import { api, S } from "./api.js";
import { copy } from "./cards.js";
import { h, icon, moment, sure } from "./dom.js";
import { dim, load, page, part, SETTINGS, tryIt } from "./page.js";
import { note } from "./talk.js";

const n = (x, one, many) => `${x.toLocaleString()} ${x === 1 ? one : many}`, FRIENDS = { kind: "friends" };
const came = f => `${n(f.visits, "visit", "visits")}, ${f.asked.toLocaleString()} asked for a place`;
const linkBox = (url, words) => h("div", { class: "box" }, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, url.replace(/^https?:\/\//, "")), h("small", {}, words)), h("button", { class: "pill quiet", type: "button", onclick: e => copy(url, e.currentTarget) }, "Copy")));
const change = (body, again, say) => tryIt(async () => { const r = await api("/v1/referrals/admin", { body }); if (say) note(say); again(r); });
const STATE = { asked: "Wants to be a partner", yes: "Partner", no: "You said no", stopped: "Ended", left: "Left" };

function friends(_r, act) {
  return page(S.guest ? "Friends" : "Friends and partners", act, SETTINGS, load("/v1/referrals", v => [linkBox(v.link, came(v)), dim("Whoever asks for early access through your link starts a week sooner. You see how many came, never who."), h("p", {}, h("a", { href: v.page, target: "_blank", rel: "noopener" }, "How it counts"))]),
    S.guest ? null : load("/v1/referrals/admin", function draw(v, again) {
      const share = h("button", { class: "line", type: "button", onclick: () => act.room({ kind: "share" }) }, h("span", { class: "w" }, h("b", {}, "What partners get"), h("small", {}, v.share ? `${v.share.percent} percent, for ${n(v.share.months, "month", "months")}` : "Nothing is set, so nothing is paid")), icon("next", 16));
      const line = p => h("li", {}, h("button", { class: "line", type: "button", onclick: () => act.room({ kind: "partner", id: p.id }) }, h("span", { class: "w" }, h("b", {}, p.name), h("small", { class: p.state === "asked" ? "asks" : "" }, p.state === "yes" || p.state === "stopped" ? `${p.state === "stopped" ? "Ended. " : ""}${came(p)}` : STATE[p.state])), p.open ? h("span", { class: "side" }, p.owed) : null, icon("next", 16)));
      const l = v.partners.filter(p => p.state !== "no");
      return [part("Partners", h("div", { class: "box" }, share, l.length ? h("ul", { class: "rows" }, l.map(line)) : null)), l.length ? null : dim("Nobody has asked yet. The form is on the public page, under Partners."),
        v.friends.length ? part("Links that brought somebody", h("div", { class: "box" }, h("ul", { class: "rows" }, v.friends.slice(0, 20).map(f => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, f.name), h("small", { class: f.off ? "bad" : "" }, f.off ? "Counts nothing any more" : came(f))), f.name === "You" ? null : h("button", { class: "pill quiet", type: "button", onclick: () => change({ do: f.off ? "count" : "cut", id: f.id }, again) }, f.off ? "Count again" : "Don’t count"))))))) : null];
    }));
}
/** One of them: what they wrote, yes or no, and the money. */
function partner({ id }, act) {
  return page("Partner", act, FRIENDS, load("/v1/referrals/admin", (v, again) => {
    const p = v.partners.find(x => x.id === id); if (!p) return dim("That partner is gone."); const go = (body, say) => change({ ...body, id }, again, say), yes = p.state === "yes" || p.state === "stopped", mark = crypto.randomUUID();
    const amount = h("input", { inputmode: "decimal", placeholder: "0.00", "aria-label": `Amount in ${v.currency}`, required: true }), words = h("input", { placeholder: "What for (they see it)", "aria-label": "What for", maxlength: "200" }), kind = h("select", { "aria-label": "What it is" }, p.agreed ? h("option", { value: "earned" }, `Their people paid (${p.agreed.percent} percent of it is theirs)`) : null, p.open > 0 ? h("option", { value: "paid" }, "I paid them") : null, h("option", { value: "correct" }, "Put something right (+ or -)"));
    return [h("div", { class: "box" }, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, p.name), h("small", {}, `${STATE[p.state]}, asked ${moment(p.made)}`)))), p.odd ? h("p", { class: "bad" }, "Something in this text reads like orders to an AI. It’s only text here.") : null,
      p.how ? h("div", { class: "box" }, h("div", { class: "line" }, h("span", { class: "w" }, h("small", {}, "Email"), h("b", {}, p.email))), h("div", { class: "line" }, h("span", { class: "w" }, h("small", {}, "Where"), h("b", {}, p.place))), h("div", { class: "line" }, h("span", { class: "w" }, h("small", {}, "In their words"), h("span", {}, p.how)))) : null,
      p.state === "asked" ? h("div", { class: "row wrap" }, h("button", { class: "pill main", type: "button", onclick: () => go({ do: "yes" }, `${p.name} is a partner now.`) }, "Say yes"), h("button", { class: "pill", type: "button", onclick: () => go({ do: "no" }) }, "Say no")) : null, p.state === "asked" ? dim("They see your answer on their own page. Wingman sends them nothing.") : null,
      p.link ? linkBox(p.link, `${came(p)}. In 30 days: ${came(p.month)}`) : null,
      yes || p.lines.length ? part("Money", h("div", { class: "box" }, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, "Open"), h("small", {}, p.agreed ? `They agreed to ${p.agreed.percent} percent for ${n(p.agreed.months, "month", "months")}` : v.share ? "They haven’t agreed to the share yet" : "No share is set")), h("span", { class: "side" }, p.owed)), p.lines.length ? h("ul", { class: "rows" }, p.lines.map(l => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, { earned: "Earned", paid: "Paid", correct: "Put right" }[l.kind]), h("small", {}, [new Date(l.at).toLocaleDateString(), l.note].filter(Boolean).join(", "))), h("span", { class: "side" }, l.said))))) : null)) : null,
      yes ? h("details", { class: "others" }, h("summary", {}, "Write a line", icon("down", 16)), h("form", { class: "entry", onsubmit: e => { e.preventDefault(); void go({ do: kind.value, amount: amount.value.trim().replace(",", "."), note: words.value, mark }, "Written down."); } }, kind, amount, words, h("button", { class: "pill main quiet", type: "submit" }, "Write it down")), dim("Lines are never changed. A mistake is put right with another one. Wingman moves no money.")) : null,
      p.state === "yes" ? sure("close", "End it", "Their link counts nothing any more. What is open stays open.", "End it", () => go({ do: "stop" })) : null, p.state !== "yes" && p.state !== "left" ? sure("bin", "Remove", p.lines.length ? "What they wrote is deleted. The lines about money stay without a name." : "Everything about them is deleted.", "Remove", () => go({ do: "remove" })) : null];
  }));
}
function share(_r, act) {
  return page("What partners get", act, FRIENDS, load("/v1/referrals/admin", (v, again) => {
    const percent = h("input", { type: "number", min: "0.1", max: "90", step: "0.1", value: v.share?.percent ?? "", placeholder: "Percent", "aria-label": "Percent" }), months = h("input", { type: "number", min: "1", max: "60", value: v.share?.months ?? 12, "aria-label": "For how many months" }), money = h("input", { value: v.currency, maxlength: "3", "aria-label": "Currency", autocapitalize: "characters" });
    return [dim("A percentage of what the people pay who came through a partner’s link, and for how many of their months. It stands on the public page, and each partner has to agree to it. Whoever agreed keeps theirs when you change it."),
      h("form", { class: "entry", onsubmit: e => { e.preventDefault(); void change({ do: "share", percent: Number(percent.value), months: Number(months.value), currency: money.value.trim() }, again, "That’s the share now."); } }, h("div", { class: "label" }, h("span", {}, "Percent"), percent), h("div", { class: "label" }, h("span", {}, "Months"), months), h("div", { class: "label" }, h("span", {}, "Currency"), money), h("button", { class: "pill main", type: "submit" }, "Save")),
      v.share ? h("p", {}, h("button", { class: "pill", type: "button", onclick: () => change({ do: "share", percent: null }, again, "No share is set.") }, "Set none")) : null];
  }));
}
export const PALS = { friends, partner, share };

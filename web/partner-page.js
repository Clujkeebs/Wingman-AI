// /partners: the form. /partners/mine: a partner's own page, opened by the key behind the # of its address.
import "./pages.js";
import { el, linkRow, post } from "./way.js";

const form = document.querySelector("#ask-form"), mine = document.querySelector("#mine"), day = t => new Date(t).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }), months = n => n === 1 ? "first month" : `first ${n} months`;
if (form) {
  const say = document.querySelector("#ask-say"), button = form.querySelector("button"), tell = (t, x) => { say.textContent = t; say.classList.add("bad"); x?.focus(); };
  form.addEventListener("submit", async e => {
    e.preventDefault(); const f = form.elements, need = [[f.name, "Tell us your name, or the name of your site or channel."], [f.email, "Type your email address, like you@example.com."], [f.place, "Tell us where people would see it."], [f.how, "Write one or two sentences about how you’d talk about Wingman."]].find(([x]) => !x.value.trim() || !x.checkValidity()); if (need) return tell(need[1], need[0]); if (!f.terms.checked) return tell("Tick that you’ve read the terms.", f.terms);
    button.disabled = true; const r = await post("/v1/referrals/ask", { name: f.name.value, email: f.email.value.trim(), place: f.place.value, how: f.how.value, terms: true }); button.disabled = false; if (r.error) return tell(r.error);
    const box = document.querySelector("#ask"); box.replaceChildren(el("h2", {}, "It’s sent."), el("p", {}, "A person reads it. The answer will stand on your own page. This is its address, and there is no other way in, so keep it."), linkRow(r.mine, "The address of your page"), el("div", { class: "pills" }, el("a", { class: "pill dark", href: r.mine }, "Open my page"))); box.querySelector("h2").scrollIntoView({ block: "center" });
  });
}
if (mine) {
  const key = () => location.hash.slice(1), p = (...t) => el("p", {}, ...t), sum = (n, t) => el("div", {}, el("b", {}, String(n)), el("span", {}, t));
  /** Leaving is asked once more, right there. */
  const leave = () => { const box = el("div", { class: "pills" }), first = () => box.replaceChildren(el("button", { class: "pill", type: "button", onclick: ask }, "Stop being a partner")), ask = () => { box.replaceChildren(p("Your link ends, and what you wrote is deleted."), el("button", { class: "pill dark", type: "button", onclick: async () => { const r = await post("/v1/referrals/quit", { key: key() }); if (r.error) return box.prepend(el("p", { class: "bad", role: "alert" }, r.error)); history.replaceState(null, "", location.pathname); mine.replaceChildren(el("h2", {}, "It’s over."), p("Everything about you here is deleted. Thank you for telling people.")); } }, "Yes, stop"), el("button", { class: "pill", type: "button", onclick: first }, "Go on")); box.querySelector("button").focus(); }; first(); return box; };
  const KIND = { earned: "Earned", paid: "Paid to you", correct: "Put right" };
  async function show(agreed) {
    if (!/^[\w-]{32}$/.test(key())) return mine.replaceChildren(p("Open the address that you got when you asked to be a partner. The part behind the # belongs to it."), el("div", { class: "pills" }, el("a", { class: "pill dark", href: "/partners" }, "Ask to be a partner")));
    const v = agreed ?? await post("/v1/referrals/look", { key: key() }); if (v.error || v.kind !== "partner") return mine.replaceChildren(p(v.error ?? "This is the address of a friend’s link, not of a partner’s page."), el("div", { class: "pills" }, el("a", { class: "pill dark", href: "/partners" }, "About partners")));
    if (v.state === "asked") return mine.replaceChildren(el("h2", {}, `Hello, ${v.name}.`), p(`You asked on ${day(v.made)}. Nobody has answered yet. Look in again in a few days.`), leave());
    if (v.state === "no") return mine.replaceChildren(el("h2", {}, "Not this time."), p("Thank you for asking. What you wrote is deleted within 30 days, and you can ask again with something new."), leave());
    const s = v.share, a = v.agreed, same = s && a && s.percent === a.percent && s.months === a.months, over = v.state === "stopped", say = el("p", { class: "bad", role: "alert" });
    mine.replaceChildren(...[el("h2", {}, over ? "This has ended." : `Hello, ${v.name}.`), over ? p("Your link counts nothing any more. What is owed stays here until it’s paid.") : p("This is your link. Say openly, right beside it, that you get something for it."), over ? null : linkRow(v.link, "Your link"),
      el("div", { class: "sums" }, sum(v.visits, `opened it, ${v.month.visits} in the last 30 days`), sum(v.asked, `asked for early access, ${v.month.asked} in the last 30 days`), sum(v.owed, "open")),
      el("h3", {}, "What you get"), a ? p(`${a.percent} percent of what your people pay, for their ${months(a.months)}. You agreed on ${day(a.at)}.`) : null, !s && !a ? p("No share is set, because Wingman has no paid plans. So no money is paid yet.") : null,
      s && !same && !over ? el("div", {}, p(a ? `New: ${s.percent} percent for their ${months(s.months)}. Yours stays as it is until you agree.` : `${s.percent} percent of what your people pay, for their ${months(s.months)}. It counts once you agree.`), el("div", { class: "pills" }, el("button", { class: "pill dark", type: "button", onclick: async e => { e.target.disabled = true; const r = await post("/v1/referrals/agree", { key: key(), percent: s.percent, months: s.months }); if (r.error) { say.textContent = r.error; e.target.disabled = false; return; } await show(r); } }, "I agree")), say) : null,
      ...(v.lines.length ? [el("h3", {}, "Line by line"), el("table", {}, el("tbody", {}, ...v.lines.map(l => el("tr", {}, el("td", {}, day(l.at)), el("td", {}, `${KIND[l.kind]}${l.percent ? `, ${l.percent} percent` : ""}${l.note ? `: ${l.note}` : ""}`), el("td", {}, l.amount)))))] : []),
      el("p", { class: "fine" }, el("a", { href: "/partners/terms" }, "The terms for partners")), leave()].filter(Boolean));
  }
  void show(); addEventListener("hashchange", () => void show());
}

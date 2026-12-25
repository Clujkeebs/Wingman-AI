// /friends: somebody gets their link, or sees what came of it. The key to the numbers stands behind the # of the address, which a browser never
// sends along by itself.
import "./pages.js";
import { el, linkRow, post, sent } from "./way.js";

const box = document.querySelector("#friend"), form = document.querySelector("#friend-form"), field = document.querySelector("#friend-mail"), say = document.querySelector("#friend-say"), button = form.querySelector("button"), first = say.textContent;
const tell = (t, bad) => { say.textContent = t; say.classList.toggle("bad", !!bad); };
form.addEventListener("submit", async e => {
  e.preventDefault(); const email = field.value.trim(); if (!email || !field.checkValidity()) { tell("Type your email address first, like you@example.com.", true); return field.focus(); }
  button.disabled = true; const r = await post("/v1/early", { email, ...(sent ? { r: sent } : {}) }); button.disabled = false; if (r.error) return tell(r.error, true); if (!r.mine) return tell("You’re on the list. There is no link right now, because the list is full.");
  history.replaceState(null, "", new URL(r.mine).hash); await show(true);
});
/** The page of whoever has the key. */
async function show(fresh) {
  const key = location.hash.slice(1); if (!/^[\w-]{32}$/.test(key)) return; const v = await post("/v1/referrals/look", { key }); if (v.error || v.kind !== "friend") { box.replaceChildren(form); return tell(v.error ?? first, !!v.error); }
  box.replaceChildren(el("h2", {}, fresh ? "Here is your link" : "Your link"), el("p", {}, "Send it to somebody who’d like this."), linkRow(v.link, "Your link"),
    el("div", { class: "sums" }, el("div", {}, el("b", {}, String(v.visits)), el("span", {}, v.visits === 1 ? "opened it" : "have opened it")), el("div", {}, el("b", {}, String(v.asked)), el("span", {}, "asked for a place")), el("div", {}, el("b", {}, String(v.counts)), el("span", {}, `${v.counts === 1 ? "week" : "weeks"} sooner for you, ${v.most} at most`))),
    el("h3", {}, "Keep this page"), el("p", {}, "This is its address. Whoever has it sees these numbers, so keep it to yourself."), linkRow(location.href.replace(location.search, ""), "The address of this page"));
  if (fresh) box.querySelector("h2").scrollIntoView({ block: "center" });
}
void show(false); addEventListener("hashchange", () => void show(false));

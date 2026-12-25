// The one thing on the papers that does something: an address leaves the early access list again.
const form = document.querySelector("#off"), field = document.querySelector("#off-mail"), say = document.querySelector("#off-say"), button = form.querySelector("button");
form.addEventListener("submit", async e => {
  e.preventDefault(); const email = field.value.trim(); if (!email) { say.textContent = "Type the address you left."; field.focus(); return; }
  button.disabled = true; let r; try { r = await (await fetch("/v1/early/off", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) })).json(); } catch { r = { error: "That didn’t go through. Check your connection and try again." }; }
  button.disabled = false; say.textContent = r.ok ? "Done. If that address was on the list, it isn’t any more." : r.error; if (r.ok) form.reset();
});

// Who sent somebody here. It goes along from page to page in the address and is kept nowhere, so there is no cookie and nothing to ask about.
export const sent = (new URLSearchParams(location.search).get("r") ?? "").match(/^[2-9a-hjkmnp-z]{10}$/)?.[0] ?? "";
/** Every way to another page of ours takes it along. */
export function carry(el = document) { if (sent) for (const a of el.querySelectorAll('a[href^="/"]')) { const u = new URL(a.href); if (/^\/(?:app|code)\b/.test(u.pathname)) continue; u.searchParams.set("r", sent); a.href = u.pathname + u.search + u.hash; } }
export async function post(path, body) { let r; try { r = await (await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json(); } catch { r = { error: "That didn’t go through. Check your connection and try again." }; } return r; }

const el = (tag, set, ...kids) => { const x = document.createElement(tag); for (const [k, v] of Object.entries(set)) k.startsWith("on") ? x.addEventListener(k.slice(2), v) : x.setAttribute(k, v); x.append(...kids); return x; };
/** An address to pass on, with a button that copies it, and the device's own sheet where there is one. */
export function linkRow(url, label) {
  const field = el("input", { value: url, readonly: "", "aria-label": label, onfocus: () => field.select() }), copy = el("button", { class: "pill dark", type: "button", onclick: async () => { try { await navigator.clipboard.writeText(url); copy.textContent = "Copied"; } catch { field.focus(); copy.textContent = "Press copy"; } setTimeout(() => { copy.textContent = "Copy"; }, 1800); } }, "Copy");
  const row = el("div", { class: "linkrow" }, field, copy); if (navigator.share && matchMedia("(pointer: coarse)").matches) row.append(el("button", { class: "pill", type: "button", onclick: () => navigator.share({ url }).catch(() => {}) }, "Send")); return row;
}
export { el };

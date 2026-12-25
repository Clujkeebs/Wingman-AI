// In the settings: which AIs there are and how much of them is used, and the logins an agent can sign in with.
import { api, S } from "./api.js";
import { clock, dayOf, h, icon, link, moment, span, sure } from "./dom.js";
import { face } from "./faces.js";
import { dim, load, maybe, meter, page, part, segment, SETTINGS, toggle, tryIt } from "./page.js";
import { note } from "./talk.js";

const all = () => S.home?.agents ?? [], when = t => dayOf(t) === "today" ? `at ${clock(t)}` : moment(t).startsWith("Tomorrow") ? `tomorrow at ${clock(t)}` : `on ${new Date(t).toLocaleDateString(undefined, { weekday: "long" })}`;

// ---------- how much is used ----------
/** Two thin lines and when they begin again, then who used most today. `small`: for the foot of the board. */
export function usage(act, small = false) {
  const bar = (t, w) => w ? h("div", { class: "use" }, h("div", { class: "row" }, h("span", {}, t), h("b", {}, `${Math.round(w.used)}%`)), meter(w.used, 100, `${t}: ${Math.round(w.used)}% used`), w.resets ? h("small", {}, `Starts again ${when(w.resets)}`) : null) : null;
  return load("/v1/usage", u => {
    const l = [...(u.agents ?? [])].sort((a, b) => b.tokens - a.tokens), sum = l.reduce((n, a) => n + a.tokens, 0), most = small ? [] : l.filter(a => a.tokens).slice(0, 4), p = u.plan, tact = u.tact && !small ? h("p", { class: "none" }, `Tact: ${u.tact.used.toLocaleString()} ${u.tact.unlimited ? "used, without a limit" : `of ${u.tact.limit.toLocaleString()} used`}.`) : null;
    if (!p?.day && !p?.week && !most.length && !tact && !u.limited) return small ? null : dim("Nothing has been used yet.");
    return part(small ? "Used so far" : p?.name ? `Used so far of ${p.name}` : "Used so far", h("div", { class: "box uses2" }, u.limited ? h("p", { class: "none asks usedup" }, `${u.limited.ai} is used up${u.limited.until ? `. It starts again ${when(u.limited.until)}` : ""}.`) : null, p?.day || p?.week ? h("div", { class: "bars2" }, bar("Now", p.day), bar("This week", p.week)) : null,
      most.length ? h("div", { class: "most" }, h("small", {}, "Most today"), most.map(a => { const x = all().find(y => y.slug === a.slug); return h("button", { class: "row", type: "button", onclick: () => x && act.go({ agent: a.slug }) }, x ? face(x, all(), { size: 24, dot: false, state: "still" }) : null, h("span", { class: "w" }, a.name), h("small", {}, `${a.runs} run${a.runs === 1 ? "" : "s"}`), h("b", {}, `${Math.round(100 * a.tokens / sum)}%`)); })) : null, tact,
      small ? h("button", { class: "line", type: "button", onclick: () => act.room({ kind: "ais" }) }, h("b", {}, "AIs and usage"), icon("next", 16)) : null));
  });
}

// ---------- the AIs ----------
function ais(_r, act) {
  const box = h("div", { class: "loads" }), again = () => api("/v1/ais").then(draw, e => box.replaceChildren(dim(e.message))); let open = null;
  /** One that is there: which model it is, and a way to take it out. */
  const mine = (a, now) => {
    const on = open === a.id, top = h("div", { class: "line" }, h("button", { class: "w", type: "button", "aria-expanded": String(on), onclick: () => { open = on ? null : a.id; draw(now); } }, h("b", {}, a.name), h("small", { class: a.ok ? "" : "bad" }, a.ok ? [a.free ? "Costs nothing" : a.model, a.key ? `key ${a.key}` : ""].filter(Boolean).join(", ") : a.why || "It doesn’t answer")), a.ok ? icon("check", 18) : null); if (!on) return h("li", {}, top);
    const pick = h("select", { "aria-label": "Which model", disabled: true }, h("option", {}, a.model || "One moment")); void api(`/v1/ais/${a.id}/models`).then(m => { pick.replaceChildren(...[...new Set([a.model, ...m.models])].filter(Boolean).map(x => h("option", { value: x, ...(x === a.model ? { selected: true } : {}) }, x))); pick.disabled = false; }, () => {}); pick.onchange = () => tryIt(async () => { await api(`/v1/ais/${a.id}`, { body: { model: pick.value } }); await again(); });
    return h("li", { class: "open" }, top, h("div", { class: "fold" }, a.free && a.model === "auto" ? null : h("div", { class: "label" }, h("span", {}, "Which model"), pick), sure("bin", "Take it out", a.key ? "Its key is deleted here. Whoever used it goes on with the usual AI." : "Whoever used it goes on with the usual AI.", "Take it out", () => tryIt(async () => { await api(`/v1/ais/${a.id}`, { method: "DELETE" }); open = null; await again(); }))));
  };
  /** One that can be added with a key of theirs. The key goes in here and is never shown again. */
  const more = (p, now) => {
    const id = `add-${p.id}`, on = open === id, top = h("button", { class: "line", type: "button", "aria-expanded": String(on), onclick: () => { open = on ? null : id; draw(now); box.querySelector(`[data-ai="${p.id}"] input`)?.focus(); } }, h("b", {}, p.name), p.voices && !p.agents && p.id !== "openai" ? h("small", {}, "Voices") : null, icon(on ? "up" : "down", 16)); if (!on) return h("li", {}, top);
    const url = p.id === "other" ? h("input", { type: "url", placeholder: "https://…/v1", "aria-label": "Address" }) : null, key = h("input", { type: "password", autocomplete: "off", placeholder: "Key", "aria-label": `Key for ${p.name}` }), go = h("button", { class: "pill main quiet", type: "submit" }, "Add"), bad = h("p", { class: "bad", role: "alert", hidden: true });
    return h("li", { class: "open", "data-ai": p.id }, top, h("form", { class: "entry fold", onsubmit: async e => { e.preventDefault(); go.disabled = true; bad.hidden = true; try { await api("/v1/ais", { body: { preset: p.id, key: key.value.trim(), ...(url ? { url: url.value.trim() } : {}) } }); key.value = ""; open = null; note(`${p.name} is there.`); await again(); } catch (x) { bad.textContent = x.message; bad.hidden = false; go.disabled = false; } } }, url, key, bad, h("div", { class: "row wrap" }, go, p.keys ? link(p.keys, "Get a key there") : null)));
  };
  function draw(v) {
    const held = box.querySelector("details")?.open, free = v.presets.find(p => p.free), has = free && v.list.some(a => a.preset === free.id), l = v.list, roles = v.roles ?? {}, set = (role, id) => tryIt(async () => { await api("/v1/ais/roles", { body: { role, id: id ? Number(id) : null } }); await again(); });
    const role = (r, t, fit) => { const can = l.filter(a => a.preset !== "elevenlabs" && fit(a)); return can.length ? h("label", { class: "line" }, h("b", {}, t), h("select", { onchange: e => set(r, e.target.value) }, h("option", { value: "" }, "The usual one"), can.map(a => h("option", { value: a.id, ...(roles[r] === a.id ? { selected: true } : {}) }, a.name)))) : null; };
    box.replaceChildren(...[v.auto ? h("div", { class: "box" }, toggle("Auto", v.auto.on, on => tryIt(async () => { await api("/v1/ais/auto", { body: { on } }); await again(); }), "Picks the AI for each thing you ask, and changes it when one is slow, busy or used up."), v.auto.on && v.auto.last?.length ? h("ul", { class: "picks" }, v.auto.last.slice(0, 3).map(x => h("li", { title: `${x.what}${x.why ? `: ${x.why}` : ""}` }, h("b", {}, x.ai), h("span", {}, `for “${x.what}”${x.why ? `, ${x.why}` : ""}`), h("small", {}, span(Date.now() - x.at))))) : null) : null,
      (!v.auto || !v.auto.on) && l.length ? part("Who does what", h("div", { class: "box" }, role("answers", "Answers you", () => true), role("screen", "Works in your apps", () => true), role("agents", "Runs your agents", a => a.agents))) : null,
      free && !has ? part("", h("div", { class: "box free" }, h("h3", {}, free.name), h("p", {}, free.note), h("button", { class: "pill main quiet", type: "button", onclick: e => { const b = e.currentTarget; b.disabled = true; void tryIt(async () => { await api("/v1/ais", { body: { preset: free.id, key: "" } }); note(`${free.name} is there.`); await again(); }).finally(() => { b.disabled = false; }); } }, `Add ${free.name}`))) : null,
      l.length ? part("Yours", h("div", { class: "box" }, h("ul", { class: "rows" }, l.map(a => mine(a, v))))) : null, has && free.note ? dim(`${free.name}: ${free.note}`) : null,
      h("details", { class: "others", open: held || !!open?.startsWith?.("add-") }, h("summary", {}, "Add one with your own key", icon("down", 16)), h("div", { class: "box" }, h("ul", { class: "rows" }, v.presets.filter(p => !p.free).map(p => more(p, v)))))].filter(Boolean));
  }
  void again(); return page("AIs", act, SETTINGS, box, maybe("/v1/usage", usage(act)));
}

// ---------- logins ----------
function vault(_r, act) {
  const fields = () => { const site = h("input", { placeholder: "ebay.com", "aria-label": "Site", autocomplete: "off", autocapitalize: "off", spellcheck: "false" }), user = h("input", { placeholder: "Name or mail address", "aria-label": "Name or mail address", autocomplete: "username", autocapitalize: "off", spellcheck: "false" }), pass = h("input", { type: "password", placeholder: "Password", "aria-label": "Password", autocomplete: "current-password" }), code = h("input", { type: "password", placeholder: "The long key under “can’t scan it?”", "aria-label": "Key for one-time codes", autocomplete: "off" }); return { site, user, pass, code }; };
  let open = null, adding = false;
  return page("Logins and cards", act, SETTINGS, dim("Your agents can sign in with these. They never see them: Wingman types them in, only on that site."), load("/v1/vault", (v, again) => {
    const box = h("div", { class: "loads" }), draw = () => box.replaceChildren(...[v.items.length ? h("div", { class: "box" }, h("ul", { class: "rows" }, v.items.map(one))) : null, add()].filter(Boolean));
    const one = x => {
      const on = open === x.id, top = h("div", { class: "line" }, h("span", { class: "letter" }, x.site[0].toUpperCase()), h("button", { class: "w", type: "button", "aria-expanded": String(on), onclick: () => { open = on ? null : x.id; draw(); } }, h("b", {}, x.label || x.site), h("small", {}, [x.label ? x.site : "", x.user, x.allow === "always" ? "may use it by itself" : "asks each time"].filter(Boolean).join(", ")), x.used ? h("small", {}, `Last used${x.by ? ` by ${x.by}` : ""}, ${dayOf(x.used)}`) : null), icon(on ? "up" : "down", 16)); if (!on) return h("li", {}, top);
      const path = `/v1/vault/${x.id}`, pass = h("input", { type: "password", placeholder: "New password", "aria-label": `New password for ${x.site}`, autocomplete: "new-password" });
      return h("li", { class: "open" }, top, h("div", { class: "fold" }, whole(segment(`May they sign in to ${x.site}?`, [["ask", "Ask me each time"], ["always", "By itself"]], x.allow, allow => tryIt(async () => { const had = x.allow; x.allow = allow; try { await api(path, { method: "PATCH", body: { allow } }); } catch (e) { x.allow = had; draw(); throw e; } }))), x.code ? h("p", { class: "dim" }, "Wingman makes the one-time code for it too.") : null,
        h("form", { class: "row", onsubmit: e => { e.preventDefault(); const p = pass.value; pass.value = ""; if (p) void tryIt(async () => { await api(path, { method: "PATCH", body: { password: p } }); note("The new password is kept."); }); } }, pass, h("button", { class: "pill quiet", type: "submit" }, "Change")), sure("bin", "Remove", `Nobody can sign in to ${x.site} for you any more.`, "Remove", () => tryIt(async () => { await api(path, { method: "DELETE" }); open = null; again(); }))));
    };
    const add = () => {
      if (!adding) return h("div", { class: "box" }, h("button", { class: "line", type: "button", onclick: () => { adding = true; draw(); box.querySelector("form.adds input")?.focus(); } }, icon("plus"), h("b", {}, "Add a login")));
      const f = fields(), bad = h("p", { class: "bad", role: "alert", hidden: true }), go = h("button", { class: "pill main quiet", type: "submit" }, "Keep it");
      return h("div", { class: "box" }, h("form", { class: "entry fold adds", onsubmit: async e => { e.preventDefault(); if (!f.site.value.trim() || !f.pass.value) return (f.site.value.trim() ? f.pass : f.site).focus(); const body = { site: f.site.value.trim(), user: f.user.value.trim(), password: f.pass.value, ...(f.code.value.trim() ? { code: f.code.value.trim() } : {}) }; f.pass.value = f.code.value = ""; go.disabled = true; bad.hidden = true; try { await api("/v1/vault", { body }); adding = false; note(`The login for ${body.site} is kept.`); again(); } catch (x) { bad.textContent = `${x.message} The password was cleared, type it once more.`; bad.hidden = false; go.disabled = false; } } },
        f.site, f.user, f.pass, h("details", {}, h("summary", {}, "It also asks for a code", icon("down", 16)), h("p", { class: "dim" }, "Where the site shows a square to scan, it also shows a long key. With it Wingman makes the codes."), f.code), bad, h("div", { class: "row" }, go, h("button", { class: "pill quiet", type: "button", onclick: () => { adding = false; draw(); } }, "Cancel"))));
    };
    draw(); return [box, h("h2", {}, "Cards"), dim("Cards are kept on your iPad or iPhone, never here. Each payment asks for your face there.")];
  }));
}
/** Over the whole width. */
const whole = el => { el.classList.add("whole"); return el; };
export const ACCOUNTS = { ais, vault };

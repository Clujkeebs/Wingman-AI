import { night } from "./night.js";
// What opens beside the talk: the details of an agent or a group, everything that is yours, and the settings. One page at a time, each with a
// way back.
import { ACCOUNTS } from "./accounts.js";
import { api, homeNow, S } from "./api.js";
import { boardPanel } from "./board.js";
import { copy, total } from "./cards.js";
import { h, icon, link, moment, size, span, sure, sync } from "./dom.js";
import { PALS } from "./friends.js";
import { FLOWS } from "./flows.js";
import { FEEDBACK } from "./feedback.js";
import { groupPanel } from "./groups.js";
import { HOW, install, way } from "./install.js";
import { learnRoom } from "./learn.js";
import { dim, installer, IOS, load, maybe, page, row, rows, SETTINGS, THINGS, toggle, tryIt } from "./page.js";
import { agentPanel } from "./panel.js";
import { tableRoom } from "./work.js";
import { note } from "./talk.js";
import { allowMic, setAloud, setVoice, speak, V } from "./voice.js";

/** What this is, in the words on the page. */
const THIS = /Android|iPhone|iPod/.test(navigator.userAgent) && /Mobi/.test(navigator.userAgent) ? "phone" : matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches ? "tablet" : "computer";

export const ROOMS = {
  agent: agentPanel, group: groupPanel, board: boardPanel, table: tableRoom, learn: learnRoom, ...ACCOUNTS, ...PALS, ...FEEDBACK, ...FLOWS, night,
  things(_r, act) {
    const open = k => () => act.room({ kind: k }), mail = S.home?.mail, own = (S.home?.reminders ?? []).filter(r => r.kind !== "lock");
    return page("My things", act, null, rows(row("day", "Today", own.length ? `${own.length} reminder${own.length === 1 ? "" : "s"}` : "", open("today")), mail?.linked ? row("reply", "Replies", mail.open ? `${mail.open} wait${mail.open === 1 ? "s" : ""} for you` : "", open("mail")) : null, row("file", "Files", "", open("files")), row("note", "Notes", "", open("notes")), maybe("/v1/night", row("timer", "Tonight", "", open("night"))), maybe("/v1/flows/stats", row("play", "Automations", "", open("flows"))), maybe("/v1/hosted", row("globe", "Online", "", open("hosted"))), S.home?.tact?.linked ? row("tact", "Tact", "What all your AIs know about you", open("tact")) : null),
      S.minis.length ? [h("h2", {}, "Small apps"), h("div", { class: "minis" }, S.minis.map(m => h("button", { class: "mini", type: "button", onclick: () => act.room({ kind: "mini", slug: m.slug }) }, h("b", {}, m.title), m.totals[0] ? h("span", { class: "n" }, total(m.totals[0], m.currency)) : h("span", { class: "n" }, String(m.count)), h("small", {}, m.totals[0]?.label ?? "entries"))))] : null);
  },
  /** What they and their agents have put on the internet. */
  hosted(_r, act) {
    return page("Online", act, THINGS, load("/v1/hosted", (l, again) => l.length ? l.map(x => { const by = S.home?.agents.find(a => a.slug === x.by)?.name, has = [x.people ? `${x.people.toLocaleString()} ${x.people === 1 ? "person has" : "people have"} an account` : "", x.rows ? `${x.rows.toLocaleString()} ${x.rows === 1 ? "entry" : "entries"}` : ""].filter(Boolean).join(", ");
      return h("div", { class: "box site" }, h("a", { class: "line", href: /^https?:/.test(x.url) ? x.url : undefined, target: "_blank", rel: "noopener noreferrer" }, icon("globe"), h("span", { class: "w" }, h("b", {}, x.name), h("small", {}, x.url.replace(/^https?:\/\//, "")), h("small", {}, [has, by ? `made by ${by}` : ""].filter(Boolean).join(", ") || `Since ${moment(x.at)}`)), icon("link", 16)),
        sure("bin", "Take offline", `Nobody can open ${x.name} any more.${x.people || x.rows ? " What people entered goes with it." : ""}`, "Take offline", () => tryIt(async () => { await api(`/v1/hosted/${x.slug}`, { method: "DELETE" }); again(); }))); }) : dim("Nothing is online yet. Say “build me a page for my shop and put it online”.")));
  },
  /** Things to say that work right now, by what they are about. A tap puts one into the field. */
  ideas(_r, act) {
    return page("What you can ask", act, null, load("/v1/offers", l => [...new Set(l.map(o => o.group))].map(g => [h("h2", {}, g), h("ul", { class: "rows" }, l.filter(o => o.group === g).map(o => h("li", {}, h("button", { class: "line", type: "button", onclick: () => act.fill(o.say) }, h("span", { class: "w" }, h("b", {}, o.say), h("small", {}, o.what))))))])));
  },
  today(_r, act) {
    const off = r => tryIt(async () => { await api(`/v1/reminders/${r.id}`, { method: "DELETE" }); homeNow(); });
    const sky = h("p", { class: "sky" }), list = h("ul", { class: "todo" });
    const empty = dim("Nothing is set. Say “remind me to…” and it stands here.");
    const day = () => new Date().toLocaleDateString(undefined, { weekday: "long" });
    const panel = page(day(), act, THINGS, sky, list, empty,
      dim("Your calendar and Apple’s Reminders are on your iPad. Ask “what do I have today” and Wingman looks there."));
    const reminder = r => { const once = r.kind === "reminder" && !r.schedule; return h("li", {}, once ? h("button", { class: "tick", type: "button", "aria-label": `Done: ${r.text}`, onclick: () => off(r) }) : icon(r.kind === "timer" ? "timer" : "bell"), h("span", { class: "w" }, h("b", {}, r.text || (r.kind === "timer" ? "Timer" : "Alarm")), h("small", {}, r.kind === "timer" ? r.at - Date.now() < 60_000 ? "Less than a minute left" : `${span(r.at - Date.now())} left` : moment(r.at) + (r.schedule ? ", again and again" : ""))), once ? null : h("button", { class: "round", type: "button", "aria-label": "Turn it off", onclick: () => off(r) }, icon("close", 16))); };
    // Preserve the page and the exact focused button across socket and background refreshes.
    panel.style.overflowAnchor = "none";
    panel.refreshHome = () => {
      const rows = (S.home?.reminders ?? []).filter(r => r.kind !== "lock").sort((a, b) => a.at - b.at);
      const title = day();
      panel.setAttribute("aria-label", title);
      panel.querySelector("h1").textContent = title;
      sky.textContent = S.home?.sky ?? "";
      sky.hidden = !sky.textContent;
      list.hidden = !rows.length;
      empty.hidden = !!rows.length;
      sync(list, rows.map(r => ({
        key: String(r.id), sig: JSON.stringify([r, r.kind === "timer" ? Math.floor((r.at - Date.now()) / 60000) : moment(r.at)]),
        make: () => reminder(r)
      })));
    };
    panel.refreshHome();
    return panel;
  },
  mail(_r, act) {
    // What is being written in stays as it is, whatever comes in: `writes` has how it looked when they began.
    const all = h("div", { class: "loads" }), writes = new Map(), item = (key, now, make) => ({ key, sig: JSON.stringify(now), make });
    const mails = (v, again) => { const now = v.mails.filter(m => m.state !== "done" && m.state !== "sent"); sync(all, [...(v.problem ? [item("problem", v.problem, () => dim(v.problem))] : []), ...(now.length ? now.map(m => { if (m.state === "sending") writes.delete(m.thread); const x = item(`m${m.thread}`, m, () => mail(m, again)); return { ...x, sig: writes.get(m.thread) ?? x.sig }; }) : [item("none", !!v.linked, () => dim(v.linked ? "Everything is answered." : "Connect your mail under Settings, Apps and accounts."))]),
      ...(v.owed?.length ? [item("promised", 1, () => h("h2", {}, "Promised")), item("owed", v.owed, () => h("ul", { class: "todo" }, v.owed.map(o => h("li", {}, h("button", { class: "tick", type: "button", "aria-label": "Done", onclick: () => tryIt(async () => { await api(`/v1/owed/${o.id}/done`, { method: "POST" }); again(); }) }), h("span", { class: "w" }, h("b", {}, o.what), h("small", {}, `${o.owes === "me" ? "You, to " : ""}${o.who ?? ""}${o.due ? `, ${o.due}` : ""}`))))))] : [])]); return all; };
    return page("Replies", act, THINGS, load("/v1/mail", mails));
    function mail(m, again) {
      // It lies here for a few more seconds before it goes out, and until then it can be had back.
      const going = m.state === "sending", path = `/v1/mail/${m.thread}`, text = h("textarea", { rows: Math.min(12, (m.draft || "").split("\n").length + 2), value: m.draft ?? "", disabled: going, "aria-label": `Reply to ${m.who}` }), how = h("input", { placeholder: "Make it warmer, say Thursday…", hidden: going, "aria-label": "What should be different" }), then = () => { writes.delete(m.thread); return again(); };
      const send = h("button", { class: "pill main", type: "button", disabled: going, onclick: () => { send.disabled = true; void tryIt(async () => { const r = await api(`${path}/send`, { body: { text: text.value } }); note(r.say ?? "It goes out in a few seconds.");
        // A missed socket event must not leave a sent reply on screen. Only read status, never retry a send.
        const wait = Number.isFinite(r.until) ? Math.min(8000, Math.max(0, r.until - Date.now())) : 8000;
        setTimeout(() => { if (all.isConnected) void again(); }, wait + 1000);
        await then(); }).finally(() => { send.disabled = false; }); } }, going ? "Sending" : "Send"), undo = h("button", { class: "pill", type: "button", hidden: !going, onclick: () => tryIt(async () => { await api(`${path}/back`, { method: "POST" }); await then(); }) }, "Hold it back");
      return h("article", { class: "mail", oninput: e => { if (!writes.has(m.thread)) writes.set(m.thread, e.currentTarget.dataset.sig); } }, h("div", { class: "row" }, h("b", {}, m.who), h("small", {}, moment(m.at))), h("p", {}, m.summary || m.subject), m.draft ? text : null, m.ask ? h("p", { class: "asks" }, m.ask) : null, m.draft ? [h("small", { class: "dim" }, `Goes to ${m.to}`), h("form", { class: "row", onsubmit: e => { e.preventDefault(); const own = text.value.trim(); if (how.value.trim()) tryIt(async () => { /* What they wrote into it themselves is what gets changed. */ if (own && own !== m.draft) await api(`${path}/change`, { body: { text: own } }); await api(`${path}/change`, { body: { say: how.value.trim() } }); await then(); }); } }, send, undo, how)] : h("button", { class: "pill", type: "button", onclick: () => tryIt(async () => { await api(`${path}/done`, { method: "POST" }); again(); }) }, "Done"));
    }
  },
  files(_r, act) {
    return page("Files", act, THINGS, load("/v1/files", (l, again) => l.length ? h("ul", { class: "todo kept" }, l.map(f => h("li", {}, icon("file"), h("span", { class: "w" }, h("b", {}, f.name), h("small", {}, `${f.from ? `${f.from}, ` : ""}${size(f.size)}, ${moment(f.ts)}`), f.install && !IOS ? h("small", {}, "Open this on your iPad to install it") : null), installer(f), h("a", { class: "round", href: `/v1/files/${f.id}`, download: f.name, "aria-label": `Save ${f.name}` }, icon("load", 18)), h("button", { class: "round", type: "button", "aria-label": `Delete ${f.name}`, onclick: () => tryIt(async () => { await api(`/v1/files/${f.id}`, { method: "DELETE" }); again(); }) }, icon("bin", 18))))) : dim("What your agents make is here. To hand one over yourself, drop it anywhere on this page.")));
  },
  notes(_r, act) {
    return page("Notes", act, THINGS, load("/v1/notes", l => l.length ? rows(l.map(n => row("note", n.title || "Notes", moment(n.at), () => act.room({ kind: "note", id: n.id })))) : dim("Say “take notes” on your iPad in a meeting or a class. The short version and the to-dos are here afterwards.")));
  },
  note(r, act) {
    const list = (t, l) => l?.length ? [h("h2", {}, t), h("ul", { class: "points" }, l.map(x => h("li", {}, x)))] : null;
    return page("Notes", act, { kind: "notes" }, load(`/v1/notes/${r.id}`, n => [h("h2", { class: "title" }, n.title || "Notes"), h("p", { class: "dim" }, `${moment(n.at)}, ${Math.max(1, Math.round(n.secs / 60))} minutes`), n.sum?.gist ? h("p", { class: "gist" }, n.sum.gist) : dim(n.why || "The short version is being written."),
      n.sum?.tasks?.length ? [h("h2", {}, "To do"), h("ul", { class: "points" }, n.sum.tasks.map(t => h("li", {}, h("b", {}, t.what), t.who || t.due ? h("small", {}, [t.who, t.due].filter(Boolean).join(", ")) : null)))] : null, list("Decided", n.sum?.decided), list("What matters", n.sum?.points), list("Still open", n.sum?.open),
      n.lines?.length ? h("details", { class: "whole" }, h("summary", {}, "Every word"), n.lines.map(x => h("p", {}, x.text))) : null]));
  },
  tact(_r, act) {
    return page("Tact", act, THINGS, load("/v1/tact", v => [v.limited ? dim(v.limited) : null, dim("What every AI you use knows about you. Wingman and your agents work from it."), v.memories?.length ? h("ul", { class: "points" }, v.memories.map(m => h("li", {}, m.text))) : dim("Nothing is noted yet. Say “remember that…” and all your AIs know it.")]));
  },
  mini(r, act) {
    // The form stays as it is while they write in it, whatever others put into the list below. A new one is there after each entry.
    const all = h("div", { class: "loads" }); let entries = 0; return page(S.minis.find(m => m.slug === r.slug)?.title ?? "Small app", act, THINGS, load(`/v1/minis/${r.slug}`, (m, again) => {
      const save = form => tryIt(async () => { const d = {}; for (const f of m.fields) { const el = form.elements[f.key]; if (!el) continue; const v = f.type === "check" ? el.checked : f.type === "number" || f.type === "money" ? el.value === "" ? null : Number(el.value) : el.value; if (v !== null && v !== "") d[f.key] = v; } await api(`/v1/minis/${m.slug}/rows`, { body: d }); entries++; again(); }), g = m.show.group, of = k => m.fields.find(f => f.key === k), say = (f, v) => v === undefined || v === "" ? "" : f?.type === "money" ? total({ type: "money", value: Number(v) }, m.currency) : f?.type === "check" ? v ? f.label : "" : String(v);
      const form = () => h("form", { class: "entry", onsubmit: e => { e.preventDefault(); void save(e.currentTarget); } }, m.fields.filter(f => !f.sum).map(f => h("label", { class: f.type === "check" ? "check" : "" }, h("span", {}, f.label), f.type === "choice" ? h("select", { name: f.key }, h("option", { value: "" }, ""), (f.options ?? []).map(o => h("option", { value: o }, o))) : f.type === "long" ? h("textarea", { name: f.key, rows: 3 }) : h("input", { name: f.key, type: f.type === "check" ? "checkbox" : f.type === "date" ? "date" : f.type === "money" || f.type === "number" ? "number" : f.type === "link" ? "url" : "text", step: "any" }))), h("button", { class: "pill main", type: "submit" }, `Add this ${m.one}`));
      const groups = new Map(); for (const x of m.rows) { const k = g ? say(of(g), x.data[g]) || "Other" : ""; groups.set(k, [...groups.get(k) ?? [], x]); }
      const item = (key, now, make) => ({ key, sig: JSON.stringify(now), make });
      sync(all, [...(m.totals.length ? [item("sums", [m.totals, m.currency], () => h("dl", { class: "sums" }, m.totals.map(t => h("div", {}, h("dd", {}, total(t, m.currency)), h("dt", {}, t.label)))))] : []), item("add", [entries, m.one, m.fields], () => h("details", { class: "add" }, h("summary", { class: "pill" }, `Add a ${m.one}`), form())),
        item("rows", [m.rows, m.one, m.fields, m.show, m.currency], () => h("div", { class: "loads" }, m.rows.length ? [...groups].map(([k, l]) => [k ? h("h2", {}, k) : null, h("ul", { class: "todo" }, l.map(x => h("li", {}, m.show.done ? h("button", { class: `tick${x.data[m.show.done] ? " on" : ""}`, type: "button", "aria-label": of(m.show.done)?.label ?? "Done", "aria-pressed": String(!!x.data[m.show.done]), onclick: () => tryIt(async () => { await api(`/v1/minis/${m.slug}/rows/${x.id}`, { body: { [m.show.done]: !x.data[m.show.done] } }); again(); }) }) : null, h("span", { class: "w" }, h("b", {}, say(of(m.show.title), x.data[m.show.title]) || "Without a name"), h("small", {}, m.show.under.map(u => say(of(u), x.data[u])).filter(Boolean).join(", "))), m.show.value ? h("span", { class: "side" }, say(of(m.show.value), x.data[m.show.value])) : null, h("button", { class: "round", type: "button", "aria-label": "Delete this entry", onclick: () => tryIt(async () => { await api(`/v1/minis/${m.slug}/rows/${x.id}`, { method: "DELETE" }); again(); }) }, icon("close", 16)))))]) : dim(`Nothing in it yet. Say what happened, like “add a ${m.one}”.`))),
        item("sheet", 1, () => h("p", {}, h("a", { class: "pill quiet", href: `/v1/minis/${m.slug}/sheet`, download: `${m.slug}.csv` }, "Save as a table")))]); return all;
    }));
  },
  // ---------- settings ----------
  settings(_r, act) {
    const open = k => () => act.room({ kind: k });
    return page("Settings", act, null, rows(maybe("/v1/referrals", row("people", S.guest ? "Friends" : "Friends and partners", "", open("friends"))), maybe("/v1/ais", row("brain", "AIs", "", open("ais"))), row("link", "Apps and accounts", "", open("apps")), maybe("/v1/vault", row("key", "Logins and cards", "", open("vault"))), row("hand", "What it may do alone", "", open("alone")), row("say", "Voice", "", open("voice")), row("desk", "Computers", "", open("computers")), maybe("/v1/learning", row("people", "What it learns from", "", open("learning"))), row("pen", "I wish it would…", "", open("wish")), S.guest ? null : maybe("/v1/admin/here", row("panel", "This server", "", () => { location.href = "/admin"; }))), dim("Everything else is in Wingman on your iPad. You can also just say it: “be quiet at night”, “always ask before sending”."),
      way() ? h("div", { class: "box" }, h("div", { class: "line" }, icon("app"), h("span", { class: "w" }, h("b", {}, "Install Wingman"), h("small", {}, way() === "ask" ? "It gets its own window and its own icon." : HOW)), way() === "ask" ? h("button", { class: "pill quiet", type: "button", onclick: () => void install() }, "Install") : null)) : null,
      h("p", {}, h("button", { class: "pill", type: "button", onclick: () => act.leave() }, `Sign this ${THIS} out`)),
      h("p", { class: "paper" }, maybe("/privacy", h("a", { href: "/privacy", target: "_blank", rel: "noopener" }, "Privacy")), maybe("/terms", h("a", { href: "/terms", target: "_blank", rel: "noopener" }, "Terms"))));
  },
  apps(_r, act) {
    // Their own list is here at once, with its real state. Over two thousand more are looked for on the server while a name is written.
    const find = h("input", { type: "search", placeholder: "Find an app", "aria-label": "Find an app" }), many = h("p", { class: "dim", hidden: true }), list = h("div", { class: "loads" }); let all = [], more = [], asked = "", there = true, due = 0;
    /** For whoever has no account there. What Wingman gets for it stands right under the link, or there is no link. */
    const join = x => x.state === "available" && x.join?.note && /^https:\/\//i.test(x.join.url) ? [h("small", { class: "join" }, h("a", { href: x.join.url, target: "_blank", rel: "noopener sponsored" }, "No account yet? Get one")), h("small", {}, x.join.note)] : null;
    const line = (x, again) => { const on = x.state === "connected", bad = x.state === "broken"; return h("li", {}, h("div", { class: "line" }, h("span", { class: "letter" }, x.name[0]), h("span", { class: "w" }, h("b", {}, x.name), h("small", { class: bad ? "bad" : "" }, on ? x.who || x.detail || "Connected" : bad ? x.detail || "Not answering. Sign in again." : x.state === "blocked" ? x.detail : x.what), join(x)),
      on ? x.id === "tact" || !x.removable ? icon("check", 18) : h("button", { class: "pill quiet", type: "button", onclick: () => tryIt(async () => { await api(`/v1/oauth/${x.id}/signout`, { method: "POST" }); again(); }) }, "Disconnect") : x.state === "blocked" || x.how === "none" ? null
        : h("button", { class: "pill", type: "button", onclick: () => x.how === "form" ? act.room({ kind: "mailbox" }) : tryIt(async () => { const r = await api(`/v1/oauth/${x.id}/start`, { body: {} }); if (r.url) location.href = r.url; else if (r.code) note(`Type ${r.code} at github.com/login/device.`); else again(); }) }, x.how === "form" ? "Set up" : "Sign in"))); };
    const words = () => find.value.trim().toLowerCase(), fits = (x, q) => !q || `${x.name} ${x.what}`.toLowerCase().includes(q);
    const draw = again => {
      const q = words(), looks = there && q.length > 1 && asked !== q, mine = new Set(all.map(x => x.id)), own = new Set(more.map(x => x.id)), hit = [...all.filter(x => fits(x, q) || asked === q && own.has(x.id)), ...(q.length > 1 ? more.filter(x => !mine.has(x.id) && (asked === q || fits(x, q))) : [])], on = hit.filter(x => x.state === "connected" || x.state === "broken"), off = hit.filter(x => !on.includes(x)).slice(0, q ? 40 : 12);
      list.replaceChildren(...[on.length ? [h("h2", {}, "In use"), h("ul", { class: "rows" }, on.map(x => line(x, again)))] : null, off.length ? [h("h2", {}, on.length ? "More" : "To connect"), h("ul", { class: "rows" }, off.map(x => line(x, again)))] : null, looks ? h("div", { class: "row looks" }, h("i", { class: "spin" }), h("span", {}, "Looking through all of them")) : !hit.length ? dim("Nothing by that name yet. Ask Wingman for it: many more can be added when you say which.") : null].flat(2).filter(Boolean));
    };
    /** A moment after the last key, so that not every letter is a question. An older brain has no such list, and then the page is what it was. */
    const seek = again => { clearTimeout(due); const q = words(); if (!there || q.length === 1) return; due = setTimeout(async () => { let r; try { r = await api(`/v1/services/find?q=${encodeURIComponent(q)}`); } catch (e) { if (e.status === 404) there = false; else if (q) note(e.message); r = { found: [] }; } if (q !== words()) return; if (r.all) { many.textContent = `${r.all.toLocaleString()} apps in all. Write a name to find yours.`; many.hidden = false; } more = r.found; asked = q; if (q) draw(again); }, q ? 250 : 0); };
    return page("Apps and accounts", act, SETTINGS, find, many, load("/v1/services?v=2", (l, again) => { all = l; find.oninput = () => { draw(again); seek(again); }; draw(again); if (many.hidden) seek(again); return list; }));
  },
  mailbox(_r, act) {
    const at = h("input", { type: "email", placeholder: "you@example.com", autocomplete: "off", "aria-label": "Mail address" }), pass = h("input", { type: "password", autocomplete: "off", "aria-label": "App password", placeholder: "App password" }), how = h("p", { class: "dim" }, "Type your address, and Wingman says where the app password comes from.");
    at.onchange = () => { if (at.value.includes("@")) api(`/v1/mailbox?address=${encodeURIComponent(at.value.trim())}`).then(g => how.replaceChildren(g.how ?? "Make an app password on your provider’s own page.", " ", g.page ? link(g.page, "Open that page") : ""), () => {}); };
    return page("Any other mail", act, { kind: "apps" }, h("form", { class: "entry", onsubmit: e => { e.preventDefault(); void tryIt(async () => { await api("/v1/mailbox", { body: { address: at.value.trim(), password: pass.value } }); pass.value = ""; note("Your mail is connected."); act.room({ kind: "apps" }); }); } }, at, how, pass, h("button", { class: "pill main", type: "submit" }, "Connect")), dim("The app password stays on your server and can be taken back on your provider’s page at any time."));
  },
  alone(_r, act) {
    const set = b => tryIt(() => api("/v1/prefs", { body: b }));
    return page("What it may do alone", act, SETTINGS, load("/v1/prefs", p => { const [from, to] = /^\d/.test(p.quiet) ? p.quiet.split("-") : ["22", "8"], hour = v => h("select", {}, Array.from({ length: 24 }, (_, i) => h("option", { value: i, ...(Number(v) === i ? { selected: true } : {}) }, new Date(2026, 0, 1, i).toLocaleTimeString(undefined, { hour: "numeric" })))), a = hour(from), b = hour(to), night = () => set({ quiet: `${a.value}-${b.value}` }); a.onchange = b.onchange = night; a.ariaLabel = "Quiet from"; b.ariaLabel = "Quiet until";
      return [h("div", { class: "box" }, toggle("Ask before every send or delete", p.ask === "everything", on => set({ ask: on ? "everything" : "big" }), "Spending money, sharing access and posting in public always need your yes."), toggle("Look ahead for me", p.proactive, on => set({ proactive: on }), "It checks a few times a day what is going on and offers to help."), toggle("Quiet at night", p.quiet !== "off", on => on ? night() : set({ quiet: "off" }), "Only reminders ring then."), h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, "Quiet from")), a, h("span", {}, "to"), b))]; }),
      h("h2", {}, "Rules"), load("/v1/rules", (l, again) => l.filter(r => r.active).length ? h("ul", { class: "rows" }, l.filter(r => r.active).map(r => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, r.text)), h("button", { class: "round", type: "button", "aria-label": "Take this rule away", onclick: () => tryIt(async () => { await api(`/v1/rules/${r.id}`, { body: { active: false } }); again(); }) }, icon("close", 16)))))) : dim("None. Say “never text my ex” or “always ask before posting”.")));
  },
  voice(_r, act) {
    return page("Voice", act, SETTINGS, h("div", { class: "box" }, toggle("Answer out loud when I talk", V.aloud, setAloud, "What you type is answered in writing.")), h("h2", {}, "How it sounds here"), load("/v1/voices", v => { const all = [{ id: "", name: "The usual one", about: v.voices.find(x => x.id === v.usual)?.name ?? "" }, ...v.voices.filter(x => x.id !== v.usual), ...v.own.flatMap(o => o.voices.map(x => ({ id: `own:${o.ai}:${x.id}`, name: x.name, about: o.name })))]; const ul = h("ul", { class: "rows" }, all.map(x => h("li", {}, h("label", { class: "line pickone" }, h("input", { type: "radio", name: "voice", checked: V.voice === x.id, onchange: () => { setVoice(x.id); void speak("This is how I sound now.", { sample: x.id || v.usual }); } }), h("span", { class: "w" }, h("b", {}, x.name), h("small", {}, x.about)))))); return ul; }));
  },
  computers(_r, act) {
    return page("Computers", act, SETTINGS, load("/v1/doors", (v, again) => [h("ul", { class: "rows" }, v.list.map(d => h("li", {}, h("div", { class: "line" }, icon("desk"), h("span", { class: "w" }, h("b", {}, d.name), h("small", {}, d.helper ? `Wingman can use it${d.on ? "" : ", when it’s on"}` : d.me ? "This page" : `Last here ${moment(d.last)}`)), h("button", { class: "pill quiet", type: "button", onclick: () => d.me ? act.leave() : tryIt(async () => { await api(`/v1/doors/${d.id}`, { method: "DELETE" }); again(); }) }, "Sign out"))))), dim(`To use another one, open ${v.page.replace(/^https?:\/\//, "")} there and say the six digits it shows to Wingman.`), uses(v, again), v.list.some(d => d.helper && d.here) ? null : ring()]));
  },
};
/** The program that lets Wingman use this very computer: one line to paste, and what it can and can't do. */
function uses(v, again) {
  const mac = /Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2, win = /Win/.test(navigator.platform); if (!mac && !win) return null; const word = mac ? "Mac" : "PC";
  if (v.list.some(d => d.helper && d.here)) return h("div", { class: "uses" }, h("h3", {}, `Wingman uses this ${word}`), dim("Say “open Figma”, “click Export in Figma”, “find the invoice PDF”, “what’s on my screen?” or “lock my computer at 11”. On the iPad, add “on my computer”."), load("/v1/prefs", (p, again) => h("div", { class: "box" }, p.talk === undefined ? null : toggle(`Hold the right ${mac ? "Command" : "Ctrl"} key to talk`, p.talk, async on => { if (on) try { await allowMic(); } catch { note("The microphone is off for this page. Allow it next to the address, then try again."); return again(); } await tryIt(() => api("/v1/prefs", { body: { talk: on } })); }, "In any app. Let go, and Wingman does it. Leave this page open somewhere: it listens only while you hold the key."), toggle(`Ring on this ${word} too`, p.computer, on => tryIt(() => api("/v1/prefs", { body: { computer: on } })), "Reminders, questions and what your agents have for you."))));
  const box = h("div", { class: "uses" }), first = () => box.replaceChildren(h("h3", {}, `Let Wingman use this ${word}`), dim(`It opens apps and files, finds, sorts and sends you files, sees the screen when you ask, uses the mouse and keys for you, and sets the sound. It runs no commands, throws nothing away for good, and stays away from passwords and keys.`), h("p", {}, h("button", { class: "pill main", type: "button", onclick: () => tryIt(async () => {
    const l = await api("/v1/doors/helper", { method: "POST" }), line = mac ? l.mac : l.windows;
    box.replaceChildren(h("h3", {}, mac ? "Open Terminal and paste this line" : "Open PowerShell and paste this line"), h("div", { class: "paste" }, h("code", {}, line), h("button", { class: "pill main", type: "button", onclick: e => copy(line, e.currentTarget) }, "Copy")), dim(mac ? "Terminal: press Command and Space, type Terminal, press Return. Paste with Command and V, press Return again. The line works once, for ten minutes." : "PowerShell: press the Windows key, type PowerShell, press Enter. Paste with Ctrl and V, press Enter again. The line works once, for ten minutes."));
  }) }, "Set it up"))); first(); return box;
}
/** Notifications of this browser, asked for only here. */
function ring() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return null; const box = h("div", { class: "box" });
  const draw = async () => { const reg = await navigator.serviceWorker.getRegistration("/"), sub = await reg?.pushManager.getSubscription(); box.replaceChildren(toggle(`Ring on this ${THIS}`, !!sub && Notification.permission === "granted", async on => { try { if (!on) { await sub?.unsubscribe(); return void draw(); } if (await Notification.requestPermission() !== "granted") throw new Error("Notifications are off for this page. Allow them next to the address."); const r = await navigator.serviceWorker.register("/sw.js"), { key } = await api("/v1/push/key"); await navigator.serviceWorker.ready; const s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)) }); await api("/v1/push/subscribe", { body: s.toJSON() }); note("It rings here too now."); } catch (e) { note(e.message); } void draw(); }, "When an agent is done or needs you, also when this page is closed.")); };
  void draw(); return box;
}

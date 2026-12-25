// What opens beside the talk: the details of an agent or a group, everything that is yours, and the settings. One page at a time, each with a
// way back.
import { ACCOUNTS } from "./accounts.js";
import { api, homeNow, S } from "./api.js";
import { boardPanel } from "./board.js";
import { copy, total } from "./cards.js";
import { h, icon, link, moment, size, span, sure } from "./dom.js";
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
  agent: agentPanel, group: groupPanel, board: boardPanel, table: tableRoom, learn: learnRoom, ...ACCOUNTS,
  things(_r, act) {
    const open = k => () => act.room({ kind: k }), mail = S.home?.mail, own = (S.home?.reminders ?? []).filter(r => r.kind !== "lock");
    return page("My things", act, null, rows(row("day", "Today", own.length ? `${own.length} reminder${own.length === 1 ? "" : "s"}` : "", open("today")), mail?.linked ? row("reply", "Replies", mail.open ? `${mail.open} wait${mail.open === 1 ? "s" : ""} for you` : "", open("mail")) : null, row("file", "Files", "", open("files")), row("note", "Notes", "", open("notes")), maybe("/v1/hosted", row("globe", "Online", "", open("hosted"))), S.home?.tact?.linked ? row("tact", "Tact", "What all your AIs know about you", open("tact")) : null),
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
    const l = (S.home?.reminders ?? []).filter(r => r.kind !== "lock").sort((a, b) => a.at - b.at), off = r => tryIt(async () => { await api(`/v1/reminders/${r.id}`, { method: "DELETE" }); homeNow(); });
    return page(new Date().toLocaleDateString(undefined, { weekday: "long" }), act, THINGS, S.home?.sky ? h("p", { class: "sky" }, S.home.sky) : null,
      l.length ? h("ul", { class: "todo" }, l.map(r => { const once = r.kind === "reminder" && !r.schedule; return h("li", {}, once ? h("button", { class: "tick", type: "button", "aria-label": `Done: ${r.text}`, onclick: () => off(r) }) : icon(r.kind === "timer" ? "timer" : "bell"), h("span", { class: "w" }, h("b", {}, r.text || (r.kind === "timer" ? "Timer" : "Alarm")), h("small", {}, r.kind === "timer" ? r.at - Date.now() < 60_000 ? "Less than a minute left" : `${span(r.at - Date.now())} left` : moment(r.at) + (r.schedule ? ", again and again" : ""))), once ? null : h("button", { class: "round", type: "button", "aria-label": "Turn it off", onclick: () => off(r) }, icon("close", 16))); })) : dim("Nothing is set. Say “remind me to…” and it stands here."),
      dim("Your calendar and Apple’s Reminders are on your iPad. Ask “what do I have today” and Wingman looks there."));
  },
  mail(_r, act) {
    const mails = (v, again) => { const now = v.mails.filter(m => m.state !== "done" && m.state !== "sent"); return [v.problem ? dim(v.problem) : null, now.length ? now.map(m => mail(m, again)) : dim(v.linked ? "Everything is answered." : "Connect your mail under Settings, Apps and accounts."), v.owed?.length ? [h("h2", {}, "Promised"), h("ul", { class: "todo" }, v.owed.map(o => h("li", {}, h("button", { class: "tick", type: "button", "aria-label": "Done", onclick: () => tryIt(async () => { await api(`/v1/owed/${o.id}/done`, { method: "POST" }); again(); }) }), h("span", { class: "w" }, h("b", {}, o.what), h("small", {}, `${o.owes === "me" ? "You, to " : ""}${o.who ?? ""}${o.due ? `, ${o.due}` : ""}`)))))] : null]; };
    return page("Replies", act, THINGS, load("/v1/mail", mails));
    function mail(m, again) {
      const text = h("textarea", { rows: Math.min(12, (m.draft || "").split("\n").length + 2), value: m.draft ?? "", "aria-label": `Reply to ${m.who}` }), how = h("input", { placeholder: "Make it warmer, say Thursday…", "aria-label": "What should be different" });
      const send = h("button", { class: "pill main", type: "button", onclick: () => tryIt(async () => { const r = await api(`/v1/mail/${m.thread}/send`, { body: { text: text.value } }); send.disabled = true; send.textContent = "Sending"; undo.hidden = false; note(r.say ?? "It goes out in a few seconds."); setTimeout(again, 9000); }) }, "Send"), undo = h("button", { class: "pill", type: "button", hidden: true, onclick: () => tryIt(async () => { await api(`/v1/mail/${m.thread}/back`, { method: "POST" }); again(); }) }, "Hold it back");
      return h("article", { class: "mail" }, h("div", { class: "row" }, h("b", {}, m.who), h("small", {}, moment(m.at))), h("p", {}, m.summary || m.subject), m.draft ? text : null, m.ask ? h("p", { class: "asks" }, m.ask) : null, m.draft ? [h("small", { class: "dim" }, `Goes to ${m.to}`), h("form", { class: "row", onsubmit: e => { e.preventDefault(); if (how.value.trim()) tryIt(async () => { await api(`/v1/mail/${m.thread}/change`, { body: { say: how.value.trim() } }); again(); }); } }, send, undo, how)] : h("button", { class: "pill", type: "button", onclick: () => tryIt(async () => { await api(`/v1/mail/${m.thread}/done`, { method: "POST" }); again(); }) }, "Done"));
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
    return page(S.minis.find(m => m.slug === r.slug)?.title ?? "Small app", act, THINGS, load(`/v1/minis/${r.slug}`, (m, again) => {
      const save = () => tryIt(async () => { const d = {}; for (const f of m.fields) { const el = form.elements[f.key]; if (!el) continue; const v = f.type === "check" ? el.checked : f.type === "number" || f.type === "money" ? el.value === "" ? null : Number(el.value) : el.value; if (v !== null && v !== "") d[f.key] = v; } await api(`/v1/minis/${m.slug}/rows`, { body: d }); again(); }), g = m.show.group, of = k => m.fields.find(f => f.key === k), say = (f, v) => v === undefined || v === "" ? "" : f?.type === "money" ? total({ type: "money", value: Number(v) }, m.currency) : f?.type === "check" ? v ? f.label : "" : String(v);
      const form = h("form", { class: "entry", onsubmit: e => { e.preventDefault(); void save(); } }, m.fields.filter(f => !f.sum).map(f => h("label", { class: f.type === "check" ? "check" : "" }, h("span", {}, f.label), f.type === "choice" ? h("select", { name: f.key }, h("option", { value: "" }, ""), (f.options ?? []).map(o => h("option", { value: o }, o))) : f.type === "long" ? h("textarea", { name: f.key, rows: 3 }) : h("input", { name: f.key, type: f.type === "check" ? "checkbox" : f.type === "date" ? "date" : f.type === "money" || f.type === "number" ? "number" : f.type === "link" ? "url" : "text", step: "any" }))), h("button", { class: "pill main", type: "submit" }, `Add this ${m.one}`));
      const groups = new Map(); for (const x of m.rows) { const k = g ? say(of(g), x.data[g]) || "Other" : ""; groups.set(k, [...groups.get(k) ?? [], x]); }
      return [m.totals.length ? h("dl", { class: "sums" }, m.totals.map(t => h("div", {}, h("dd", {}, total(t, m.currency)), h("dt", {}, t.label)))) : null, h("details", { class: "add" }, h("summary", { class: "pill" }, `Add a ${m.one}`), form),
        m.rows.length ? [...groups].map(([k, l]) => [k ? h("h2", {}, k) : null, h("ul", { class: "todo" }, l.map(x => h("li", {}, m.show.done ? h("button", { class: `tick${x.data[m.show.done] ? " on" : ""}`, type: "button", "aria-label": of(m.show.done)?.label ?? "Done", "aria-pressed": String(!!x.data[m.show.done]), onclick: () => tryIt(async () => { await api(`/v1/minis/${m.slug}/rows/${x.id}`, { body: { [m.show.done]: !x.data[m.show.done] } }); again(); }) }) : null, h("span", { class: "w" }, h("b", {}, say(of(m.show.title), x.data[m.show.title]) || "Without a name"), h("small", {}, m.show.under.map(u => say(of(u), x.data[u])).filter(Boolean).join(", "))), m.show.value ? h("span", { class: "side" }, say(of(m.show.value), x.data[m.show.value])) : null, h("button", { class: "round", type: "button", "aria-label": "Delete this entry", onclick: () => tryIt(async () => { await api(`/v1/minis/${m.slug}/rows/${x.id}`, { method: "DELETE" }); again(); }) }, icon("close", 16)))))]) : dim(`Nothing in it yet. Say what happened, like “add a ${m.one}”.`),
        h("p", {}, h("a", { class: "pill quiet", href: `/v1/minis/${m.slug}/sheet`, download: `${m.slug}.csv` }, "Save as a table"))];
    }));
  },
  // ---------- settings ----------
  settings(_r, act) {
    const open = k => () => act.room({ kind: k });
    return page("Settings", act, null, rows(maybe("/v1/ais", row("brain", "AIs", "", open("ais"))), row("link", "Apps and accounts", "", open("apps")), maybe("/v1/vault", row("key", "Logins and cards", "", open("vault"))), row("hand", "What it may do alone", "", open("alone")), row("say", "Voice", "", open("voice")), row("desk", "Computers", "", open("computers"))), dim("Everything else is in Wingman on your iPad. You can also just say it: “be quiet at night”, “always ask before sending”."),
      way() ? h("div", { class: "box" }, h("div", { class: "line" }, icon("app"), h("span", { class: "w" }, h("b", {}, "Install Wingman"), h("small", {}, way() === "ask" ? "It gets its own window and its own icon." : HOW)), way() === "ask" ? h("button", { class: "pill quiet", type: "button", onclick: () => void install() }, "Install") : null)) : null,
      h("p", {}, h("button", { class: "pill", type: "button", onclick: () => act.leave() }, `Sign this ${THIS} out`)),
      h("p", { class: "paper" }, maybe("/privacy", h("a", { href: "/privacy", target: "_blank", rel: "noopener" }, "Privacy")), maybe("/terms", h("a", { href: "/terms", target: "_blank", rel: "noopener" }, "Terms"))));
  },
  apps(_r, act) {
    const find = h("input", { type: "search", placeholder: "Find an app", "aria-label": "Find an app" }); let all = [];
    const list = h("div", {}), line = (x, again) => { const on = x.state === "connected", bad = x.state === "broken"; return h("li", {}, h("div", { class: "line" }, h("span", { class: "letter" }, x.name[0]), h("span", { class: "w" }, h("b", {}, x.name), h("small", { class: bad ? "bad" : "" }, on ? x.who || x.detail || "Connected" : bad ? x.detail || "Not answering. Sign in again." : x.state === "blocked" ? x.detail : x.what)),
      on ? x.id === "tact" || !x.removable ? icon("check", 18) : h("button", { class: "pill quiet", type: "button", onclick: () => tryIt(async () => { await api(`/v1/oauth/${x.id}/signout`, { method: "POST" }); again(); }) }, "Disconnect") : x.state === "blocked" || x.how === "none" ? null
        : h("button", { class: "pill", type: "button", onclick: () => x.how === "form" ? act.room({ kind: "mailbox" }) : tryIt(async () => { const r = await api(`/v1/oauth/${x.id}/start`, { body: {} }); if (r.url) location.href = r.url; else if (r.code) note(`Type ${r.code} at github.com/login/device.`); else again(); }) }, x.how === "form" ? "Set up" : "Sign in"))); };
    const draw = again => { const q = find.value.trim().toLowerCase(), hit = all.filter(x => !q || `${x.name} ${x.what} ${x.words ?? ""}`.toLowerCase().includes(q)), on = hit.filter(x => x.state === "connected" || x.state === "broken"), off = hit.filter(x => !on.includes(x)).slice(0, q ? 40 : 12); list.replaceChildren(...[on.length ? [h("h2", {}, "In use"), h("ul", { class: "rows" }, on.map(x => line(x, again)))] : null, off.length ? [h("h2", {}, on.length ? "More" : "To connect"), h("ul", { class: "rows" }, off.map(x => line(x, again)))] : null].flat(2).filter(Boolean)); };
    return page("Apps and accounts", act, SETTINGS, find, load("/v1/services?v=2", (l, again) => { all = l; find.oninput = () => draw(again); draw(again); return list; }));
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

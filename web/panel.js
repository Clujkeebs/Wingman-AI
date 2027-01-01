// The details of one agent, beside its talk: what it does by itself, what it remembers, which apps it may use, its computer, and the rest.
// What an older brain doesn't send yet is left out.
import { api, changed, homeNow, loadAgent, S } from "./api.js";
import { awayZone, dayOf, deviceZone, h, icon, menu, moment, onceWhen, pop, sure, sureAt, sync } from "./dom.js";
import { face, faceOf, keep, KINS, mark, NAMES, SHAPES } from "./faces.js";
import { ground } from "./scene.js";
import { part, segment, routineSwitch } from "./page.js";
import { note } from "./talk.js";
import { work } from "./work.js";

const agentOf = slug => S.home?.agents.find(a => a.slug === slug) ?? S.agents.get(slug), tryIt = async f => { try { return await f(); } catch (e) { note(e.message); } };
/** One field that adds something. What is wrong stands right under it. */
function adder(hint, label, f, word = "Add") {
  const box = h("input", { placeholder: hint, "aria-label": label, autocomplete: "off", maxlength: 1000 }), go = h("button", { class: "pill main quiet", type: "submit", hidden: true }, word), bad = h("p", { class: "bad", role: "alert", hidden: true });
  let revision = 0;
  box.addEventListener("input", () => { revision++; go.hidden = !box.value.trim(); bad.hidden = true; });
  return h("form", { class: "adder", onsubmit: async e => {
    e.preventDefault();
    const raw = box.value, sent = revision;
    if (!raw.trim() || go.disabled) return;
    go.disabled = true;
    try {
      await f(raw.trim());
      if (sent === revision && raw === box.value) { box.value = ""; go.hidden = true; }
    } catch (x) {
      bad.textContent = sent === revision ? x.message : "The earlier request was not confirmed. " + x.message;
      bad.hidden = false;
    } finally {
      go.disabled = false;
      if (document.activeElement === go) box.focus();
    }
  } }, h("div", { class: "row" }, icon("plus", 18), box, go), bad);
}

// ---------- what can be done with it, here and in the small menu in the list ----------
const does = {
  pause: a => tryIt(async () => { await api(`/v1/agents/${a.slug}`, { body: { paused: a.status !== "paused" } }); homeNow(); if (S.agents.has(a.slug)) await loadAgent(a.slug); }),
  copy: (a, act) => tryIt(async () => { const c = await api(`/v1/agents/${a.slug}/copy`, { method: "POST" }); note(`${c.name} knows what ${a.name} knows, and starts fresh.`); await act.found(); act.go({ agent: c.slug }); }),
  remove: (a, act) => tryIt(async () => { await api(`/v1/agents/${a.slug}`, { method: "DELETE" }); note(`${a.name} is gone. Say “undo” to get it back.`); homeNow(); act.left({ agent: a.slug }); }),
};
const leaves = a => a.kind === "code" ? `${a.name} stops working. What it saved on GitHub stays there.` : `${a.name} stops working and leaves your list.`;
export const agentMenu = (by, a, act) => menu(by, [["chat", "Open", () => act.go({ agent: a.slug })], a.needsModel ? null : [a.status === "paused" ? "play" : "pause", a.status === "paused" ? "Carry on" : "Pause", () => does.pause(a)], a.own || !a.bird ? null : ["copy", "Make a copy", () => does.copy(a, act)], a.own ? null : ["bin", "Remove", () => sureAt(by, leaves(a), "Remove", () => does.remove(a, act)), "", "bad"]]);

// ---------- its bird ----------
/** Another shape or colour, right at the bird. */
function chooser(by, a) {
  let b = { ...faceOf(a, S.home?.agents) }; const box = h("div", { class: "chooser", role: "dialog", "aria-label": `How ${a.name} looks` });
  const set = more => { b = { ...b, ...more }; const v = agentOf(a.slug), had = v.bird; if (had) { v.bird = b; const d = S.agents.get(a.slug); if (d) d.bird = b; } else keep(a.slug, b); changed("bird"); draw(); if (had) void api(`/v1/agents/${a.slug}`, { method: "PATCH", body: { bird: b } }).then(homeNow, e => { v.bird = had; changed("bird"); note(e.message); }); };
  const draw = () => { const at = document.activeElement?.dataset?.pick; const query = h("input", { type: "search", placeholder: "Search " + SHAPES.length + " animals", "aria-label": "Find an animal", oninput: () => { for (const btn of box.querySelectorAll(".shapes button")) btn.hidden = !btn.title.toLowerCase().includes(query.value.toLowerCase()); } }); box.replaceChildren(query, h("div", { class: "shapes" }, SHAPES.map(s => h("button", { type: "button", "data-pick": s, "aria-label": NAMES[s] ?? s, title: NAMES[s], "aria-pressed": String(s === b.shape), onclick: () => set({ shape: s }) }, mark({ shape: s, kin: b.kin }, { size: 40 })))), h("div", { class: "colours" }, KINS.map(k => h("button", { type: "button", "data-pick": k, "data-kin": k, "aria-label": NAMES[k] ?? k, title: NAMES[k], "aria-pressed": String(k === b.kin), onclick: () => set({ kin: k }) })))); if (at) box.querySelector(`[data-pick="${at}"]`)?.focus(); };
  draw(); if (pop(by, box, { side: "middle" })) box.querySelector('[aria-pressed="true"]')?.focus();
}

// ---------- when a routine runs ----------
const DAYS = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
/** Picks for a time in the words of a schedule: "weekdays 08:00", "weekly mon 09:00", "every 2h". */
function hours(schedule, words) {
  const m = schedule?.match(/^(daily|weekdays|weekly \w{3}) (\d\d?):(\d\d)$/), e = schedule?.match(/^every ([124])h$/), key = m?.[1] ?? (e ? e[0] : "");
  const days = h("select", { "aria-label": "Which days" }, [...(key ? [] : [["", words]]), ["daily", "Every day"], ["weekdays", "Every weekday"], ...Object.entries(DAYS).map(([k, d]) => [`weekly ${k}`, `Every ${d}`]), ["every 1h", "Every hour"], ["every 2h", "Every 2 hours"], ["every 4h", "Every 4 hours"]].map(([v, t]) => h("option", { value: v, ...(v === key ? { selected: true } : {}) }, t)));
  const at = h("input", { type: "time", "aria-label": "At", value: m ? `${m[2].padStart(2, "0")}:${m[3]}` : "" }), show = () => { at.hidden = !days.value || days.value.startsWith("every"); }; days.onchange = show; show();
  return { el:h("div", {class:"row hours"}, days, at), days, at, value:() => {
    if (!days.value) return null;
    if (days.value.startsWith("every")) return days.value;
    return at.value && at.validity.valid ? `${days.value} ${at.value.slice(0,5)}` : "";
  }};
}

// ---------- the panel ----------
const TABS = [["details", "Details"], ["computer", "Computer"], ["more", "More"]];
export function agentPanel({ slug, tab, live: on }, act) {
  const hero = h("div", { class: "hero" }), body = h("div", { class: "inside" }), at = { routine: null, note: null, edit: null }, path = `/v1/agents/${slug}`;
  const box = h("section", { class: `page person${on ? " watching" : ""}`, "aria-label": "Details" }, h("button", { class: "round shut", type: "button", "aria-label": "Close the details", onclick: () => act.shutSide() }, icon("close", 18)), hero,
    h("div", { class: "tabs", role: "tablist" }, TABS.map(([k, t]) => h("button", { type: "button", role: "tab", "aria-selected": String(k === tab), tabindex: k === tab ? 0 : -1, onclick: () => act.side(k), onkeydown: e => { const i = TABS.findIndex(x => x[0] === tab) + ({ ArrowRight: 1, ArrowLeft: -1 }[e.key] ?? 0), to = TABS[(i + 3) % 3][0]; if (to !== tab) { act.side(to); document.querySelector('.tabs [aria-selected="true"]')?.focus(); } } }, t))), body);
  // Use the same snapshot as the draft handoff, even if the sidebar refresh is late.
  const top = () => { const a = S.agents.get(slug) ?? agentOf(slug); if (!a) return; const sig = JSON.stringify([a.name, a.role, a.status, a.unseen > 0, faceOf(a, S.home?.agents)]); if (hero.dataset.sig === sig) return; const held = hero.contains(document.activeElement); hero.dataset.sig = sig; const size = on ? 48 : 104, bird = face(a, S.home?.agents, { size, dot: false });
    // The button of the bird stays the same one, so that what is open at it keeps its place.
    let b = hero.querySelector(".birdkey"); if (a.own) b = bird; else { b ??= h("button", { class: "birdkey", type: "button", title: "Choose its look", onclick: e => chooser(e.currentTarget, agentOf(slug)) }); b.setAttribute("aria-label", `Choose how ${a.name} looks`); b.replaceChildren(bird); }
    const words = h("div", { class: "w" }, h("h1", {}, a.name), h("p", { class: "job", title: a.role }, a.role)); if (b.isConnected) hero.lastChild.replaceWith(words); else hero.replaceChildren(b, words); if (held && !hero.contains(document.activeElement)) b.focus?.(); };
  const redraw = { details, computer, more }[tab](); box.redraw = () => { top(); redraw(); }; box.redraw(); return box;

  function details() {
    let reveal = /^timer:(o\d+)$/.exec(act.asked)?.[1];
    if (reveal) { at.routine = reveal; act.asked = null; }
    const routines = h("ul", { class: "rows" }), notes = h("ul", { class: "rows" }), apps = h("ul", { class: "rows" }), wait = h("i", { class: "spin" }), hoursOnly = h("div", {}), job = work(slug, act);
    const now = () => S.agents.get(slug), again = () => loadAgent(slug).catch(() => {}), name = agentOf(slug)?.name ?? "it";
    // When a read is superseded by a progress event, only the most recent
    // agent snapshot will render. Rebuild just the switch row on that read,
    // including when the server returned exactly the original setting.
    const checkSwitch = new Map();
    const addRoutine = adder("Check prices every Monday at 9", "Add a routine", async t => {
      const tz = deviceZone();
      if (!tz) throw new Error("Check this device’s time zone first.");
      if (now()?.routineClock !== 1) throw new Error("Update the server to save a routine in this device’s time zone. Your draft is still here.");
      const { routine } = await api(`${path}/routines`, { body: { local: { say: t, tz } } });
      const rows = now()?.routines;
      if (rows && !rows.some(x => x.id === routine.id)) rows.push(routine);
      draw(); void again();
    });
    const example = (label, sentence) => h("button", { type: "button", class: "pill quiet", onclick: () => {
      const field = addRoutine.querySelector("input");
      if (!field.value.trim()) { field.value = sentence; field.dispatchEvent(new Event("input")); }
      field.focus(); field.select();
    } }, label);
    const other = S.home?.agents.find(x => !x.own && x.slug !== slug);
    // A recovered one-time item leaves the list immediately. Keep its
    // receipt with the panel so the user still gets an acknowledgement.
    const recovered = h("div", {}), receipts = new Map();
    const one = part("Routines", h("div", { class: "box" }, routines, recovered, addRoutine,
      h("div", { class: "line" }, example("On new email", "When a new email arrives, draft a reply if one is needed"),
        other ? example("After a teammate", `When ${other.name} finishes, review the result and flag anything missing`) : null)));
    const two = part("What it remembers", h("div", { class: "box" }, notes, adder("Tell it something to remember", `Tell ${name} something to remember`, async t => { const { note: n } = await api(`${path}/notes`, { body: { text: t } }); now()?.notes?.unshift(n); draw(); void again(); }, "Keep")));
    const three = part("Apps it may use", h("div", { class: "box" }, apps));
    function editor(r, zone) {
      // Capture the row the user opened. A live refresh must not give
      // an old form permission to overwrite a new version.
      const to = now()?.chat?.to, revision = r.edit;
      const supported = now()?.routineEdit === 1 && [to, revision].every(x => typeof x === "string" && /^[0-9a-f]{64}$/.test(x));
      const notify = r.kind === "event" && !r.task;
      const title = h("input", {value:r.title}), task = h("textarea", {rows:4,value:r.task ?? "",
        placeholder:notify ? "Leave empty for notifications only" : undefined});
      const when = r.kind === "event" ? null : hours(r.schedule, r.when);
      const alert = h("p", {class:"bad",role:"alert",hidden:true});
      const save = h("button", {class:"pill main quiet",type:"submit"}, "Save");
      const close = h("button", {class:"pill quiet",type:"button",onclick:() => {
        at.edit = null; draw(); if (unknown) void again();
      }}, "Cancel");
      const form = h("form", {class:"entry fold",novalidate:true,onsubmit:submit},
        h("label", {}, h("span", {}, "Name"), title), h("label", {}, h("span", {}, "What it does"), task),
        when ? h("div", {class:"label"}, h("span", {}, zone ? `When · ${zone}` : "When"), when.el) : null,
        alert, h("div", {class:"row wrap"}, save, close));
      let unknown = null, conflict = false;
      const warn = (message, field) => {
        alert.textContent = message; alert.hidden = false;
        if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
        // Include the correction controls, even when the warning wraps.
        if (form.offsetHeight <= box.clientHeight) form.scrollIntoView({block:"nearest",behavior:"instant"});
        else if (!field) alert.scrollIntoView({block:"center",behavior:"instant"});
      };
      form.addEventListener("input", e => {
        e.target.removeAttribute("aria-invalid");
        if (!unknown && !conflict) alert.hidden = true;
      });
      function lock() {
        const frozen = !!unknown || save.disabled;
        title.readOnly = task.readOnly = frozen;
        if (when) { when.at.disabled = when.days.disabled = frozen; }
        close.disabled = save.disabled;
      }
      async function submit(e) {
        e.preventDefault();
        if (save.disabled || !form.isConnected || conflict) return;
        if (!supported) return warn("Update the server to edit safely. Your changes are still here.");
        const name = title.value.trim(), words = task.value.trim(), time = when?.value();
        if (!name || name.length > 60) return warn("Use a name of 1 to 60 characters.",title);
        const max = r.kind === "event" ? 1000 : 2000;
        if (!words && !notify) return warn("Describe what the task should do.",task);
        if (words.length > max) return warn(`Shorten the task to ${max === 1000 ? "1,000" : "2,000"} characters or fewer.`,task);
        if (time === "") return warn("Choose a time before saving.",when.at);
        const fields = unknown ?? {title:name,task:words,...(time && time !== r.schedule ? {schedule:time} : {})};
        save.disabled = true; save.textContent = unknown ? "Checking…" : "Saving…"; lock();
        const endpoint = `${path}/routines/${r.id}`;
        try {
          // The keyed form stays mounted through live updates. Only close
          // on the saved fields. Never resend an uncertain write to check it.
          const {routine:saved} = await api(endpoint, {cache:"no-store",signal:AbortSignal.timeout(15000),
            ...(unknown ? {} : {method:"PATCH",body:{edit:{to,revision,fields}}})});
          if (!form.isConnected) return;
          if (saved?.id !== r.id || saved.on !== r.on || saved.kind !== r.kind || saved.timezone !== r.timezone ||
              saved.schedule !== (fields.schedule ?? r.schedule) ||
              saved.title !== fields.title || saved.task !== fields.task) throw new Error();
          const current = now()?.routines?.find(x => x.id === r.id);
          if (current === r) Object.assign(current, saved);
          const restore = document.activeElement === document.body || form.contains(document.activeElement);
          at.edit = null; draw(); homeNow(); void again();
          if (restore) routines.querySelector(`[data-key="${r.id}"] button.w`)?.focus({preventScroll:true});
        } catch (error) {
          if (!form.isConnected) return;
          if (!unknown && [403,404,409].includes(error.status)) {
            conflict = true;
            warn(error.message);
            void again();
          } else if (!unknown && error.status === 400) warn(error.message);
          else {
            warn(unknown ? "The saved version couldn’t be matched. Your edit is still here." :
              "Couldn’t confirm the save. Check the saved version without sending it again.");
            unknown = fields;
          }
        } finally {
          save.disabled = false; save.textContent = unknown ? "Check saved version" : "Save";
          close.textContent = unknown ? "Close" : "Cancel"; lock();
          if (conflict) save.disabled = true;
          if ((unknown || conflict) && form.isConnected) save.parentElement.scrollIntoView({block:"nearest",behavior:"instant"});
        }
      }
      return form;
    }
    const routine = r => {
      const zone = awayZone(r), here = zone ? " here" : "";
      const whenText = r.id.startsWith("o") ? onceWhen(r) : zone ? `${r.when} · ${zone}` : r.when;
      const missed = r.missed && Number.isFinite(r.missed.at) ? r.missed : null;
      const slot = r.recovery?.slot, route = now()?.chat;
      const bound = missed && [slot,route?.to,route?.model].every(x=>typeof x === "string" && /^[0-9a-f]{64}$/.test(x));
      const manual = !missed && !r.id.startsWith("o") &&
        [r.manual,route?.to,route?.model].every(x=>typeof x==="string" && /^[0-9a-f]{64}$/.test(x));
      const confirmed = !!bound && r.recovery?.accepted === true;
      const occurrence = missed ? r.id + "@" + missed.at : "manual:" + r.id;
      const changedSinceTap = missed && Array.from(receipts.values()).some(
        prior => prior.occurrence === occurrence && prior.slot !== slot);
      const reason = missed && !confirmed && (
        !bound ? "Update the server to recover this missed time safely." :
        changedSinceTap ? "The routine or AI changed. Check the details and chat before trying again." : ({
        question:"The agent needed your answer. Check the chat before choosing Run now.",
        model:route?.route ? "No AI was available then. Choose Run now to try with the current AI." : "No AI was available. Connect one, then choose Run now.",
        paused:"The agent was paused. Resume it before choosing Run now.",
        busy:"The agent was busy. Check its progress before choosing Run now.",
        review:"Check the saved instructions before running this routine."
      })[missed.reason]);
      const notice = reason ? h("p", {class:"routine-miss",role:"status"},
        h("strong", {}, "Missed " + moment(missed.at) + here + ". "), reason) : null;
      // A single occurrence can be removed but cannot be paused.
      const single = r.id.startsWith("o"), once = !!missed && single;
      const open = at.routine === r.id, edit = at.edit === r.id, line = h("div", { class: "line" }, h("button", { class: "w", type: "button", "aria-expanded": String(open), onclick: () => { at.routine = open ? null : r.id; at.edit = null; draw(); routines.querySelector(`[data-key="${r.id}"] button`)?.focus(); } }, h("b", {}, r.title), h("small", {}, !open && confirmed ? "Request accepted · " + whenText : reason && !open ? "Missed · " + whenText : whenText)));
      if (!single) {
        const d = now(), binding = d.routineSwitch === 1 ? {id:r.id,to:d.chat?.to,revision:r.edit} : null;
        line.append(routineSwitch(r,slug,r.id,binding,line.firstElementChild,async () => {
          checkSwitch.set(r.id,now());
          homeNow();
          await again();
          if (box.isConnected) draw();
        }));
      }
      if (!single && checkSwitch.has(r.id)) line.querySelector('[role="switch"]').disabled = true;
      if (!open) return h("li", {}, line);
      if (edit) {
        line.querySelector('[role="switch"]').disabled = true;
        return h("li", {class:"open"},line,editor(r, zone));
      }
      // Remember a pending/ambiguous recovery while this panel is open.
      // Rebuilding the row on collapse must not re-enable another request.
      const key = missed ? r.id + "@" + (slot || missed.at) : manual ? occurrence + "@" + r.manual : null;
      const state = receipts.get(key) ?? {
        occurrence, slot, feedback:h("p", { class:"run-feedback", role:"status", hidden:true })
      };
      const acceptedText = missed
        ? "Request accepted for " + moment(missed.at) + here + ". Check the agent chat for the result."
        : "Request accepted. Check the agent chat for the result.";
      const show = (message, locked) => {
        if (state.confirmed) { message = acceptedText; locked = true; }
        state.locked = locked;
        state.run.disabled = locked;
        if (state.notice) state.notice.hidden = locked;
        if (once && !state.feedback.parentNode) recovered.append(state.feedback);
        state.feedback.hidden = false;
        state.feedback.textContent = once ? r.title + " — " + message : message;
      };
      if (notice && state.locked) notice.hidden = true;
      state.notice = notice;
      const run = state.run = h("button", { class: "pill quiet", type: "button", disabled: !!state.locked || (missed ? !bound || !r.on || !route?.route : !manual), onclick: async () => {
        if (state.locked || run.disabled) return;
        if (key) {
          for (const [priorKey, prior] of receipts)
            if (prior.occurrence === occurrence && priorKey !== key) receipts.delete(priorKey);
          receipts.set(key, state);
        }
        show("Requesting a run…", true);
        const unknown = "Run not confirmed. Check the agent chat before trying again.";
        try {
          // Recovery claims a specific missed time. A separate, deliberate
          // manual run gets one immutable reference even if HTTP retries it.
          const base = path + "/routines/" + r.id;
          let accepted = false;
          if (missed) {
            const result = await api(base + "/recover", { body:{slot,to:route.to,model:route.model} });
            accepted = result.ok === true && result.accepted === true && result.slot === slot;
          } else {
            const ref = crypto.randomUUID(), endpoint = base + "/requests/" + ref;
            const matches = x => x?.ok === true && x.accepted === true && x.ref === ref && x.revision === r.manual;
            try {
              accepted = matches(await api(endpoint,{body:{revision:r.manual,to:route.to,model:route.model},
                signal:AbortSignal.timeout(20000)}));
            } catch (e) {
              if (e.status && e.status<500) throw e;
            }
            // An ambiguous response permits one read, never a second write.
            if (!accepted && now()?.chat?.to === route.to) {
              show("Checking whether the run was accepted…", true);
              try {
                accepted = matches(await api(endpoint,{cache:"no-store",signal:AbortSignal.timeout(8000)}));
              } catch {}
            }
          }
          if (missed && accepted) state.confirmed = true;
          show(accepted ? acceptedText : unknown, !!missed || !accepted);
          homeNow();
        } catch (e) {
          show(e.status === 409 ? e.message : unknown, e.status !== 409);
          if (e.status === 409) void again();
        }
      } }, "Run now");
      if (confirmed) {
        state.confirmed = true;
        show(acceptedText,true);
      }
      const revision = r.edit, to = route?.to;
      const remove = by => {
        if (!single && (now()?.routineRemove !== 1 ||
            ![revision,to].every(x => typeof x === "string" && /^[0-9a-f]{64}$/.test(x)))) {
          note("Reopen the agent or update the server to remove this routine safely.");
          void again(); return;
        }
        const commit = async () => {
          if (!box.isConnected || by.disabled) return;
          if (!by.isConnected) {
            // A live refresh can replace the selected row but leave its
            // confirmation on screen. Never apply it to the new content.
            note("The displayed routine changed. Check the current details before removing it.");
            return;
          }
          by.disabled = true;
          try {
            const reply = await api(`${path}/routines/${r.id}`, single ? {method:"DELETE"} :
              {method:"PATCH",body:{remove:{revision,to,confirmed:true}},signal:AbortSignal.timeout(10000)});
            if (!box.isConnected) return;
            if (single ? reply.ok !== true : reply.removed !== r.id || reply.revision !== revision)
              throw new Error("Missing receipt");
            // A newer item may already occupy m1. Never filter by id alone.
            const d = now(), current = d?.routines?.find(x => x.id === r.id);
            if (current && (single || current.edit === revision)) {
              d.routines = d.routines.filter(x => x !== current);
              if (at.routine === r.id) at.routine = null;
              draw();
            }
            homeNow();
          } catch (error) {
            if (box.isConnected) note(error.status === 409 ? error.message :
              "Couldn’t confirm removal. Check the current schedule before trying again.");
          } finally {
            by.disabled = false;
            if (box.isConnected) void again();
          }
        };
        sureAt(by, `Remove “${r.title}” from the schedule? ${whenText}`,
          single ? "Remove task" : "Remove routine", commit, {focusKeep:true});
      };
      return h("li", { class: "open" }, line,
        h("div", { class: "fold" }, notice, !missed && !manual ? h("p",{class:"dim"}, single ? "Scheduled once. Check the time before making another request." : "Reopen this agent or update your server to run this routine safely.") : null, !confirmed && (bound || manual) && route?.route ? h("p",{class:"dim"}, "Runs with " + route.route) : null, r.task && r.task !== r.title ? h("p", {}, r.task) : null, h("p", { class: "dim" }, [!r.on ? "It is off." : r.next && !single ? `Next: ${moment(r.next)}${here}.` : r.kind === "event" ? "It runs by itself when that happens." : "", r.last ? `Previous time ${moment(r.last)}${here}.` : ""].filter(Boolean).join(" ")), h("div", { class: "row wrap" },
          single && !missed ? null : run, single ? null : h("button", { class: "pill quiet", type: "button", onclick: () => { at.edit = r.id; draw(); routines.querySelector("form input")?.focus(); } }, "Change"),
          h("button", { class: "pill quiet bad", type: "button", onclick: e => remove(e.currentTarget) }, "Remove")), once ? null : state.feedback));
    };
    const memory = n => {
      const forget = () => tryIt(async () => { await api(`${path}/notes/${n.id}`, { method: "DELETE" }); const d = now(); d.notes = d.notes.filter(x => x.id !== n.id); at.note = null; draw(); }), from = `${n.from}, ${dayOf(n.at)}${n.until ? `. Kept until ${dayOf(n.until)}` : ""}`;
      if (at.note !== n.id) return h("li", {}, h("div", { class: "line" }, h("button", { class: "w", type: "button", title: "Change it", onclick: () => { at.note = n.id; draw(); notes.querySelector("textarea")?.focus(); } }, h("span", {}, n.text), h("small", {}, from)), h("button", { class: "round small", type: "button", "aria-label": `Forget “${n.text}”`, title: "Forget it", onclick: forget }, icon("close", 15))));
      const text = h("textarea", { rows: 3, value: n.text, "aria-label": "What it remembers" }), save = async () => { const t = text.value.trim(); if (!t) return forget(); await tryIt(async () => { await api(`${path}/notes/${n.id}`, { method: "PATCH", body: { text: t } }); n.text = t; at.note = null; draw(); }); };
      text.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void save(); } else if (e.key === "Escape") { e.stopPropagation(); at.note = null; draw(); } });
      return h("li", { class: "open" }, h("form", { class: "entry fold", onsubmit: e => { e.preventDefault(); void save(); } }, text, h("div", { class: "row wrap" }, h("button", { class: "pill main quiet", type: "submit" }, "Save"), h("button", { class: "pill quiet", type: "button", onclick: () => { at.note = null; draw(); } }, "Cancel"), h("button", { class: "pill quiet bad", type: "button", onclick: forget }, "Forget it"))));
    };
    const app = x => h("li", {}, h("div", { class: "line" }, h("b", {}, x.name), segment(`May it use ${x.name}?`, [["all", "Yes"], ["read", "Only look"], ["off", "No"]], x.use, use => tryIt(async () => { const had = x.use; x.use = use; try { await api(path, { method: "PATCH", body: { apps: { [x.id]: use } } }); } catch (e) { x.use = had; draw(); throw e; } }))));
    const draw = () => {
      const d = now(); wait.hidden = !!d; one.hidden = !d?.routines; two.hidden = !d?.notes; three.hidden = !d?.apps?.length; if (!d) return; job.draw(); /* What is being written in stays as it is, whatever comes in. */ const l = (x, make, open = false, edit = false) => ({ key: String(x.id), sig: edit ? "edit" : JSON.stringify([x, open, make === routine ? [d.routineSwitch,d.chat?.to] : null]), make: () => make(x) });
      for (const [id,previous] of checkSwitch) {
        if (previous === d) continue;
        checkSwitch.delete(id);
        if (at.edit !== id) {
          const item = [...routines.children].find(el => el.dataset.key === id);
          if (item) delete item.dataset.sig;
        }
      }
      sync(routines, d.routines?.length ? d.routines.map(r => l(r, routine, at.routine === r.id, at.edit === r.id)) : [{ key: "none", sig: "1", make: () => h("li", { class: "none" }, "No routines scheduled.") }]);
      if (reveal) {
        const target = routines.querySelector(`[data-key="${reveal}"]`);
        if (target) {
          reveal = null;
          // A keyboard or assistive control may already have moved
          // focus before this frame. Respect that newer choice.
          const initial = document.activeElement;
          requestAnimationFrame(() => {
            const current = document.activeElement;
            if (!target.isConnected || box.contains(current) ||
              (current !== initial && current !== document.body)) return;
            target.querySelector("button")?.focus({preventScroll:true});
            target.scrollIntoView({block:"nearest"});
          });
        }
      }
      sync(notes, d.notes?.length ? d.notes.map(n => l(n, memory, false, at.note === n.id)) : [{ key: "none", sig: "1", make: () => h("li", { class: "none" }, "Nothing yet. It notes what you tell it and what it learns on the way.") }]);
      sync(apps, (d.apps ?? []).map(x => l(x, app)));
      hoursOnly.hidden = !!d.routines; const v = agentOf(slug), sig = JSON.stringify([v?.hours, v?.next]); if (!d.routines && hoursOnly.dataset.sig !== sig) { hoursOnly.dataset.sig = sig; hoursOnly.replaceChildren(part("When it works by itself", h("div", { class: "box" }, h("p", { class: "none" }, v?.hours ? `${v.hours[0].toUpperCase()}${v.hours.slice(1)}.${v.next ? ` Next: ${moment(v.next)}.` : ""}` : "Only when you ask."), h("button", { class: "line", type: "button", onclick: () => { act.side("more", "edit"); } }, icon("pen"), h("b", {}, "Change it"))))); }
    };
    body.append(wait, job.goal, hoursOnly, one, job.tables, two, three, job.how); if (act.asked === "routine") { act.asked = null; setTimeout(() => one.querySelector(".adder input").focus(), 60); } return draw;
  }

  function computer() {
    const a = agentOf(slug); body.append(...(on ? live(slug, a) : closed(a))); return () => {};
  }

  function more() {
    const a = agentOf(slug); if (!a) return () => {}; const which = h("div", {}), alone = h("div", {}), taught = h("div", {}), rest = h("div", { class: "box" }), set = b => tryIt(async () => { await api(path, { body: b }); homeNow(); await loadAgent(slug); });
    const endpoint = path + "/model";
    // Capture the reason before the focus request is consumed. Opening
    // general settings through More still shows the full account manager.
    const review = act.asked === "agent-model" || act.asked === "file-model" ? act.asked : null;
    const manage = () => h("button", { class: "pill quiet", type: "button", onclick: () =>
      act.room(review ? {kind:"ais", forAgent:slug, review} : {kind:"ais"}) }, "Manage models");
    const retry = message => {
      which.replaceChildren(h("p", { class: "dim", role: "alert" }, message),
        h("div", { class: "row wrap" }, h("button", { type: "button", class: "pill quiet", onclick: read }, "Reload models"), manage()));
    };
    const read = async () => {
      which.className = "reply-picker";
      which.replaceChildren(h("p", { class: "dim", role: "status" }, "Checking agent models…"));
      try {
        const view = await api(endpoint, { cache: "no-store" });
        if (!which.isConnected) return;
        render(view);
        if (review && act.asked === review) {
          act.asked = null;
          which.scrollIntoView({block:"nearest"});
          which.querySelector("select, button")?.focus({preventScroll:true});
        }
      } catch (e) {
        if (which.isConnected) retry(e.status === 404 ? "Reopen this agent or update the server to choose a model." : "Couldn’t load this agent’s models.");
      }
    };
    const render = (view, saved = false) => {
      const { choices, selected, fallback, reconnect } = view;
      const name = agentOf(slug)?.name || a.name;
      const label = row => {
        const duplicate = choices.some(x => x.id !== row.id && x.name === row.name && x.model === row.model);
        return [row.model || "Missing model", row.name, ...(duplicate ? ["Connection " + row.id] : [])].join(" · ");
      };
      const title = h("b", {}, "Model for new runs");
      if (!choices.length && !fallback && selected === null) {
        return which.replaceChildren(title, h("p", { class: "dim", role: "status" },
          reconnect ? "Connection removed. Add an agent model, then choose it here before resuming." : "No agent model is connected. Chat replies and agent work use separate settings."), manage());
      }
      const current = choices.find(x => x.id === selected);
      const defaultLabel = fallback ? "Agent default · " + fallback : "Agent default · unavailable";
      const currentText = selected === null ? defaultLabel : selected === 0 ?
        (view.server || "Server model unavailable") : current ? label(current) : "Unavailable model";
      const pick = h("select", { "aria-label": "Model for " + name },
        reconnect ? h("option", {value:"review",disabled:true}, "Choose a model") : null,
        h("option", { value: "", disabled:!fallback }, defaultLabel),
        selected !== null && !current ? h("option", { value: selected, disabled: true }, currentText) : null,
        choices.map(x => h("option", { value: x.id, disabled: !x.ready }, label(x) + (x.ready ? "" : " · Check connection"))));
      pick.value = reconnect ? "review" : String(selected ?? "");
      const state = h("p", { class: "dim", role: "status" },
        reconnect ? (view.interrupted
          ? "Connection removed. Check what already happened before resuming. The interrupted request won’t be sent again."
          : "Connection removed. This agent is paused. Choose a model for its waiting work.")
          : (saved ? "Saved · " : "Current · ") + currentText + (current && !current.ready ? ". Check this connection." : "") +
            (view.resumeReview ? view.interrupted ? ". Still paused. Check earlier actions before resuming." : ". Still paused. Choose Carry on to resume." : ""));
      const info = h("p", { class: "dim", hidden: true });
      const apply = h("button", { class: "pill main quiet", type: "button", hidden: true }, "Use for " + name);
      const resume = h("button", {type:"button", class:"pill main"}, "Carry on");
      resume.onclick = async () => {
        if (resume.disabled || resume.hidden || !view.resumeReview) return;
        resume.disabled = pick.disabled = true;
        try {
          const result = await api(endpoint, {body:{binding:view.binding,resume:true}});
          if (!which.isConnected) return;
          if (!result.resumed) return retry("Check the current work before resuming again.");
          await loadAgent(slug).catch(()=>{});
          homeNow();
          if (which.isConnected) await read();
        } catch(e) {
          if (which.isConnected) retry(e.status === 409 ?
            "Not resumed. Reload to review the model and check whether work is paused." :
            "Couldn’t confirm whether work resumed. Check the agent before trying again.");
        }
      };
      const chosen = () => pick.value === "" ? null : Number(pick.value);
      const update = () => {
        const target = choices.find(x => x.id === chosen());
        apply.hidden = reconnect ? pick.value === "review" : selected === chosen();
        resume.hidden = !view.resumeReview || !apply.hidden;
        resume.disabled = !(target ? target.ready : fallback);
        apply.disabled = !apply.hidden && !(target ? target.ready : fallback);
        const tip = target?.shared ? "This service may keep the task. Use it only for public information." : "";
        info.textContent = [tip, apply.hidden || reconnect ? "" : "For new work by " + name + ". Finish or stop existing work before switching."].filter(Boolean).join(" ");
        info.hidden = !info.textContent;
      };
      pick.onchange = update;
      update();
      const controls = h("div", { class: "row wrap" }, apply, resume, manage());
      apply.onclick = async () => {
        if (pick.disabled || apply.disabled || apply.hidden) return;
        const choice = chosen();
        pick.disabled = apply.disabled = true;
        state.textContent = "Checking the saved model…";
        try {
          const receipt = await api(endpoint, { body: { choice, binding: view.binding } });
          if (!which.isConnected) return;
          const fresh = await api(endpoint, { cache: "no-store" });
          if (!which.isConnected) return;
          if (receipt.selected !== choice || fresh.selected !== choice || fresh.binding !== receipt.binding)
            return retry("The selection changed. Reload to see what is saved.");
          await loadAgent(slug).catch(() => {});
          if (!which.isConnected) return;
          render(fresh, true);
          homeNow();
        } catch (e) {
          if (which.isConnected) retry(e.status === 423 ?
            "Model unchanged. Let queued or running work finish, or stop it in the agent chat. Then reload models." :
            e.status === 409 ? "The agent or models changed. Reload before choosing again." :
            "Save not confirmed. Reload to check this agent before trying again.");
        }
      };
      which.replaceChildren(title, pick, state, info, controls);
      if (saved) pick.focus({ preventScroll: true });
    };
    const SAYS = { send: "Send", post: "Post", buy: "Buy", delete: "Delete", grant: "Give access" }, says = m => { const [k, ...where] = m.split(" "); return `${SAYS[k] ?? k}${where.length ? ` on ${where.join(" ")}` : " anywhere"}`; };
    const lessons = () => api(`/v1/lessons/${slug}`).then(v => show(v.list), () => {}), show = l => { list.replaceChildren(...l.map(x => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("span", {}, x.good), x.ask ? h("small", {}, `When asked: ${x.ask}`) : null), h("button", { class: "round small", type: "button", "aria-label": `Take “${x.good}” back`, title: "Take it back", onclick: () => tryIt(async () => { show((await api(`/v1/lessons/${slug}/${x.id}`, { method: "DELETE" })).list); }) }, icon("close", 15)))))); }, list = h("ul", { class: "rows" });
    taught.append(part("What you taught it", h("div", { class: "box" }, list, adder("From now on, always…", "Teach it how you like it done", async t => { show((await api(`/v1/lessons/${slug}`, { body: { good: t } })).list); }, "Teach")))); void lessons(); if (!a.own) void read();
    const edit = () => { const v = agentOf(slug), name = h("input", { value: v.name, maxlength: 40, name: "name" }), role = h("textarea", { rows: 6, value: v.role, name: "role" }), old = !S.agents.get(slug)?.routines, when = h("input", { name: "hours", placeholder: v.hours ? `Now ${v.hours}` : "Like “every morning at 8”" });
      return h("form", { class: "entry fold", onsubmit: e => { e.preventDefault(); void tryIt(async () => { if (!v.own) await api(path, { body: { name: name.value.trim(), role: role.value.trim() } }); if (when.value.trim()) await api(`${path}/say`, { body: { text: `run ${when.value.trim()}` } }); at.edit = null; homeNow(); await loadAgent(slug); }); } }, v.own ? null : [h("label", {}, h("span", {}, "Name"), name), h("label", {}, h("span", {}, "What it does"), role)], old ? h("label", {}, h("span", {}, "When it works by itself"), when) : null, h("div", { class: "row" }, h("button", { class: "pill main quiet", type: "submit" }, "Save"), h("button", { class: "pill quiet", type: "button", onclick: () => { at.edit = null; draw(); } }, "Cancel"))); };
    const line = (ic, t, f, about) => h("button", { class: "line", type: "button", onclick: f }, icon(ic), h("span", { class: "w" }, h("b", {}, t), about ? h("small", {}, about) : null));
    const draw = () => {
      const v = agentOf(slug); if (!v) return; const m = JSON.stringify(v.may ?? []); if (alone.dataset.sig !== m) { alone.dataset.sig = m; alone.replaceChildren(part("What it may do without asking", h("div", { class: "box" }, v.may?.length ? [h("ul", { class: "rows" }, v.may.map(x => h("li", {}, h("div", { class: "line" }, icon("check", 18), h("span", {}, says(x)))))), h("button", { class: "line", type: "button", onclick: () => set({ may: [] }) }, icon("hand"), h("b", {}, "Ask me first again"))] : h("p", { class: "none" }, "Nothing. It asks before it sends, posts, buys or deletes.")))); }
      // Line by line, so that what is being written in stays as it is while the agent starts or finishes something.
      const old = !S.agents.get(slug)?.routines, off = v.status === "paused", item = (key, now, make) => ({ key, sig: JSON.stringify(now), make });
      sync(rest, [v.needsModel ? null : item("pause", off, () => line(off ? "play" : "pause", off ? "Carry on" : "Pause", () => does.pause(agentOf(slug) ?? v))),
        at.edit ? item("job", "edit", edit) : v.own && !old ? null : item("job", 1, () => line("pen", v.own ? "Change when it works" : "Change its name and job", () => { at.edit = "job"; draw(); rest.querySelector("form input")?.focus(); })),
        v.repo ? item("code", [v.repo, v.branch], () => h("a", { class: "line", href: `https://github.com/${v.repo}${v.branch ? `/tree/${v.branch}` : ""}`, target: "_blank", rel: "noopener noreferrer" }, icon("code"), h("b", {}, "Its code on GitHub"))) : null,
        v.own || !v.bird ? null : item("copy", v.name, () => line("copy", "Make a copy", () => does.copy(v, act), "The same job, look and notes")),
        v.own ? null : item("bin", leaves(v), () => sure("bin", "Remove", leaves(v), "Remove", () => does.remove(v, act)))].filter(Boolean));
    };
    // A model recovery action should put the model first, above Pause and Remove.
    const settings=part("",rest),models=a.own ? "" : part("",h("div",{class:"box"},which));
    body.append(...(review ? [models,settings] : [settings,models]),alone,taught);
    if (act.asked === "edit") { act.asked = null; at.edit = "job"; }
    return draw;
  }
}

// ---------- its computer ----------
const closed = a => [h("div", { class: "scene" }, ground({ W: 720, H: 520, seed: 5, cell: 130, clouds: [[110, 100, .7], [600, 420, .8]] }), h("div", { class: "front" }, h("div", { class: "window empty" }, a ? face(a, S.home?.agents, { size: 52, dot: false }) : null, h("h3", {}, "Its browser is closed"), h("p", { class: "dim" }, `It opens by itself when ${a?.name ?? "it"} needs a page. You can watch it here, and take over.`))))];
/** Its browser, live. Take over, and the pointer and the keys go there. */
function live(slug, a) {
  const img = h("img", { alt: "What it sees right now", draggable: false, tabindex: 0 }), where = h("span", { class: "address" }, ""), take = h("button", { class: "pill main quiet", type: "button" }, "Take over"), told = h("p", { class: "dim" }), says = () => a?.browser?.pad ? "This page is on your iPad. Use it there." : mine ? touch ? "It is yours now. Tap in the page, and type here." : "You have the mouse. Click and type right in the page." : agentOf(slug)?.status === "waiting" ? "Stopped here, waiting for you." : "Live, on its own computer."; const touch = matchMedia("(any-pointer: coarse)").matches; let mine = false, busy = false, alive = true, wait = 0; told.textContent = says();
  const view = h("div", { class: "window" }, h("div", { class: "bar" }, h("i"), h("i"), h("i"), where), img), box = h("div", { class: "scene live" }, ground({ W: 900, H: 700, seed: 23, cell: 150, clouds: [[140, 90, .8], [760, 600, 1, -1]] }), h("div", { class: "front" }, view)), line = h("div", { class: "row livehead" }, told, a?.browser?.pad ? null : take), key = (ic, t, b) => h("button", { class: "round", type: "button", "aria-label": t, title: t, onclick: () => hand(b) }, icon(ic, 19));
  // Without keys there is a field for them. What is typed goes straight to the page.
  const type = h("input", { placeholder: "Tap a field in the page, then type here", "aria-label": "Type into the page", autocomplete: "off", autocapitalize: "off", enterkeyhint: "send" }), keys = h("form", { class: "row keys", hidden: true, onsubmit: e => { e.preventDefault(); const t = type.value; type.value = ""; void hand(t ? { text: t } : { key: "Enter" }); } }, type, key("erase", "Delete", { key: "Backspace" }), key("enter", "Enter", { key: "Enter" }), key("up", "Up", { scroll: -.8 }), key("down", "Down", { scroll: .8 }));
  const hand = async body => { try { const x = await api(`/v1/agents/${slug}/browser`, { body }); if (x.url) said(x.url); look(true); } catch (e) { note(e.message); } }, said = u => { try { where.textContent = new URL(u).host; } catch { where.textContent = u ?? ""; } }; said(a?.browser?.url);
  const look = async (now = false) => { if (busy || !alive || document.hidden && !now) return; busy = true; try { const b = await (await api(`/v1/agents/${slug}/browser.jpg`)).blob(), u = URL.createObjectURL(b); const old = img.src; img.src = u; if (old.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(old), 1000); wait = 0; } catch { wait++; } finally { busy = false; } };
  const beat = setInterval(() => { if (!box.isConnected && alive && beatOn++ > 2) { alive = false; clearInterval(beat); return; } if (!mine) { const t = says(); if (told.textContent !== t) told.textContent = t; const u = agentOf(slug)?.browser?.url; if (u) said(u); } if (wait < 8 || Math.random() < .1) void look(); }, 700); let beatOn = 0; void look();
  take.onclick = () => { mine = !mine; take.textContent = mine ? "Give it back" : "Take over"; box.classList.toggle("mine", mine); told.textContent = says(); keys.hidden = !mine || !touch; if (mine) img.focus({ preventScroll: true }); };
  img.addEventListener("click", e => { if (!mine) return; const b = img.getBoundingClientRect(); void hand({ tap: [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))] }); });
  let typed = "", at = 0; img.addEventListener("keydown", e => { if (!mine || e.metaKey || e.ctrlKey) return; if (["Enter", "Backspace", "Tab", "Escape"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); const t = typed; typed = ""; clearTimeout(at); void (async () => { if (t) await hand({ text: t }); await hand({ key: e.key }); })(); } else if (e.key.length === 1) { e.preventDefault(); e.stopPropagation(); typed += e.key; clearTimeout(at); at = setTimeout(() => { const t = typed; typed = ""; void hand({ text: t }); }, 250); } });
  let roll = 0, rollAt = 0; img.addEventListener("wheel", e => { if (!mine) return; e.preventDefault(); roll += e.deltaY; clearTimeout(rollAt); rollAt = setTimeout(() => { const v = Math.max(-2, Math.min(2, roll / 600)); roll = 0; void hand({ scroll: v }); }, 80); }, { passive: false });
  return [line, keys, box];
}

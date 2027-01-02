// In the settings: which AIs there are and how much of them is used, and the logins an agent can sign in with.
import { api, changed, reviewReply, S } from "./api.js";
import { clock, dayOf, h, icon, link, moment, span, sure } from "./dom.js";
import { face } from "./faces.js";
import { dim, load, maybe, meter, page, part, segment, SETTINGS, toggle, tryIt } from "./page.js";
import { note } from "./talk.js";

const all = () => S.home?.agents ?? [], when = t => dayOf(t) === "today" ? `at ${clock(t)}` : moment(t).startsWith("Tomorrow") ? `tomorrow at ${clock(t)}` : `on ${new Date(t).toLocaleDateString(undefined, { weekday: "long" })}`;

// This page can explain the device-code flow. Only the paired native
// owner can start it. Reading the steps must not select a reply model.
export function chatGPTInstructions() {
  return [
    dim("The server owner can connect ChatGPT from Wingman on a paired iPhone or iPad."),
    dim("1. Open Settings → Models & sign-in → ChatGPT → Sign in with ChatGPT. On build 105, the button is under ChatGPT subscription on the Models & sign-in page."),
    dim("2. Tap “Copy code and open OpenAI”. Check the account. Enter the code only on OpenAI’s sign-in page. Codex saves the connection on your server."),
    dim("3. Return to Wingman and tap Check sign-in if needed. To change the shared reply model, choose “Use ChatGPT” or, on build 105, “Make ChatGPT the server default”."),
    dim("“Use ChatGPT for answers only” leaves tools off. Agents need their own compatible model."),
    dim("You need Codex access. If device codes aren’t available, check ChatGPT Settings → Security or ask your workspace admin. API billing is separate.")
  ];
}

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
  // Reading the guide should not load, select or rebind a reply model.
  if (_r.help) {
    const guide = page("ChatGPT sign-in", act, SETTINGS,
      S.guest ? dim("Only the server owner can connect ChatGPT.") : chatGPTInstructions());
    guide.classList.add("signin-guide");
    return guide;
  }
  const forAgent = _r.forAgent, forFiles = _r.review === "file-model";
  // A provider may list a shared model even when it requires an API key.
  const suitable = row => row.agents === true && row.ok === true &&
    typeof row.model === "string" && !!row.model.trim() && (!forFiles || !row.free);
  const returnToAgent = () => {
    if (!box.isConnected) return;
    act.asked = _r.review;
    act.back();
  };
  const box = h("div", { class: "loads" }), again = () => api("/v1/ais", {cache:"no-store"}).then(draw, e => box.replaceChildren(dim(e.message), h("button",{type:"button",class:"pill",onclick:again},"Reload models"))); let open = null;
  const review = message => {
    open = null;
    const reload = h("button", {type:"button",class:"pill",onclick:again}, "Reload models");
    box.replaceChildren(h("p", {role:"alert"}, message), reload);
    reload.focus();
  };
  const remove = (a, selected) => async event => {
    const confirm = event.currentTarget;
    if (!confirm.isConnected || confirm.disabled) return;
    confirm.disabled = true;
    try {
      await api(`/v1/ais/${a.id}`, {method:"DELETE"});
    } catch (e) {
      if (confirm.isConnected) review(e.status === 404
        ? "That connection is already gone. Reload to check your other models."
        : "Couldn’t confirm removal. Check your models before trying again.");
      return;
    }
    if (confirm.isConnected) {
      open = null; await again();
      // The removed connection may have been several screens down.
      const pick = box.querySelector(".reply-picker select");
      if (selected && pick?.isConnected && pick.value === "removed") {
        pick.focus({preventScroll:true});
        pick.closest(".page").scrollTop = 0;
      }
    }
  };
  // Model settings may be shared by several devices. Never repeat a write
  // after losing its response, or leave a stale model marked as saved.
  const saveChoice = async (pick, previous, path, body) => {
    if (pick.disabled) return;
    const row = pick.closest(".label, .line");
    if (row.nextElementSibling?.matches(".choice-error")) row.nextElementSibling.remove();
    pick.disabled = true;
    let uncertain = false;
    try {
      await api(path, {body});
    } catch (e) {
      if (!pick.isConnected) return;
      if (e.status === 409 && body.edit)
        return review("This connection changed. Reload models before choosing again.");
      if (e.status === 404 || (path === "/v1/ais/roles" && e.status === 400))
        return review("That model is unavailable. Reload to review your connections.");
      if (e.status === 423) {
        pick.value = String(previous ?? "");
        pick.disabled = false;
        const problem = h("p", {class:"choice-error none", role:"alert"}, "Model unchanged. " + e.message);
        row.after(problem);
        problem.scrollIntoView({block:"nearest"});
        return;
      }
      uncertain = true;
    }
    if (!pick.isConnected) return;
    // Collapse the catalogue so this readback never requests a provider's
    // model list. A closed or replaced editor no longer owns the result.
    open = null;
    try {
      const state = await api("/v1/ais", {cache:"no-store"});
      if (!pick.isConnected) return;
      draw(state);
      if (uncertain) note("The update wasn’t confirmed. Showing the latest saved models.");
    } catch {
      if (pick.isConnected) box.replaceChildren(
        h("p", {role:"alert"}, "Couldn’t confirm the saved model. Reload before trying again."),
        h("button", {class:"pill",type:"button",onclick:again}, "Reload models"));
    }
  };
  /** One that is there: which model it is, and a way to take it out. */
  const mine = (a, now) => {
    const used = !!a.ok && !!a.model && now.replyChoice === a.id;
    const on = open === a.id, top = h("div", { class: "line" }, h("button", { class: "w", type: "button", "aria-current":used ? "true" : undefined, "aria-expanded": String(on), onclick: () => { open = on ? null : a.id; draw(now); } }, h("b", {}, a.name), h("small", { class: a.ok ? "" : "bad" }, a.ok ? [a.free ? a.model + " · free" : a.model, a.key ? `key ${a.key}` : ""].filter(Boolean).join(", ") : [a.model, a.why || "Unavailable"].filter(Boolean).join(" · "))), used
      ? h("small", {class:"using-reply"}, "For replies") : null); if (!on) return h("li", {}, top);
    const pick = h("select", {"aria-label":"Which model", disabled:true},
      h("option", {}, a.model || "Loading…"));
    const feedback = h("div", {hidden:true});
    const models = async () => {
      const retrying = !feedback.hidden;
      feedback.hidden = true;
      feedback.replaceChildren();
      pick.setAttribute("aria-busy", "true");
      try {
        const m = await api(`/v1/ais/${a.id}/models`, {cache:"no-store"});
        if (!pick.isConnected) return;
        if (!Array.isArray(m.models) || !m.models.length) throw new Error();
        pick.replaceChildren(...[...new Set([a.model, ...m.models])].filter(Boolean)
          .map(x => h("option", {value:x, selected:x===a.model}, x)));
        if (!a.model) pick.prepend(h("option", {value:"",disabled:true,selected:true}, "Choose a model"));
        pick.value = a.model || "";
        pick.disabled = false;
        if (retrying) pick.focus();
      } catch (e) {
        if (!pick.isConnected) return;
        if (e.status === 404) return review("That connection is already gone. Reload to check your other models.");
        if (!a.model) pick.replaceChildren(h("option", {}, "Unavailable"));
        const retry = h("button", {type:"button",class:"pill",onclick:models}, "Load models again");
        feedback.replaceChildren(h("p", {role:"alert"}, "Couldn’t load the model list. Check the connection and retry."), retry);
        feedback.hidden = false;
        if (retrying) retry.focus();
      } finally {
        pick.removeAttribute("aria-busy");
      }
    };
    const fixed = a.free && a.model === "auto";
    if (!fixed && !/^[0-9a-f-]{36}$/.test(a.editRevision)) {
      if (!a.model) pick.replaceChildren(h("option", {}, "Unavailable"));
      feedback.replaceChildren(h("p", {role:"status"}, "Update the server to change this model safely."));
      feedback.hidden = false;
    } else if (!fixed) {
      void models();
      pick.onchange = () => saveChoice(pick, a.model, `/v1/ais/${a.id}`,
        {edit:{revision:a.editRevision,model:pick.value}});
    }
    return h("li", {class:"open"}, top, h("div", {class:"fold"},
      fixed ? null : h("div", {class:"label"}, h("span", {}, "Which model"), pick), feedback,
      sure("bin", "Take it out", (a.key ? "Its key will be deleted here. " : "") +
        (now.replyChoice === a.id ? "Choose another model before your next message. " : "") +
        "Agents using this connection will pause. Work already sent can’t be undone.", "Take it out", remove(a, now.replyChoice === a.id))));
  };
  // An add may have committed even if its response never arrived. Clear
  // the input immediately, then read back without repeating the write.
  let reviewAfterAdd = false;
  const connect = async (service, key, url) => {
    if (!box.isConnected || (key && !key.isConnected)) return;
    const waiting = h("p", {role:"status",tabindex:-1}, "Checking available models…");
    reviewAfterAdd = true;
    const request = api("/v1/ais", {signal:AbortSignal.timeout(25000),body:{addRef:crypto.randomUUID(),preset:service.id,key:key?.value.trim() || "",
      ...(url ? {url:url.value.trim()} : {})}});
    if (key) key.value = "";
    open = null;
    box.replaceChildren(waiting);
    waiting.focus();
    const saved = await request.catch(e => ({original:e.original, held:e.status===423 && e.message}));
    if (!waiting.isConnected) return;
    if (saved.held) return review(saved.held);
    const fresh = await api("/v1/ais", {cache:"no-store",signal:AbortSignal.timeout(8000)}).catch(() => null);
    if (!waiting.isConnected) return;
    if (!Array.isArray(fresh?.list))
      return review("Couldn’t verify the connection. Reload models before adding it again.");
    const match = row => Number.isSafeInteger(row?.id) && row.id > 0 && row.id === saved?.added &&
      row.preset === service.id && row.ok === true && typeof row.model === "string" && row.model.trim();
    const added = Array.isArray(saved?.list) && saved.list.find(match);
    const current = added && fresh.list.find(row => match(row) && row.model === added.model && row.name === added.name);
    const prior = saved?.original && fresh.list.find(row => row.id === saved.original && row.preset === service.id);
    const unavailable = forAgent && current && (!suitable(added) || !suitable(current));
    const message = unavailable
      ? current.name + " · " + current.model + (forFiles && current.free
        ? " saved. This model may keep uploads. Choose a different model for files."
        : " saved. This server hasn’t confirmed it can run this agent.")
      : prior
      ? "A connection was already saved. Check " + prior.name + " before adding another."
      : current
      ? forAgent ? current.name + " · " + current.model + " saved. Review the model before sending."
        : current.preset === "elevenlabs" ? "Voice service connected."
        : fresh.pendingReplyChoice ? current.name + " saved."
        : current.name + " · " + current.model + " saved. Choose it for replies when you’re ready."
      : "Couldn’t confirm the connection. Check your saved models before adding it again.";
    const result = h("p", {class:"model-result",tabindex:-1,role:current && !unavailable ? "status" : "alert"},message);
    draw(fresh, false, result, current?.id);
    result.focus({preventScroll:true});
    box.closest(".page").scrollTop = 0;
  };
  const more = (p, now) => {
    const id = `add-${p.id}`, on = open === id;
    const top = h("button", {class:"line",type:"button","aria-expanded":String(on),onclick:()=>{
      open = on ? null : id;
      draw(now);
      box.querySelector(`[data-ai="${p.id}"] input`)?.focus();
    }},h("b",{},p.name),p.voices && !p.agents && p.id !== "openai" ? h("small",{},"Voices") : null,icon(on ? "up" : "down",16));
    if (!on) return h("li",{},top);
    const url = p.id === "other" ? h("input",{type:"url",placeholder:"https://…/v1","aria-label":"Address",required:true}) : null;
    const key = h("input",{type:"password",autocomplete:"off",placeholder:"Key",required:!url,"aria-label":`Key for ${p.name}`});
    return h("li",{class:"open","data-ai":p.id},top,
      h("form",{class:"entry fold",onsubmit:e=>{e.preventDefault();void connect(p,key,url)}},
        p.id === "openai" ? dim("OpenAI API access is billed separately. To sign in with ChatGPT, use Connect ChatGPT above.") : null,
        url,key,h("div",{class:"row wrap"},h("button",{class:"pill main quiet",type:"submit"},"Add"),
          p.keys ? link(p.keys,"Get an API key") : null)));
  };
  function picker(v, offered) {
    const active = v.replyChoice, rows = v.list.filter(a => a.preset !== "elevenlabs");
    const missing = active === "chatgpt" && v.reply === "Reconnect ChatGPT";
    const name = h("strong", { class: "reply-name" }, v.pendingReplyChoice ? "No model selected" : v.reply === "No server AI" ? "No model connected" : v.reply);
    const reload = h("button", {type:"button",class:"pill",onclick:async e=>{
      e.currentTarget.disabled = true; use.disabled = true; pick.disabled = true;
      await again();
    }}, "Check reply model");
    const option = (id, label, disabled = false) => h("option", { value: id, selected: active === id, disabled }, label);
    const pick = h("select", { "aria-label": "Reply model" },
      active === "removed" ? option("removed", "Choose a model", true) : null,
      active === "chatgpt" ? option("chatgpt", "ChatGPT", true) : null,
      rows.map(a => option(a.id, [a.name, a.model].filter(Boolean).join(" · ") + (a.ok ? "" : " (unavailable)"), !a.ok || !a.model)),
      option("server", "Server default"), option("auto", "Auto"));
    const use = h("button", { type: "submit", class: "pill main", disabled: true }, "Use for replies");
    const info = h("p", { class: "dim", role: "status" });
    const change = () => {
      use.disabled = pick.value === String(active) || pick.selectedOptions[0]?.disabled;
      info.textContent = pick.value === "removed" ? (v.pendingReplyChoice
        ? "Choose a saved model above, then select Use for replies."
        : "Connection removed. Choose a model to send messages again.")
        : pick.value === "chatgpt" ? (missing ? "Reconnect before sending, or choose another model." : "ChatGPT is selected on this server.")
        : pick.value === "auto" ? "Auto can change providers between requests. Usage may cost money."
        : pick.value === "server" && v.reply === "No server AI" ? "Add a model below, or connect ChatGPT."
        : pick.value === "server" ? "The server chooses an available model. Provider charges may apply."
        : rows.find(a => String(a.id) === pick.value)?.free ? "This provider may keep public prompts. Don’t share private information."
        : "Applies to replies on paired devices. Provider charges may apply.";
    };
    // Pre-fill only the confirmed service from this Add, only while no
    // replies are enabled. The form submission remains the owner's choice.
    if (v.pendingReplyChoice && rows.some(a => a.id === offered && a.ok && a.model))
      pick.value = String(offered);
    pick.onchange = change; change();
    const form = h("form", { class: "reply-picker", onsubmit: async e => {
      e.preventDefault();
      if (use.disabled || pick.disabled) return;
      use.disabled = true; pick.disabled = true; reload.disabled = true;
      const choice = ["server","auto"].includes(pick.value) ? pick.value : Number(pick.value);
      const target = rows.find(a => a.id === choice);
      const previous = {choice: active, binding: v.replyBinding,
        ...(target ? {target: {name: target.name, model: target.model, preset: target.preset}} : {})};
      try {
        const saved = await api("/v1/ais/reply", {body: {choice, previous}});
        if (!form.isConnected) return;
        const fresh = await api("/v1/ais", {cache:"no-store"});
        if (!form.isConnected) return;
        const accepted = saved.replyChoice === choice && fresh.replyChoice === choice && fresh.replyBinding === saved.replyBinding;
        draw(fresh, accepted);
        note(accepted
          ? "Reply choice saved." : "The reply model changed. Check the current choice.");
      } catch (e) {
        if (!form.isConnected) return;
        // The update may have arrived. Require a fresh read, never resend it.
        name.textContent = "Check the current model";
        info.textContent = e.status === 409 ? "The model changed. Reload to review your choice."
          : "Couldn’t confirm your selection. Reload before trying again.";
        use.hidden = true;
        // Reading a saved choice after an uncertain update must remain
        // available here, even when the old model needs reconnection.
        reload.disabled = false; reload.textContent = "Reload models";
        form.append(reload);
      }
    } }, h("div", {}, h("small", {}, "Replies"), name), pick, info, use);
    return h("div", {class:"box"}, form, h("details", {class:"reply-help",open:missing},
      h("summary", {}, "Connect ChatGPT"),
      chatGPTInstructions(),
      reload));
  }
  function draw(v, applied, result, offered) {
    const current = v.replyChoice != null && /^[0-9a-f]{64}$/.test(v.replyBinding);
    // An agent may open this page to inspect its connections while the
    // main draft is parked. Only an explicit reply change can rebind it.
    if (!forAgent && current && box.isConnected && (applied === true || act.isMain())) {
      // A settings refresh after adding a service is not a choice to
      // redirect a draft to a newly available default.
      if (reviewAfterAdd && !applied && S.replyBinding && v.replyBinding !== S.replyBinding) S.replyChanged = true;
      else { reviewAfterAdd = false; reviewReply(v); }
      if (!S.replyChanged && S.replyIssue && v.replyReady !== false && v.reply !== "Reconnect ChatGPT" && v.reply !== "No server AI") {
        S.replyIssue = undefined;
      }
      changed("reply");
    }
    const presets = forAgent ? (v.presets ?? []).filter(p=>p.agents === true && (!forFiles || !p.free)) : v.presets;
    const held = box.querySelector(".others")?.open, free = presets.find(p => p.free), has = free && v.list.some(a => a.preset === free.id), l = v.list, roles = v.roles ?? {};
    const role = (r, t, fit) => { const can = l.filter(a => a.preset !== "elevenlabs" && fit(a)); return can.length ? h("label", { class: "line" }, h("b", {}, t), h("select", { onchange: e => saveChoice(e.target, roles[r], "/v1/ais/roles", {role:r, id:e.target.value ? Number(e.target.value) : null}) }, h("option", { value: "" }, "No preference"), can.map(a => h("option", { value: a.id, ...(roles[r] === a.id ? { selected: true } : {}) }, [a.name,a.model].filter(Boolean).join(" · "))))) : null; };
    const add = h("details", {class:"others",open:(held ?? (!!forAgent && !result)) || !!open?.startsWith?.("add-")},
      h("summary",{},"Add models",icon("down",16)),
      free && !has ? h("div",{class:"box free"},h("h3",{},free.name),h("p",{},free.note),
        h("button",{class:"pill main quiet",type:"button",onclick:()=>void connect(free)},`Add ${free.name}`)) : null,
      part("With your own API key",h("div",{class:"box"},h("ul",{class:"rows"},presets.filter(p=>!p.free).map(p=>more(p,v))))));
    if (forAgent) {
      const name = all().find(a=>a.slug===forAgent)?.name || "this agent";
      const ready = l.filter(suitable);
      const choices = ready.map(a=>h("li",{},h("div",{class:"line"},h("span",{class:"w"},
        h("b",{},a.model),h("small",{},a.name)))));
      box.replaceChildren(...[result,
        h("div",{class:"reply-picker"},
          h("b",{},"For "+name),
          dim("ChatGPT handles chat replies. This agent needs a service that can run tasks."),
          choices.length ? h("button",{type:"button",class:"pill main",onclick:returnToAgent},"Review agent model") : null),
        choices.length ? part("Available models",h("div",{class:"box"},h("ul",{class:"rows"},choices))) : null,
        presets.length ? dim("Connections are shared on your server. API usage may cost money.")
          : dim("This server hasn’t listed compatible services. Check its version and reload models."),
        presets.length ? add : h("button",{type:"button",class:"pill",onclick:again},"Reload models")
      ].filter(Boolean));
      return;
    }
    box.replaceChildren(...[result, current ? picker(v, offered) : v.auto ? h("div", { class: "box" }, toggle("Auto", v.auto.on, on => tryIt(async () => { await api("/v1/ais/auto", { body: { on } }); await again(); }), "Picks the AI for each thing you ask, and changes it when one is slow, busy or used up."), v.auto.on && v.auto.last?.length ? h("ul", { class: "picks" }, v.auto.last.slice(0, 3).map(x => h("li", { title: `${x.what}${x.why ? `: ${x.why}` : ""}` }, h("b", {}, x.ai), h("span", {}, `for “${x.what}”${x.why ? `, ${x.why}` : ""}`), h("small", {}, span(Date.now() - x.at))))) : null) : null,
      add,
      l.length ? part("Yours", h("div", { class: "box" }, h("ul", { class: "rows" }, l.map(a => mine(a, v))))) : null, has && free.note ? dim(`${free.name}: ${free.note}`) : null,
      (!v.auto || !v.auto.on) && l.length ? part("Who does what", h("div", { class: "box" }, current ? null : role("answers", "Answers you", () => true), role("screen", "Works in your apps", a => !a.free), role("agents", "Runs your agents", a => a.agents))) : null].filter(Boolean));
  }
  void again();
  return forAgent ? page("Agent models", act, returnToAgent, box)
    : page("AIs", act, SETTINGS, box, maybe("/v1/usage", usage(act)));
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

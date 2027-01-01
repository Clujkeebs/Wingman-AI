// The panel never sends a new chat message or a global stop. Task changes
// require a live owner pairing and one explicit, scoped confirmation.
import { api, sample, onTaskChange } from "./api.js";
import { h, icon, moment, size } from "./dom.js";
import { dim, page, rows } from "./page.js";

const positive = n => Number.isSafeInteger(n) && n > 0;
const ref = /^[\w-]{8,80}$/;
const recent = async signal => {
  const all = await api("/v1/tasks?n=100", { signal, cache: "no-store" });
  if (!Array.isArray(all)) throw Error("No task list");
  return all.filter(t => t.from === "you" && positive(t.id) && Number.isFinite(t.ts)
    && typeof t.client_ref === "string" && ref.test(t.client_ref) && t.lane !== "control"
    && typeof t.text === "string" && t.text.trim());
};
const matches = (a,b) => a.id === b.id && a.client_ref === b.client_ref && a.ts === b.ts;
const files = t => [...new Set((t.cards ?? []).map(c => c.card).filter(c => c?.kind === "file" && positive(c.id)).map(c => c.id))];
const isWriting = c => positive(c?.id) && c.card?.kind === "text" &&
  typeof c.card.text === "string" && c.card.text.length <= 12000 && c.card.text.trim().length > 0;
const summary = t => t.ok === 0 ? "Stopped or failed" :
  t.ok === 1 && t.done_ms != null && (t.reply || t.cards?.some(isWriting)) ? "Reply saved" : "Check status";
function status(t, receipt) {
  if (receipt.received !== true || receipt.task !== t.id) return null;
  if (receipt.uncertain || (t.ok === 0 || t.ok === 1) &&
      (receipt.ok === 0 || receipt.ok === 1) && t.ok !== receipt.ok) return "Outcome unknown";
  switch (receipt.workState) {
    case "queued": return "Queued";
    case "running": return "Running";
    case "waiting": return "Waiting";
    case "uncertain": return "Outcome unknown";
    case undefined: return summary(t) === "Check status" ? "No final reply yet" : summary(t);
    default: return null;
  }
}

const controlPath="/v1/task-controls", headers={"x-wingman-task-view":"1"};
async function controls(signal) {
  try {
    const view=await api(controlPath,{signal,cache:"no-store",headers});
    if (!Array.isArray(view.jobs)) return [];
    return view.jobs.filter(j=>ref.test(j.ref) && ref.test(j.thread) && Number.isSafeInteger(j.created) &&
      (j.task===null || positive(j.task)));
  } catch(e) {
    // Older servers and guests are read-only. Never resend to a legacy path.
    if (e.status===403 || e.status===404) return [];
    throw e;
  }
}
const jobState=j=>j.reason==="resume"?"Paused after restart":j.reason==="approval"?"Waiting for approval":
  j.reason==="dependency"&&j.state==="waiting"?"Waiting for another task":j.reason==="stopping"?"Stop requested":
  j.reason==="device"&&j.state==="waiting"?"Waiting for device":
  ({queued:"Queued",running:"Running",waiting:"Waiting",completed:"Reply saved",failed:"Failed",uncertain:"Outcome unknown",cancelled:"Cancelled"})[j.state]??"Check status";
const requestName=j=>"Request "+j.ref.slice(0,8);

export function taskList(_room, act) {
  const contents = h("div", {class:"task-contents"});
  const message = h("p", {class:"dim", role:"status"});
  const refresh = h("button", {class:"pill", type:"button", onclick:()=>load()}, "Refresh");
  const back = h("button", {class:"round", type:"button", "aria-label":"Back", onclick:()=>load(null)}, icon("back",20));
  const panel = page("Tasks", act, null, contents, message);
  panel.classList.add("task-page");
  const heading = panel.querySelector("h1");
  heading.before(back); heading.after(refresh);
  let selected = null, controller, owner, disposed = false;
  let dirty = false, scheduled = 0, nextCheck = 0, announced;
  const keys = new WeakMap();
  const verifiedWriting = new WeakMap();
  function keyed(node,key) { keys.set(node,key); return node; }
  const protectedView = () => contents.querySelector(".task-download:disabled, .task-writing button:disabled, .task-confirm");
  const current = signal => !disposed && !signal.aborted && panel.isConnected;
  // Check the server's current HttpOnly pairing before and after a read. No
  // transcript, reference or file is copied to storage, history or URL hashes.
  async function session(signal) {
    if (sample) throw Error("Sample");
    const me = (await api("/v1/doors",{signal})).list.find(d=>d.me);
    if (!me || !positive(me.id) || me.made == null) throw Error("Pairing missing");
    const scope = JSON.stringify([me.id,me.made]);
    if (signal.aborted || owner && owner !== scope) throw Error("Pairing changed");
    owner = scope;
  }
  async function save(task, file, button, signal) {
    if (button.disabled || !current(signal)) return;
    button.disabled = true;
    message.textContent = "Checking file…";
    try {
      await session(signal);
      const found = (await recent(signal)).find(t=>matches(t,task));
      if (!found || !files(found).includes(file.id)) throw Error("Attachment no longer linked");
      const receipt = await api("/v1/deliveries/"+task.client_ref,{signal,cache:"no-store"});
      const verified = status(found,receipt);
      if (!verified || verified === "Outcome unknown") throw Error("Receipt changed");
      const entry = (await api("/v1/files",{signal,cache:"no-store"})).find(f=>f.id===file.id);
      if (!entry || entry.ts!==file.ts || entry.name!==file.name || entry.size!==file.size) throw Error("File changed");
      const response = await fetch("/v1/files/"+file.id,{credentials:"same-origin",signal,cache:"no-store",redirect:"error"});
      if (!response.ok || !/^attachment;/i.test(response.headers.get("content-disposition") ?? "")) throw Error("Missing file");
      const data = await response.blob();
      await session(signal);
      if (!current(signal) || data.size!==file.size) throw Error("File unavailable");
      const href = URL.createObjectURL(data);
      const a = h("a",{href,download:file.name});
      a.click();
      setTimeout(()=>URL.revokeObjectURL(href),30000);
      message.textContent = "Download requested.";
    } catch {
      if (current(signal)) {
        // The pairing, task or file may have changed while the download was in flight.
        contents.replaceChildren();
        message.textContent = "File unavailable. Refresh to check again.";
        refresh.focus({preventScroll:true});
      }
    } finally { button.disabled = false; schedule(); }
  }
  function actions(job,signal) {
    const group=h("div",{class:"task-actions"});
    function button(label,onclick,destructive=false) {
      return h("button",{type:"button",class:"pill"+(destructive?" task-stop":""),onclick},label);
    }
    function choices() {
      group.replaceChildren();
      schedule();
      if(job.restart) group.append(button("Restart task",()=>ask("restart")));
      if(job.cancel) group.append(button("Cancel task",()=>ask("cancel"),true));
    }
    function ask(action) {
      const restart=action==="restart";
      const name=job.task?"Task "+job.task:requestName(job);
      const title=h("strong",{tabindex:"-1"},(restart?"Restart ":"Cancel ")+name+"?");
      const text=h("textarea",{"aria-label":"Original request",placeholder:"Paste the original request",rows:3,
        maxlength:16000,autocomplete:"off",spellcheck:"false",onkeydown:e=>e.stopPropagation()});
      const warning=dim(restart?"This request never started. Paste the exact text from your draft. It will use the original conversation and AI.":
        "This asks Wingman to stop this request only. Earlier actions may still have taken effect. Dependent tasks may not run.");
      const feedback=h("p",{role:"status"});
      const keep=button("Go back",()=>{choices();group.querySelector("button")?.focus()});
      const confirm=button(restart?"Confirm restart":"Confirm cancellation",async()=>{
        if(!current(signal)||confirm.disabled)return;
        confirm.disabled=keep.disabled=text.disabled=refresh.disabled=true;
        feedback.textContent="Checking request…";
        try{
          await session(signal);
          if(!current(signal))return;
          const data=await api(controlPath,{signal,headers,body:{
            ref:job.ref,action,proof:job[action],confirmed:true,...(restart?{text:text.value}:{})
          }});
          await session(signal);
          if(!current(signal))return;
          if(data.accepted!==true||data.action!==action||data.ref!==job.ref)throw Error("Missing receipt");
          await load();
        }catch(e){
          if(!current(signal))return;
          try { await session(signal); } catch {
            if(current(signal)){contents.replaceChildren(); message.textContent="Check your connection and pairing. Refresh before trying again.";}
            return;
          }
          if(!current(signal))return;
          if(e.status===409 && restart){
            feedback.textContent="Check the exact original text. If the task or AI changed, refresh before trying again.";
            text.disabled=keep.disabled=confirm.disabled=false;
            text.focus();
          }else{
            group.replaceChildren(dim("Change unconfirmed. Refresh to check the original task before doing anything else."));
            refresh.focus();
          }
        }finally{ if(current(signal)){refresh.disabled=false; schedule();} }
      },!restart);
      if(restart){
        confirm.disabled=true;
        text.addEventListener("input",()=>{feedback.textContent=""; confirm.disabled=!text.value.trim()});
      }
      const block=h("div",{class:"task-confirm",role:"group","aria-label":title.textContent},
        title,warning,restart?text:null,h("div",{class:"task-actions"},keep,confirm),feedback);
      group.replaceChildren(block);
      (restart?text:keep).focus();
    }
    choices();
    return group;
  }
  function writing({id,card}, signal) {
    const title = typeof card.title === "string" && card.title.trim() ? card.title : "Written for you";
    const feedback = h("span",{class:"dim", role:"status"});
    const button = keyed(h("button",{class:"pill quiet",type:"button",onclick:async () => {
      if (!current(signal) || !button.isConnected || button.disabled) return;
      button.disabled = true;
      try {
        await navigator.clipboard.writeText(card.text);
        if (current(signal) && button.isConnected) {
          button.textContent = "Copied";
          feedback.textContent = "";
        }
      } catch {
        if (current(signal) && button.isConnected) {
          button.textContent = "Copy";
          feedback.textContent = "Select the text and copy it manually.";
        }
      } finally {
        button.disabled = false;
        schedule();
      }
    }},"Copy"),"text-"+id);
    return h("section",{class:"written task-writing"},
      h("div",{class:"row"},h("h3",{},title),button),h("div",{class:"words"},card.text),feedback);
  }
  // Limit this GET only. A receipt that never finishes must not hold the
  // panel's Refresh button forever. The controller owned by the selected
  // task is also used by its controls and must outlive a successful read.
  class ReceiptDelay extends Error {}
  async function checkResult(key, signal) {
    const request = new AbortController();
    const cancel = () => request.abort();
    if (signal.aborted) throw signal.reason;
    signal.addEventListener("abort", cancel, {once:true});
    const timer = setTimeout(cancel, 10_000);
    try {
      const reply = await api("/v1/deliveries/"+key, {signal:request.signal, cache:"no-store"});
      // JSON parsing can also be interrupted after headers have arrived.
      if (request.signal.aborted) throw request.signal.reason;
      return reply;
    } catch (error) {
      if (request.signal.aborted && !signal.aborted) throw new ReceiptDelay();
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
  }
  async function detail(t, signal, job, rechecked=false) {
    const receipt = await checkResult(t.client_ref, signal);
    let state = status(t,receipt);
    if (!state) return null;
    // A completion may land between reading the task list and its receipt.
    // Never render a guessed result or depend on the socket for this transition.
    if (receipt.workState === undefined && !receipt.uncertain &&
        (receipt.ok === 0 || receipt.ok === 1) && t.ok == null) {
      if (rechecked) return null;
      await session(signal);
      if (!current(signal)) return null;
      // This new snapshot covers earlier events. Later changes still queue a read.
      dirty = false;
      const [list,jobs] = await Promise.all([recent(signal),controls(signal)]);
      const fresh = list.find(row=>matches(row,t));
      if (!fresh) return null;
      const linked = jobs.find(row=>row.task===fresh.id && row.ref===fresh.client_ref);
      return detail(fresh,signal,linked,true);
    }
    if (state === "Reply saved" && t.cards?.some(isWriting) &&
        (receipt.ok !== 1 || (job && job.state !== "completed"))) state = "Outcome unknown";
    const ids = state === "Outcome unknown" ? [] : files(t);
    const kept = ids.length ? await api("/v1/files",{signal,cache:"no-store"}) : [];
    const result = [h("div",{class:"task-meta"}, h("b",{},state), "Task "+t.id+" · "+moment(t.ts)),h("h2",{},"Request"),h("p",{},t.text)];
    if (t.reply) result.push(h("h2",{},"Reply"),h("p",{},t.reply));
    // Card events only invalidate a view. Read the actual text from the selected
    // owner's task, never from the socket or a different conversation's draft.
    if (state === "Reply saved") {
      const seen = new Set();
      for (const c of t.cards ?? []) {
        if (!isWriting(c) || seen.has(c.id)) continue;
        seen.add(c.id);
        result.push(writing(c,signal));
      }
    }
    if (ids.length) result.push(h("h2",{},"Files"),...ids.map(id=>{
      const file = kept.find(f=>f.id===id);
      if (!file) return dim("A linked file is no longer available here.");
      return keyed(h("button",{class:"task-download",type:"button","aria-label":"Save "+file.name,
        onclick:e=>save(t,file,e.currentTarget,signal)},icon("file"),h("span",{},file.name,h("small",{},size(file.size))),h("b",{},"Save")),"file-"+file.id);
    }));
    if (state==="Outcome unknown") result.push(dim("Check the original result before trying again."));
    else if (job?.state==="cancelled") result.push(dim("Cancelled. Check for earlier effects."));
    else if (job?.reason==="stopping") result.push(dim("Stop requested. Refresh to check the result."));
    else if (job?.cancel && receipt.workState===job.state) {
      if(job.reason==="approval")result.push(dim("Waiting for approval in Wingman."));
      result.push(actions(job,signal));
    } else if (receipt.workState) result.push(dim("Check progress here. Use the Wingman app to manage this task."));
    // Only a completed, text-only detail can retain its Copy controls. Keep
    // the comparison local to this view, including task and card identities.
    if (state === "Reply saved" && t.cards?.length && t.cards.every(isWriting)
        && !job?.cancel && job?.reason !== "stopping") {
      verifiedWriting.set(result[0], JSON.stringify([
        t.id, t.client_ref, t.ts, result[0].textContent, t.text, t.reply, t.cards, receipt, job
      ]));
    }
    return result;
  }
  // A completion can overtake a slow list snapshot. Give an ordinary read
  // time to settle, then retire just that snapshot once. Never interrupt
  // pairing, receipts, files, confirmations or any write.
  let wakeRead;
  async function snapshot(signal) {
    const read = s => Promise.all([recent(s),controls(s)]);
    if (!selected) return read(signal);
    const request = new AbortController();
    const abort = () => request.abort();
    let timer, overtaken = false;
    const wake = () => {
      if (timer || overtaken) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!current(signal) || !dirty || document.hidden || protectedView()) return;
        overtaken = true;
        abort();
      }, 850);
    };
    signal.addEventListener("abort",abort,{once:true});
    wakeRead = wake;
    if (dirty) wake();
    try {
      const result = await read(request.signal);
      // A completion can arrive just before the earlier list finishes. Do
      // not start a receipt lookup for a view we already know is outdated.
      // An existing receipt check is never interrupted or its result ignored.
      if (!dirty || !current(signal) || document.hidden || protectedView()) return result;
    } catch (err) {
      if (!overtaken || !current(signal)) throw err;
    } finally {
      clearTimeout(timer);
      if (wakeRead === wake) wakeRead = undefined;
      signal.removeEventListener("abort",abort);
    }
    // Repeat only the read, with a fresh owner check. The next response
    // still has to match the original task and pass receipt verification.
    dirty = false;
    await session(signal);
    return read(signal);
  }
  async function load(target=selected, automatic=false) {
    clearTimeout(scheduled);
    scheduled = 0;
    dirty = false;
    if (!automatic) {
      controller?.abort();
      controller = new AbortController();
    }
    const {signal} = controller;
    const changed = selected !== target;
    if (changed) announced = undefined;
    selected = target;
    back.hidden = !target;
    heading.textContent = target ? "Task" : "Tasks";
    if (changed) { panel.scrollTop = 0; heading.tabIndex = -1; heading.focus({preventScroll:true}); }
    if (!automatic) {
      contents.replaceChildren();
      message.textContent = "Checking tasks…";
    }
    refresh.disabled = true;
    try {
      await session(signal);
      const [list,jobs]=await snapshot(signal);
      const linked=t=>jobs.find(j=>j.task===t.id && j.ref===t.client_ref);
      const waiting=jobs.filter(j=>j.task===null);
      let view, resolved = target;
      if (target) {
        const held=target.thread && jobs.find(j=>j.ref===target.ref && j.thread===target.thread && j.created===target.created);
        const item=target.thread ? held && list.find(t=>linked(t)===held) : list.find(t=>matches(t,target));
        if(item) {
          resolved={id:item.id,ts:item.ts,client_ref:item.client_ref};
          view=await detail(item,signal,linked(item));
          // Denial can be shown without waiting for another network request.
          // Only a verified result may reach the final pairing check and render.
          if (!view) {
            if (current(signal)) {
              dirty = false;
              contents.replaceChildren();
              message.textContent = "Task could not be verified. Check the original chat.";
            }
            return;
          }
        }else if(held && held.task===null) {
          view=[h("div",{class:"task-meta"},h("b",{},jobState(held)),requestName(held)+" · "+moment(held.created))];
          if(held.reason==="resume") view.push(dim(held.restart?
            "The server restarted before this request began. Look for the original draft on the sending device.":
            "Restart unavailable. Check the original device and selected AI."));
          if(held.state==="uncertain") view.push(dim("Check the original outcome. It will not be repeated."));
          if(held.cancel)view.push(actions(held,signal));
        }else view=[dim("Task no longer in recent history.")];
      } else {
        const row=(title,info,key)=>h("li",{},keyed(h("button",{class:"line",type:"button",onclick:()=>load(key)},
          h("span",{class:"task-title"},h("b",{},title),h("small",{},info)),icon("next",16)),key.client_ref ?? key.ref));
        view=[];
        if(waiting.length)view.push(dim("Other requests"),rows(waiting.map(j=>
          row(requestName(j),jobState(j)+" · "+moment(j.created),{ref:j.ref,thread:j.thread,created:j.created}))));
        if(list.length)view.push(dim("Recent requests from your devices"),rows(list.map(t=>{
          const job=linked(t);
          return row(t.text,"Task "+t.id+" · "+(job?jobState(job):summary(t))+" · "+moment(t.ts),
            {id:t.id,ts:t.ts,client_ref:t.client_ref});
        })));
        if(!view.length)view.push(dim("No recent tasks"));
      }
      await session(signal);
      if (!current(signal)) return;
      // A click can start a download or a confirmation while the read is in flight.
      if (automatic && (document.hidden || protectedView())) { dirty = true; return; }
      const focused = automatic && keys.get(document.activeElement);
      selected = resolved;
      // An identical socket refresh between pointerdown and pointerup would
      // otherwise detach the pressed button or discard a text selection.
      const writing = automatic && verifiedWriting.get(view[0]);
      if (writing && writing === verifiedWriting.get(contents.firstElementChild)) return;
      contents.replaceChildren(...view);
      if (focused) [...contents.querySelectorAll("button")].find(b=>keys.get(b)===focused)?.focus({preventScroll:true});
      message.textContent = "";
    } catch (error) {
      if (current(signal)) {
        const late = error instanceof ReceiptDelay;
        if (late && automatic && protectedView()) { dirty = true; return; }
        contents.replaceChildren();
        message.textContent = late ?
          "Couldn’t confirm the result. Refresh to check again without repeating the task." :
          "Can’t verify these tasks. Check your connection or reopen Tasks.";
      }
    } finally {
      if (current(signal)) {
        refresh.disabled = false;
        schedule();
      }
    }
  }
  // One trailing read for events received during a read. No interval, no writes.
  // Keep the last verified view in place while refreshing and leave open edits alone.
  function schedule() {
    if (dirty && refresh.disabled) wakeRead?.();
    if (!dirty || disposed || scheduled || !panel.isConnected || document.hidden ||
        refresh.disabled || protectedView()) return;
    scheduled = setTimeout(() => {
      scheduled = 0;
      if (disposed || !panel.isConnected || document.hidden || refresh.disabled || protectedView()) return;
      nextCheck = performance.now() + 400;
      void load(selected,true);
    }, Math.max(60, nextCheck - performance.now()));
  }
  function update(id,ref) {
    if (id !== undefined) {
      if (!positive(id)) return;
      if (selected?.ref && selected.ref === ref) announced = id;
      if (selected && id !== (selected.id ?? announced)) return;
    }
    dirty = true;
    schedule();
  }
  const unlisten = onTaskChange(update);
  const visible = () => { if (!document.hidden) update(); };
  document.addEventListener("visibilitychange",visible);
  panel.dispose = () => {
    disposed = true;
    clearTimeout(scheduled);
    controller?.abort();
    unlisten();
    document.removeEventListener("visibilitychange",visible);
  };
  void load();
  return panel;
}

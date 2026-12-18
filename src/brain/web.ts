// The web dot: Wingman in any browser (iPad Safari, Add to Home Screen), no sideloading needed.
// Static page with no secrets in it. The owner token is entered once (or passed in the URL fragment,
// which browsers never send to the server) and kept in localStorage. Talks to /v1/dot over WebSocket.

export const MANIFEST = JSON.stringify({
  name: "Wingman", short_name: "Wingman", start_url: "/app", display: "standalone",
  background_color: "#0b0d10", theme_color: "#0b0d10",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
});

export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0b0d10"/><circle cx="256" cy="256" r="120" fill="#3ddc97"/><circle cx="256" cy="256" r="168" fill="none" stroke="#3ddc97" stroke-opacity=".35" stroke-width="20"/></svg>`;

export const CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' wss: ws:; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const APP_HTML = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#0b0d10">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icon.svg">
<title>Wingman: talk, and it gets done</title>
<meta name="description" content="Your personal Wingman: say what you want and it does it on your iPad, on the web and across your projects.">
<style>
:root{--bg:#0b0d10;--card:#14171c;--line:#232831;--text:#e8ebf0;--dim:#8a93a3;--idle:#5b6472;--listen:#4aa3ff;--work:#f5b14c;--done:#3ddc97;--needs:#ff6b6b}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:var(--bg);color:var(--text);font:16px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
body{padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
main{max-width:760px;margin:0 auto;padding:20px 18px 40px;display:flex;flex-direction:column;gap:16px;min-height:100%}
header{display:flex;align-items:center;justify-content:space-between}
h1{font-size:17px;font-weight:600;margin:0;letter-spacing:.2px}
.conn{font-size:13px;color:var(--dim)}.conn b{font-weight:500}
.stage{display:flex;flex-direction:column;align-items:center;gap:14px;padding:18px 0 6px}
#dot{width:148px;height:148px;border-radius:50%;border:0;background:var(--idle);box-shadow:0 0 0 14px color-mix(in srgb,var(--idle) 18%,transparent);transition:background .25s,box-shadow .25s,transform .12s;cursor:pointer;-webkit-tap-highlight-color:transparent}
#dot:active{transform:scale(.96)}#dot:focus-visible{outline:3px solid var(--text);outline-offset:8px}
#dot[data-s=listening]{background:var(--listen);box-shadow:0 0 0 14px color-mix(in srgb,var(--listen) 22%,transparent);animation:pulse 1.4s ease-in-out infinite}
#dot[data-s=working]{background:var(--work);box-shadow:0 0 0 14px color-mix(in srgb,var(--work) 22%,transparent)}
#dot[data-s=done]{background:var(--done);box-shadow:0 0 0 14px color-mix(in srgb,var(--done) 22%,transparent)}
#dot[data-s=needs-you]{background:var(--needs);box-shadow:0 0 0 14px color-mix(in srgb,var(--needs) 22%,transparent)}
@keyframes pulse{50%{box-shadow:0 0 0 26px color-mix(in srgb,var(--listen) 8%,transparent)}}
@media (prefers-reduced-motion:reduce){#dot{animation:none!important;transition:none}}
#state{font-size:15px;color:var(--dim);min-height:22px;text-align:center}
#heard{font-size:19px;text-align:center;min-height:28px;max-width:600px}
#said{font-size:17px;text-align:center;color:var(--text);min-height:24px;max-width:600px}
.meta{font-size:12px;color:var(--dim);text-align:center;min-height:16px}
form.ask{display:flex;gap:8px}
input,button{font:inherit;color:inherit}
input:not([type=checkbox]){flex:1;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px;min-height:46px}
input:focus-visible{outline:2px solid var(--listen);outline-offset:1px}
.btn{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 16px;min-height:46px;cursor:pointer}
.btn.primary{background:var(--text);color:var(--bg);border-color:var(--text);font-weight:600}
.btn.stop{border-color:color-mix(in srgb,var(--needs) 60%,var(--line));color:var(--needs)}
.row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.toggle{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--dim)}
section.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px 16px}
section.card h2{font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.6px;color:var(--dim);margin:0 0 8px}
ul{list-style:none;margin:0;padding:0}li{padding:8px 0;border-top:1px solid var(--line);font-size:15px}li:first-child{border-top:0}
li small{display:block;color:var(--dim);font-size:12px;margin-top:2px;word-break:break-word}
li .x{float:right;margin-left:10px;font-size:13px;color:var(--dim);background:none;border:0;cursor:pointer;min-height:32px}
.confirm{border-color:color-mix(in srgb,var(--work) 55%,var(--line))}
.nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
.num b{display:block;font-size:20px;font-variant-numeric:tabular-nums}.num span{font-size:12px;color:var(--dim)}
.empty{color:var(--dim);font-size:14px}
#login{display:none;flex-direction:column;gap:10px}
.hint{font-size:13px;color:var(--dim)}
#appUi{display:flex;flex-direction:column;gap:16px}
.modes{display:flex;gap:6px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:4px;align-self:center}
.modes button{border:0;background:none;border-radius:9px;padding:8px 18px;min-height:40px;cursor:pointer;color:var(--dim)}
.modes button[aria-pressed=true]{background:var(--text);color:var(--bg);font-weight:600}
select{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px 12px;min-height:40px}
.flowOut{white-space:pre-wrap;background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:12px;margin:8px 0;font-size:17px}
li .copy{float:right;margin-left:10px;font-size:13px;color:var(--listen);background:none;border:0;cursor:pointer;min-height:32px}
.mini{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}.mini input{min-height:40px;padding:8px 12px;flex:1;min-width:120px}
.pill{font-size:12px;border:1px solid var(--line);border-radius:999px;padding:2px 8px;color:var(--dim);margin-left:6px}
.pill.on{color:var(--done);border-color:color-mix(in srgb,var(--done) 50%,var(--line))}
[hidden]{display:none!important}
</style></head>
<body><main>
<header><h1>Wingman</h1><div class="conn" id="conn" aria-live="polite"><b>offline</b></div></header>

<section class="card" id="login" aria-labelledby="lt">
  <h2 id="lt">Connect</h2>
  <form class="ask" id="loginForm"><label for="tok" class="hint" hidden>Owner token</label>
    <input id="tok" type="password" autocomplete="current-password" placeholder="Owner token (Railway: WINGMAN_TOKEN)" required>
    <button class="btn primary">Connect</button></form>
  <p class="hint">The token stays on this device. Add this page to your Home Screen to use Wingman like an app.</p>
</section>

<div id="appUi" hidden>
<div class="row" style="align-items:center">
  <div class="modes" role="group" aria-label="Mode"><button id="mCmd" aria-pressed="true">Command</button><button id="mFlow" aria-pressed="false">Flow</button></div>
  <label class="toggle" for="dev">Device</label><select id="dev"><option value="">Auto</option></select>
</div>
<div class="stage">
  <button id="dot" data-s="idle" aria-label="Talk to Wingman"></button>
  <div id="state" aria-live="polite">Tap the dot and talk</div>
  <div id="heard"></div>
  <div id="said" aria-live="polite"></div>
  <div class="meta" id="meta"></div>
  <div class="row">
    <button class="btn stop" id="stop">Stop everything</button>
    <label class="toggle"><input type="checkbox" id="wake"> Always listening ("Hey Wingman")</label>
    <label class="toggle"><input type="checkbox" id="voiceOn" checked> Speak replies</label>
  </div>
</div>

<form class="ask" id="askForm" autocomplete="off"><label for="ask" hidden>Type a command</label>
  <input id="ask" type="text" placeholder="Or type: find me the cheapest flight to Denver" enterkeyhint="send">
  <button class="btn primary">Do it</button></form>

<section class="card" id="flowCard" hidden><h2>Flow</h2>
  <p class="hint">Talk; Wingman removes the ums, applies "no wait" corrections and your dictionary, and types it where the cursor is on the device. If no device is connected, copy it from here.</p>
  <div class="flowOut" id="flowOut" aria-live="polite"></div>
  <div class="row" style="justify-content:flex-start"><button class="btn" id="flowCopy">Copy</button><label class="toggle"><input type="checkbox" id="flowSend"> Send after typing</label></div>
  <h2 style="margin-top:14px">Recent</h2><ul id="flowHist"></ul>
  <h2 style="margin-top:14px">Dictionary</h2><ul id="dict"></ul>
  <form class="mini" id="dictForm"><input id="dictWord" placeholder="Word or name, as it should be written" aria-label="Dictionary word"><button class="btn">Add</button></form>
  <h2 style="margin-top:14px">Snippets</h2><ul id="snips"></ul>
  <form class="mini" id="snipForm"><input id="snipCue" placeholder="When I say…" aria-label="Snippet cue"><input id="snipText" placeholder="…type this" aria-label="Snippet text"><button class="btn">Add</button></form>
</section>
<div id="confirms"></div>
<section class="card"><h2>Needs you</h2><ul id="needs"><li class="empty">Nothing.</li></ul></section>
<section class="card"><h2>Done for you</h2><ul id="done"><li class="empty">Nothing yet today.</li></ul></section>
<section class="card"><h2>Devices</h2><ul id="devices"></ul><p class="hint">Open the Wingman app on each device once so it connects, then tap Pair and Allow on that device.</p></section>
<section class="card"><h2>Projects</h2><ul id="projects"></ul></section>
<section class="card"><h2>Numbers</h2><div class="nums" id="nums"></div></section>
<p class="hint" style="text-align:center"><button class="btn" id="logout">Forget token on this device</button></p>
</div>
</main>
<script>
(() => {
const $ = id => document.getElementById(id);
const frag = new URLSearchParams(location.hash.slice(1));
if (frag.get("token")) { localStorage.wingmanToken = frag.get("token"); history.replaceState(null, "", location.pathname); }
let token = localStorage.wingmanToken || "";
let ws, retry = 0, pending = new Map(), lastSay = "";
const LABEL = { idle: "Tap the dot and talk", listening: "Listening", working: "Working", done: "Done", "needs-you": "Needs you" };

function setState(s, text) { $("dot").dataset.s = s; $("state").textContent = text || LABEL[s] || s; }
function speak(t) { if (!$("voiceOn").checked || !t || !("speechSynthesis" in window)) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.rate = 1.05; speechSynthesis.speak(u); }
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { authorization: "Bearer " + token, "content-type": "application/json", ...(opts.headers || {}) } });
  if (r.status === 401) { logout(); throw new Error("token rejected"); }
  return r.json();
}
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function connect() {
  const u = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/v1/dot?token=" + encodeURIComponent(token);
  ws = new WebSocket(u);
  ws.onopen = () => { retry = 0; $("conn").innerHTML = "<b>connected</b>"; refresh(); };
  ws.onclose = e => { $("conn").innerHTML = "<b>reconnecting</b>"; if (e.code === 1006 && retry > 3) checkToken(); setTimeout(connect, Math.min(15000, 500 * 2 ** retry++)); };
  ws.onmessage = m => { let e; try { e = JSON.parse(m.data); } catch { return; } onEvent(e); };
}
async function checkToken() { try { await api("/v1/status"); } catch {} }

function onEvent(e) {
  if (e.type === "ack") { setState("working", e.say); $("meta").textContent = "got it in " + Math.round(e.ms) + " ms"; }
  else if (e.type === "status") setState(e.state === "idle" ? "idle" : e.state, e.text);
  else if (e.type === "delta") { $("said").textContent += e.text; }
  else if (e.type === "done") { $("said").textContent = e.say; lastSay = e.say; setState(e.ok ? "done" : "needs-you", e.ok ? "Done" : "Needs you"); $("meta").textContent = "got it " + Math.round(e.ackMs) + " ms · done " + (e.ms / 1000).toFixed(1) + " s · " + e.lane + (e.tokens ? " · " + e.tokens + " tokens" : ""); speak(e.say); setTimeout(() => { if ($("dot").dataset.s === "done") setState("idle"); }, 6000); refresh(); }
  else if (e.type === "speak") speak(e.text);
  else if (e.type === "confirm") showConfirm(e);
  else if (e.type === "rule-proposed") showCard("New rule", e.text + " (" + e.effect + ")", "Turn it on", "No", ok => ws.send(JSON.stringify({ type: "rule", id: e.id, ok })));
  else if (e.type === "report" || e.type === "brief") { if (e.type === "brief") speak(e.spoken); refresh(); }
  else if (e.type === "result" && e.ref && pending.has(e.ref)) pending.delete(e.ref);
  else if (e.type === "flow") onFlow(e);
}
function showCard(title, text, yesLabel, noLabel, answer, hint) {
  const box = document.createElement("section"); box.className = "card confirm";
  box.innerHTML = "<h2>" + esc(title) + "</h2><p>" + esc(text) + "</p>" + (hint ? "<p class='hint'>" + esc(hint) + "</p>" : "") + "<div class='row'><button class='btn primary'>" + esc(yesLabel) + "</button><button class='btn'>" + esc(noLabel) + "</button></div>";
  const [yes, no] = box.querySelectorAll("button");
  yes.onclick = () => { answer(true); box.remove(); }; no.onclick = () => { answer(false); box.remove(); };
  $("confirms").prepend(box);
}
function showConfirm(e) {
  showCard("Approve?", e.text, "Yes, do it", "No", ok => ws.send(JSON.stringify({ type: "confirm", id: e.id, ok })), (e.because || []).join("; "));
  speak("I need your OK: " + e.text);
}
let flowMode = false;
const device = () => $("dev").value || undefined;
function setMode(f) { flowMode = f; $("mCmd").setAttribute("aria-pressed", String(!f)); $("mFlow").setAttribute("aria-pressed", String(f)); $("flowCard").hidden = !f; $("dot").setAttribute("aria-label", f ? "Dictate" : "Talk to Wingman"); setState("idle", f ? "Tap the dot and dictate" : LABEL.idle); localStorage.wingmanMode = f ? "flow" : "cmd"; if (f) loadFlow(); }
$("mCmd").onclick = () => setMode(false); $("mFlow").onclick = () => setMode(true);
$("dev").onchange = () => { localStorage.wingmanDevice = $("dev").value; };
function dictate(text) {
  text = text.trim(); if (!text) return;
  $("heard").textContent = text; setState("working", "Cleaning up");
  const msg = { type: "dictate", text, device: device(), submit: $("flowSend").checked, ref: Math.random().toString(36).slice(2) };
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  else api("/v1/flow", { method: "POST", body: JSON.stringify(msg) }).then(r => onEvent({ type: "flow", ...r })).catch(err => setState("needs-you", err.message));
}
function onFlow(e) {
  if (e.error && !e.text) { setState("needs-you", e.error); return; }
  $("flowOut").textContent = e.text; $("said").textContent = e.inserted ? "Typed on " + e.device + (e.app ? " (" + e.app + ")" : "") : "Ready to copy" + (e.error ? " (" + e.error + ")" : "");
  $("meta").textContent = Math.round(e.ms) + " ms" + (e.changes && e.changes.length ? " · " + e.changes.join(", ") : "");
  setState("done", e.inserted ? "Typed" : "Ready"); setTimeout(() => { if ($("dot").dataset.s === "done") setState("idle", "Tap the dot and dictate"); }, 4000);
  if (!e.inserted && navigator.clipboard) navigator.clipboard.writeText(e.text).then(() => { $("said").textContent = "Copied to clipboard"; }).catch(() => {});
  loadFlow();
}
async function loadFlow() {
  try {
    const [hist, set] = await Promise.all([api("/v1/flow/history?n=8"), api("/v1/flow/settings")]);
    $("flowHist").innerHTML = hist.map(h => "<li><button class='copy' data-t='" + esc(h.text) + "'>Copy</button>" + esc(h.text) + "<small>" + esc([h.device, h.app, h.inserted ? "typed" : "not typed"].filter(Boolean).join(" · ")) + "</small></li>").join("") || "<li class='empty'>Nothing dictated yet.</li>";
    $("flowHist").querySelectorAll("button.copy").forEach(b => b.onclick = () => navigator.clipboard && navigator.clipboard.writeText(b.dataset.t));
    const list = (obj, kind) => Object.entries(obj).map(([k, v]) => "<li><button class='x' data-k='" + esc(k) + "' data-kind='" + kind + "'>Remove</button>" + esc(kind === "dictionary" ? v : k) + (kind === "snippets" ? "<small>" + esc(v) + "</small>" : "") + "</li>").join("") || "<li class='empty'>None yet.</li>";
    $("dict").innerHTML = list(set.dictionary, "dictionary"); $("snips").innerHTML = list(set.snippets, "snippets");
    document.querySelectorAll("#dict button.x, #snips button.x").forEach(b => b.onclick = () => api("/v1/flow/" + b.dataset.kind, { method: "POST", body: JSON.stringify({ key: b.dataset.k, value: null }) }).then(loadFlow));
  } catch {}
}
$("flowCopy").onclick = () => navigator.clipboard && navigator.clipboard.writeText($("flowOut").textContent);
$("dictForm").onsubmit = ev => { ev.preventDefault(); const v = $("dictWord").value.trim(); if (!v) return; api("/v1/flow/dictionary", { method: "POST", body: JSON.stringify({ key: v.toLowerCase(), value: v }) }).then(() => { $("dictWord").value = ""; loadFlow(); }); };
$("snipForm").onsubmit = ev => { ev.preventDefault(); const k = $("snipCue").value.trim(), v = $("snipText").value.trim(); if (!k || !v) return; api("/v1/flow/snippets", { method: "POST", body: JSON.stringify({ key: k, value: v }) }).then(() => { $("snipCue").value = ""; $("snipText").value = ""; loadFlow(); }); };
function say(text) {
  if (flowMode) return dictate(text);
  text = text.trim(); if (!text) return;
  $("heard").textContent = text; $("said").textContent = ""; setState("working", "Sending");
  const ref = Math.random().toString(36).slice(2); pending.set(ref, text);
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "say", text, ref, device: device() }));
  else api("/v1/say?json=1", { method: "POST", body: JSON.stringify({ text, device: device() }) }).then(r => onEvent({ type: "done", ...r, ms: r.doneMs })).catch(err => setState("needs-you", err.message));
}

// ---- voice: tap to talk, optional always-listening with a wake phrase (while this page is open) ----
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, mode = "off", finalText = "", endTimer;
const WAKE = /\\b(hey|hi|okay|ok)[ ,]*wing ?man\\b[ ,.:]*/i;
function startRec(m) {
  if (!SR) { setState("needs-you", "This browser has no speech input. Type instead."); return; }
  stopRec(); mode = m; finalText = "";
  rec = new SR(); rec.lang = navigator.language || "en-US"; rec.interimResults = true; rec.continuous = true;
  rec.onresult = ev => {
    let interim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) { const t = ev.results[i][0].transcript; if (ev.results[i].isFinal) finalText += t + " "; else interim += t; }
    let text = (finalText + interim).trim();
    if (mode === "wake") { const m = text.match(WAKE); if (!m) return; text = text.slice(m.index + m[0].length); if (speechSynthesis.speaking) speechSynthesis.cancel(); setState("listening"); }
    $("heard").textContent = text;
    if (text.length > 6 && ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "partial", text }));
    clearTimeout(endTimer); endTimer = setTimeout(() => { if (!text) return; const keep = mode; finalText = ""; if (keep === "tap") stopRec(); say(text); if (keep === "wake") { restartSoon(); } }, 900);
  };
  rec.onerror = ev => { if (ev.error === "not-allowed") { setState("needs-you", "Allow the microphone for this site"); $("wake").checked = false; mode = "off"; } };
  rec.onend = () => { if (mode === "wake") restartSoon(); else if (mode === "tap") { mode = "off"; if ($("dot").dataset.s === "listening") setState("idle"); } };
  try { rec.start(); } catch {}
  if (m === "tap") { if (speechSynthesis.speaking) speechSynthesis.cancel(); setState("listening"); }
}
function restartSoon() { setTimeout(() => { if ($("wake").checked) startRec("wake"); }, 300); }
function stopRec() { const r = rec; rec = null; mode = "off"; clearTimeout(endTimer); if (r) { r.onend = null; try { r.stop(); } catch {} } }

$("dot").onclick = () => { if (mode === "tap") { stopRec(); setState("idle"); } else startRec("tap"); };
$("wake").onchange = e => { localStorage.wingmanWake = e.target.checked ? "1" : ""; if (e.target.checked) startRec("wake"); else stopRec(); };
$("voiceOn").onchange = e => { localStorage.wingmanVoice = e.target.checked ? "1" : "0"; };
$("stop").onclick = () => { speechSynthesis.cancel(); api("/v1/kill", { method: "POST" }).then(r => { $("said").textContent = r.say || "Stopped."; setState("idle", "Stopped"); }); };
$("askForm").onsubmit = ev => { ev.preventDefault(); say($("ask").value); $("ask").value = ""; };
document.addEventListener("keydown", ev => { if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.code === "Space") { ev.preventDefault(); $("dot").click(); } if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.key === ".") { ev.preventDefault(); $("stop").click(); } });

async function refresh() {
  try {
    const [rep, nums, projects] = await Promise.all([api("/v1/reports"), api("/v1/numbers"), api("/v1/projects")]);
    const li = (r, x) => "<li>" + (x ? "<button class='x' data-id='" + r.id + "' aria-label='Mark handled'>Handled</button>" : "") + esc(r.text) + (r.proof || r.project ? "<small>" + esc([r.project, r.proof].filter(Boolean).join(" · ")) + "</small>" : "") + "</li>";
    $("needs").innerHTML = rep.needs.length ? rep.needs.map(r => li(r, true)).join("") : "<li class='empty'>Nothing.</li>";
    $("done").innerHTML = rep.done.length ? rep.done.map(r => li(r, false)).join("") : "<li class='empty'>Nothing yet today.</li>";
    $("needs").querySelectorAll("button.x").forEach(b => b.onclick = () => api("/v1/reports/" + b.dataset.id, { method: "POST" }).then(refresh));
    const devs = await api("/v1/devices");
    const cur = $("dev").value || localStorage.wingmanDevice || "";
    $("dev").innerHTML = "<option value=''>Auto</option>" + devs.map(d => "<option value='" + esc(d.name) + "'>" + esc(d.name) + "</option>").join("");
    $("dev").value = devs.find(d => d.name === cur) ? cur : "";
    $("devices").innerHTML = devs.map(d => "<li>" + (d.paired ? "" : "<button class='x' data-pair='" + esc(d.name) + "'>Pair</button>") + (d.default ? "" : "<button class='x' data-def='" + esc(d.name) + "'>Make default</button>") + esc(d.name) + "<span class='pill" + (d.connected ? " on" : "") + "'>" + (d.connected ? "connected" : "away") + "</span>" + (d.paired ? "<span class='pill on'>paired</span>" : "") + (d.default ? "<span class='pill'>default</span>" : "") + "</li>").join("");
    $("devices").querySelectorAll("[data-pair]").forEach(b => b.onclick = () => { b.textContent = "Tap Allow on the device"; api("/v1/devices/" + b.dataset.pair + "/pair", { method: "POST" }).then(refresh, refresh); });
    $("devices").querySelectorAll("[data-def]").forEach(b => b.onclick = () => api("/v1/devices/default", { method: "POST", body: JSON.stringify({ name: b.dataset.def }) }).then(refresh));
    $("projects").innerHTML = projects.map(p => "<li>" + esc(p.name) + (p.active ? "" : " (paused)") + "<small>" + esc(p.goal) + " · " + esc(p.metric) + (p.metric_value != null ? " = " + esc(p.metric_value) : "") + "</small></li>").join("") || "<li class='empty'>No projects.</li>";
    const pr = nums.providers || {}, on = Object.keys(pr).filter(k => pr[k]);
    const cells = [["got it, p95", nums.ack_ms && nums.ack_ms.p95 != null ? Math.round(nums.ack_ms.p95) + " ms" : "–"], ["tasks measured", nums.ack_ms ? nums.ack_ms.n : 0], ["eval pass rate", nums.last_eval ? Math.round(nums.last_eval.pass_rate * 100) + "%" : "–"], ["models on", on.length ? on.join(", ") : "none yet"], ["iPad hands", nums.ipad && nums.ipad.relay ? "connected" : "away"]];
    $("nums").innerHTML = cells.map(c => "<div class='num'><b>" + esc(c[1]) + "</b><span>" + esc(c[0]) + "</span></div>").join("");
  } catch {}
}
function logout() { localStorage.removeItem("wingmanToken"); token = ""; try { ws && ws.close(); } catch {} location.reload(); }
$("logout").onclick = logout;
$("loginForm").onsubmit = ev => { ev.preventDefault(); token = $("tok").value.trim(); localStorage.wingmanToken = token; boot(); };

function boot() {
  if (!token) { $("login").style.display = "flex"; $("appUi").hidden = true; return; }
  $("login").style.display = "none"; $("appUi").hidden = false;
  $("voiceOn").checked = localStorage.wingmanVoice !== "0";
  connect(); setInterval(refresh, 30000);
  if (localStorage.wingmanMode === "flow") setMode(true);
  if (localStorage.wingmanWake === "1") { $("wake").checked = true; startRec("wake"); }
}
boot();
})();
</script></body></html>`;

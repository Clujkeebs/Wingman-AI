// The web dot: Wingman in any browser (iPad Safari, Add to Home Screen), no sideloading needed.
// Static page with no secrets in it. The owner token is entered once (or passed in the URL fragment,
// which browsers never send to the server) and kept in localStorage. Talks to /v1/dot over WebSocket.

export const MANIFEST = JSON.stringify({
  name: "Wingman", short_name: "Wingman", start_url: "/app", display: "standalone",
  background_color: "#ffffff", theme_color: "#ffffff",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
});

export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#111827"/><path d="M128 300c60-10 110-60 128-140 18 80 68 130 128 140-60 10-98 34-128 72-30-38-68-62-128-72z" fill="#fff"/></svg>`;

export const CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' wss: ws:; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const APP_HTML = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="theme-color" content="#ffffff">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icon.svg">
<title>Wingman</title>
<meta name="description" content="Your personal agent: tell it what to do, watch it work, and let it run your projects in the background.">
<style>
:root{--bg:#fff;--side:#f6f7f9;--line:#e6e8ec;--ink:#0f172a;--dim:#5b6575;--faint:#98a1af;--accent:#2563eb;--accent-ink:#fff;--run:#d97706;--ok:#059669;--bad:#dc2626;--chip:#eef1f5;--me:#f1f4f9;
  --font:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif;--mono:ui-monospace,"SF Mono",Menlo,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--side:#15181e;--line:#262a33;--ink:#e8ebf0;--dim:#a0a8b5;--faint:#6b7280;--accent:#4f8cff;--chip:#1e222a;--me:#1b2029}}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:var(--bg);color:var(--ink);font:15px/1.5 var(--font);-webkit-font-smoothing:antialiased}
button,input,select,textarea{font:inherit;color:inherit}button{cursor:pointer}
[hidden]{display:none!important}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.app{display:grid;grid-template-columns:290px 1fr;height:100dvh;padding:env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left)}
aside{background:var(--side);border-right:1px solid var(--line);display:flex;flex-direction:column;min-height:0}
.brand{display:flex;align-items:center;gap:10px;padding:16px 16px 10px;font-weight:700;font-size:17px}
.brand .st{margin-left:auto;font-size:12px;font-weight:500;color:var(--dim);display:flex;align-items:center;gap:6px}
.dot{width:8px;height:8px;border-radius:50%;background:var(--faint);flex-shrink:0}
.dot.ok{background:var(--ok)}.dot.run{background:var(--run);animation:blink 1.2s ease-in-out infinite}.dot.bad{background:var(--bad)}
@keyframes blink{50%{opacity:.35}}@media (prefers-reduced-motion:reduce){.dot.run{animation:none}}
.newbtn{margin:4px 12px 10px;display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg);font-weight:600}
nav{display:flex;flex-direction:column;padding:0 8px;gap:1px}
nav button{display:flex;align-items:center;gap:10px;text-align:left;border:0;background:none;padding:8px 10px;border-radius:8px;color:var(--dim);font-weight:500}
nav button[aria-current=page]{background:var(--chip);color:var(--ink)}
nav .n{margin-left:auto;font-size:12px;color:var(--faint);font-variant-numeric:tabular-nums}
nav .n.hot{background:var(--bad);color:#fff;border-radius:999px;padding:0 7px}
.side-h{font-size:12px;font-weight:600;color:var(--faint);padding:14px 18px 6px}
.tasks{overflow:auto;flex:1;padding:0 8px 12px}
.task{display:flex;gap:10px;align-items:flex-start;width:100%;text-align:left;border:0;background:none;padding:8px 10px;border-radius:8px}
.task:hover,.task[aria-current=true]{background:var(--chip)}
.task .dot{margin-top:7px}.task b{display:block;font-weight:500;font-size:14px;line-height:1.35;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.task small{display:block;color:var(--faint);font-size:12px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:210px}
main{display:flex;flex-direction:column;min-width:0;min-height:0}
.top{display:flex;align-items:center;gap:10px;padding:12px 20px;border-bottom:1px solid var(--line);min-height:54px}
.top h1{font-size:16px;margin:0;font-weight:600;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.top .r{margin-left:auto;display:flex;gap:8px;align-items:center}
.menu{display:none;border:0;background:none;font-size:20px;padding:4px 8px}
.btn{border:1px solid var(--line);background:var(--bg);border-radius:9px;padding:7px 13px;font-weight:500;font-size:14px;min-height:36px}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-weight:600}
.btn.danger{color:var(--bad)}
.view{flex:1;overflow:auto;min-height:0}
.wrap{max-width:820px;margin:0 auto;padding:20px 20px 28px}
.banner{border:1px solid color-mix(in srgb,var(--bad) 35%,var(--line));background:color-mix(in srgb,var(--bad) 6%,var(--bg));border-radius:12px;padding:12px 14px;margin-bottom:12px}
.banner.ask{border-color:color-mix(in srgb,var(--run) 45%,var(--line));background:color-mix(in srgb,var(--run) 7%,var(--bg))}
.banner b{display:block;font-size:13px;margin-bottom:2px}.banner p{margin:0 0 8px}.banner .row{display:flex;gap:8px;flex-wrap:wrap}
.banner ul{margin:0;padding:0;list-style:none}.banner li{display:flex;gap:10px;justify-content:space-between;align-items:center;padding:6px 0;border-top:1px solid var(--line)}.banner li:first-child{border-top:0}
.msg{margin:0 0 18px}.msg.me{display:flex;justify-content:flex-end}
.msg.me .b{background:var(--me);border-radius:16px 16px 4px 16px;padding:9px 14px;max-width:80%;white-space:pre-wrap}
.msg.ai .b{white-space:pre-wrap;max-width:100%}
.msg .meta{font-size:12px;color:var(--faint);margin-top:4px}
.steps{margin:6px 0 8px;padding:0;list-style:none;border-left:2px solid var(--line)}
.steps li{font:12.5px/1.5 var(--mono);color:var(--dim);padding:1px 0 1px 12px;overflow-wrap:anywhere}
.steps li.live{color:var(--run)}
.empty{color:var(--faint);text-align:center;padding:60px 20px}
.empty h2{color:var(--ink);font-size:22px;margin:0 0 6px}
.sugg{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:16px}
.sugg button{border:1px solid var(--line);background:var(--bg);border-radius:999px;padding:7px 14px;font-size:14px;color:var(--dim)}
.composer{border-top:1px solid var(--line);padding:12px 20px calc(12px + env(safe-area-inset-bottom))}
.composer form{max-width:820px;margin:0 auto;border:1px solid var(--line);border-radius:16px;padding:8px;display:flex;flex-direction:column;gap:6px;background:var(--bg)}
.composer textarea{border:0;outline:0;resize:none;background:none;padding:6px 8px;min-height:24px;max-height:160px;font-size:15.5px}
.composer .bar{display:flex;align-items:center;gap:8px}
.mic{width:38px;height:38px;border-radius:50%;border:1px solid var(--line);background:var(--bg);display:grid;place-items:center}
.mic.on{background:var(--bad);border-color:var(--bad);color:#fff}
.mic svg{width:18px;height:18px}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:9px;padding:2px}
.seg button{border:0;background:none;border-radius:7px;padding:4px 10px;font-size:13px;color:var(--dim);font-weight:500;min-height:30px}
.seg button[aria-pressed=true]{background:var(--chip);color:var(--ink)}
.composer select{border:1px solid var(--line);background:var(--bg);border-radius:9px;padding:5px 8px;font-size:13px;min-height:34px}
.composer .send{margin-left:auto}
.heard{font-size:13px;color:var(--dim);max-width:820px;margin:0 auto 6px;min-height:0}
.micerr{max-width:820px;margin:0 auto 8px;padding:8px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--bad) 40%,var(--line));background:color-mix(in srgb,var(--bad) 7%,var(--bg));color:var(--bad);font-size:13.5px;display:flex;gap:10px;align-items:center}
.micerr[hidden]{display:none}.micerr span{flex:1}
.level{display:inline-block;width:60px;height:6px;border-radius:3px;background:var(--line);vertical-align:middle;margin-left:8px;overflow:hidden}.level i{display:block;height:100%;background:var(--bad);width:0}
.msg.ai.err .b{color:var(--bad)}
table.tbl{width:100%;border-collapse:collapse;font-size:13px}.tbl th{text-align:left;color:var(--dim);font-weight:500;padding:6px 8px;border-bottom:1px solid var(--line)}.tbl td{padding:7px 8px;border-top:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}.tbl td.e{color:var(--bad)}
.kv{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-bottom:14px}.kv div{border:1px solid var(--line);border-radius:10px;padding:10px 12px}.kv b{display:block;font-size:20px;font-weight:600}.kv small{color:var(--dim);font-size:12px}
.feed{font:12.5px/1.6 var(--mono);color:var(--dim);border:1px solid var(--line);border-radius:12px;padding:10px 12px;max-height:280px;overflow:auto}.feed .bad{color:var(--bad)}.feed .ok{color:var(--ok)}
h2.sec{font-size:13px;font-weight:600;color:var(--faint);margin:22px 0 8px}
.list{border:1px solid var(--line);border-radius:12px;overflow:hidden}
.item{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-top:1px solid var(--line)}.item:first-child{border-top:0}
.item .t{flex:1;min-width:0}.item .t b{font-weight:600}.item small{display:block;color:var(--dim);font-size:13px;overflow-wrap:anywhere}
.item .acts{display:flex;gap:6px;flex-shrink:0;align-items:center}
.pill{font-size:12px;border-radius:999px;padding:1px 8px;background:var(--chip);color:var(--dim);white-space:nowrap}
.pill.ok{color:var(--ok)}.pill.run{color:var(--run)}.pill.bad{color:var(--bad)}
.form{display:grid;gap:8px;margin-top:10px;border:1px solid var(--line);border-radius:12px;padding:14px}
.form input,.form select{border:1px solid var(--line);border-radius:9px;padding:9px 11px;background:var(--bg);min-height:40px;width:100%}
.form .row{display:flex;gap:8px;flex-wrap:wrap}.form .row>*{flex:1;min-width:150px}
.hint{font-size:13px;color:var(--dim);margin:6px 0}
.result{white-space:pre-wrap;border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-top:10px}
#login{max-width:400px;margin:14vh auto 0;padding:0 24px}
#login h1{font-size:26px;margin:0 0 6px}#login p{color:var(--dim);margin:0 0 16px}
#login form{display:flex;gap:8px}#login input{flex:1;border:1px solid var(--line);border-radius:10px;padding:10px 12px;background:var(--bg)}
.scrim{display:none}
@media (max-width:860px){
  .app{grid-template-columns:1fr}
  aside{position:fixed;inset:0 auto 0 0;width:86vw;max-width:320px;z-index:20;transform:translateX(-102%);transition:transform .2s;padding-top:env(safe-area-inset-top)}
  .app.open aside{transform:none}.app.open .scrim{display:block;position:fixed;inset:0;background:rgba(0,0,0,.3);z-index:10}
  .menu{display:block}.wrap{padding:16px 14px 24px}.composer{padding:10px 12px calc(10px + env(safe-area-inset-bottom))}.top{padding:10px 12px}
}
</style></head>
<body>
<section id="login" hidden aria-labelledby="lt">
  <h1 id="lt">Wingman</h1>
  <p>Enter your owner token. It stays on this device. (Railway, Variables, WINGMAN_TOKEN)</p>
  <form id="loginForm"><label for="tok" hidden>Owner token</label><input id="tok" type="password" autocomplete="current-password" placeholder="Owner token" required><button class="btn primary">Connect</button></form>
</section>

<div class="app" id="appUi" hidden>
<aside id="side">
  <div class="brand">Wingman<span class="st"><span class="dot" id="connDot"></span><span id="conn">Offline</span></span></div>
  <button class="newbtn" id="newChat">+ New chat</button>
  <nav aria-label="Sections">
    <button data-view="chat" aria-current="page">Chat</button>
    <button data-view="activity">Activity <span class="n" id="errN"></span></button>
    <button data-view="autopilot">Autopilot runs <span class="n" id="runN"></span></button>
    <button data-view="needs">Needs you <span class="n" id="needsN"></span></button>
    <button data-view="projects">Projects <span class="n" id="projN"></span></button>
    <button data-view="memory">Memory</button>
    <button data-view="mcp">Connections <span class="n" id="mcpN"></span></button>
    <button data-view="usage">Model and usage</button>
    <button data-view="audit">Audit log</button>
    <button data-view="changelog">Changelog</button>
    <button data-view="devices">Devices <span class="n" id="devN"></span></button>
  </nav>
  <div class="side-h">Background tasks</div>
  <div class="tasks" id="tasks"></div>
</aside>
<div class="scrim" id="scrim"></div>
<main>
  <div class="top"><button class="menu" id="menu" aria-label="Menu">&#9776;</button><h1 id="title">Chat</h1>
    <div class="r"><span class="pill" id="stateP">Idle</span><button class="btn danger" id="stop">Stop all</button></div></div>
  <div class="view" id="view"><div class="wrap" id="wrap"></div></div>
  <div class="composer" id="composer">
    <div class="micerr" id="micErr" role="alert" hidden><span id="micErrT"></span><button type="button" class="btn" id="micErrX">Dismiss</button></div>
    <div class="heard" id="heard" aria-live="polite"></div>
    <form id="askForm" autocomplete="off">
      <label for="ask" hidden>Message</label>
      <textarea id="ask" rows="1" placeholder="Tell Wingman what to do" enterkeyhint="send"></textarea>
      <div class="bar">
        <button type="button" class="mic" id="dot" aria-label="Talk"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
        <div class="seg" role="group" aria-label="How to run"><button type="button" id="mNow" aria-pressed="true">Now</button><button type="button" id="mBg" aria-pressed="false">Background</button><button type="button" id="mFlow" aria-pressed="false">Dictate</button></div>
        <select id="proj" aria-label="Project" hidden><option value="">No project</option></select>
        <select id="dev" aria-label="Device" hidden><option value="">Any device</option></select>
        <button class="btn primary send">Send</button>
      </div>
    </form>
  </div>
</main>
</div>
<script>
(() => {
const $ = id => document.getElementById(id);
const frag = new URLSearchParams(location.hash.slice(1));
if (frag.get("token")) { localStorage.wingmanToken = frag.get("token"); history.replaceState(null, "", location.pathname); }
let token = localStorage.wingmanToken || "";
let ws, retry = 0, view = "chat", openTask = null, mode = "now";
let thread = JSON.parse(localStorage.wingmanThread || "[]"), cur = null;
let S = { needs: [], done: [], confirms: [], projects: [], queue: [], mcp: [], devices: [], tasks: [], live: [], memory: [], audit: [], numbers: null, conn: null, changelog: [] };
const live = (text, cls) => { S.live.unshift({ ts: Date.now(), text, cls }); S.live.length = Math.min(S.live.length, 300); if (view === "activity") drawSoon(); };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = ts => { const s = (Date.now() - ts) / 1000; return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + "m ago" : s < 86400 ? Math.round(s / 3600) + "h ago" : new Date(ts).toLocaleDateString(); };
const save = () => localStorage.wingmanThread = JSON.stringify(thread.slice(-60));
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { authorization: "Bearer " + token, "content-type": "application/json", ...(opts.headers || {}) } });
  if (r.status === 401) { logout(); throw new Error("token rejected"); }
  return r.json();
}
function setState(s, text) { const p = $("stateP"); p.textContent = text || ({ idle: "Idle", working: "Working", done: "Done", "needs-you": "Needs you", listening: "Listening" }[s] || s); p.className = "pill " + (s === "working" || s === "listening" ? "run" : s === "done" ? "ok" : s === "needs-you" ? "bad" : ""); }
function speak(t) { if (localStorage.wingmanVoice === "0" || !t || !("speechSynthesis" in window) || !spoke) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.rate = 1.05; speechSynthesis.speak(u); }
let spoke = false;

// ---------- websocket ----------
function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/v1/dot?token=" + encodeURIComponent(token));
  ws.onopen = () => { retry = 0; $("conn").textContent = "Online"; $("connDot").className = "dot ok"; refresh(); };
  ws.onclose = () => { $("conn").textContent = "Reconnecting"; $("connDot").className = "dot run"; setTimeout(connect, Math.min(15000, 500 * 2 ** retry++)); };
  ws.onmessage = m => { let e; try { e = JSON.parse(m.data); } catch { return; } onEvent(e); };
}
function onEvent(e) {
  if (e.type === "step") live((e.qid ? "#" + e.qid + " " : "") + e.text);
  else if (e.type === "done") live((e.ok ? "done: " : "FAILED: ") + (e.say || ""), e.ok ? "ok" : "bad");
  else if (e.type === "status" && e.text) live(e.state + ": " + e.text, e.state === "needs-you" ? "bad" : "");
  if (e.type === "ack") { setState("working", "Working"); if (cur) { cur.ack = e.ms; draw(); } }
  else if (e.type === "delta") { if (cur) { cur.text = (cur.text || "") + e.text; drawSoon(); } }
  else if (e.type === "step") {
    if (e.qid) { const q = S.queue.find(x => x.id === e.qid); if (q) { q.last_step = e.text; q.steps++; drawTasks(); } if (openTask && openTask.id === e.qid) { openTask.log.push({ ts: Date.now(), text: e.text }); draw(); } }
    else if (cur) { (cur.steps = cur.steps || []).push(e.text); drawSoon(); }
  }
  else if (e.type === "done") {
    if (cur) { cur.text = e.say; cur.done = true; cur.ok = e.ok; cur.err = !e.ok; cur.meta = (e.ms / 1000).toFixed(1) + " s" + (e.tokens ? ", " + e.tokens.toLocaleString() + " tokens" : ""); cur = null; save(); draw(); }
    setState(e.ok ? "done" : "needs-you"); speak(e.say); setTimeout(() => setState("idle"), 5000); refresh();
  }
  else if (e.type === "status") { if (e.text && /^Autopilot/.test(e.text)) refreshQueue(); if (!cur) setState(e.state, e.text && e.text.length < 48 ? e.text : undefined); }
  else if (e.type === "speak") speak(e.text);
  else if (e.type === "confirm") { S.confirms.push({ kind: "confirm", id: e.id, text: e.text, because: e.because }); speak("I need your OK: " + e.text); draw(); }
  else if (e.type === "rule-proposed") { S.confirms.push({ kind: "rule", id: e.id, text: e.text + " (" + e.effect + ")" }); draw(); }
  else if (e.type === "report" || e.type === "brief") refresh();
  else if (e.type === "flow") { const m = thread[thread.length - 1]; if (m && m.flow && !m.done) { m.text = e.text; m.done = true; m.meta = e.inserted ? "Typed on " + e.device + (e.app ? " in " + e.app : "") : "Copied"; } if (!e.inserted && navigator.clipboard) navigator.clipboard.writeText(e.text).catch(() => {}); setState("done", e.inserted ? "Typed" : "Copied"); save(); draw(); }
}
let drawT; function drawSoon() { clearTimeout(drawT); drawT = setTimeout(draw, 60); }

// ---------- sending ----------
function send(text) {
  text = text.trim(); if (!text) return;
  spoke = true;
  if (mode === "bg") {
    api("/v1/queue", { method: "POST", body: JSON.stringify({ goal: text, project: $("proj").value || undefined }) }).then(r => { refreshQueue().then(() => showTask(r.id)); });
    return;
  }
  if (view !== "chat") go("chat");
  if (mode === "flow") {
    thread.push({ me: true, text }); thread.push({ flow: true, text: "Cleaning up", done: false }); save(); draw();
    const msg = { type: "dictate", text, device: $("dev").value || undefined, ref: Math.random().toString(36).slice(2) };
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); else api("/v1/flow", { method: "POST", body: JSON.stringify(msg) }).then(r => onEvent({ type: "flow", ...r }));
    return;
  }
  thread.push({ me: true, text }); cur = { text: "", steps: [], done: false }; thread.push(cur); save(); draw(); setState("working", "Sending");
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "say", text, device: $("dev").value || undefined }));
  else api("/v1/say?json=1", { method: "POST", body: JSON.stringify({ text }) }).then(r => onEvent({ type: "done", ...r, ms: r.doneMs }));
}
function setMode(m) { mode = m; $("mNow").setAttribute("aria-pressed", m === "now"); $("mBg").setAttribute("aria-pressed", m === "bg"); $("mFlow").setAttribute("aria-pressed", m === "flow"); $("proj").hidden = m !== "bg"; $("dev").hidden = m !== "flow" || S.devices.length < 2; $("ask").placeholder = m === "bg" ? "Describe a task to run in the background" : m === "flow" ? "Dictate: cleaned up and typed on your device" : "Tell Wingman what to do"; }
$("mNow").onclick = () => setMode("now"); $("mBg").onclick = () => setMode("bg"); $("mFlow").onclick = () => setMode("flow");
$("askForm").onsubmit = ev => { ev.preventDefault(); const v = $("ask").value; $("ask").value = ""; grow(); send(v); };
$("ask").addEventListener("keydown", ev => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); $("askForm").requestSubmit(); } });
const grow = () => { const a = $("ask"); a.style.height = "auto"; a.style.height = Math.min(160, a.scrollHeight) + "px"; };
$("ask").addEventListener("input", grow);
$("stop").onclick = () => { speechSynthesis.cancel(); api("/v1/kill", { method: "POST" }).then(r => { setState("idle", "Stopped"); refreshQueue(); }); };
$("newChat").onclick = () => { thread = []; cur = null; save(); go("chat"); };

// ---------- navigation ----------
function go(v) { view = v; openTask = null; document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-current", b.dataset.view === v ? "page" : "false")); $("composer").hidden = !(v === "chat"); $("app") ; $("appUi").classList.remove("open"); draw(); drawTasks(); if (v === "mcp") { refreshMcp(); loadConn(false); } loadView(v); }
document.querySelectorAll("nav button").forEach(b => b.onclick = () => go(b.dataset.view));
$("menu").onclick = () => $("appUi").classList.add("open"); $("scrim").onclick = () => $("appUi").classList.remove("open");
async function showTask(id) { view = "task"; document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-current", "false")); $("composer").hidden = true; $("appUi").classList.remove("open"); openTask = await api("/v1/queue/" + id); draw(); drawTasks(); }

// ---------- drawing ----------
const pillFor = s => "<span class='pill " + (s === "running" ? "run" : s === "done" ? "ok" : s === "failed" ? "bad" : "") + "'>" + esc(s) + "</span>";
const dotFor = s => "<span class='dot " + (s === "running" ? "run" : s === "done" ? "ok" : s === "failed" ? "bad" : "") + "'></span>";
function drawTasks() {
  const q = S.queue.filter(x => x.status !== "cancelled");
  $("tasks").innerHTML = q.length ? q.map(t => "<button class='task' data-q='" + t.id + "' aria-current='" + (openTask && openTask.id === t.id) + "'>" + dotFor(t.status) + "<span><b>" + esc(t.title) + "</b><small>" + esc(t.status === "running" && t.last_step ? t.last_step : t.status + ", " + ago(t.ts)) + "</small></span></button>").join("") : "<p class='hint' style='padding:0 12px'>Nothing running. Switch the composer to Background, or tap Run now on a project.</p>";
  $("tasks").querySelectorAll("[data-q]").forEach(b => b.onclick = () => showTask(Number(b.dataset.q)));
}
function banners() {
  let h = "";
  for (const c of S.confirms) h += "<div class='banner ask'><b>" + (c.kind === "rule" ? "New rule" : "Approve?") + "</b><p>" + esc(c.text) + "</p>" + (c.because && c.because.length ? "<p class='hint'>" + esc(c.because.join("; ")) + "</p>" : "") + "<div class='row'><button class='btn primary' data-yes='" + c.kind + ":" + c.id + "'>" + (c.kind === "rule" ? "Turn it on" : "Yes, do it") + "</button><button class='btn' data-no='" + c.kind + ":" + c.id + "'>No</button></div></div>";
  return h;
}
function bindBanners() {
  const ans = (k, ok) => { const [kind, id] = k.split(":"); ws && ws.send(JSON.stringify({ type: kind === "rule" ? "rule" : "confirm", id: Number(id), ok })); S.confirms = S.confirms.filter(c => !(c.kind === kind && String(c.id) === id)); draw(); };
  document.querySelectorAll("[data-yes]").forEach(b => b.onclick = () => ans(b.dataset.yes, true));
  document.querySelectorAll("[data-no]").forEach(b => b.onclick = () => ans(b.dataset.no, false));
}
function draw() {
  const w = $("wrap"); let h = banners();
  if (view === "chat") {
    $("title").textContent = "Chat";
    if (S.needs.length) h += "<div class='banner'><b>Needs you (" + S.needs.length + ")</b><ul>" + S.needs.slice(0, 3).map(r => "<li><span>" + esc(r.text) + "</span><button class='btn' data-handled='" + r.id + "'>Handled</button></li>").join("") + "</ul></div>";
    if (!thread.length) h += "<div class='empty'><h2>What should we get done?</h2><p>Ask for anything. Big jobs can run in the background while you keep going.</p><div class='sugg'>" + ["What do you know about me?", "What tools and MCP servers can you use right now?", "Check my Railway services", "What failed recently and why?"].map(s => "<button data-s='" + esc(s) + "'>" + esc(s) + "</button>").join("") + "</div></div>";
    for (const m of thread) {
      if (m.me) h += "<div class='msg me'><div class='b'>" + esc(m.text) + "</div></div>";
      else h += "<div class='msg ai" + (m.err ? " err" : "") + "'>" + (m.steps && m.steps.length ? "<ul class='steps'>" + m.steps.map((s, i) => "<li class='" + (!m.done && i === m.steps.length - 1 ? "live" : "") + "'>" + esc(s) + "</li>").join("") + "</ul>" : "") + "<div class='b'>" + (m.text ? esc(m.text) : "<span class='hint'>" + (m.done ? "" : "Working…") + "</span>") + "</div>" + (m.meta ? "<div class='meta'>" + esc(m.meta) + "</div>" : "") + "</div>";
    }
  } else if (view === "task" && openTask) {
    const t = openTask; $("title").textContent = t.title;
    h += "<p>" + pillFor(t.status) + " <span class='hint'>" + esc((t.project ? t.project + ", " : "") + "started " + ago(t.ts) + (t.attempts > 1 ? ", attempt " + t.attempts : "")) + "</span></p>";
    if (t.status === "queued") h += "<p><button class='btn danger' id='cancelT'>Cancel</button></p>";
    h += "<h2 class='sec'>Steps (" + t.log.length + ")</h2>" + (t.log.length ? "<ul class='steps'>" + t.log.map((s, i) => "<li class='" + (t.status === "running" && i === t.log.length - 1 ? "live" : "") + "'>" + esc(s.text) + "</li>").join("") + "</ul>" : "<p class='hint'>" + (t.status === "queued" ? "Waiting for a free slot." : "No tool steps recorded.") + "</p>");
    if (t.result) h += "<h2 class='sec'>Result</h2><div class='result'>" + esc(t.result) + "</div>";
  } else if (view === "needs") {
    $("title").textContent = "Needs you";
    h += "<div class='list'>" + (S.needs.map(r => "<div class='item'><div class='t'>" + esc(r.text) + (r.project ? "<small>" + esc(r.project) + "</small>" : "") + "</div><div class='acts'><button class='btn' data-handled='" + r.id + "'>Handled</button></div></div>").join("") || "<div class='item'><div class='t hint'>Nothing is waiting on you.</div></div>") + "</div>";
    h += "<h2 class='sec'>Done for you today</h2><div class='list'>" + (S.done.map(r => "<div class='item'><div class='t'>" + esc(r.text) + (r.proof ? "<small>" + esc(r.proof) + "</small>" : "") + "</div></div>").join("") || "<div class='item'><div class='t hint'>Nothing yet today.</div></div>") + "</div>";
  } else if (view === "projects") {
    $("title").textContent = "Projects";
    h += "<p class='hint'>Only projects you create exist here. Say “new project NAME: what it should achieve”, then “work on NAME now”.</p><div class='list'>" + (S.projects.length ? "" : "<div class='item'><div class='t hint'>No projects yet.</div></div>") + S.projects.map(p => "<div class='item'><div class='t'><b>" + esc(p.name) + "</b>" + (p.active ? "" : " <span class='pill'>paused</span>") + "<small>" + esc(p.goal) + "</small><small>" + esc((p.metric || "").replace(/_/g, " ")) + ": " + esc(p.metric_value ?? "not measured yet") + ", runs " + esc(p.schedule || "manually") + (p.resources && p.resources.length ? ", uses " + esc(p.resources.join(", ")) : "") + "</small></div><div class='acts'><button class='btn primary' data-run='" + esc(p.slug) + "'>Run now</button></div></div>").join("") + "</div>";
  } else if (view === "mcp") {
    $("title").textContent = "Connections";
    const c = S.conn;
    if (c) {
      const row = (name, ok, detail) => "<div class='item'><div class='t'><b>" + esc(name) + "</b> <span class='pill " + (ok ? "ok" : "bad") + "'>" + (ok ? "connected" : "off") + "</span><small" + (ok ? "" : " style='color:var(--bad)'") + ">" + esc(detail || "") + "</small></div></div>";
      h += "<h2 class='sec' style='margin-top:0'>Status <button class='btn' id='connTest'>Test all</button></h2><div class='list'>";
      h += row("Claude", c.claude.ok, c.claude.error || (c.claude.last ? "last task " + ago(c.claude.last.ts) + " via " + c.claude.last.model : "signed in with your plan"));
      h += row("Tact", c.tact.ok, c.tact.ok ? c.tact.tools + " tools at " + c.tact.url : c.tact.error);
      for (const k of c.connectors) { const m = c.mcps.find(x => x.name === k.name); h += row(k.name, k.ready && (!m || m.ok !== false), !k.ready ? "needs " + k.needs.join(", ") + " in Railway" : m && m.detail ? m.detail : k.note); }
      h += row("Dictation", !!c.transcription, c.transcription ? "server speech to text via " + c.transcription : "needs OPENAI_API_KEY, DEEPGRAM_API_KEY or ELEVENLABS_API_KEY in Railway");
      for (const d of c.devices) h += row(d.name === "ipad" ? "iPad" : d.name === "iphone" ? "iPhone" : d.name, d.connected, d.connected ? (d.paired ? "paired" : "connected, not paired") : "away: open the Wingman app on it");
      h += "</div>";
      if (c.session_mcp && c.session_mcp.length) h += "<p class='hint'>The agent's last session reported these MCP servers: " + esc(c.session_mcp.map(x => x.name + " (" + x.status + ")").join(", ")) + ".</p>";
    }
    h += "<p class='hint'>MCP servers your agent can use in every chat, task and project. Sign-in-only connectors from claude.ai can't be shared with a server; use a token-based server here instead.</p>";
    h += "<div class='list'>" + (S.mcp.map(m => "<div class='item'><div class='t'><b>" + esc(m.name) + "</b> <span class='pill' id='mt-" + esc(m.name) + "'>" + (m.test ? (m.test.ok ? m.test.tools.length + " tools" : "error") : m.source === "env" ? "built in" : "added") + "</span><small>" + esc(m.url || "") + "</small>" + (m.test && !m.test.ok ? "<small style='color:var(--bad)'>" + esc(m.test.error) + "</small>" : "") + "</div><div class='acts'><button class='btn' data-test='" + esc(m.name) + "'>Test</button>" + (m.source === "app" ? "<button class='btn danger' data-rm='" + esc(m.name) + "'>Remove</button>" : "") + "</div></div>").join("") || "<div class='item'><div class='t hint'>No extra servers yet. Tact is built in.</div></div>") + "</div>";
    h += "<h2 class='sec'>Add a server</h2><form class='form' id='mcpForm'><div class='row'><select id='mPre'><option value=''>Custom</option><option value='github|https://api.githubcopilot.com/mcp/'>GitHub (personal access token)</option><option value='stripe|https://mcp.stripe.com'>Stripe (secret or restricted key)</option><option value='supabase|https://mcp.supabase.com/mcp'>Supabase (access token)</option></select><input id='mName' placeholder='Name, e.g. github' required></div><input id='mUrl' placeholder='https:// server URL' required><input id='mTok' type='password' placeholder='Token or API key (sent as Bearer)'><button class='btn primary'>Connect and test</button><p class='hint' id='mMsg'></p></form>";
  } else if (view === "activity") {
    $("title").textContent = "Activity";
    const running = S.queue.filter(q => q.status === "running");
    h += "<h2 class='sec' style='margin-top:0'>Now</h2>" + (running.length || cur ? "<div class='list'>" + (cur ? "<div class='item'><div class='t'><b>Chat request</b><small>" + esc((cur.steps || []).slice(-1)[0] || "thinking") + "</small></div>" + pillFor("running") + "</div>" : "") + running.map(q => "<div class='item'><div class='t'><b>" + esc(q.title) + "</b><small>" + esc(q.last_step || "starting") + ", " + q.steps + " steps</small></div><div class='acts'><button class='btn' data-q2='" + q.id + "'>Open</button></div></div>").join("") + "</div>" : "<p class='hint'>Nothing running right now.</p>");
    h += "<h2 class='sec'>Live feed</h2><div class='feed'>" + (S.live.length ? S.live.map(l => "<div class='" + (l.cls || "") + "'>" + new Date(l.ts).toLocaleTimeString() + "  " + esc(l.text) + "</div>").join("") : "Every step the agent takes shows here as it happens.") + "</div>";
    const fails = S.tasks.filter(t => t.ok === 0).length;
    h += "<h2 class='sec'>History (" + S.tasks.length + " tasks, " + fails + " failed)</h2><table class='tbl'><thead><tr><th>When</th><th>Request</th><th>Lane</th><th>Model</th><th>Time</th><th>Result</th></tr></thead><tbody>" + S.tasks.map(t => "<tr><td>" + esc(ago(t.ts)) + "</td><td>" + esc(t.text) + "</td><td>" + esc(t.lane) + "</td><td>" + esc(t.model || "") + "</td><td>" + (t.done_ms != null ? (t.done_ms / 1000).toFixed(1) + "s" : "") + "</td><td class='" + (t.ok === 0 ? "e" : "") + "'>" + (t.ok === 1 ? "ok" : t.ok === 0 ? esc(t.error || "failed (no error saved)") : "running") + "</td></tr>").join("") + "</tbody></table>";
  } else if (view === "autopilot") {
    $("title").textContent = "Autopilot runs";
    h += "<p class='hint'>Background work and project runs. Say “work on NAME now” to start one of your projects.</p><div class='list'>" + (S.queue.map(q => "<div class='item'><div class='t'><b>#" + q.id + " " + esc(q.title) + "</b> " + pillFor(q.status) + "<small>" + esc(ago(q.ts)) + ", " + q.steps + " steps" + (q.attempts > 1 ? ", attempt " + q.attempts : "") + "</small>" + (q.result ? "<small" + (q.status === "failed" ? " style='color:var(--bad)'" : "") + ">" + esc(q.result.slice(0, 400)) + "</small>" : "") + "</div><div class='acts'><button class='btn' data-q2='" + q.id + "'>Open</button></div></div>").join("") || "<div class='item'><div class='t hint'>No runs yet.</div></div>") + "</div>";
  } else if (view === "memory") {
    $("title").textContent = "Memory";
    h += "<form class='form' id='memForm'><div class='row'><input id='memT' placeholder='Remember something about you, e.g. I study at…' required><button class='btn primary'>Remember</button></div><p class='hint'>Or say “remember …” and “forget …”. Facts below are loaded into every prompt.</p></form>";
    const byL = l => S.memory.filter(m => m.layer === l);
    for (const [l, label] of [["semantic", "About you (in every prompt)"], ["procedural", "How to do things"], ["episodic", "What worked and what failed"]]) {
      const rows = byL(l); if (!rows.length && l !== "semantic") continue;
      h += "<h2 class='sec'>" + label + " (" + rows.length + ")</h2><div class='list'>" + (rows.map(m => "<div class='item'><div class='t'>" + esc(m.body) + (m.key ? "<small>" + esc(m.key) + "</small>" : "") + "</div><div class='acts'><button class='btn danger' data-forget='" + m.id + "'>Forget</button></div></div>").join("") || "<div class='item'><div class='t hint'>Nothing stored yet.</div></div>") + "</div>";
    }
  } else if (view === "usage") {
    $("title").textContent = "Model and usage";
    const n = S.numbers;
    if (!n) h += "<p class='hint'>Loading</p>"; else {
      const u = n.usage_today || [];
      const tot = u.reduce((a, x) => ({ i: a.i + (x.input || 0), o: a.o + (x.output || 0), r: a.r + (x.requests || 0) }), { i: 0, o: 0, r: 0 });
      h += "<div class='kv'><div><b>" + tot.r + "</b><small>model requests today</small></div><div><b>" + (tot.i + tot.o).toLocaleString() + "</b><small>tokens today</small></div><div><b>" + (n.ack_ms.p50 != null ? n.ack_ms.p50.toFixed(0) + " ms" : "n/a") + "</b><small>ack p50</small></div><div><b>" + (n.last_eval ? Math.round(n.last_eval.passed / Math.max(1, n.last_eval.cases) * 100) + "%" : "n/a") + "</b><small>last eval pass rate</small></div></div>";
      h += "<h2 class='sec'>Today by model</h2><table class='tbl'><thead><tr><th>Provider</th><th>Model</th><th>Requests</th><th>In</th><th>Out</th><th>Rate limited</th></tr></thead><tbody>" + (u.map(x => "<tr><td>" + esc(x.provider) + "</td><td>" + esc(x.model) + "</td><td>" + x.requests + "</td><td>" + (x.input || 0).toLocaleString() + "</td><td>" + (x.output || 0).toLocaleString() + "</td><td>" + (x.limited ? "yes" : "") + "</td></tr>").join("") || "<tr><td colspan=6 class='hint'>No model calls today.</td></tr>") + "</tbody></table>";
      h += "<h2 class='sec'>Providers available</h2><p>" + esc(JSON.stringify(n.providers)) + "</p>";
      h += "<h2 class='sec'>By lane</h2><table class='tbl'><thead><tr><th>Lane</th><th>Tasks</th><th>Avg time</th><th>Avg tokens</th><th>Success</th></tr></thead><tbody>" + (n.lanes || []).map(l => "<tr><td>" + esc(l.lane) + "</td><td>" + l.n + "</td><td>" + ((l.avg_ms || 0) / 1000).toFixed(1) + "s</td><td>" + Math.round(l.tokens || 0) + "</td><td>" + Math.round((l.ok || 0) * 100) + "%</td></tr>").join("") + "</tbody></table>";
    }
  } else if (view === "audit") {
    $("title").textContent = "Audit log";
    h += "<table class='tbl'><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th><th>Result</th></tr></thead><tbody>" + (S.audit.map(a => "<tr><td>" + esc(ago(a.ts)) + "</td><td>" + esc(a.actor) + "</td><td>" + esc(a.action) + "</td><td>" + esc(a.why || "") + "</td><td class='" + (/denied|fail/i.test(a.result || "") ? "e" : "") + "'>" + esc(a.result || "") + "</td></tr>").join("") || "<tr><td colspan=5 class='hint'>Empty.</td></tr>") + "</tbody></table>";
  } else if (view === "changelog") {
    $("title").textContent = "Changelog";
    h += "<p class='hint'>What Wingman changed about itself. Weekly it reviews what failed, proposes changes to its own prompts and tools, and merges them only if the evals and tests pass.</p><div class='list'>" + (S.changelog.map(c => "<div class='item'><div class='t'><b>" + esc(c.kind) + "</b> <span class='hint'>" + esc(ago(c.ts)) + "</span><small>" + esc(c.text) + "</small>" + (c.url ? "<small><a href='" + esc(c.url) + "' target='_blank' rel='noopener'>" + esc(c.url) + "</a></small>" : "") + "</div></div>").join("") || "<div class='item'><div class='t hint'>No self-changes yet. The first weekly review runs Sunday 04:00.</div></div>") + "</div>";
  } else if (view === "devices") {
    $("title").textContent = "Devices";
    h += "<div class='list'>" + (S.devices.map(d => "<div class='item'><div class='t'><b>" + esc(d.name === "ipad" ? "iPad" : d.name === "iphone" ? "iPhone" : d.name) + "</b> " + "<span class='pill " + (d.connected ? "ok" : "") + "'>" + (d.connected ? "connected" : "away") + "</span>" + (d.paired ? " <span class='pill ok'>paired</span>" : "") + (d.default ? " <span class='pill'>default</span>" : "") + "</div><div class='acts'>" + (d.paired ? "" : "<button class='btn' data-pair='" + esc(d.name) + "'>Pair</button>") + (d.default ? "" : "<button class='btn' data-def='" + esc(d.name) + "'>Make default</button>") + "</div></div>").join("") || "<div class='item'><div class='t hint'>No devices yet.</div></div>") + "</div><p class='hint'>Open the Wingman app on a device so it connects, then tap Pair and Allow on the device.</p>";
    h += "<h2 class='sec'>Voice</h2><div class='list'><label class='item'><div class='t'>Listen for \\"Hey Wingman\\" while this page is open</div><input type='checkbox' id='wake'></label><label class='item'><div class='t'>Speak replies</div><input type='checkbox' id='voiceOn'></label></div>";
    h += "<p style='margin-top:20px'><button class='btn danger' id='logout'>Forget token on this device</button></p>";
  }
  w.innerHTML = h; bindBanners();
  w.querySelectorAll("[data-q2]").forEach(b => b.onclick = () => showTask(Number(b.dataset.q2)));
  w.querySelectorAll("[data-forget]").forEach(b => b.onclick = () => api("/v1/memory/" + b.dataset.forget, { method: "DELETE" }).then(() => loadView("memory")));
  if ($("memForm")) $("memForm").onsubmit = ev => { ev.preventDefault(); api("/v1/memory", { method: "POST", body: JSON.stringify({ text: $("memT").value, layer: "semantic" }) }).then(() => loadView("memory")); };
  if ($("connTest")) $("connTest").onclick = () => { $("connTest").textContent = "Testing"; loadConn(true); };
  w.querySelectorAll("[data-s]").forEach(b => b.onclick = () => send(b.dataset.s));
  w.querySelectorAll("[data-handled]").forEach(b => b.onclick = () => api("/v1/reports/" + b.dataset.handled, { method: "POST" }).then(refresh));
  w.querySelectorAll("[data-run]").forEach(b => b.onclick = () => { b.disabled = true; b.textContent = "Starting"; api("/v1/projects/" + b.dataset.run + "/run", { method: "POST" }).then(r => refreshQueue().then(() => showTask(r.id))); });
  w.querySelectorAll("[data-test]").forEach(b => b.onclick = () => { b.textContent = "Testing"; api("/v1/mcp/" + b.dataset.test + "/test", { method: "POST" }).then(r => { const m = S.mcp.find(x => x.name === b.dataset.test); if (m) m.test = r; draw(); }); });
  w.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => api("/v1/mcp/" + b.dataset.rm + "/remove", { method: "POST" }).then(refreshMcp));
  w.querySelectorAll("[data-pair]").forEach(b => b.onclick = () => { b.textContent = "Tap Allow on the device"; api("/v1/devices/" + b.dataset.pair + "/pair", { method: "POST" }).then(refresh, refresh); });
  w.querySelectorAll("[data-def]").forEach(b => b.onclick = () => api("/v1/devices/default", { method: "POST", body: JSON.stringify({ name: b.dataset.def }) }).then(refresh));
  if ($("cancelT")) $("cancelT").onclick = () => api("/v1/queue/" + openTask.id + "/cancel", { method: "POST" }).then(() => refreshQueue().then(() => go("chat")));
  if ($("mcpForm")) {
    $("mPre").onchange = e => { const [n, u] = e.target.value.split("|"); if (n) { $("mName").value = n; $("mUrl").value = u; } };
    $("mcpForm").onsubmit = ev => { ev.preventDefault(); $("mMsg").textContent = "Connecting"; api("/v1/mcp", { method: "POST", body: JSON.stringify({ name: $("mName").value, url: $("mUrl").value, token: $("mTok").value || undefined }) }).then(r => { $("mMsg").textContent = r.error ? r.error : r.test.ok ? "Connected: " + r.test.tools.length + " tools. Your agent can use it now." : "Saved, but the test failed: " + r.test.error; refreshMcp(); }); };
  }
  if ($("wake")) { $("wake").checked = localStorage.wingmanWake === "1"; $("wake").onchange = e => { localStorage.wingmanWake = e.target.checked ? "1" : ""; e.target.checked ? startRec("wake") : stopRec(); }; $("voiceOn").checked = localStorage.wingmanVoice !== "0"; $("voiceOn").onchange = e => localStorage.wingmanVoice = e.target.checked ? "1" : "0"; $("logout").onclick = logout; }
  if (view === "chat") $("view").scrollTop = $("view").scrollHeight;
  $("needsN").textContent = S.needs.length || ""; $("needsN").className = "n" + (S.needs.length ? " hot" : "");
  const errs = S.tasks.filter(t => t.ok === 0 && Date.now() - t.ts < 86400000).length; $("errN").textContent = errs || ""; $("errN").className = "n" + (errs ? " hot" : "");
  const runs = S.queue.filter(q => q.status === "running").length; $("runN").textContent = runs || "";
  $("projN").textContent = S.projects.length || ""; $("mcpN").textContent = S.mcp.length || ""; $("devN").textContent = S.devices.filter(d => d.connected).length + "/" + S.devices.length;
}

// ---------- data ----------
async function loadConn(test) { try { S.conn = await api("/v1/connections" + (test ? "?test=1" : "")); if (view === "mcp") draw(); } catch {} }
async function loadView(v) {
  try {
    if (v === "activity") S.tasks = await api("/v1/tasks?n=100");
    else if (v === "memory") { const [a, b, c] = await Promise.all([api("/v1/memory"), api("/v1/memory?layer=procedural"), api("/v1/memory?layer=episodic")]); const seen = new Set(); S.memory = [...a, ...b, ...c].filter(m => !seen.has(m.id) && seen.add(m.id)); }
    else if (v === "usage") S.numbers = await api("/v1/numbers");
    else if (v === "audit") S.audit = await api("/v1/audit?n=200");
    else if (v === "changelog") S.changelog = await api("/v1/changelog");
    else return;
    if (view === v) draw();
  } catch (e) { live("could not load " + v + ": " + e.message, "bad"); }
}
async function refreshQueue() { try { S.queue = await api("/v1/queue?n=30"); drawTasks(); if (openTask) { openTask = await api("/v1/queue/" + openTask.id); if (view === "task") draw(); } } catch {} }
async function refreshMcp() { try { const old = Object.fromEntries(S.mcp.map(m => [m.name, m.test])); S.mcp = (await api("/v1/mcp")).map(m => ({ ...m, test: old[m.name] })); draw(); } catch {} }
async function refresh() {
  try {
    const [rep, projects, devices] = await Promise.all([api("/v1/reports"), api("/v1/projects"), api("/v1/devices")]);
    S.needs = rep.needs; S.done = rep.done; S.projects = projects; S.devices = devices;
    $("proj").innerHTML = "<option value=''>No project</option>" + projects.map(p => "<option value='" + esc(p.slug) + "'>" + esc(p.name) + "</option>").join("");
    $("dev").innerHTML = "<option value=''>Any device</option>" + devices.map(d => "<option value='" + esc(d.name) + "'>" + esc(d.name) + "</option>").join("");
    await Promise.all([refreshQueue(), refreshMcp()]);
    draw();
  } catch {}
}

// ---------- voice ----------
// Tap the mic: record with MediaRecorder, stop on tap or after a pause, send the audio to the brain,
// which transcribes it server-side. Every failure is shown on screen; nothing fails silently.
// Hey Wingman (optional) still uses the browser's speech API where it exists.
function micError(msg) { $("micErrT").textContent = msg; $("micErr").hidden = false; setState("needs-you", "Mic problem"); live("mic: " + msg, "bad"); }
$("micErrX").onclick = () => { $("micErr").hidden = true; setState("idle"); };
let mr = null, mrStream = null, mrChunks = [], mrTimer = null, mrStart = 0, mrCtx = null, mrSpoke = false, mrQuiet = 0;
const pickMime = () => ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/aac", "audio/ogg;codecs=opus"].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
function micErrText(e) {
  const n = e && e.name;
  if (n === "NotAllowedError" || n === "SecurityError") return "Microphone blocked. On iPad: Settings > Safari > Microphone > Allow (or Settings > Wingman if added to the Home Screen), then reload.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "No microphone found on this device.";
  if (n === "NotReadableError" || n === "AbortError") return "The microphone is in use by another app (a call, dictation or another tab). Close it and try again.";
  return "Couldn't start the microphone: " + ((e && (e.message || e.name)) || "unknown error");
}
async function startRecording() {
  $("micErr").hidden = true;
  if (!window.isSecureContext) return micError("The mic needs HTTPS. Open Wingman at its https:// address.");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return micError("This browser has no microphone access (getUserMedia missing). Update iPadOS/Safari.");
  if (!window.MediaRecorder) return micError("This browser can't record audio (MediaRecorder missing). Update iPadOS/Safari.");
  try { mrStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { return micError(micErrText(e)); }
  const mime = pickMime(); mrChunks = [];
  try { mr = mime ? new MediaRecorder(mrStream, { mimeType: mime }) : new MediaRecorder(mrStream); }
  catch (e) { stopTracks(); return micError("Couldn't start recording: " + e.message); }
  mr.ondataavailable = ev => { if (ev.data && ev.data.size) mrChunks.push(ev.data); };
  mr.onerror = ev => { micError("Recording failed: " + ((ev.error && ev.error.message) || "unknown")); cleanupRec(); };
  mr.onstop = () => upload(new Blob(mrChunks, { type: mr ? mr.mimeType || mime || "audio/webm" : mime }));
  mr.start(250); mrStart = Date.now(); mrSpoke = false; mrQuiet = 0;
  speechSynthesis.cancel(); setState("listening", "Listening"); $("dot").classList.add("on");
  // level meter + stop after ~1.6 s of quiet once you've spoken (max 2 minutes)
  try {
    mrCtx = new (window.AudioContext || window.webkitAudioContext)(); const an = mrCtx.createAnalyser(); an.fftSize = 512;
    mrCtx.createMediaStreamSource(mrStream).connect(an); const buf = new Uint8Array(an.fftSize);
    mrTimer = setInterval(() => {
      an.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      const lvl = Math.min(1, peak / 60), secs = ((Date.now() - mrStart) / 1000).toFixed(0);
      $("heard").innerHTML = "Recording " + secs + "s <span class='level'><i style='width:" + Math.round(lvl * 100) + "%'></i></span> <span class='hint'>tap the mic to send</span>";
      if (lvl > 0.12) { mrSpoke = true; mrQuiet = 0; } else if (mrSpoke) mrQuiet += 100;
      if ((mrSpoke && mrQuiet > 1600) || Date.now() - mrStart > 120000) stopRecording();
    }, 100);
  } catch { $("heard").textContent = "Recording. Tap the mic to send."; }
}
function stopTracks() { if (mrStream) mrStream.getTracks().forEach(t => t.stop()); mrStream = null; }
function cleanupRec() { clearInterval(mrTimer); mrTimer = null; if (mrCtx) { mrCtx.close().catch(() => {}); mrCtx = null; } stopTracks(); $("dot").classList.remove("on"); }
function stopRecording() { if (mr && mr.state !== "inactive") { try { mr.stop(); } catch (e) { micError("Couldn't stop recording: " + e.message); } } cleanupRec(); }
async function upload(blob) {
  mr = null;
  if (!mrSpoke && blob.size < 2000) { $("heard").textContent = ""; return micError("I didn't hear anything. Check the mic isn't muted and speak a little closer."); }
  $("heard").textContent = "Transcribing"; setState("working", "Transcribing");
  try {
    const r = await fetch("/v1/transcribe", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": blob.type || "audio/webm" }, body: blob });
    const j = await r.json().catch(() => ({ error: "bad reply (" + r.status + ")" }));
    if (!r.ok) { $("heard").textContent = ""; return micError(j.error || ("Transcription failed (" + r.status + ")")); }
    $("heard").textContent = "";
    if (!j.text) return micError("Nothing recognisable in that recording. Try again.");
    live("heard via " + j.provider + " in " + j.ms + "ms: " + j.text);
    setState("idle"); send(j.text);
  } catch (e) { $("heard").textContent = ""; micError("Couldn't reach Wingman to transcribe: " + e.message); }
}
$("dot").onclick = () => { spoke = true; if (rmode === "wake") stopRec(); if (mr && mr.state === "recording") stopRecording(); else startRecording(); };
document.addEventListener("keydown", ev => { if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.code === "Space") { ev.preventDefault(); $("dot").click(); } });

// optional wake word: browser speech API (unreliable on iPad); errors are shown, not swallowed
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, rmode = "off";
const WAKE = /\\b(hey|hi|okay|ok)[ ,]*wing ?man\\b[ ,.:]*/i;
function startRec(m) {
  if (!SR) { micError("“Hey Wingman” needs the browser speech API, which this browser lacks. Tap the mic instead."); localStorage.wingmanWake = ""; return; }
  stopRec(); rmode = "wake";
  rec = new SR(); rec.lang = navigator.language || "en-US"; rec.interimResults = true; rec.continuous = true;
  rec.onresult = ev => { let t = ""; for (let i = ev.resultIndex; i < ev.results.length; i++) t += ev.results[i][0].transcript; if (WAKE.test(t)) { stopRec(); startRecording(); } };
  rec.onerror = ev => { if (ev.error === "no-speech" || ev.error === "aborted") return; micError("Wake word stopped: " + ev.error + (ev.error === "not-allowed" ? ". Allow the microphone for this site." : "")); rmode = "off"; };
  rec.onend = () => { if (rmode === "wake") restartSoon(); };
  try { rec.start(); } catch (e) { micError("Wake word couldn't start: " + e.message); }
}
function restartSoon() { setTimeout(() => { if (localStorage.wingmanWake === "1" && !(mr && mr.state === "recording")) startRec("wake"); }, 400); }
function stopRec() { const r = rec; rec = null; rmode = "off"; if (r) { r.onend = null; try { r.stop(); } catch {} } }

function logout() { localStorage.removeItem("wingmanToken"); token = ""; try { ws && ws.close(); } catch {} location.reload(); }
$("loginForm").onsubmit = ev => { ev.preventDefault(); token = $("tok").value.trim(); localStorage.wingmanToken = token; boot(); };
function boot() {
  if (!token) { $("login").hidden = false; $("appUi").hidden = true; return; }
  $("login").hidden = true; $("appUi").hidden = false;
  connect(); setInterval(refresh, 30000); setInterval(() => { if (S.queue.some(q => q.status === "running" || q.status === "queued")) refreshQueue(); }, 5000);
  go("chat");
  if (localStorage.wingmanWake === "1") startRec("wake");
}
boot();
})();
</script></body></html>`;

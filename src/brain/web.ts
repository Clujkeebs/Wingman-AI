// The Wingman console: a command center for the owner's agent in any browser (iPad Safari, Add to
// Home Screen). Not a chat: one command bar (voice first), live job cards, Needs you, the owner's
// products with live status, and Settings. Static page with no secrets in it; the owner token is
// entered once and kept in localStorage. Talks to /v1/dot over WebSocket and the /v1 API.

export const MANIFEST = JSON.stringify({
  name: "Wingman", short_name: "Wingman", start_url: "/app", display: "standalone",
  background_color: "#0E1726", theme_color: "#0E1726",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
});

export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0E1726"/><path d="M96 300 256 164l160 136-48 0-112-92-112 92z" fill="#FFB547"/><circle cx="256" cy="336" r="22" fill="#FFB547"/></svg>`;

export const CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' wss: ws:; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const APP_HTML = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#0E1726">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icon.svg">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap">
<title>Wingman</title>
<meta name="description" content="Your agent's command center: tell it what to do, watch it work, see everything it runs.">
<style>
:root{--bg:#0E1726;--panel:#141F33;--raise:#1B2840;--line:#26354F;--line2:#33466A;--ink:#E8EEF7;--dim:#A3B1C7;--faint:#71819B;
--amber:#FFB547;--on-amber:#1A1205;--cyan:#62D0FF;--ok:#4CD69A;--bad:#FF6B5E;
--head:"Chakra Petch",ui-sans-serif,system-ui,sans-serif;--body:"IBM Plex Sans",ui-sans-serif,system-ui,-apple-system,sans-serif;--mono:"IBM Plex Mono",ui-monospace,Menlo,monospace}
*{box-sizing:border-box}
html{background:var(--bg);color:var(--ink);font:15.5px/1.5 var(--body);-webkit-text-size-adjust:100%}
body{margin:0;min-height:100dvh}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer}
a{color:var(--cyan)}
:focus-visible{outline:2px solid var(--amber);outline-offset:2px}
[hidden]{display:none!important}
h1,h2,h3{font-family:var(--head);font-weight:600;letter-spacing:.01em;margin:0}

.top{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-bottom:1px solid var(--line);padding:calc(10px + env(safe-area-inset-top)) 20px 0}
.toprow{display:flex;align-items:center;gap:14px;max-width:1280px;margin:0 auto}
.brand{display:flex;align-items:center;gap:10px;font-family:var(--head);font-weight:700;font-size:20px}
.brand svg{width:30px;height:30px}
.readout{display:flex;align-items:center;gap:8px;padding:6px 12px;border:1px solid var(--line);border-radius:999px;font-family:var(--head);font-size:14px;color:var(--dim);min-width:0}
.readout b{color:var(--ink);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}
.lamp{width:9px;height:9px;border-radius:50%;background:var(--faint);flex-shrink:0}
.lamp.ok{background:var(--ok)}.lamp.run{background:var(--cyan);box-shadow:0 0 0 4px color-mix(in srgb,var(--cyan) 22%,transparent);animation:pulse 1.4s ease-in-out infinite}.lamp.bad{background:var(--bad)}.lamp.amber{background:var(--amber)}
@keyframes pulse{50%{box-shadow:0 0 0 7px color-mix(in srgb,var(--cyan) 6%,transparent)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
.sp{flex:1}
.tabs{display:flex;gap:2px;max-width:1280px;margin:10px auto 0;overflow-x:auto;scrollbar-width:none}
.tabs button{border:0;background:none;padding:10px 14px 12px;color:var(--dim);font-family:var(--head);font-weight:600;font-size:15px;border-bottom:2px solid transparent;white-space:nowrap}
.tabs button[aria-current=page]{color:var(--ink);border-bottom-color:var(--amber)}
.tabs .n{font-family:var(--mono);font-size:12px;margin-left:6px;padding:1px 7px;border-radius:999px;background:var(--bad);color:#fff}

.btn{border:1px solid var(--line2);background:var(--raise);border-radius:10px;padding:8px 14px;font-weight:500;min-height:40px;display:inline-flex;align-items:center;gap:8px;white-space:nowrap;text-decoration:none;color:var(--ink)}
.btn:hover{border-color:var(--faint)}
.btn.pri{background:var(--amber);border-color:var(--amber);color:var(--on-amber);font-weight:600}
.btn.ghost{background:none}
.btn.danger{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 45%,var(--line2));background:none}
.btn.sm{min-height:34px;padding:5px 11px;font-size:14px}
.btn[disabled]{opacity:.5;cursor:default}

main{max-width:1280px;margin:0 auto;padding:22px 20px calc(40px + env(safe-area-inset-bottom))}

.deck{display:grid;grid-template-columns:auto 1fr;gap:20px;align-items:center;background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:20px}
.mic{width:92px;height:92px;border-radius:50%;border:0;background:var(--amber);color:var(--on-amber);display:grid;place-items:center;box-shadow:0 0 0 6px color-mix(in srgb,var(--amber) 16%,transparent);transition:box-shadow .1s}
.mic svg{width:36px;height:36px}
.mic.on{background:var(--bad);color:#fff;box-shadow:0 0 0 calc(6px + var(--lvl,0) * 22px) color-mix(in srgb,var(--bad) 22%,transparent)}
.mic.busy{background:var(--cyan)}
.cmd{display:flex;flex-direction:column;gap:10px;min-width:0}
.cmdrow{display:flex;gap:10px;align-items:flex-end}
.cmd textarea{flex:1;min-width:0;resize:none;border:1px solid var(--line2);background:var(--bg);border-radius:14px;padding:13px 16px;font-size:18px;line-height:1.4;min-height:54px;max-height:180px;outline:0}
.cmd textarea:focus{border-color:var(--amber)}
.cmd .go{min-height:54px;padding:0 22px;font-size:16px}
.hintline{font-size:14px;color:var(--dim);min-height:20px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.chips{display:flex;gap:8px;flex-wrap:wrap}
.chip{border:1px solid var(--line2);background:none;border-radius:999px;padding:6px 13px;font-size:14px;color:var(--dim)}
.chip:hover{color:var(--ink);border-color:var(--faint)}
.alert{border:1px solid color-mix(in srgb,var(--bad) 55%,var(--line));background:color-mix(in srgb,var(--bad) 10%,var(--panel));color:#FFD3CE;border-radius:12px;padding:10px 14px;display:flex;gap:12px;align-items:center;font-size:14.5px}
.alert span{flex:1}
.level{display:inline-block;width:80px;height:6px;border-radius:3px;background:var(--line);overflow:hidden;vertical-align:middle}.level i{display:block;height:100%;background:var(--bad)}

.cols{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:22px;margin-top:22px}
@media (max-width:1000px){.cols{grid-template-columns:1fr}}
.sec{display:flex;align-items:baseline;gap:10px;margin:0 0 10px;flex-wrap:wrap}
.sec h2{font-size:17px}.sec small{color:var(--faint);font-size:13px}.sec .sp{flex:1}
.stack{display:flex;flex-direction:column;gap:12px}
.gap{margin-top:22px}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:16px}
.pad{padding:16px}
.empty{color:var(--faint);padding:18px;font-size:14.5px}

.job{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:14px 16px}
.job.run{border-color:color-mix(in srgb,var(--cyan) 45%,var(--line))}
.job.fail{border-color:color-mix(in srgb,var(--bad) 45%,var(--line))}
.jhead{display:flex;gap:10px;align-items:flex-start}
.jhead .t{flex:1;min-width:0;font-weight:600;font-size:16px;overflow-wrap:anywhere}
.tag{font-family:var(--head);font-size:12.5px;font-weight:600;padding:2px 9px;border-radius:999px;border:1px solid var(--line2);color:var(--dim);white-space:nowrap}
.tag.run{color:var(--cyan);border-color:color-mix(in srgb,var(--cyan) 50%,transparent)}
.tag.ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 45%,transparent)}
.tag.bad{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 50%,transparent)}
.tag.amber{color:var(--amber);border-color:color-mix(in srgb,var(--amber) 50%,transparent)}
.steps{margin:10px 0 0;padding:0 0 0 12px;list-style:none;border-left:2px solid var(--line2);font:13px/1.6 var(--mono);color:var(--dim)}
.steps li{overflow-wrap:anywhere}.steps li.live{color:var(--cyan)}
.result{margin-top:10px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55;max-height:420px;overflow:auto}
.result.bad{color:#FFC2BB}
.result.wait{color:var(--faint)}
.meta{margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;color:var(--faint);font-size:13px}
.meta .sp{flex:1}

.row{display:flex;gap:10px;align-items:center;padding:11px 14px;border-top:1px solid var(--line)}
.row:first-child{border-top:0}
.row .t{flex:1;min-width:0;overflow-wrap:anywhere}
.row small{display:block;color:var(--faint);font-size:13px}
.needs .row{align-items:flex-start;flex-wrap:wrap}
.needs .acts{display:flex;gap:6px;width:100%}

.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.prod{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:6px}
.prod .h{display:flex;gap:9px;align-items:center}
.prod .h b{font-family:var(--head);font-size:16.5px;flex:1}
.prod p{margin:0;color:var(--dim);font-size:14px;flex:1}
.prod .u{font:12.5px var(--mono);color:var(--faint);overflow-wrap:anywhere}
.prod .acts{display:flex;gap:6px;margin-top:4px}

table{width:100%;border-collapse:collapse;font-size:14px}
th{text-align:left;color:var(--faint);font-weight:500;padding:8px 10px;border-bottom:1px solid var(--line)}
td{padding:9px 10px;border-top:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}
td.e{color:var(--bad)}
.tablewrap{overflow-x:auto}
.minigrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}.minigrid .row{border-top:0;border-bottom:1px solid var(--line)}

.set{display:grid;grid-template-columns:220px minmax(0,1fr);gap:22px}
@media (max-width:800px){.set{grid-template-columns:1fr}}
.subnav{display:flex;flex-direction:column;gap:2px}
@media (max-width:800px){.subnav{flex-direction:row;overflow-x:auto}}
.subnav button{text-align:left;border:0;background:none;padding:10px 12px;border-radius:10px;color:var(--dim);font-weight:500;white-space:nowrap}
.subnav button[aria-current=true]{background:var(--raise);color:var(--ink)}
.field{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.field label{font-size:13.5px;color:var(--dim)}
input[type=text],input[type=password],input[type=url],select{border:1px solid var(--line2);background:var(--bg);border-radius:10px;padding:10px 12px;min-height:42px;outline:0;width:100%}
input:focus,select:focus{border-color:var(--amber)}
.toggle{display:flex;align-items:center;gap:12px;padding:12px 14px;border-top:1px solid var(--line)}
.toggle:first-child{border-top:0}
.toggle .t{flex:1}
.toggle .t small{display:block;color:var(--faint);font-size:13px}
.switch{appearance:none;-webkit-appearance:none;width:46px;height:28px;border-radius:999px;background:var(--line2);position:relative;cursor:pointer;flex-shrink:0;margin:0}
.switch::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:var(--ink);transition:left .15s}
.switch:checked{background:var(--amber)}.switch:checked::after{left:21px;background:var(--on-amber)}
.kv{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-bottom:16px}
.kv div{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.kv b{display:block;font-family:var(--head);font-size:24px}.kv small{color:var(--faint)}
.note{color:var(--faint);font-size:13.5px;margin:8px 0 14px}

.scrim{position:fixed;inset:0;background:rgba(5,10,20,.6);z-index:40}
.drawer{position:fixed;top:0;right:0;bottom:0;width:min(620px,100vw);background:var(--bg);border-left:1px solid var(--line);z-index:41;overflow:auto;padding:calc(18px + env(safe-area-inset-top)) 20px 30px}
.drawer .jhead .t{font-size:19px}

.login{max-width:420px;margin:12vh auto;padding:0 20px;display:flex;flex-direction:column;gap:14px}
.login h1{font-size:30px}.login p{color:var(--dim);margin:0}

@media (max-width:640px){.deck{grid-template-columns:1fr;justify-items:center}.cmd{width:100%}.mic{width:80px;height:80px}.readout b{max-width:38vw}main{padding:16px 14px 40px}.brand span{display:none}}
</style></head>
<body>
<section class="login" id="login" hidden>
  <svg viewBox="0 0 512 512" width="56" height="56" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#141F33"/><path d="M96 300 256 164l160 136-48 0-112-92-112 92z" fill="#FFB547"/><circle cx="256" cy="336" r="22" fill="#FFB547"/></svg>
  <h1>Wingman</h1>
  <p>Enter your owner token once. It stays on this device.</p>
  <form id="loginForm" class="stack"><label for="tok" hidden>Owner token</label><input id="tok" type="password" autocomplete="current-password" placeholder="Owner token" required><button class="btn pri">Connect</button></form>
</section>

<div id="appUi" hidden>
<header class="top">
  <div class="toprow">
    <div class="brand"><svg viewBox="0 0 512 512" aria-hidden="true"><path d="M96 300 256 164l160 136-48 0-112-92-112 92z" fill="#FFB547"/><circle cx="256" cy="336" r="22" fill="#FFB547"/></svg><span>Wingman</span></div>
    <div class="readout" aria-live="polite"><span class="lamp" id="lamp"></span><b id="readout">Connecting</b></div>
    <div class="sp"></div>
    <button class="btn danger sm" id="stopAll" title="Stop everything Wingman is doing">Stop all</button>
  </div>
  <nav class="tabs" aria-label="Sections">
    <button data-tab="home" aria-current="page">Home</button>
    <button data-tab="needs">Needs you<span class="n" id="nNeeds" hidden></span></button>
    <button data-tab="products">Products</button>
    <button data-tab="projects">Projects</button>
    <button data-tab="memory">About you</button>
    <button data-tab="history">History<span class="n" id="nErr" hidden></span></button>
    <button data-tab="settings">Settings</button>
  </nav>
</header>
<main id="main"></main>
</div>
<div id="drawerWrap" hidden><div class="scrim" id="scrim"></div><aside class="drawer" id="drawer" aria-modal="true" role="dialog"></aside></div>

<script>
(() => {
const $ = id => document.getElementById(id);
let token = (location.hash.match(/token=([^&]+)/) || [])[1] || localStorage.wingmanToken || "";
if (location.hash) history.replaceState(null, "", location.pathname);
let ws, retry = 0, tab = "home", setTab = "connections";
const S = { needs: [], done: [], confirms: [], projects: [], queue: [], tasks: [], products: [], conn: null, memory: [], numbers: null, audit: [], changelog: [], rules: [], devices: [] };
let live = []; try { live = JSON.parse(localStorage.wingmanLive || "[]"); } catch {}
let micErr = "", heard = "";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = ts => { const s = (Date.now() - ts) / 1000; return s < 45 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" }); };
const host = u => String(u || "").replace(/^https:\\/\\//, "").replace(/\\/$/, "");
const saveLive = () => { live = live.slice(0, 30); localStorage.wingmanLive = JSON.stringify(live); };
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { authorization: "Bearer " + token, "content-type": "application/json", ...(opts.headers || {}) } });
  if (r.status === 401) { logout(); throw new Error("token rejected"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
  return j;
}
let speakOn = localStorage.wingmanVoice !== "0", spoke = false;
function speak(t) { if (!speakOn || !spoke || !t || !("speechSynthesis" in window)) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(String(t).slice(0, 300)); u.rate = 1.05; speechSynthesis.speak(u); }

function readout() {
  const qRun = S.queue.filter(q => q.status === "running"), lRun = live.filter(j => j.status === "running");
  const running = qRun.length + lRun.length, queued = S.queue.filter(q => q.status === "queued").length;
  let lamp = "ok", text = "Standing by";
  if (!ws || ws.readyState !== 1) { lamp = "amber"; text = "Reconnecting"; }
  else if (running) { lamp = "run"; const cur = lRun[0] || qRun[0]; text = running > 1 ? "Working on " + running + " things" : "Working: " + String(cur.text || cur.title || "").slice(0, 60); }
  else if (S.needs.length || S.confirms.length) { lamp = "bad"; text = (S.needs.length + S.confirms.length) + " need you"; }
  if (queued) text += ", " + queued + " queued";
  $("lamp").className = "lamp " + lamp; $("readout").textContent = text;
  const n = S.needs.length + S.confirms.length; $("nNeeds").hidden = !n; $("nNeeds").textContent = n;
  const e = S.tasks.filter(t => t.ok === 0 && Date.now() - t.ts < 86400000).length; $("nErr").hidden = !e; $("nErr").textContent = e;
}

function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/v1/dot?token=" + encodeURIComponent(token));
  ws.onopen = () => { retry = 0; refresh(); readout(); };
  ws.onclose = () => { readout(); setTimeout(connect, Math.min(15000, 500 * 2 ** retry++)); };
  ws.onmessage = m => { let e; try { e = JSON.parse(m.data); } catch { return; } onEvent(e); };
}
const curJob = () => live.find(j => j.status === "running");
function onEvent(e) {
  const j = curJob();
  if (e.type === "delta") { if (j) { j.result = (j.result || "") + e.text; soon(); } }
  else if (e.type === "step") {
    if (e.qid) { const q = S.queue.find(x => x.id === e.qid); if (q) { q.last_step = e.text; q.steps++; q.status = "running"; } if (openQ && openQ.id === e.qid) { openQ.log.push({ ts: Date.now(), text: e.text }); drawDrawer(); } soon(); }
    else if (j) { j.steps.push(e.text); soon(); }
  }
  else if (e.type === "done") {
    if (j) { j.result = e.say; j.status = e.ok ? "done" : "failed"; j.ms = e.ms; j.lane = e.lane; saveLive(); }
    speak(e.say); refresh();
  }
  else if (e.type === "status") { if (e.text && /^Autopilot/.test(e.text)) refreshQueue().then(soon); }
  else if (e.type === "speak") speak(e.text);
  else if (e.type === "confirm") { S.confirms.push({ kind: "confirm", id: e.id, text: e.text }); speak("I need your OK: " + e.text); draw(); }
  else if (e.type === "rule-proposed") { S.confirms.push({ kind: "rule", id: e.id, text: e.text + " (" + e.effect + ")" }); draw(); }
  else if (e.type === "report" || e.type === "brief") refresh();
  readout();
}
let soonT; function soon() { clearTimeout(soonT); soonT = setTimeout(() => { if (tab === "home") redraw(); readout(); }, 80); }

// One command bar. Wingman decides what it answers now and what it moves to the background.
function send(text) {
  text = String(text || "").trim(); if (!text) return;
  spoke = true; micErr = "";
  live.unshift({ id: Date.now(), ts: Date.now(), text, steps: [], result: "", status: "running" }); saveLive();
  if (tab !== "home") go("home"); else draw();
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "say", text }));
  else api("/v1/say?json=1", { method: "POST", body: JSON.stringify({ text }) }).then(r => onEvent({ type: "done", ...r, ms: r.doneMs })).catch(err => onEvent({ type: "done", say: "Couldn't reach Wingman: " + err.message, ok: false }));
}

const tagFor = s => "<span class='tag " + (s === "running" ? "run" : s === "done" ? "ok" : s === "failed" ? "bad" : s === "queued" ? "amber" : "") + "'>" + esc(s === "running" ? "working" : s) + "</span>";
const MIC = "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round'><rect x='9' y='3' width='6' height='11' rx='3'/><path d='M5 11a7 7 0 0 0 14 0M12 18v3'/></svg>";
function deck() {
  const sugg = ["What needs my attention today?", "Check that all my products are up", "What failed recently and why?", "What should I work on next?"];
  return "<section class='deck' aria-label='Command'>" +
    "<button class='mic' id='mic' aria-label='Talk to Wingman'>" + MIC + "</button>" +
    "<div class='cmd'><div class='cmdrow'><label for='ask' hidden>Command</label><textarea id='ask' rows='1' placeholder='Tell Wingman what to do'></textarea><button class='btn pri go' id='go'>Do it</button></div>" +
    (micErr ? "<div class='alert' role='alert'><span>" + esc(micErr) + "</span><button class='btn sm' id='micX'>Dismiss</button></div>" : "") +
    "<div class='hintline' id='heard' aria-live='polite'>" + (heard || "Tap the mic and talk, or type. Wingman answers quick things now and runs big jobs in the background on its own.") + "</div>" +
    "<div class='chips'>" + sugg.map(s => "<button class='chip' data-say='" + esc(s) + "'>" + esc(s) + "</button>").join("") + "</div></div></section>";
}
function jobCard(j) {
  const st = j.status, steps = j.steps || [];
  return "<article class='job " + (st === "running" ? "run" : st === "failed" ? "fail" : "") + "'><div class='jhead'><div class='t'>" + esc(j.text) + "</div>" + tagFor(st) + "</div>" +
    (steps.length ? "<ul class='steps'>" + steps.slice(-5).map((s, i, a) => "<li class='" + (st === "running" && i === a.length - 1 ? "live" : "") + "'>" + esc(s) + "</li>").join("") + "</ul>" : "") +
    (j.result ? "<div class='result " + (st === "failed" ? "bad" : "") + "'>" + esc(j.result) + "</div>" : st === "running" ? "<div class='result wait'>Working</div>" : "") +
    "<div class='meta'><span>" + esc(ago(j.ts)) + (j.ms ? ", " + (j.ms / 1000).toFixed(1) + " s" : "") + (j.lane === "autopilot" ? ", moved to the background" : "") + "</span><span class='sp'></span>" +
    (st !== "running" ? "<button class='btn sm ghost' data-copy='" + esc(j.result || "") + "'>Copy</button><button class='btn sm ghost' data-say='" + esc(j.text) + "'>Run again</button>" : "") + "</div></article>";
}
function qCard(q) {
  return "<article class='job " + (q.status === "running" ? "run" : q.status === "failed" ? "fail" : "") + "'><div class='jhead'><div class='t'>" + esc(q.title) + "</div>" + tagFor(q.status) + "</div>" +
    (q.last_step && q.status === "running" ? "<ul class='steps'><li class='live'>" + esc(q.last_step) + "</li></ul>" : "") +
    (q.result && q.status !== "running" ? "<div class='result " + (q.status === "failed" ? "bad" : "") + "'>" + esc(q.result.slice(0, 420)) + (q.result.length > 420 ? "…" : "") + "</div>" : "") +
    "<div class='meta'><span>Background" + (q.project ? ", " + esc(q.project) : "") + ", " + esc(ago(q.ts)) + ", " + q.steps + " steps</span><span class='sp'></span><button class='btn sm' data-q='" + q.id + "'>Open</button>" + (q.status === "queued" ? "<button class='btn sm danger' data-cancel='" + q.id + "'>Cancel</button>" : "") + "</div></article>";
}
function needsList(limit) {
  const items = S.confirms.map(c => "<div class='row'><div class='t'><b>" + (c.kind === "rule" ? "New rule" : "Approve") + "</b><small>" + esc(c.text) + "</small></div><div class='acts'><button class='btn sm pri' data-yes='" + c.kind + ":" + c.id + "'>" + (c.kind === "rule" ? "Turn on" : "Yes, do it") + "</button><button class='btn sm' data-no='" + c.kind + ":" + c.id + "'>No</button></div></div>")
    .concat(S.needs.slice(0, limit || 99).map(r => "<div class='row'><div class='t'>" + esc(r.text) + "<small>" + esc((r.project ? r.project + ", " : "") + ago(r.ts)) + "</small></div><div class='acts'><button class='btn sm pri' data-doit='" + r.id + "'>Do it for me</button><button class='btn sm' data-handled='" + r.id + "'>Done</button></div></div>"));
  return "<div class='panel needs'>" + (items.join("") || "<div class='empty'>Nothing is waiting on you.</div>") + "</div>";
}
const lampFor = p => !p.url ? "" : !p.health ? "amber" : p.health.ok ? "ok" : "bad";
function systems() {
  const c = S.conn; if (!c) return "<div class='panel'><div class='empty'>Checking</div></div>";
  const row = (n, ok, d) => "<div class='row'><span class='lamp " + (ok ? "ok" : "bad") + "'></span><div class='t'>" + esc(n) + "<small>" + esc(d) + "</small></div></div>";
  const tools = c.connectors.filter(x => x.ready).map(x => x.name);
  const ipad = c.devices.find(d => d.name === "ipad");
  return "<div class='panel'>" + row("Claude", c.claude.ok, c.claude.ok ? "Thinking with your plan" : (c.claude.error || "Off")) + row("Tact", c.tact.ok, c.tact.ok ? c.tact.tools + " tools" : "Needs its API key") +
    row("Your tools", tools.length > 0, tools.length ? tools.join(", ") : "GitHub, Railway, Slack, Gmail: none connected yet") + row("Voice", !!c.transcription, c.transcription ? "Transcribing with " + c.transcription : "Needs a speech-to-text key") +
    row("iPad", !!(ipad && ipad.connected), ipad && ipad.connected ? "Connected" : "Open the Wingman app on it") + "</div>";
}
function productTiles(list) {
  if (!list.length) return "<div class='panel'><div class='empty'>No products listed yet.</div></div>";
  return "<div class='grid'>" + list.map(p => { const h = p.health; return "<div class='prod'><div class='h'><span class='lamp " + lampFor(p) + "'></span><b>" + esc(p.name) + "</b>" + (h ? "<span class='tag " + (h.ok ? "ok" : "bad") + "'>" + (h.ok ? h.ms + " ms" : h.status ? "HTTP " + h.status : "down") + "</span>" : p.url ? "" : "<span class='tag'>not public</span>") + "</div>" + (p.what ? "<p>" + esc(p.what) + "</p>" : "<p></p>") + (p.url ? "<div class='u'>" + esc(host(p.url)) + "</div>" : "") + "<div class='acts'>" + (p.url ? "<a class='btn sm' href='" + esc(p.url) + "' target='_blank' rel='noopener'>Open</a>" : "") + "<button class='btn sm' data-say='" + esc("Check on " + p.name + " and tell me what needs work") + "'>Ask Wingman</button></div></div>"; }).join("") + "</div>";
}
function recentItems() {
  const mine = new Set(live.map(j => j.text));
  const fromTasks = S.tasks.filter(t => t.route !== "autopilot" && t.lane !== "control" && !mine.has(t.text)).map(t => ({ ts: t.ts, text: t.text, steps: [], result: t.ok === 0 ? (t.error || t.reply || "Failed") : (t.reply || ""), status: t.ok === 1 ? "done" : t.ok === 0 ? "failed" : "running", ms: t.done_ms, lane: t.lane }));
  return live.filter(j => j.status !== "running").concat(fromTasks).sort((a, b) => b.ts - a.ts);
}

function draw() {
  const m = $("main"); let h = "";
  document.querySelectorAll(".tabs button").forEach(b => b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
  if (tab === "home") {
    const running = live.filter(j => j.status === "running").map(jobCard).concat(S.queue.filter(q => q.status === "running" || q.status === "queued").map(qCard));
    const recent = recentItems().slice(0, 6).map(jobCard).concat(S.queue.filter(q => q.status === "done" || q.status === "failed").slice(0, 3).map(qCard));
    const up = S.products.filter(p => p.health && p.health.ok).length, pub = S.products.filter(p => p.url).length;
    h += deck() + "<div class='cols'><div class='stack'>";
    h += "<div><div class='sec'><h2>Working on</h2><small>" + running.length + "</small></div><div class='stack'>" + (running.join("") || "<div class='panel'><div class='empty'>Nothing running. Say what you need.</div></div>") + "</div></div>";
    h += "<div><div class='sec'><h2>Products</h2><small>" + (pub ? up + " of " + pub + " up" : "") + "</small><span class='sp'></span><button class='btn sm ghost' data-tab2='products'>All</button></div><div class='panel minigrid'>" + (S.products.filter(p => p.url).slice(0, 12).map(p => "<div class='row'><span class='lamp " + lampFor(p) + "'></span><div class='t'>" + esc(p.name) + "<small>" + esc(host(p.url)) + "</small></div>" + (p.health && !p.health.ok ? "<span class='tag bad'>down</span>" : "") + "</div>").join("") || "<div class='empty'>Loading</div>") + "</div></div>";
    h += "<div><div class='sec'><h2>Recent</h2><span class='sp'></span><button class='btn sm ghost' data-tab2='history'>All history</button></div><div class='stack'>" + (recent.join("") || "<div class='panel'><div class='empty'>Results show up here.</div></div>") + "</div></div>";
    h += "</div><div class='stack'>";
    h += "<div><div class='sec'><h2>Needs you</h2></div>" + needsList(4) + "</div>";
    h += "<div><div class='sec'><h2>Systems</h2><span class='sp'></span><button class='btn sm ghost' data-tab2='settings'>Settings</button></div>" + systems() + "</div>";
    h += "</div></div>";
  } else if (tab === "needs") {
    h += "<div class='sec'><h2>Needs you</h2><small>Do it for me hands it to Wingman. Done clears it.</small></div>" + needsList();
    h += "<div class='sec gap'><h2>Done for you today</h2></div><div class='panel'>" + (S.done.map(r => "<div class='row'><div class='t'>" + esc(r.text) + (r.proof ? "<small>" + esc(r.proof) + "</small>" : "") + "</div></div>").join("") || "<div class='empty'>Nothing yet today.</div>") + "</div>";
  } else if (tab === "products") {
    const pub = S.products.filter(p => p.url), down = pub.filter(p => p.health && !p.health.ok);
    h += "<div class='sec'><h2>What you've built</h2><small>" + pub.length + " live, " + down.length + " down. Checked every 2 minutes.</small><span class='sp'></span><button class='btn sm' id='reProd'>Check now</button></div>" + productTiles(S.products);
  } else if (tab === "projects") {
    h += "<div class='sec'><h2>Projects</h2><small>Wingman works on these by itself, on their schedule. Only projects you create show up here.</small></div>";
    h += "<div class='panel'>" + (S.projects.map(p => "<div class='row'><div class='t'><b>" + esc(p.name) + "</b><small>" + esc(p.goal) + "</small><small>Runs " + esc(p.schedule || "manually") + "</small></div><button class='btn sm pri' data-run='" + esc(p.slug) + "'>Work on it now</button><button class='btn sm danger' data-delp='" + esc(p.slug) + "'>Delete</button></div>").join("") || "<div class='empty'>No projects yet. Create one below, or say: new project NAME: what it should achieve.</div>") + "</div>";
    h += "<div class='sec gap'><h2>New project</h2></div><form class='panel pad' id='newProj'><div class='field'><label for='pName'>Name</label><input type='text' id='pName' required></div><div class='field'><label for='pGoal'>What should it achieve?</label><input type='text' id='pGoal' required placeholder='Get TCG Speed Shipper to 50 paying sellers'></div><div class='field'><label for='pSched'>When should Wingman work on it?</label><select id='pSched'><option value='daily 09:00'>Every day at 9:00</option><option value='weekdays 15:30'>Weekdays at 15:30</option><option value='weekly mon 09:00'>Mondays at 9:00</option><option value='manual'>Only when I say</option></select></div><button class='btn pri'>Create project</button></form>";
  } else if (tab === "memory") {
    const sem = S.memory.filter(x => x.layer === "semantic"), pro = S.memory.filter(x => x.layer === "procedural");
    h += "<div class='sec'><h2>About you</h2><small>Wingman reads this before every request. You can also say “remember …” or “forget …”.</small></div>";
    h += "<form class='cmdrow' id='memForm' style='margin-bottom:12px'><input type='text' id='memT' placeholder='Something Wingman should know about you' required><button class='btn pri'>Remember</button></form>";
    h += "<div class='panel'>" + (sem.map(x => "<div class='row'><div class='t'>" + esc(x.body) + "</div><button class='btn sm ghost' data-forget='" + x.id + "'>Forget</button></div>").join("") || "<div class='empty'>Nothing yet.</div>") + "</div>";
    if (pro.length) h += "<div class='sec gap'><h2>How you like things done</h2></div><div class='panel'>" + pro.map(x => "<div class='row'><div class='t'>" + esc(x.body) + "</div><button class='btn sm ghost' data-forget='" + x.id + "'>Forget</button></div>").join("") + "</div>";
  } else if (tab === "history") {
    const fails = S.tasks.filter(t => t.ok === 0).length;
    h += "<div class='sec'><h2>History</h2><small>" + S.tasks.length + " requests, " + fails + " failed</small><span class='sp'></span><button class='btn sm' id='clearQ'>Clear finished background runs</button></div>";
    h += "<div class='panel tablewrap'><table><thead><tr><th>When</th><th>Request</th><th>Result</th><th>Took</th></tr></thead><tbody>" + (S.tasks.map(t => "<tr><td>" + esc(ago(t.ts)) + "</td><td>" + esc(t.text) + "</td><td class='" + (t.ok === 0 ? "e" : "") + "'>" + esc(String(t.ok === 0 ? (t.error || "Failed, no error saved") : (t.reply || (t.ok === 1 ? "Done" : "Working"))).slice(0, 400)) + "</td><td>" + (t.done_ms != null ? (t.done_ms / 1000).toFixed(1) + " s" : "") + "</td></tr>").join("") || "<tr><td colspan=4>Nothing yet.</td></tr>") + "</tbody></table></div>";
    if (S.queue.length) h += "<div class='sec gap'><h2>Background runs</h2></div><div class='stack'>" + S.queue.map(qCard).join("") + "</div>";
  } else if (tab === "settings") h += settings();
  m.innerHTML = h; bind(m); readout();
}

const SET = [["connections", "Connections"], ["voice", "Voice"], ["devices", "Devices"], ["autopilot", "Autopilot"], ["rules", "Rules"], ["usage", "Model and usage"], ["audit", "Audit log"], ["changelog", "Changelog"], ["account", "Account"]];
function settings() {
  let h = "<div class='set'><nav class='subnav' aria-label='Settings'>" + SET.map(([k, l]) => "<button data-set='" + k + "' aria-current='" + (setTab === k) + "'>" + l + "</button>").join("") + "</nav><div>";
  const c = S.conn;
  const row = (n, ok, d, extra) => "<div class='row'><span class='lamp " + (ok ? "ok" : "bad") + "'></span><div class='t'><b>" + esc(n) + "</b><small>" + esc(d) + "</small></div>" + (extra || "") + "</div>";
  if (setTab === "connections") {
    h += "<div class='sec'><h2>Connections</h2><span class='sp'></span><button class='btn sm' id='testAll'>Test all</button></div>";
    if (c) {
      h += "<div class='panel'>" + row("Claude", c.claude.ok, c.claude.ok ? "Signed in with your plan" : (c.claude.error || "Off")) + row("Tact", c.tact.ok, c.tact.ok ? c.tact.tools + " tools at " + c.tact.url : (c.tact.token ? (c.tact.error || "Not answering") : "Add TACT_MCP_TOKEN (a tct_live_ key from tactmcp.com) in Railway"));
      for (const k of c.connectors) { const mm = c.mcps.find(x => x.name === k.name); h += row(k.name[0].toUpperCase() + k.name.slice(1), k.ready && (!mm || mm.ok !== false), !k.ready ? "Add " + k.needs.join(", ") + " in Railway" : (mm && mm.detail) || "Ready"); }
      h += row("Speech to text", !!c.transcription, c.transcription ? "Using " + c.transcription : "Add OPENAI_API_KEY, DEEPGRAM_API_KEY or ELEVENLABS_API_KEY in Railway") + "</div>";
      const extra = c.mcps.filter(x => x.source !== "token");
      h += "<div class='sec gap'><h2>Other MCP servers</h2></div><div class='panel'>" + (extra.map(x => row(x.name, x.ok !== false, (x.url || "") + (x.detail ? ", " + x.detail : ""), x.source === "app" ? "<button class='btn sm danger' data-rm='" + esc(x.name) + "'>Remove</button>" : "")).join("") || "<div class='empty'>None added.</div>") + "</div>";
      h += "<form class='panel pad' id='mcpForm' style='margin-top:12px'><div class='field'><label for='mName'>Name</label><input type='text' id='mName' required placeholder='stripe'></div><div class='field'><label for='mUrl'>Server URL</label><input type='url' id='mUrl' required placeholder='https://mcp.example.com'></div><div class='field'><label for='mTok'>Token or API key</label><input type='password' id='mTok'></div><button class='btn pri'>Connect and test</button><p class='note' id='mMsg'></p></form>";
    } else h += "<div class='empty'>Loading</div>";
  } else if (setTab === "voice") {
    h += "<div class='sec'><h2>Voice</h2></div><div class='panel'>" +
      "<label class='toggle'><div class='t'>Speak replies out loud<small>A short spoken answer after each command you speak.</small></div><input type='checkbox' class='switch' id='swSpeak'" + (speakOn ? " checked" : "") + "></label>" +
      "<label class='toggle'><div class='t'>Listen for “Hey Wingman” while this page is open<small>Uses the browser's speech engine, which iPad Safari often stops. Tapping the mic always works.</small></div><input type='checkbox' class='switch' id='swWake'" + (localStorage.wingmanWake === "1" ? " checked" : "") + "></label>" +
      "<div class='toggle'><div class='t'>Speech to text<small>" + (c && c.transcription ? "Your voice is transcribed by " + esc(c.transcription) + " on the brain." : "Not set up: add a speech-to-text key in Railway.") + "</small></div><button class='btn sm' id='micTest'>Test the mic</button></div></div>";
  } else if (setTab === "devices") {
    h += "<div class='sec'><h2>Devices</h2></div><div class='panel'>" + (S.devices.map(d => "<div class='row'><span class='lamp " + (d.connected ? "ok" : "") + "'></span><div class='t'><b>" + esc(d.name === "ipad" ? "iPad" : d.name === "iphone" ? "iPhone" : d.name) + "</b><small>" + (d.connected ? "Connected" : "Away") + (d.paired ? ", paired" : ", not paired") + (d.default ? ", default" : "") + "</small></div>" + (d.paired ? "" : "<button class='btn sm' data-pair='" + esc(d.name) + "'>Pair</button>") + (d.default ? "" : "<button class='btn sm' data-def='" + esc(d.name) + "'>Make default</button>") + "</div>").join("") || "<div class='empty'>No devices yet.</div>") + "</div><p class='note'>Open the Wingman app on the device so it connects, then tap Pair and Allow on the device.</p>";
  } else if (setTab === "autopilot") {
    h += "<div class='sec'><h2>Autopilot</h2></div><div class='panel'><div class='toggle'><div class='t'>Background work<small>Pause stops new background runs. Running ones finish their current step.</small></div><button class='btn sm' data-say='pause autopilot'>Pause</button><button class='btn sm pri' data-say='resume autopilot'>Resume</button></div></div><p class='note'>Wingman moves big requests to the background by itself. Each project has its own schedule under Projects.</p>";
  } else if (setTab === "rules") {
    h += "<div class='sec'><h2>Rules</h2><small>Say “always ask me before …” or “never …” to add one.</small></div><div class='panel'>" + (S.rules.map(r => "<label class='toggle'><div class='t'>" + esc(r.text) + "<small>" + esc(r.effect) + "</small></div><input type='checkbox' class='switch' data-rule='" + r.id + "'" + (r.active ? " checked" : "") + "></label>").join("") || "<div class='empty'>No rules yet.</div>") + "</div>";
  } else if (setTab === "usage") {
    const n = S.numbers;
    if (!n) h += "<div class='empty'>Loading</div>"; else {
      const u = n.usage_today || []; const tot = u.reduce((a, x) => ({ i: a.i + (x.input || 0), o: a.o + (x.output || 0), r: a.r + (x.requests || 0) }), { i: 0, o: 0, r: 0 });
      h += "<div class='sec'><h2>Model and usage</h2></div><div class='kv'><div><b>" + tot.r + "</b><small>model requests today</small></div><div><b>" + (tot.i + tot.o).toLocaleString() + "</b><small>tokens today</small></div><div><b>" + (n.ack_ms && n.ack_ms.p50 != null ? Math.round(n.ack_ms.p50) + " ms" : "n/a") + "</b><small>typical first reply</small></div><div><b>" + (n.last_eval ? Math.round(n.last_eval.passed / Math.max(1, n.last_eval.cases) * 100) + "%" : "n/a") + "</b><small>evals passing</small></div></div>";
      h += "<div class='panel tablewrap'><table><thead><tr><th>Model</th><th>Requests</th><th>Tokens in</th><th>Tokens out</th></tr></thead><tbody>" + (u.map(x => "<tr><td>" + esc(x.provider + " " + x.model) + "</td><td>" + x.requests + "</td><td>" + (x.input || 0).toLocaleString() + "</td><td>" + (x.output || 0).toLocaleString() + "</td></tr>").join("") || "<tr><td colspan=4>No model calls today.</td></tr>") + "</tbody></table></div>";
    }
  } else if (setTab === "audit") {
    h += "<div class='sec'><h2>Audit log</h2><small>Every action Wingman took, tamper-evident</small></div><div class='panel tablewrap'><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead><tbody>" + S.audit.map(a => "<tr><td>" + esc(ago(a.ts)) + "</td><td>" + esc(a.actor) + "</td><td>" + esc(a.action) + "</td><td class='" + (/denied|fail/i.test(a.result || "") ? "e" : "") + "'>" + esc([a.why, a.result].filter(Boolean).join(": ")) + "</td></tr>").join("") + "</tbody></table></div>";
  } else if (setTab === "changelog") {
    h += "<div class='sec'><h2>Changelog</h2><small>What Wingman changed about itself. A change lands only when evals and tests pass.</small></div><div class='panel'>" + (S.changelog.map(x => "<div class='row'><div class='t'><b>" + esc(x.kind) + "</b><small>" + esc(ago(x.ts)) + ". " + esc(x.text) + "</small></div>" + (x.url ? "<a class='btn sm' href='" + esc(x.url) + "' target='_blank' rel='noopener'>Open</a>" : "") + "</div>").join("") || "<div class='empty'>No self-changes yet. The first weekly review runs Sunday at 04:00.</div>") + "</div>";
  } else if (setTab === "account") {
    h += "<div class='sec'><h2>Account</h2></div><div class='panel'><div class='toggle'><div class='t'>Signed in on this device with your owner token</div><button class='btn sm danger' id='logout'>Sign out here</button></div></div>";
  }
  return h + "</div></div>";
}

let openQ = null;
async function openRun(id) { try { openQ = await api("/v1/queue/" + id); $("drawerWrap").hidden = false; drawDrawer(); } catch (e) { micErr = "Couldn't open run #" + id + ": " + e.message; draw(); } }
function drawDrawer() {
  if (!openQ) return; const t = openQ;
  $("drawer").innerHTML = "<div class='jhead'><div class='t'>" + esc(t.title) + "</div>" + tagFor(t.status) + "<button class='btn sm' id='closeD'>Close</button></div>" +
    "<p class='note'>" + esc((t.project ? t.project + ", " : "") + "started " + ago(t.ts) + (t.attempts > 1 ? ", attempt " + t.attempts : "")) + "</p>" +
    (t.status === "queued" ? "<button class='btn sm danger' data-cancel='" + t.id + "'>Cancel</button>" : "") +
    "<div class='sec gap'><h2>Steps</h2><small>" + t.log.length + "</small></div>" + (t.log.length ? "<ul class='steps'>" + t.log.map((s, i) => "<li class='" + (t.status === "running" && i === t.log.length - 1 ? "live" : "") + "'>" + esc(s.text) + "</li>").join("") + "</ul>" : "<p class='note'>" + (t.status === "queued" ? "Waiting for a free slot." : "No tool steps recorded.") + "</p>") +
    (t.result ? "<div class='sec gap'><h2>Result</h2></div><div class='result " + (t.status === "failed" ? "bad" : "") + "'>" + esc(t.result) + "</div>" : "");
  $("closeD").onclick = closeRun; bind($("drawer"));
}
function closeRun() { openQ = null; $("drawerWrap").hidden = true; }
$("scrim").onclick = closeRun;
document.addEventListener("keydown", e => { if (e.key === "Escape") closeRun(); });

function bind(root) {
  const on = (sel, fn) => root.querySelectorAll(sel).forEach(b => b.onclick = ev => { ev.preventDefault(); fn(b, ev); });
  on("[data-say]", b => send(b.dataset.say));
  on("[data-copy]", b => { navigator.clipboard && navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Copied"; });
  on("[data-tab2]", b => go(b.dataset.tab2));
  on("[data-q]", b => openRun(Number(b.dataset.q)));
  on("[data-cancel]", b => api("/v1/queue/" + b.dataset.cancel + "/cancel", { method: "POST" }).then(() => { closeRun(); return refreshQueue(); }).then(draw));
  on("[data-handled]", b => api("/v1/reports/" + b.dataset.handled, { method: "POST" }).then(refresh));
  on("[data-doit]", b => { const r = S.needs.find(x => String(x.id) === b.dataset.doit); api("/v1/reports/" + b.dataset.doit, { method: "POST" }).catch(() => {}); S.needs = S.needs.filter(x => x !== r); send("Handle this for me: " + (r ? r.text : "")); });
  on("[data-yes]", b => answer(b.dataset.yes, true)); on("[data-no]", b => answer(b.dataset.no, false));
  on("[data-run]", b => { b.disabled = true; b.textContent = "Starting"; api("/v1/projects/" + b.dataset.run + "/run", { method: "POST" }).then(r => { refreshQueue(); openRun(r.id); }).catch(e => { b.textContent = e.message; }); });
  on("[data-delp]", b => { if (confirm("Delete this project? Its schedule stops.")) api("/v1/projects/" + b.dataset.delp, { method: "DELETE" }).then(refresh); });
  on("[data-forget]", b => api("/v1/memory/" + b.dataset.forget, { method: "DELETE" }).then(loadMemory));
  on("[data-rm]", b => api("/v1/mcp/" + b.dataset.rm + "/remove", { method: "POST" }).then(() => loadConn(true)));
  on("[data-set]", b => { setTab = b.dataset.set; draw(); loadSettings(); });
  on("[data-pair]", b => { b.textContent = "Tap Allow on the device"; api("/v1/devices/" + b.dataset.pair + "/pair", { method: "POST" }).then(refresh, refresh); });
  on("[data-def]", b => api("/v1/devices/default", { method: "POST", body: JSON.stringify({ name: b.dataset.def }) }).then(refresh));
  root.querySelectorAll("[data-rule]").forEach(x => x.onchange = () => api("/v1/rules/" + x.dataset.rule, { method: "POST", body: JSON.stringify({ active: x.checked }) }));
  const ask = root.querySelector("#ask");
  if (ask) {
    const go_ = () => { const v = ask.value; ask.value = ""; send(v); };
    ask.addEventListener("input", () => { ask.style.height = "auto"; ask.style.height = Math.min(180, ask.scrollHeight) + "px"; });
    ask.addEventListener("keydown", ev => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); go_(); } });
    $("go").onclick = go_;
    $("mic").onclick = () => { spoke = true; if (mr && mr.state === "recording") stopRecording(); else startRecording(); };
    if (mr && mr.state === "recording") $("mic").classList.add("on");
  }
  if ($("micX")) $("micX").onclick = () => { micErr = ""; draw(); };
  if ($("reProd")) $("reProd").onclick = () => { $("reProd").textContent = "Checking"; loadProducts(); };
  if ($("clearQ")) $("clearQ").onclick = () => api("/v1/queue/clear", { method: "POST" }).then(refreshQueue).then(draw);
  if ($("testAll")) $("testAll").onclick = () => { $("testAll").textContent = "Testing"; loadConn(true); };
  if ($("swSpeak")) $("swSpeak").onchange = e => { speakOn = e.target.checked; localStorage.wingmanVoice = speakOn ? "1" : "0"; };
  if ($("swWake")) $("swWake").onchange = e => { localStorage.wingmanWake = e.target.checked ? "1" : ""; e.target.checked ? startWake() : stopWake(); };
  if ($("micTest")) $("micTest").onclick = () => { go("home"); startRecording(); };
  if ($("logout")) $("logout").onclick = logout;
  if ($("memForm")) $("memForm").onsubmit = ev => { ev.preventDefault(); api("/v1/memory", { method: "POST", body: JSON.stringify({ text: $("memT").value, layer: "semantic" }) }).then(loadMemory); };
  if ($("newProj")) $("newProj").onsubmit = ev => { ev.preventDefault(); const name = $("pName").value.trim(); api("/v1/projects", { method: "POST", body: JSON.stringify({ slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name, goal: $("pGoal").value.trim(), metric: "progress", schedule: $("pSched").value }) }).then(refresh); };
  if ($("mcpForm")) $("mcpForm").onsubmit = ev => { ev.preventDefault(); $("mMsg").textContent = "Connecting"; api("/v1/mcp", { method: "POST", body: JSON.stringify({ name: $("mName").value, url: $("mUrl").value, token: $("mTok").value || undefined }) }).then(r => { $("mMsg").textContent = r.test.ok ? "Connected: " + (r.test.tools || []).length + " tools." : "Saved, but the test failed: " + r.test.error; loadConn(true); }).catch(e => $("mMsg").textContent = e.message); };
}
function answer(k, ok) { const [kind, id] = k.split(":"); if (ws) ws.send(JSON.stringify({ type: kind === "rule" ? "rule" : "confirm", id: kind === "rule" ? Number(id) : id, ok })); S.confirms = S.confirms.filter(c => !(c.kind === kind && String(c.id) === id)); draw(); }

function go(t) { tab = t; closeRun(); draw(); window.scrollTo(0, 0); if (t === "memory") loadMemory(); if (t === "settings") loadSettings(); if (t === "history") loadTasks(); if (t === "products") loadProducts(); }
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => go(b.dataset.tab));
$("stopAll").onclick = () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); stopRecording(); api("/v1/kill", { method: "POST" }).then(() => { live.forEach(j => { if (j.status === "running") { j.status = "failed"; j.result = "Stopped"; } }); saveLive(); refresh(); }); };
const redraw = () => { const a = document.activeElement; if (a && (a.tagName === "INPUT" || (a.id === "ask" && a.value))) readout(); else draw(); };
async function refreshQueue() { try { S.queue = await api("/v1/queue?n=40"); if (openQ) { openQ = await api("/v1/queue/" + openQ.id); drawDrawer(); } } catch {} }
async function loadTasks() { try { S.tasks = await api("/v1/tasks?n=150"); if (tab === "history") draw(); } catch {} }
async function loadProducts() { try { S.products = await api("/v1/products"); if (tab === "products" || tab === "home") redraw(); } catch {} }
async function loadConn(test) { try { S.conn = await api("/v1/connections" + (test ? "?test=1" : "")); if (tab === "settings" || tab === "home") redraw(); } catch {} }
async function loadMemory() { try { S.memory = await api("/v1/memory"); if (tab === "memory") draw(); } catch {} }
async function loadSettings() {
  try {
    if (setTab === "connections" || setTab === "voice") return loadConn(false);
    if (setTab === "rules") S.rules = await api("/v1/rules");
    else if (setTab === "usage") S.numbers = await api("/v1/numbers");
    else if (setTab === "audit") S.audit = await api("/v1/audit?n=200");
    else if (setTab === "changelog") S.changelog = await api("/v1/changelog");
    if (tab === "settings") draw();
  } catch (e) { micErr = "Couldn't load settings: " + e.message; }
}
async function refresh() {
  try {
    const [rep, projects, devices, tasks] = await Promise.all([api("/v1/reports"), api("/v1/projects"), api("/v1/devices"), api("/v1/tasks?n=60")]);
    S.needs = rep.needs || []; S.done = rep.done || []; S.projects = projects; S.devices = devices; S.tasks = tasks;
    for (const j of live) if (j.status === "running" && Date.now() - j.ts > 300000) { j.status = "failed"; j.result = j.result || "No answer arrived. See History."; }
    saveLive();
    await refreshQueue(); redraw();
    loadConn(false); loadProducts();
  } catch {}
}

// Voice: record, send audio to the brain, which transcribes it. Every failure is shown.
let mr = null, mrStream = null, mrChunks = [], mrTimer = null, mrStart = 0, mrCtx = null, mrSpoke = false, mrQuiet = 0;
function showMicError(msg) { micErr = msg; heard = ""; stopTracks(); if (tab !== "home") go("home"); else draw(); }
function setHeard(html) { heard = html; const el = $("heard"); if (el) el.innerHTML = html; }
const pickMime = () => ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/aac", "audio/ogg;codecs=opus"].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
function micErrText(e) {
  const n = e && e.name;
  if (n === "NotAllowedError" || n === "SecurityError") return "Microphone blocked. On iPad: Settings > Safari > Microphone > Allow (or Settings > Wingman if it's on your Home Screen), then reload.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "No microphone found on this device.";
  if (n === "NotReadableError" || n === "AbortError") return "The microphone is busy in another app (a call, dictation or another tab). Close it and try again.";
  return "Couldn't start the microphone: " + ((e && (e.message || e.name)) || "unknown error");
}
async function startRecording() {
  micErr = ""; stopWake();
  if (!window.isSecureContext) return showMicError("The mic needs HTTPS. Open Wingman at its https:// address.");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return showMicError("This browser has no microphone access. Update iPadOS or Safari.");
  if (!window.MediaRecorder) return showMicError("This browser can't record audio. Update iPadOS or Safari.");
  try { mrStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { return showMicError(micErrText(e)); }
  const mime = pickMime(); mrChunks = [];
  try { mr = mime ? new MediaRecorder(mrStream, { mimeType: mime }) : new MediaRecorder(mrStream); }
  catch (e) { return showMicError("Couldn't start recording: " + e.message); }
  mr.ondataavailable = ev => { if (ev.data && ev.data.size) mrChunks.push(ev.data); };
  mr.onerror = ev => { showMicError("Recording failed: " + ((ev.error && ev.error.message) || "unknown")); cleanupRec(); };
  mr.onstop = () => upload(new Blob(mrChunks, { type: (mr && mr.mimeType) || mime || "audio/webm" }));
  mr.start(250); mrStart = Date.now(); mrSpoke = false; mrQuiet = 0;
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (tab !== "home") go("home"); else draw();
  if ($("mic")) $("mic").classList.add("on");
  try {
    mrCtx = new (window.AudioContext || window.webkitAudioContext)(); const an = mrCtx.createAnalyser(); an.fftSize = 512;
    mrCtx.createMediaStreamSource(mrStream).connect(an); const buf = new Uint8Array(an.fftSize);
    mrTimer = setInterval(() => {
      an.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      const lvl = Math.min(1, peak / 60);
      if ($("mic")) $("mic").style.setProperty("--lvl", lvl.toFixed(2));
      setHeard("Listening " + Math.round((Date.now() - mrStart) / 1000) + " s <span class='level'><i style='width:" + Math.round(lvl * 100) + "%'></i></span> Tap the mic when you're done.");
      if (lvl > 0.12) { mrSpoke = true; mrQuiet = 0; } else if (mrSpoke) mrQuiet += 100;
      if ((mrSpoke && mrQuiet > 1600) || Date.now() - mrStart > 120000) stopRecording();
    }, 100);
  } catch { setHeard("Listening. Tap the mic when you're done."); }
}
function stopTracks() { if (mrStream) mrStream.getTracks().forEach(t => t.stop()); mrStream = null; }
function cleanupRec() { clearInterval(mrTimer); mrTimer = null; if (mrCtx) { mrCtx.close().catch(() => {}); mrCtx = null; } stopTracks(); if ($("mic")) { $("mic").classList.remove("on"); $("mic").style.removeProperty("--lvl"); } }
function stopRecording() { if (mr && mr.state !== "inactive") { try { mr.stop(); } catch (e) { showMicError("Couldn't stop recording: " + e.message); } } cleanupRec(); }
async function upload(blob) {
  mr = null;
  if (!mrSpoke && blob.size < 2000) return showMicError("I didn't hear anything. Check the mic isn't muted and speak a little closer.");
  setHeard("Transcribing"); if ($("mic")) $("mic").classList.add("busy");
  try {
    const r = await fetch("/v1/transcribe", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": blob.type || "audio/webm" }, body: blob });
    const j = await r.json().catch(() => ({ error: "Bad reply from the brain (" + r.status + ")" }));
    if ($("mic")) $("mic").classList.remove("busy");
    if (!r.ok) return showMicError(j.error || ("Transcription failed (" + r.status + ")"));
    if (!j.text) return showMicError("Nothing recognisable in that recording. Try again.");
    heard = ""; send(j.text);
    if (localStorage.wingmanWake === "1") setTimeout(startWake, 800);
  } catch (e) { showMicError("Couldn't reach Wingman to transcribe: " + e.message); }
}
// Optional wake word via the browser speech engine. It only starts a recording; it never transcribes.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function startWake() {
  if (!SR) { localStorage.wingmanWake = ""; return showMicError("“Hey Wingman” needs the browser speech engine, which this browser lacks. Tap the mic instead."); }
  stopWake(); rec = new SR(); rec.lang = navigator.language || "en-US"; rec.interimResults = true; rec.continuous = true;
  rec.onresult = ev => { let t = ""; for (let i = ev.resultIndex; i < ev.results.length; i++) t += ev.results[i][0].transcript; if (/(hey|hi|ok|okay)[ ,]*wing ?man/i.test(t)) { stopWake(); startRecording(); } };
  rec.onerror = ev => { if (ev.error === "no-speech" || ev.error === "aborted") return; showMicError("“Hey Wingman” stopped: " + ev.error + (ev.error === "not-allowed" ? ". Allow the microphone for this site." : "")); };
  rec.onend = () => { if (rec && localStorage.wingmanWake === "1" && !(mr && mr.state === "recording")) setTimeout(() => { try { rec && rec.start(); } catch {} }, 400); };
  try { rec.start(); } catch (e) { showMicError("“Hey Wingman” couldn't start: " + e.message); }
}
function stopWake() { const r = rec; rec = null; if (r) { r.onend = null; try { r.stop(); } catch {} } }
document.addEventListener("keydown", ev => { if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.code === "Space") { ev.preventDefault(); if (mr && mr.state === "recording") stopRecording(); else startRecording(); } });

function logout() { localStorage.removeItem("wingmanToken"); token = ""; try { ws && ws.close(); } catch {} location.reload(); }
$("loginForm").onsubmit = ev => { ev.preventDefault(); token = $("tok").value.trim(); boot(); };
function boot() {
  if (!token) { $("login").hidden = false; $("appUi").hidden = true; return; }
  localStorage.wingmanToken = token;
  $("login").hidden = true; $("appUi").hidden = false;
  draw(); connect();
  setInterval(refresh, 30000);
  setInterval(() => { if (S.queue.some(q => q.status === "running" || q.status === "queued")) refreshQueue().then(soon); }, 4000);
  if (localStorage.wingmanWake === "1") startWake();
}
boot();
})();
</script></body></html>`;

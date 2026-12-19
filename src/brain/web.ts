// The Wingman console in any browser (iPad Safari, Add to Home Screen). One living presence you tap
// to talk to, one stream of what Wingman is doing, what needs you and what it finished. Products and
// Settings open as sheets. Static page with no secrets in it; the owner token is entered once and kept
// in localStorage. Talks to /v1/dot over WebSocket and the /v1 API.

export const MANIFEST = JSON.stringify({
  name: "Wingman", short_name: "Wingman", start_url: "/app", display: "standalone",
  background_color: "#0E0F0F", theme_color: "#0E0F0F",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
});

export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0E0F0F"/><circle cx="256" cy="256" r="118" fill="none" stroke="#FF7A3D" stroke-opacity=".28" stroke-width="22"/><circle cx="256" cy="256" r="64" fill="#FF7A3D"/></svg>`;

export const CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' wss: ws:; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const APP_HTML = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#0E0F0F">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icon.svg">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&family=Atkinson+Hyperlegible+Next:wght@400;500;700&display=swap">
<title>Wingman</title>
<meta name="description" content="Tell Wingman what to do and watch it work.">
<style>
:root{--bg:#0E0F0F;--s1:#151717;--s2:#1C1F1F;--line:#2A2E2E;--line2:#3A3F3F;--ink:#F2F1EC;--mid:#C9CBC6;--dim:#9EA29E;
--ember:#FF7A3D;--emberInk:#140A04;--teal:#7FD1C1;--ok:#4ADE80;--warn:#FACC15;--bad:#F87171;
--head:"Instrument Sans",ui-sans-serif,system-ui,sans-serif;--body:"Atkinson Hyperlegible Next",ui-sans-serif,system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
html{background:var(--bg);color:var(--ink);font:16px/1.6 var(--body);-webkit-text-size-adjust:100%;height:100%}
body{margin:0;min-height:100%;overflow-x:hidden}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer;-webkit-tap-highlight-color:transparent}
a{color:var(--teal)}
:focus-visible{outline:2px solid var(--ember);outline-offset:3px}
[hidden]{display:none!important}
h1,h2,h3{font-family:var(--head);margin:0;font-weight:600;letter-spacing:-.01em}

.app{display:grid;grid-template-columns:minmax(0,1fr) 340px;grid-template-rows:auto minmax(0,1fr) auto;height:100dvh}
.top{grid-column:1/-1;display:flex;align-items:center;gap:12px;padding:calc(14px + env(safe-area-inset-top)) 28px 14px;border-bottom:1px solid var(--line)}
.mark{display:flex;align-items:center;gap:10px;font:600 20px var(--head);letter-spacing:-.02em}
.pilot{width:10px;height:10px;border-radius:50%;background:var(--line2);flex-shrink:0;transition:background .2s}
.pilot.on{background:var(--ember);box-shadow:0 0 0 4px rgba(255,122,61,.18);animation:pulse 1.6s ease-in-out infinite}
@keyframes pulse{50%{box-shadow:0 0 0 7px rgba(255,122,61,.06)}}
.state{color:var(--dim);font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.sp{flex:1}
.icon{width:44px;height:44px;border-radius:12px;border:1px solid var(--line);background:var(--s1);display:grid;place-items:center;color:var(--mid);flex-shrink:0}
.icon svg{width:20px;height:20px}
.pill{display:none;align-items:center;gap:8px;min-height:44px;padding:0 14px;border-radius:12px;border:1px solid var(--line);background:var(--s1);font-size:14px;color:var(--mid);white-space:nowrap;min-width:0;overflow:hidden}
.pill span:last-child{overflow:hidden;text-overflow:ellipsis}
.ghost{min-height:44px;padding:0 16px;border-radius:12px;border:1px solid var(--line);background:none;font-weight:500}
.ghost.stop{color:var(--bad);border-color:rgba(248,113,113,.4)}
.dot{width:9px;height:9px;border-radius:50%;background:var(--dim);flex-shrink:0}
.dot.ok{background:var(--ok)}.dot.bad{background:var(--bad)}.dot.warn{background:var(--warn)}.dot.run{background:var(--ember)}

.work{overflow:auto;padding:24px 28px 32px}
.work .inner{max-width:760px;margin:0 auto}
.side{border-left:1px solid var(--line);overflow:auto;padding:24px 22px 32px;background:var(--s1)}
.hello{min-height:52vh;display:flex;flex-direction:column;justify-content:center;gap:10px}
.hello h1{font-size:clamp(2rem,4vw,3rem);line-height:1.1;letter-spacing:-.025em;max-width:16ch}
.hello p{margin:0;color:var(--dim);font-size:17px}
.sec{display:flex;align-items:baseline;gap:10px;margin:28px 0 12px;font:600 13px var(--head);color:var(--dim);letter-spacing:.02em}
.sec:first-child{margin-top:0}
.sec b{font-weight:600;color:var(--ink)}
.card{min-width:0;overflow-wrap:anywhere;border:1px solid var(--line);background:var(--s1);border-radius:14px;padding:16px 18px;margin-bottom:10px}
.card.tap{cursor:pointer}
.card.ask{border-color:rgba(250,204,21,.45);background:#1B1A12}
.card.run{border-color:rgba(255,122,61,.45)}
.ch{display:flex;gap:12px;align-items:flex-start}
.ch .t{flex:1;min-width:0;font-weight:500;overflow-wrap:anywhere}
.ch time{font-size:13px;color:var(--dim);white-space:nowrap;padding-top:2px;font-variant-numeric:tabular-nums}
.ch .dot{margin-top:9px}
.step{margin:6px 0 0 21px;color:var(--ember);font-size:15px;overflow-wrap:anywhere}
.out{margin:6px 0 0 21px;color:var(--mid);white-space:pre-wrap;overflow-wrap:anywhere}
.out.clip{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.card.fail .out{color:#FFB4AE}
.steps{margin:10px 0 0 21px;padding:0;list-style:none;font-size:14px;color:var(--dim)}
.steps li{overflow-wrap:anywhere;padding:2px 0 2px 14px;position:relative}
.steps li::before{content:"";position:absolute;left:0;top:.75em;width:5px;height:5px;border-radius:50%;background:var(--line2)}
.proof{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0 21px}
.proof a{font-size:13.5px;color:var(--teal);text-decoration:none;border:1px solid rgba(127,209,193,.35);border-radius:8px;padding:4px 10px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.acts{display:flex;gap:8px;margin:12px 0 0 21px;flex-wrap:wrap}
.b{min-height:40px;padding:0 15px;border-radius:10px;border:1px solid var(--line2);background:var(--s2);font-size:14.5px;font-weight:500;white-space:nowrap}
.b:hover{border-color:var(--dim)}
.b.pri{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.b.warn{background:var(--warn);color:#1C1600;border-color:var(--warn)}
.b.danger{color:var(--bad);background:none;border-color:rgba(248,113,113,.4)}
a.b{display:inline-grid;place-items:center;text-decoration:none;color:inherit}
.quiet{color:var(--dim);padding:4px 2px}
.more{width:100%;margin-top:4px}

.side h2{font-size:17px;display:flex;align-items:baseline;gap:8px}
.side h2 small{font:400 14px var(--body);color:var(--dim)}
.prods{margin-top:14px;display:flex;flex-direction:column}
.prod{display:flex;align-items:center;gap:12px;min-height:52px;padding:8px 10px;margin:0 -10px;border-radius:10px;background:none;border:0;text-align:left;width:calc(100% + 20px)}
.prod:hover{background:var(--s2)}
.prod .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.prod .w{font-size:13.5px;color:var(--dim);white-space:nowrap}
.prod.down .w{color:var(--bad)}

.dock{grid-column:1/-1;border-top:1px solid var(--line);padding:14px 28px calc(14px + env(safe-area-inset-bottom));background:var(--bg)}
.heard{max-width:1040px;margin:0 auto 10px;color:var(--dim);font-size:15px;min-height:0;overflow-wrap:anywhere}
.heard:empty{display:none}
.heard.err{color:#FFB4AE}
.cmd{display:flex;align-items:center;gap:14px;max-width:1040px;margin:0 auto}
.mic{--lvl:0;position:relative;width:72px;height:72px;border-radius:50%;border:0;background:var(--ember);color:var(--emberInk);display:grid;place-items:center;flex-shrink:0;box-shadow:0 6px 24px rgba(255,122,61,.25)}
.mic svg{width:28px;height:28px}
.mic::after{content:"";position:absolute;inset:-6px;border-radius:50%;border:2px solid var(--ember);opacity:0;transform:scale(calc(1 + var(--lvl) * .35));transition:transform .08s}
.mic.rec{background:#FF9A68}
.mic.rec::after{opacity:.6}
.mic.busy{opacity:.7}
.field{flex:1;min-width:0;display:flex;align-items:center;gap:8px;background:var(--s1);border:1px solid var(--line2);border-radius:16px;padding:6px 6px 6px 18px;min-height:60px}
.field:focus-within{border-color:var(--dim)}
.field input{flex:1;min-width:0;border:0;background:none;outline:0;font-size:17px}
.field input::placeholder{color:#7C807C}
.send{width:46px;height:46px;border-radius:12px;border:0;background:var(--ink);color:var(--bg);display:grid;place-items:center}
.send svg{width:18px;height:18px}
.send[disabled]{opacity:.2;cursor:default}

.scrim{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:40}
.sheet{position:fixed;top:0;right:0;bottom:0;width:min(640px,100vw);background:var(--bg);border-left:1px solid var(--line);z-index:41;display:flex;flex-direction:column;animation:in .2s ease-out}
@keyframes in{from{transform:translateX(24px);opacity:0}}
.sh{display:flex;align-items:center;gap:10px;padding:calc(16px + env(safe-area-inset-top)) 22px 12px}
.sh h2{font-size:22px;flex:1}
.seg{display:flex;gap:4px;padding:0 22px 12px;overflow-x:auto;scrollbar-width:none;border-bottom:1px solid var(--line)}
.seg button{border:0;background:none;padding:9px 12px;border-radius:9px;color:var(--dim);font-weight:500;white-space:nowrap;min-height:40px}
.seg button[aria-current=true]{background:var(--s2);color:var(--ink)}
.sb{flex:1;overflow:auto;padding:18px 22px calc(30px + env(safe-area-inset-bottom))}
.list{border:1px solid var(--line);border-radius:14px;background:var(--s1);overflow:hidden}
.row{display:flex;gap:12px;align-items:center;padding:12px 14px;border-top:1px solid var(--line);flex-wrap:wrap}
.row:first-child{border-top:0}
.row .t{flex:1;min-width:160px;overflow-wrap:anywhere}
.row small{display:block;color:var(--dim);font-size:13.5px}
.row .ms{font-size:13px;color:var(--dim);white-space:nowrap}
h3.sec2{font-size:15px;margin:22px 0 10px;color:var(--mid)}
h3.sec2:first-child{margin-top:0}
.note{color:var(--dim);font-size:14px;margin:10px 2px}
.field2{display:flex;gap:8px;margin:0 0 12px}
.field2 input,.stack input,.stack select{flex:1;min-width:0;border:1px solid var(--line2);background:var(--s1);border-radius:10px;padding:0 12px;min-height:44px;outline:0}
.stack{display:flex;flex-direction:column;gap:8px;border:1px solid var(--line);border-radius:14px;padding:14px;background:var(--s1)}
.sw{appearance:none;-webkit-appearance:none;width:46px;height:28px;border-radius:999px;background:var(--line2);position:relative;cursor:pointer;flex-shrink:0;margin:0}
.sw::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:var(--ink);transition:left .15s}
.sw:checked{background:var(--ok)}.sw:checked::after{left:21px}
table{width:100%;border-collapse:collapse;font-size:14px}
td{padding:9px 10px;border-top:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}
tr:first-child td{border-top:0}
td.e{color:var(--bad)}
.nums{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px}
.nums div{border:1px solid var(--line);border-radius:12px;padding:12px;background:var(--s1)}
.nums b{display:block;font:600 22px var(--head)}.nums small{color:var(--dim)}

.login{max-width:400px;margin:16vh auto;padding:0 22px;display:flex;flex-direction:column;gap:14px;align-items:center;text-align:center}
.login h1{font-size:30px}.login p{color:var(--dim);margin:0}
.login form{display:flex;flex-direction:column;gap:10px;width:100%}
.login input{border:1px solid var(--line2);background:var(--s1);border-radius:12px;padding:0 14px;min-height:48px;outline:0}

@media (max-width:900px),(orientation:portrait) and (max-width:1100px){
 .app{grid-template-columns:minmax(0,1fr)}
 .top>*{min-width:0} .pill{flex:0 1 auto} #status{display:none}
 .side{display:none}
 .pill{display:inline-flex}
 .top{padding-left:18px;padding-right:18px}
 .state{display:none}
 .work{padding:18px}
 .dock{padding-left:14px;padding-right:14px}
 .mic{width:60px;height:60px}
}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head>
<body>
<section class="login" id="login" hidden>
  <i class="pilot on" style="width:16px;height:16px"></i>
  <h1>Wingman</h1>
  <p>Enter your owner token once. It stays on this device.</p>
  <form id="loginForm"><label for="tok" hidden>Owner token</label><input id="tok" type="password" autocomplete="current-password" placeholder="Owner token" required><button class="b pri" style="min-height:46px">Connect</button></form>
</section>

<div class="app" id="appUi" hidden>
  <header class="top">
    <span class="mark"><i class="pilot" id="pilot"></i>Wingman</span>
    <span class="state" id="status" aria-live="polite">Ready</span>
    <span class="sp"></span>
    <button class="ghost stop" id="stopAll" hidden>Stop all</button>
    <button class="pill" id="prodBtn"><span class="dot" id="prodDot"></span><span id="prodTxt">Products</span></button>
    <button class="icon" id="setBtn" aria-label="Settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button>
  </header>
  <main class="work" id="stream" aria-label="Work"></main>
  <aside class="side" id="side" aria-label="Products"></aside>
  <footer class="dock">
    <div class="heard" id="sub"></div>
    <form class="cmd" id="askForm">
      <button type="button" class="mic" id="orbBtn" aria-label="Talk to Wingman"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
      <div class="field"><label for="ask" hidden>Tell Wingman what to do</label><input id="ask" autocomplete="off" placeholder="Or type what you need"><button class="send" id="send" disabled aria-label="Send to Wingman"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button></div>
    </form>
  </footer>
</div>
<div id="sheetWrap" hidden><div class="scrim" id="scrim"></div><aside class="sheet" id="sheet" role="dialog" aria-modal="true"></aside></div>

<script>
(() => {
const $ = id => document.getElementById(id);
let token = (location.hash.match(/token=([^&]+)/) || [])[1] || localStorage.wingmanToken || "";
const signedInTo = decodeURIComponent((location.hash.match(/signedin=([^&]+)/) || [])[1] || "");
if (location.hash) history.replaceState(null, "", location.pathname);
let ws, retry = 0;
const S = { needs: [], done: [], confirms: [], projects: [], queue: [], tasks: [], products: [], conn: null, memory: [], numbers: null, audit: [], changelog: [], rules: [], devices: [] };
let live = []; try { live = JSON.parse(localStorage.wingmanLive || "[]"); } catch {}
let sheet = null, setTab = "you", openQ = null, expanded = new Set(), showAll = false;
const mic = { state: "idle", err: "", heard: "", lvl: 0 };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = ts => { const s = (Date.now() - ts) / 1000; return s < 45 ? "now" : s < 3600 ? Math.round(s / 60) + "m" : s < 86400 ? Math.round(s / 3600) + "h" : new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" }); };
const host = u => String(u || "").replace(/^https:\\/\\//, "").replace(/\\/.*$/, "");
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

// ---------- the mic: its ring follows your voice while you talk; nothing moves when Wingman is idle ----------
let mode = "idle", lvlS = 0, raf = 0;
function frame() {
  lvlS += (mic.lvl - lvlS) * 0.35;
  $("orbBtn").style.setProperty("--lvl", lvlS.toFixed(3));
  raf = mic.state === "rec" ? requestAnimationFrame(frame) : 0;
}

// ---------- state ----------
const runningCount = () => live.filter(j => j.status === "running").length + S.queue.filter(q => q.status === "running").length;
function head() {
  const lRun = live.filter(j => j.status === "running"), qRun = S.queue.filter(q => q.status === "running");
  const n = lRun.length + qRun.length, needs = S.needs.length + S.confirms.length + setupNeeds().length;
  let status = "Ready", sub = "";
  if (mic.state === "rec") { status = "Listening"; sub = "Listening. Tap the mic again when you're done."; }
  else if (mic.state === "stt") { status = "Writing down what you said"; }
  else if (!ws || ws.readyState !== 1) status = "Reconnecting";
  else if (n) status = n > 1 ? "Working on " + n + " things" : "Working";
  else if (needs) status = needs === 1 ? "Needs your OK on one thing" : "Needs your OK on " + needs + " things";
  if (mic.err) sub = mic.err; else if (mic.heard && mic.state !== "rec") sub = "";
  $("status").textContent = status;
  $("pilot").className = "pilot" + (n || mic.state !== "idle" ? " on" : "");
  $("orbBtn").className = "mic" + (mic.state === "rec" ? " rec" : mic.state === "stt" ? " busy" : "");
  $("orbBtn").setAttribute("aria-label", mic.state === "rec" ? "Stop listening" : "Talk to Wingman");
  if (mic.state === "rec" && !raf) raf = requestAnimationFrame(frame);
  $("sub").textContent = String(sub || "").slice(0, 200); $("sub").className = "heard" + (mic.err ? " err" : "");
  $("stopAll").hidden = !n;
  const pub = S.products.filter(p => p.url), down = pub.filter(p => p.health && !p.health.ok);
  $("prodDot").className = "dot " + (!pub.length ? "" : down.length ? "bad" : "ok");
  $("prodTxt").textContent = !pub.length ? "Products" : down.length ? (down.length === 1 ? down[0].name + " is down" : down.length + " down") : pub.length + " up";
}

function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/v1/dot?token=" + encodeURIComponent(token));
  ws.onopen = () => { retry = 0; refresh(); head(); };
  ws.onclose = () => { head(); setTimeout(connect, Math.min(15000, 500 * 2 ** retry++)); };
  ws.onmessage = m => { let e; try { e = JSON.parse(m.data); } catch { return; } onEvent(e); };
}
const curJob = () => live.find(j => j.status === "running");
function onEvent(e) {
  const j = curJob();
  if (e.type === "delta") { if (j) { j.result = (j.result || "") + e.text; soon(); } }
  else if (e.type === "step") {
    if (e.qid) { const q = S.queue.find(x => x.id === e.qid); if (q) { q.last_step = e.text; q.steps++; q.status = "running"; } if (openQ && openQ.id === e.qid) { openQ.log.push({ ts: Date.now(), text: e.text }); drawSheet(); } }
    else if (j) j.steps.push(e.text);
    soon();
  }
  else if (e.type === "done") { if (j) { j.result = e.say; j.status = e.ok ? "done" : "failed"; j.ms = e.ms; j.lane = e.lane; saveLive(); } speak(e.say); refresh(); }
  else if (e.type === "status") { if (e.text && /^Autopilot/.test(e.text)) refreshQueue().then(soon); }
  else if (e.type === "speak") speak(e.text);
  else if (e.type === "confirm") { S.confirms.push({ kind: "confirm", id: e.id, text: e.text }); speak("I need your OK: " + e.text); draw(); }
  else if (e.type === "rule-proposed") { S.confirms.push({ kind: "rule", id: e.id, text: "New rule: " + e.text }); draw(); }
  else if (e.type === "report" || e.type === "brief") refresh();
  head();
}
let soonT; function soon() { clearTimeout(soonT); soonT = setTimeout(() => { draw(); head(); }, 80); }

function send(text) {
  text = String(text || "").trim(); if (!text) return;
  spoke = true; mic.err = "";
  live.unshift({ id: Date.now(), ts: Date.now(), text, steps: [], result: "", status: "running" }); saveLive();
  draw(); head(); $("stream").scrollTop = 0;
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "say", text }));
  else api("/v1/say?json=1", { method: "POST", body: JSON.stringify({ text }) }).then(r => onEvent({ type: "done", ...r, ms: r.doneMs })).catch(err => onEvent({ type: "done", say: "Couldn't reach Wingman: " + err.message, ok: false }));
}

// ---------- the stream: needs you, working, done ----------
function setupNeeds() {
  const c = S.conn, out = [];
  if (!c) return out;
  if (!c.claude.ok) out.push({ text: "Claude isn't connected, so Wingman can't think. " + (c.claude.error || ""), go: "connections" });
  if (!c.transcription) out.push({ text: "Voice transcription is turned off on the brain.", go: "voice" });
  return out;
}
function since(ts) { const x = Math.max(0, Math.round((Date.now() - ts) / 1000)); return x < 60 ? x + "s" : x < 3600 ? Math.floor(x / 60) + "m " + (x % 60) + "s" : Math.floor(x / 3600) + "h"; }
function links(t) { const seen = {}; return (String(t || "").match(new RegExp("https?:[/][/][^\\\\s)<>\\"']+", "g")) || []).map(u => u.replace(new RegExp("[.,;:]$"), "")).filter(u => !seen[u] && (seen[u] = 1)).slice(0, 4); }
function card(j) {
  const st = j.status, k = j.k, open = expanded.has(k), steps = j.steps || [], ls = links(j.result);
  if (st === "running" || st === "queued") {
    return "<article class='card run'><div class='ch'><span class='dot " + (st === "queued" ? "warn" : "run") + "'></span><div class='t'>" + esc(j.text) + "</div><time>" + (st === "queued" ? "waiting" : since(j.ts)) + "</time></div>" +
      "<div class='step'>" + esc(steps.slice(-1)[0] || (st === "queued" ? "Starts when a slot is free" : "Starting")) + "</div>" +
      "<div class='acts'>" + (j.qid ? "<button class='b' data-q='" + j.qid + "'>Watch</button><button class='b danger' data-cancel='" + j.qid + "'>Stop</button>" : "<button class='b danger' data-kill='1'>Stop</button>") + "</div></article>";
  }
  return "<article class='card tap " + (st === "failed" ? "fail" : "") + "' data-k='" + esc(k) + "'><div class='ch'><span class='dot " + (st === "failed" ? "bad" : "ok") + "'></span><div class='t'>" + esc(j.text) + "</div><time>" + esc(ago(j.ts)) + "</time></div>" +
    (j.result ? "<div class='out" + (open ? "" : " clip") + "'>" + esc(j.result) + "</div>" : "") +
    (ls.length ? "<div class='proof'>" + ls.map(u => "<a href='" + esc(u) + "' target='_blank' rel='noopener'>" + esc(host(u) || u) + "</a>").join("") + "</div>" : "") +
    (open && steps.length ? "<ul class='steps'>" + steps.map(x => "<li>" + esc(x) + "</li>").join("") + "</ul>" : "") +
    (open ? "<div class='acts'>" + (j.qid ? "<button class='b' data-q='" + j.qid + "'>Full run</button>" : "") + (j.result ? "<button class='b' data-copy='" + esc(j.result) + "'>Copy</button>" : "") + (j.qid ? "" : "<button class='b' data-say='" + esc(j.text) + "'>Do it again</button>") + "</div>" : "") + "</article>";
}
function items() {
  const mine = new Set(live.map(j => j.text));
  const t = S.tasks.filter(x => x.route !== "autopilot" && x.lane !== "control" && !mine.has(x.text)).map(x => ({ k: "t" + x.id, ts: x.ts, text: x.text, steps: [], result: x.ok === 0 ? (x.error || x.reply || "Failed") : (x.reply || ""), status: x.ok === 1 ? "done" : x.ok === 0 ? "failed" : "running" }));
  const q = S.queue.map(x => ({ k: "q" + x.id, qid: x.id, ts: x.ts, text: x.title, steps: x.last_step ? [x.last_step] : [], result: x.result || "", status: x.status === "cancelled" ? "failed" : x.status }));
  return live.map(j => ({ ...j, k: "l" + j.id })).concat(t, q).sort((a, b) => b.ts - a.ts);
}
function drawSide() {
  const pub = S.products.filter(p => p.url), down = pub.filter(p => p.health && !p.health.ok);
  const order = S.products.slice().sort((a, b) => (a.health && !a.health.ok ? 0 : 1) - (b.health && !b.health.ok ? 0 : 1));
  $("side").innerHTML = "<h2>Products <small>" + (pub.length ? (pub.length - down.length) + " of " + pub.length + " up" : "") + "</small></h2><div class='prods'>" +
    (order.map(p => { const h = p.health, bad = h && !h.ok; return "<button class='prod" + (bad ? " down" : "") + "' data-say='" + esc("Check on " + p.name + " and fix what needs work") + "' title='" + esc(p.what || "") + "'><span class='dot " + (!p.url ? "" : !h ? "warn" : bad ? "bad" : "ok") + "'></span><span class='n'>" + esc(p.name) + "</span><span class='w'>" + (!p.url ? "no site" : !h ? "checking" : bad ? "down" : h.ms > 1500 ? "slow" : "up") + "</span></button>"; }).join("") || "<div class='quiet'>Loading</div>") + "</div>";
  bind($("side"));
}
function draw() {
  const all = items(), run = all.filter(x => x.status === "running" || x.status === "queued"), seen = {}, done = all.filter(x => x.status === "done" || x.status === "failed").filter(x => { if (x.status !== "failed") return true; const k = String(x.text || "").trim().toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; });
  const asks = S.confirms.map(c => "<article class='card ask'><div class='ch'><span class='dot warn'></span><div class='t'>" + esc(c.text) + "</div></div><div class='acts'><button class='b warn' data-yes='" + c.kind + ":" + c.id + "'>" + (c.kind === "rule" ? "Turn on" : "Approve") + "</button><button class='b' data-no='" + c.kind + ":" + c.id + "'>Not now</button></div></article>")
    .concat(S.needs.map(r => "<article class='card ask'><div class='ch'><span class='dot warn'></span><div class='t'>" + esc(r.text) + "</div><time>" + esc(ago(r.ts)) + "</time></div><div class='acts'><button class='b warn' data-doit='" + r.id + "'>Handle it</button><button class='b' data-handled='" + r.id + "'>Done</button></div></article>"))
    .concat(setupNeeds().map(n => "<article class='card ask'><div class='ch'><span class='dot warn'></span><div class='t'>" + esc(n.text) + "</div></div><div class='acts'><button class='b' data-open='" + n.go + "'>Open settings</button></div></article>"));
  let h = "<div class='inner'>";
  if (!asks.length && !run.length && !done.length) h += "<div class='hello'><h1>Tap the mic and say what you need.</h1><p>Wingman does it, in the background if it takes a while, and shows you the result here.</p></div>";
  if (asks.length) h += "<div class='sec'><b>Needs your OK</b></div>" + asks.join("");
  if (run.length) h += "<div class='sec'><b>Working now</b></div>" + run.map(card).join("");
  if (done.length) {
    h += "<div class='sec'><b>Done</b></div>" + done.slice(0, showAll ? 60 : 8).map(card).join("");
    if (!showAll && done.length > 8) h += "<button class='b more' id='moreBtn'>Show " + Math.min(52, done.length - 8) + " more</button>";
  }
  $("stream").innerHTML = h + "</div>"; bind($("stream")); drawSide();
}

// ---------- sheets: products, settings, one background run ----------
const KNOWN = [["railway", "https://mcp.railway.com", "Deploys, logs and variables for your apps"], ["vercel", "https://mcp.vercel.com", "Deployments, domains and logs"], ["supabase", "https://mcp.supabase.com/mcp", "Databases and edge functions"], ["stripe", "https://mcp.stripe.com", "Payments, customers and revenue"], ["linear", "https://mcp.linear.app/mcp", "Issues and projects"], ["notion", "https://mcp.notion.com/mcp", "Pages and databases"]];
const SETS = [["you", "About you"], ["projects", "Projects"], ["connections", "Connections"], ["voice", "Voice"], ["devices", "Devices"], ["rules", "Rules"], ["usage", "Usage"], ["history", "History"], ["audit", "Audit log"], ["changelog", "Changelog"], ["account", "Account"]];
function openSheet(kind, tab) { sheet = kind; if (tab) setTab = tab; $("sheetWrap").hidden = false; drawSheet(); loadSheet(); }
function closeSheet() { sheet = null; openQ = null; $("sheetWrap").hidden = true; }
const row = (dotc, title, sub, right) => "<div class='row'>" + (dotc != null ? "<span class='dot " + dotc + "'></span>" : "") + "<div class='t'>" + title + (sub ? "<small>" + sub + "</small>" : "") + "</div>" + (right || "") + "</div>";
function drawSheet() {
  if (!sheet) return;
  let h = "", title = "";
  const x = "<button class='icon' id='closeS' aria-label='Close'><svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round'><path d='M6 6l12 12M18 6L6 18'/></svg></button>";
  if (sheet === "run" && openQ) {
    const t = openQ; title = "Background run";
    h += "<div class='sb'><h3 class='sec'>" + esc(t.title) + "</h3><p class='note'>" + esc((t.project ? t.project + ", " : "") + t.status + ", started " + ago(t.ts) + " ago, " + t.log.length + " steps") + "</p>" +
      (t.log.length ? "<ul class='steps' style='margin-left:0'>" + t.log.map((s, i) => "<li class='" + (t.status === "running" && i === t.log.length - 1 ? "live" : "") + "'>" + esc(s.text) + "</li>").join("") + "</ul>" : "") +
      (t.result ? "<h3 class='sec'>Result</h3><div class='out' style='margin-left:0'>" + esc(t.result) + "</div>" : "") +
      (t.status === "queued" ? "<div class='acts' style='margin-left:0'><button class='b danger' data-cancel='" + t.id + "'>Cancel</button></div>" : "") + "</div>";
  } else if (sheet === "products") {
    title = "Products";
    h += "<div class='sb'><div class='list'>" + (S.products.slice().sort((a, b) => (a.health && !a.health.ok ? 0 : 1) - (b.health && !b.health.ok ? 0 : 1)).map(p => { const hh = p.health; return row(!p.url ? "" : !hh ? "warn" : hh.ok ? "ok" : "bad", esc(p.name), esc(p.what || host(p.url)), (hh ? "<span class='ms'>" + (hh.ok ? hh.ms + " ms" : hh.status ? "HTTP " + hh.status : "down") + "</span>" : "") + (p.url ? "<a class='b' href='" + esc(p.url) + "' target='_blank' rel='noopener'>Open</a>" : "") + "<button class='b' data-say='" + esc("Check on " + p.name + " and fix what needs work") + "'>Ask</button>"); }).join("") || row(null, "Loading")) + "</div><p class='note'>Checked every 2 minutes from the brain.</p></div>";
  } else {
    title = "Settings";
    h += "<nav class='seg'>" + SETS.map(([k, l]) => "<button data-set='" + k + "' aria-current='" + (setTab === k) + "'>" + l + "</button>").join("") + "</nav><div class='sb'>" + settings() + "</div>";
  }
  $("sheet").innerHTML = "<div class='sh'><h2>" + title + "</h2>" + x + "</div>" + h;
  $("closeS").onclick = closeSheet; bind($("sheet"));
}
function settings() {
  const c = S.conn; let h = "";
  if (setTab === "you") {
    const sem = S.memory.filter(m => m.layer === "semantic"), pro = S.memory.filter(m => m.layer === "procedural");
    h += "<form class='field' id='memForm'><input id='memT' placeholder='Something Wingman should know' required><button class='b pri'>Remember</button></form>";
    h += "<div class='list'>" + (sem.map(m => row(null, esc(m.body), "", "<button class='b' data-forget='" + m.id + "'>Forget</button>")).join("") || row(null, "Nothing yet.")) + "</div>";
    if (pro.length) h += "<h3 class='sec'>How you like things done</h3><div class='list'>" + pro.map(m => row(null, esc(m.body), "", "<button class='b' data-forget='" + m.id + "'>Forget</button>")).join("") + "</div>";
  } else if (setTab === "projects") {
    h += "<div class='list'>" + (S.projects.map(p => row(null, "<b>" + esc(p.name) + "</b>", esc(p.goal) + " Runs " + esc(p.schedule || "when you say") + ".", "<button class='b pri' data-run='" + esc(p.slug) + "'>Work on it</button><button class='b danger' data-delp='" + esc(p.slug) + "'>Delete</button>")).join("") || row(null, "No projects.", "Wingman works on these by itself, on their schedule.")) + "</div>";
    h += "<h3 class='sec'>New project</h3><form class='stack' id='newProj'><input id='pName' placeholder='Name' required><input id='pGoal' placeholder='What it should achieve' required><select id='pSched'><option value='daily 09:00'>Every day at 9:00</option><option value='weekdays 15:30'>Weekdays at 15:30</option><option value='weekly mon 09:00'>Mondays at 9:00</option><option value='manual'>Only when I say</option></select><button class='b pri'>Create project</button></form>";
  } else if (setTab === "connections") {
    if (!c) return "<p class='note'>Loading</p>";
    h += "<div class='list'>" + row(c.claude.ok ? "ok" : "bad", "Claude", esc(c.claude.ok ? "Signed in with your plan" : c.claude.error || "Off")) + row(c.tact.ok ? "ok" : "bad", "Tact", esc(c.tact.ok ? (c.tact.remote ? "Built in, plus tactmcp.com" : "Built in") + (c.tact.runs ? ", " + c.tact.runs + " runs learned from" : "") : (c.tact.error || "Not answering")), c.tact.ok ? "" : "<button class='b warn' data-signin='tact'>Sign in</button>");
    for (const k of c.connectors.filter(k => k.ready)) { const mm = c.mcps.find(m => m.name === k.name); h += row(!mm || mm.ok !== false ? "ok" : "bad", esc(k.name[0].toUpperCase() + k.name.slice(1)), esc((mm && mm.detail) || "Ready")); }
    h += c.mcps.filter(m => m.source === "app").map(m => row(m.ok === false ? "bad" : "ok", esc(m.name), esc((m.url || "") + (m.detail ? ", " + m.detail : "")), "<button class='b' data-signin='" + esc(m.name) + "'>Sign in</button><button class='b danger' data-rm='" + esc(m.name) + "'>Remove</button>")).join("") + "</div>";
    h += "<div class='acts' style='margin-left:0'><button class='b' id='testAll'>Test all</button></div>";
    const have = new Set(c.mcps.map(m => m.name)), more = KNOWN.filter(k => !have.has(k[0]));
    if (more.length) h += "<h3 class='sec'>Connect with one sign-in</h3><div class='list'>" + more.map(k => row(null, esc(k[0][0].toUpperCase() + k[0].slice(1)), esc(k[2]), "<button class='b pri' data-signin='" + k[0] + "' data-url='" + esc(k[1]) + "'>Connect</button>")).join("") + "</div>";
    h += "<h3 class='sec'>Add an MCP server</h3><form class='stack' id='mcpForm'><input id='mName' placeholder='Name' required><input id='mUrl' type='url' placeholder='https://' required><input id='mTok' type='password' placeholder='Token (leave empty to sign in instead)'><button class='b pri'>Connect</button><span class='note' id='mMsg'></span></form>";
  } else if (setTab === "voice") {
    h += "<div class='list'>" + row(c && c.transcription ? "ok" : "bad", "Speech to text", esc(c && c.transcription ? String(c.transcription) : "Off"), "<button class='b' id='micTest'>Test mic</button>") +
      row(null, "Speak replies", "A short spoken answer after you talk", "<input type='checkbox' class='sw' id='swSpeak'" + (speakOn ? " checked" : "") + ">") +
      row(null, "Listen for “Hey Wingman”", "While this page is open. iPad Safari often stops it; tapping always works.", "<input type='checkbox' class='sw' id='swWake'" + (localStorage.wingmanWake === "1" ? " checked" : "") + ">") + "</div>";
  } else if (setTab === "devices") {
    h += "<div class='list'>" + (S.devices.map(d => row(d.connected ? "ok" : "", esc(d.name === "ipad" ? "iPad" : d.name === "iphone" ? "iPhone" : d.name), (d.connected ? "Connected" : "Away") + (d.paired ? ", paired" : ", not paired") + (d.default ? ", default" : ""), (d.paired ? "" : "<button class='b' data-pair='" + esc(d.name) + "'>Pair</button>") + (d.default ? "" : "<button class='b' data-def='" + esc(d.name) + "'>Make default</button>"))).join("") || row(null, "No devices yet.")) + "</div>";
    h += "<h3 class='sec'>Autopilot</h3><div class='list'>" + row(null, "Background work", "Pause stops new background runs", "<button class='b' data-say='pause autopilot'>Pause</button><button class='b' data-say='resume autopilot'>Resume</button>") + "</div>";
  } else if (setTab === "rules") {
    h += "<div class='list'>" + (S.rules.map(r => row(null, esc(r.text), esc(r.effect), "<input type='checkbox' class='sw' data-rule='" + r.id + "'" + (r.active ? " checked" : "") + ">")).join("") || row(null, "No rules.", "Say “always ask me before …” or “never …”.")) + "</div>";
  } else if (setTab === "usage") {
    const n = S.numbers; if (!n) return "<p class='note'>Loading</p>";
    const u = n.usage_today || [], tot = u.reduce((a, x) => ({ t: a.t + (x.input || 0) + (x.output || 0), r: a.r + (x.requests || 0) }), { t: 0, r: 0 });
    h += "<div class='nums'><div><b>" + tot.r + "</b><small>model calls today</small></div><div><b>" + tot.t.toLocaleString() + "</b><small>tokens today</small></div><div><b>" + (n.last_eval ? Math.round(n.last_eval.passed / Math.max(1, n.last_eval.cases) * 100) + "%" : "n/a") + "</b><small>evals passing</small></div></div>";
    h += "<div class='list'><table>" + (u.map(x => "<tr><td>" + esc(x.provider + " " + x.model) + "</td><td>" + x.requests + " calls</td><td>" + ((x.input || 0) + (x.output || 0)).toLocaleString() + " tokens</td></tr>").join("") || "<tr><td>No model calls today.</td></tr>") + "</table></div>";
  } else if (setTab === "history") {
    h += "<div class='acts' style='margin:0 0 10px'><button class='b' id='clearQ'>Clear finished background runs</button></div><div class='list'><table>" + (S.tasks.map(t => "<tr><td style='white-space:nowrap;color:var(--dim)'>" + esc(ago(t.ts)) + "</td><td>" + esc(t.text) + "</td><td class='" + (t.ok === 0 ? "e" : "") + "'>" + esc(String(t.ok === 0 ? (t.error || "Failed") : (t.reply || (t.ok === 1 ? "Done" : "Working"))).slice(0, 240)) + "</td></tr>").join("") || "<tr><td>Nothing yet.</td></tr>") + "</table></div>";
  } else if (setTab === "audit") {
    h += "<div class='list'><table>" + S.audit.map(a => "<tr><td style='white-space:nowrap;color:var(--dim)'>" + esc(ago(a.ts)) + "</td><td>" + esc(a.actor) + "</td><td>" + esc(a.action) + "</td><td class='" + (/denied|fail/i.test(a.result || "") ? "e" : "") + "'>" + esc([a.why, a.result].filter(Boolean).join(": ")) + "</td></tr>").join("") + "</table></div>";
  } else if (setTab === "changelog") {
    h += "<div class='list'>" + (S.changelog.map(e => row(null, esc(e.text), esc(e.kind + ", " + ago(e.ts)), e.url ? "<a class='b' href='" + esc(e.url) + "' target='_blank' rel='noopener'>Open</a>" : "")).join("") || row(null, "No self-changes yet.", "The weekly review runs Sunday 04:00. Changes land only when evals and tests pass.")) + "</div>";
  } else if (setTab === "account") {
    h += "<div class='list'>" + row(null, "Signed in on this device", "With your owner token", "<button class='b danger' id='logout'>Sign out</button>") + "</div>";
  }
  return h;
}
async function loadSheet() {
  try {
    if (sheet === "products") S.products = await api("/v1/products");
    else if (sheet === "settings") {
      if (setTab === "you") S.memory = await api("/v1/memory");
      else if (setTab === "connections" || setTab === "voice") S.conn = await api("/v1/connections");
      else if (setTab === "rules") S.rules = await api("/v1/rules");
      else if (setTab === "usage") S.numbers = await api("/v1/numbers");
      else if (setTab === "history") S.tasks = await api("/v1/tasks?n=150");
      else if (setTab === "audit") S.audit = await api("/v1/audit?n=200");
      else if (setTab === "changelog") S.changelog = await api("/v1/changelog");
    }
    drawSheet();
  } catch (e) { mic.err = "Couldn't load: " + e.message; head(); }
}
async function openRun(id) { try { openQ = await api("/v1/queue/" + id); sheet = "run"; $("sheetWrap").hidden = false; drawSheet(); } catch (e) { mic.err = "Couldn't open run: " + e.message; head(); } }
$("scrim").onclick = closeSheet;
document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

function bind(root) {
  const on = (sel, fn) => root.querySelectorAll(sel).forEach(b => b.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); fn(b, ev); });
  root.querySelectorAll(".card[data-k]").forEach(c => c.onclick = () => { const k = c.dataset.k; if (expanded.has(k)) expanded.delete(k); else expanded.add(k); draw(); });
  on("[data-say]", b => { closeSheet(); send(b.dataset.say); });
  on("[data-copy]", b => { if (navigator.clipboard) navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Copied"; });
  on("[data-q]", b => openRun(Number(b.dataset.q)));
  on("[data-kill]", () => $("stopAll").click());
  on("[data-open]", b => openSheet("settings", b.dataset.open));
  on("[data-signin]", b => signIn(b.dataset.signin, b.dataset.url, b));
  on("[data-cancel]", b => api("/v1/queue/" + b.dataset.cancel + "/cancel", { method: "POST" }).then(() => { closeSheet(); return refreshQueue(); }).then(draw));
  on("[data-handled]", b => api("/v1/reports/" + b.dataset.handled, { method: "POST" }).then(refresh));
  on("[data-doit]", b => { const r = S.needs.find(x => String(x.id) === b.dataset.doit); api("/v1/reports/" + b.dataset.doit, { method: "POST" }).catch(() => {}); S.needs = S.needs.filter(x => x !== r); send("Handle this for me: " + (r ? r.text : "")); });
  on("[data-yes]", b => answer(b.dataset.yes, true)); on("[data-no]", b => answer(b.dataset.no, false));
  on("[data-run]", b => { b.disabled = true; b.textContent = "Starting"; api("/v1/projects/" + b.dataset.run + "/run", { method: "POST" }).then(r => { refreshQueue(); openRun(r.id); }).catch(e => { b.textContent = e.message; }); });
  on("[data-delp]", b => { if (confirm("Delete this project? Its schedule stops.")) api("/v1/projects/" + b.dataset.delp, { method: "DELETE" }).then(refresh); });
  on("[data-forget]", b => api("/v1/memory/" + b.dataset.forget, { method: "DELETE" }).then(loadSheet));
  on("[data-rm]", b => api("/v1/mcp/" + b.dataset.rm + "/remove", { method: "POST" }).then(loadSheet));
  on("[data-set]", b => { setTab = b.dataset.set; drawSheet(); loadSheet(); });
  on("[data-pair]", b => { b.textContent = "Tap Allow on the device"; api("/v1/devices/" + b.dataset.pair + "/pair", { method: "POST" }).then(refresh, refresh); });
  on("[data-def]", b => api("/v1/devices/default", { method: "POST", body: JSON.stringify({ name: b.dataset.def }) }).then(refresh));
  root.querySelectorAll("[data-rule]").forEach(x => x.onchange = () => api("/v1/rules/" + x.dataset.rule, { method: "POST", body: JSON.stringify({ active: x.checked }) }));
  const q = id => root.querySelector("#" + id);
  if (q("moreBtn")) q("moreBtn").onclick = () => { showAll = true; draw(); };
  if (q("clearQ")) q("clearQ").onclick = () => api("/v1/queue/clear", { method: "POST" }).then(refreshQueue).then(draw);
  if (q("testAll")) q("testAll").onclick = () => { q("testAll").textContent = "Testing"; api("/v1/connections?test=1").then(c => { S.conn = c; drawSheet(); }); };
  if (q("swSpeak")) q("swSpeak").onchange = e => { speakOn = e.target.checked; localStorage.wingmanVoice = speakOn ? "1" : "0"; };
  if (q("swWake")) q("swWake").onchange = e => { localStorage.wingmanWake = e.target.checked ? "1" : ""; if (e.target.checked) startWake(); else stopWake(); };
  if (q("micTest")) q("micTest").onclick = () => { closeSheet(); startRecording(); };
  if (q("logout")) q("logout").onclick = logout;
  if (q("memForm")) q("memForm").onsubmit = ev => { ev.preventDefault(); api("/v1/memory", { method: "POST", body: JSON.stringify({ text: q("memT").value, layer: "semantic" }) }).then(loadSheet); };
  if (q("newProj")) q("newProj").onsubmit = ev => { ev.preventDefault(); const name = q("pName").value.trim(); api("/v1/projects", { method: "POST", body: JSON.stringify({ slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name, goal: q("pGoal").value.trim(), metric: "progress", schedule: q("pSched").value }) }).then(refresh); };
  if (q("mcpForm")) q("mcpForm").onsubmit = ev => { ev.preventDefault(); q("mMsg").textContent = "Connecting";
    if (!q("mTok").value) { const nm = q("mName").value.toLowerCase().replace(/[^a-z0-9_-]/g, ""); return signIn(nm, q("mUrl").value, q("mMsg")); } api("/v1/mcp", { method: "POST", body: JSON.stringify({ name: q("mName").value, url: q("mUrl").value, token: q("mTok").value || undefined }) }).then(r => { q("mMsg").textContent = r.test.ok ? "Connected: " + (r.test.tools || []).length + " tools." : "Saved, but the test failed: " + r.test.error; }).catch(e => { q("mMsg").textContent = e.message; }); };
}
function signIn(name, url, el) {
  if (el) el.textContent = "Opening sign-in";
  api("/v1/oauth/" + name + "/start", { method: "POST", body: JSON.stringify(url ? { url } : {}) })
    .then(r => { if (r.url) location.href = r.url; else { if (el) el.textContent = "Connected"; refresh(); } })
    .catch(e => { if (el) el.textContent = e.message; else { mic.err = e.message; head(); } });
}
function answer(k, ok) { const [kind, id] = k.split(":"); if (ws) ws.send(JSON.stringify({ type: kind === "rule" ? "rule" : "confirm", id: kind === "rule" ? Number(id) : id, ok })); S.confirms = S.confirms.filter(c => !(c.kind === kind && String(c.id) === id)); draw(); head(); }

$("prodBtn").onclick = () => openSheet("products");
$("setBtn").onclick = () => openSheet("settings");
$("stopAll").onclick = () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); stopRecording(); api("/v1/kill", { method: "POST" }).then(() => { live.forEach(j => { if (j.status === "running") { j.status = "failed"; j.result = "Stopped"; } }); saveLive(); refresh(); }); };
$("ask").addEventListener("input", () => { $("send").disabled = !$("ask").value.trim(); });
$("askForm").onsubmit = ev => { ev.preventDefault(); const v = $("ask").value; $("ask").value = ""; $("send").disabled = true; send(v); };
$("orbBtn").onclick = () => { spoke = true; if (mr && mr.state === "recording") stopRecording(); else startRecording(); };

async function refreshQueue() { try { S.queue = await api("/v1/queue?n=40"); if (openQ) { openQ = await api("/v1/queue/" + openQ.id); drawSheet(); } } catch {} }
async function refresh() {
  try {
    const [rep, projects, devices, tasks] = await Promise.all([api("/v1/reports"), api("/v1/projects"), api("/v1/devices"), api("/v1/tasks?n=60")]);
    S.needs = rep.needs || []; S.done = rep.done || []; S.projects = projects; S.devices = devices; S.tasks = tasks;
    for (const j of live) if (j.status === "running" && Date.now() - j.ts > 300000) { j.status = "failed"; j.result = j.result || "No answer arrived."; }
    saveLive();
    await refreshQueue();
    const [conn, prods] = await Promise.all([api("/v1/connections").catch(() => S.conn), api("/v1/products").catch(() => S.products)]);
    S.conn = conn; S.products = prods;
    draw(); head(); if (sheet && sheet !== "run") drawSheet();
  } catch {}
}

// ---------- voice: record, the brain transcribes, every failure is shown ----------
let mr = null, mrStream = null, mrChunks = [], mrTimer = null, mrStart = 0, mrCtx = null, mrSpoke = false, mrQuiet = 0;
function micFail(msg) { mic.err = msg; mic.state = "idle"; mic.lvl = 0; stopTracks(); head(); }
const pickMime = () => ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/aac", "audio/ogg;codecs=opus"].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
function micErrText(e) {
  const n = e && e.name;
  if (n === "NotAllowedError" || n === "SecurityError") return "Microphone blocked. On iPad: Settings > Safari > Microphone > Allow (or Settings > Wingman), then reload.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "No microphone found on this device.";
  if (n === "NotReadableError" || n === "AbortError") return "The microphone is busy in another app. Close it and try again.";
  return "Couldn't start the microphone: " + ((e && (e.message || e.name)) || "unknown error");
}
async function startRecording() {
  mic.err = ""; stopWake();
  if (!window.isSecureContext) return micFail("The mic needs HTTPS. Open Wingman at its https:// address.");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return micFail("This browser has no microphone access. Update iPadOS or Safari.");
  if (!window.MediaRecorder) return micFail("This browser can't record audio. Update iPadOS or Safari.");
  try { mrStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { return micFail(micErrText(e)); }
  const mime = pickMime(); mrChunks = [];
  try { mr = mime ? new MediaRecorder(mrStream, { mimeType: mime }) : new MediaRecorder(mrStream); }
  catch (e) { return micFail("Couldn't start recording: " + e.message); }
  mr.ondataavailable = ev => { if (ev.data && ev.data.size) mrChunks.push(ev.data); };
  mr.onerror = ev => { micFail("Recording failed: " + ((ev.error && ev.error.message) || "unknown")); cleanupRec(); };
  mr.onstop = () => upload(new Blob(mrChunks, { type: (mr && mr.mimeType) || mime || "audio/webm" }));
  mr.start(250); mrStart = Date.now(); mrSpoke = false; mrQuiet = 0; mic.state = "rec";
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  closeSheet(); head();
  try {
    mrCtx = new (window.AudioContext || window.webkitAudioContext)(); const an = mrCtx.createAnalyser(); an.fftSize = 512;
    mrCtx.createMediaStreamSource(mrStream).connect(an); const buf = new Uint8Array(an.fftSize);
    mrTimer = setInterval(() => {
      an.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      mic.lvl = Math.min(1, peak / 60);
      if (mic.lvl > 0.12) { mrSpoke = true; mrQuiet = 0; } else if (mrSpoke) mrQuiet += 100;
      if ((mrSpoke && mrQuiet > 1600) || Date.now() - mrStart > 120000) stopRecording();
    }, 100);
  } catch {}
}
function stopTracks() { if (mrStream) mrStream.getTracks().forEach(t => t.stop()); mrStream = null; }
function cleanupRec() { clearInterval(mrTimer); mrTimer = null; mic.lvl = 0; if (mrCtx) { mrCtx.close().catch(() => {}); mrCtx = null; } stopTracks(); }
function stopRecording() { if (mr && mr.state !== "inactive") { try { mr.stop(); } catch (e) { micFail("Couldn't stop recording: " + e.message); } } cleanupRec(); }
async function upload(blob) {
  mr = null;
  if (!mrSpoke && blob.size < 2000) return micFail("I didn't hear anything. Check the mic isn't muted.");
  mic.state = "stt"; head();
  try {
    const r = await fetch("/v1/transcribe", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": blob.type || "audio/webm" }, body: blob });
    const j = await r.json().catch(() => ({ error: "Bad reply from the brain (" + r.status + ")" }));
    if (!r.ok) return micFail(j.error || ("Transcription failed (" + r.status + ")"));
    if (!j.text) return micFail("Nothing recognisable in that recording.");
    mic.state = "idle"; send(j.text);
    if (localStorage.wingmanWake === "1") setTimeout(startWake, 800);
  } catch (e) { micFail("Couldn't reach Wingman to transcribe: " + e.message); }
}
// Optional wake word through the browser speech engine. It only starts a recording; it never transcribes.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function startWake() {
  if (!SR) { localStorage.wingmanWake = ""; return micFail("“Hey Wingman” needs the browser speech engine, which this browser lacks. Tap the mic instead."); }
  stopWake(); rec = new SR(); rec.lang = navigator.language || "en-US"; rec.interimResults = true; rec.continuous = true;
  rec.onresult = ev => { let t = ""; for (let i = ev.resultIndex; i < ev.results.length; i++) t += ev.results[i][0].transcript; if (/(hey|hi|ok|okay)[ ,]*wing ?man/i.test(t)) { stopWake(); startRecording(); } };
  rec.onerror = ev => { if (ev.error === "no-speech" || ev.error === "aborted") return; micFail("“Hey Wingman” stopped: " + ev.error); };
  rec.onend = () => { if (rec && localStorage.wingmanWake === "1" && !(mr && mr.state === "recording")) setTimeout(() => { try { if (rec) rec.start(); } catch {} }, 400); };
  try { rec.start(); } catch (e) { micFail("“Hey Wingman” couldn't start: " + e.message); }
}
function stopWake() { const r = rec; rec = null; if (r) { r.onend = null; try { r.stop(); } catch {} } }
document.addEventListener("keydown", ev => { if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.code === "Space") { ev.preventDefault(); if (mr && mr.state === "recording") stopRecording(); else startRecording(); } });

function logout() { localStorage.removeItem("wingmanToken"); token = ""; try { if (ws) ws.close(); } catch {} location.reload(); }
$("loginForm").onsubmit = ev => { ev.preventDefault(); token = $("tok").value.trim(); boot(); };
function boot() {
  if (!token) { $("login").hidden = false; $("appUi").hidden = true; return; }
  localStorage.wingmanToken = token;
  $("login").hidden = true; $("appUi").hidden = false;
  draw(); head(); connect();
  setInterval(() => { if (runningCount()) draw(); }, 5000);
  setInterval(refresh, 30000);
  setInterval(() => { if (S.queue.some(q => q.status === "running" || q.status === "queued")) refreshQueue().then(soon); }, 4000);
  if (localStorage.wingmanWake === "1") startWake();
  if (signedInTo) { $("sub").textContent = "Signed in to " + signedInTo + "."; }
}
boot();
})();
</script></body></html>`;

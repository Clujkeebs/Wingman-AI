import { HORIZON } from "./horizon.js";
// The Wingman console in any browser (iPad Safari, Add to Home Screen). One living presence you tap
// to talk to, one stream of what Wingman is doing, what needs you and what it finished. Products and
// Settings open as sheets. Static page with no secrets in it; the owner token is entered once and kept
// in localStorage. Talks to /v1/dot over WebSocket and the /v1 API.

export const MANIFEST = JSON.stringify({
  name: "Wingman", short_name: "Wingman", start_url: "/app", display: "standalone",
  background_color: "#0B0E14", theme_color: "#0B0E14",
  icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }, { src: "/icon-180.png", sizes: "180x180", type: "image/png" }, { src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
});

export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><radialGradient id="g" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#FFE6BC"/><stop offset=".42" stop-color="#FFB45E"/><stop offset="1" stop-color="#FF7448"/></radialGradient></defs><rect width="512" height="512" fill="#0B0E14"/><circle cx="256" cy="256" r="196" fill="#FF7448" opacity=".10"/><circle cx="256" cy="256" r="148" fill="url(#g)"/></svg>`;

export const CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' wss: ws:; img-src 'self' data:; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const APP_HTML = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Wingman">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#0B0E14">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon-180.png">
<title>Wingman: talk to your agent</title>
<meta name="description" content="Talk to Wingman, your own agent. Say what you need and it does the work, shows each step while it runs, and tells you when it's done.">
<style>
:root{--bg:#0B0E14;--s1:#121722;--s2:#1A2030;--s3:#222a3d;--line:#242B3B;--ink:#EEF1F6;--mid:#B9C1CE;--dim:#8A93A5;
--sun:#FFB45E;--sun2:#FF7448;--ok:#5BD69A;--warn:#F2C14E;--bad:#FF7B7B;
--ui:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,system-ui,sans-serif;
--disp:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",Roboto,system-ui,sans-serif}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;height:100%;background:var(--bg);color:var(--ink);font:17px/1.5 var(--ui);-webkit-text-size-adjust:100%;-webkit-font-smoothing:antialiased}
body{overflow:hidden}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer;touch-action:manipulation;border:0;background:none;padding:0}
a{color:var(--sun)}
:focus-visible{outline:2px solid var(--sun);outline-offset:3px}
[hidden]{display:none!important}
h1,h2,h3{font-family:var(--disp);margin:0;font-weight:600;letter-spacing:-.02em}

.shell{display:flex;flex-direction:column;height:100dvh;height:100vh;height:100dvh}
.top{display:flex;align-items:center;gap:10px;padding:calc(8px + env(safe-area-inset-top)) 16px 8px;min-height:56px}
.top .name{font:600 19px/1 var(--disp);letter-spacing:-.02em}
.top .state{color:var(--dim);font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.top .sp{flex:1}
.lamp{width:9px;height:9px;border-radius:50%;background:var(--dim);flex:none}
.lamp.on{background:var(--sun);box-shadow:0 0 0 4px rgba(255,180,94,.18)}
.lamp.off{background:var(--bad)}
.icon{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;color:var(--mid);flex:none}
.icon:active{background:var(--s2)}
.icon svg{width:22px;height:22px}

.chat{flex:1;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.thread{max-width:720px;margin:0 auto;padding:12px 18px 28px;display:flex;flex-direction:column;gap:18px;min-height:100%}
.thread.empty{justify-content:center;align-items:center;text-align:center}
.hello h1{font-size:34px;line-height:1.1}
.hello p{color:var(--dim);margin:10px auto 0;max-width:30ch}

.me{align-self:flex-end;max-width:82%;background:var(--s2);border-radius:22px 22px 6px 22px;padding:10px 16px;white-space:pre-wrap;overflow-wrap:anywhere}
.wm{align-self:stretch;display:grid;grid-template-columns:22px minmax(0,1fr);gap:10px;align-items:start}
.wm .av{width:14px;height:14px;border-radius:50%;margin:6px 0 0 4px;background:radial-gradient(circle at 38% 34%,#FFE2B0,var(--sun) 40%,var(--sun2) 90%)}
.wm .body{min-width:0;overflow-wrap:anywhere}
.wm .say{white-space:pre-wrap}
.wm.fail .say::before{content:"Didn\\2019t work. ";color:var(--bad);font-weight:600}
.wm .meta{color:var(--dim);font-size:14px;margin-top:6px;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center}
.wm .step{color:var(--mid);background:linear-gradient(90deg,var(--mid) 0%,#fff 50%,var(--mid) 100%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:sheen 2.2s linear infinite}
@keyframes sheen{from{background-position:200% 0}to{background-position:0 0}}
.wm .tag{font-size:13px;color:var(--dim)}
.links{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.links a{font-size:14px;text-decoration:none;color:var(--ink);background:var(--s1);border:1px solid var(--line);border-radius:999px;padding:6px 12px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.btn{min-height:44px;padding:0 18px;border-radius:999px;background:var(--s2);color:var(--ink);font-weight:500;font-size:16px}
.btn:active{background:var(--s3)}
.btn.pri{background:var(--ink);color:#0B0E14}
.btn.stop{color:var(--bad)}
.btn.small{min-height:36px;padding:0 14px;font-size:15px}
.ask{border:1px solid rgba(242,193,78,.45);background:rgba(242,193,78,.06);border-radius:18px;padding:14px 16px}

.dock{padding:6px 16px calc(14px + env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:center;gap:8px}
.typing{width:100%;max-width:720px;display:flex;gap:8px}
.typing input{flex:1;min-width:0;min-height:48px;border-radius:24px;border:1px solid var(--line);background:var(--s1);padding:0 18px;outline:none}
.typing input:focus{border-color:#3a4560}
.typing .go{width:48px;height:48px;border-radius:50%;background:var(--ink);color:#0B0E14;display:grid;place-items:center;flex:none}
.typing .go:disabled{background:var(--s2);color:var(--dim)}
.typing .go svg{width:22px;height:22px}
.row{display:flex;align-items:center;justify-content:center;gap:28px;width:100%}
.side{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;color:var(--mid);background:var(--s1)}
.side:active{background:var(--s2)}
.side svg{width:22px;height:22px}
.side.ghost{visibility:hidden}
.orb{--lvl:0;position:relative;width:84px;height:84px;border-radius:50%;flex:none;color:#2A1406;display:grid;place-items:center;
background:radial-gradient(circle at 36% 30%,#FFE6BC 0%,var(--sun) 38%,var(--sun2) 88%);box-shadow:0 6px 18px rgba(255,116,72,.28),inset 0 -5px 12px rgba(150,45,10,.22);transition:transform .15s}
.orb:active{transform:scale(.96)}
.orb svg{width:30px;height:30px;position:relative}
.orb::before{content:"";position:absolute;inset:-10px;border-radius:50%;border:2px solid rgba(255,180,94,.55);opacity:0;transform:scale(calc(1 + var(--lvl) * .35))}
.orb.rec::before{opacity:1}
.orb.rec{background:radial-gradient(circle at 36% 30%,#FFF1DA 0%,#FFC27A 40%,var(--sun2) 92%)}
.orb.busy{animation:breathe 1.4s ease-in-out infinite}
@keyframes breathe{50%{transform:scale(.93);opacity:.8}}
.hint{min-height:22px;font-size:15px;color:var(--dim);text-align:center;max-width:620px}
.hint.err{color:var(--bad)}
.empty-dock .orb{width:112px;height:112px}
.empty-dock .orb svg{width:38px;height:38px}

.login{height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:24px;text-align:center}
.login p{color:var(--dim);margin:0;max-width:34ch}
.login form{display:flex;gap:8px;width:100%;max-width:420px}
.login input{flex:1;min-width:0;min-height:50px;border-radius:25px;border:1px solid var(--line);background:var(--s1);padding:0 18px}

.scrim{position:fixed;inset:0;background:rgba(3,5,9,.6);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
.sheet{position:fixed;left:50%;transform:translateX(-50%);bottom:0;width:min(760px,100%);max-height:92dvh;background:var(--s1);border-radius:22px 22px 0 0;display:flex;flex-direction:column;padding-bottom:env(safe-area-inset-bottom);box-shadow:0 -20px 60px rgba(0,0,0,.5)}
.sh{flex:none;display:flex;align-items:center;gap:8px;padding:14px 12px 6px 22px}
.sh h2{font-size:22px;flex:1}
.tabs{flex:none;display:flex;gap:6px;overflow-x:auto;padding:6px 18px 12px;scrollbar-width:none}
.tabs::-webkit-scrollbar{display:none}
.tabs button{flex:none;min-height:38px;padding:0 14px;border-radius:999px;color:var(--mid);background:var(--s2);font-size:15px}
.tabs button[aria-current=true]{background:var(--ink);color:#0B0E14}
.sb{overflow-y:auto;padding:4px 18px 24px}
.group{background:var(--s2);border-radius:16px;overflow:hidden;margin-bottom:18px}
.item{display:flex;align-items:center;gap:12px;padding:12px 14px;min-height:52px;border-top:1px solid var(--line)}
.item:first-child{border-top:0}
.item .t{flex:1;min-width:0;overflow-wrap:anywhere}
.item small{display:block;color:var(--dim);font-size:14px;line-height:1.35;margin-top:2px}
.item .r{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;flex:none}
.dot{width:9px;height:9px;border-radius:50%;flex:none;background:var(--dim)}
.dot.ok{background:var(--ok)}.dot.bad{background:var(--bad)}.dot.warn{background:var(--warn)}
.lbl{color:var(--dim);font-size:14px;margin:2px 4px 8px}
.form{display:flex;flex-direction:column;gap:8px;margin-bottom:18px}
.form .line{display:flex;gap:8px}
.form input,.form select{min-height:46px;border-radius:12px;border:1px solid var(--line);background:var(--bg);padding:0 14px;flex:1;min-width:0}
.sw{appearance:none;-webkit-appearance:none;width:51px;height:31px;border-radius:16px;background:var(--s3);position:relative;flex:none;cursor:pointer;transition:background .2s}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:27px;height:27px;border-radius:50%;background:#fff;transition:transform .2s}
.sw:checked{background:var(--ok)}.sw:checked::after{transform:translateX(20px)}
.steps{margin:6px 0 0;padding-left:18px;color:var(--mid);font-size:15px}
.note{color:var(--dim);font-size:15px}
table{width:100%;border-collapse:collapse;font-size:14px}td{padding:8px 10px;border-top:1px solid var(--line);vertical-align:top}
.nums{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:18px}.nums div{background:var(--s2);border-radius:14px;padding:12px}.nums b{display:block;font:600 22px var(--disp)}.nums small{color:var(--dim);font-size:13px}
@media (min-width:900px){.thread{padding-top:28px}.sheet{bottom:auto;top:50%;transform:translate(-50%,-50%);border-radius:22px;max-height:84dvh}}
.top,.thread,.dock{width:100%;max-width:1000px;margin:auto}
.top{padding-inline:24px;min-height:70px}
.name{display:flex;align-items:center;gap:10px}
.name svg{width:30px;color:var(--sun)}
.lamp{background:var(--ok);width:7px;height:7px;margin-left:10px}
.top .state,.hint{font-size:13px}
.thread.empty{display:block;text-align:left;padding-top:6px}
.hero{isolation:isolate;position:relative;overflow:hidden;border-radius:22px;padding:0 5%;display:flex;flex-direction:column;justify-content:center;height:clamp(206px,26vw,268px)}
.horizon{position:absolute;z-index:-1;right:0;top:0;height:100%;width:auto;aspect-ratio:3.75}
.hero h1,.login h1{font:normal clamp(36px,5vw,62px)/1.1 Georgia,serif;letter-spacing:-.04em}
.eyebrow,.runhead{font:600 12px/1.4 ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--sun)}
.hero h1{margin:10px 0 18px}
.systems{display:flex;gap:18px;font-size:14px;color:#e3e5ed}
.systems button,.runhead button{min-height:34px}
.systems button:hover,.runhead button:hover,.icon:hover{color:var(--sun)}
.runhead{display:flex;align-items:center;justify-content:space-between;color:var(--dim);margin:22px 4px 4px}
.runhead button{font:500 14px var(--ui);letter-spacing:0;color:var(--mid)}
.runline{display:flex;gap:15px;align-items:center;padding:15px 6px;border-bottom:1px solid var(--line)}
.runline:hover{background:var(--s1)}
.runline>button:first-child{flex:1;min-width:0;display:flex;align-items:center;gap:16px;text-align:left}
.runtext{min-width:0;flex:1}
.runtext span,.runtext strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.runtext strong{font-weight:550;font-size:16px}
.runtext span,.runline time,.quiet{font-size:14px;color:var(--dim)}
.mark{border:1px solid var(--line);border-radius:50%;width:36px;height:36px;display:grid;place-items:center;flex:none;color:var(--sun)}
.mark.done{color:var(--ok)}.mark.failed{color:var(--bad)}
.mark.running{border-top-color:var(--sun);animation:spin 2s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.dock{padding-top:10px}
.typing{max-width:820px;background:var(--s1);border:1px solid #343e52;padding:8px;border-radius:32px;align-items:center}
.typing:focus-within{border-color:var(--sun)}
.typing input{border:0;background:none;padding-inline:12px}
.typing .go:disabled,.side.ghost{display:none}
.typing .orb,.empty-dock .typing .orb{width:50px;height:50px}
.typing .orb svg,.empty-dock .typing .orb svg{width:23px;height:23px}
.side{color:var(--bad);width:40px;flex:none}
.hint{min-height:18px}
.thread:not(.empty){max-width:800px}
.homeOnly{display:none}
.login{position:relative;isolation:isolate;overflow:hidden}
.login .horizon{height:auto;width:max(100%,880px);top:0;right:-8%}
@media(max-width:720px){
.top{padding-inline:12px;gap:5px;min-height:60px}
.top .name{font-size:17px;gap:6px}
.top .state{font-size:12px}
.thread.empty{padding-inline:12px}
.hero{height:212px;padding:18px;background:#11192b}
.hero .horizon{right:-86px;opacity:.86}
.hero:before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#0d1423ee,transparent 99%);z-index:-1}
.hero h1{font-size:34px;max-width:7em}
.systems{font-size:13px;gap:12px}
.runline>button:first-child{gap:10px}
.runline time{display:none}
.dock{padding-inline:10px}
.typing{gap:3px}
}
@media(max-height:520px){.hero{height:160px}.hint:empty{display:none}.top{min-height:48px;padding-block:2px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head><body>

<section class="login" id="login" hidden>${HORIZON.replaceAll('id="', 'id="login-').replaceAll('url(#', 'url(#login-')}
  <div class="orb" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></div>
  <h1>Wingman</h1>
  <p>Open Wingman from your sign-in link once. Or paste your owner key here. It stays on this device.</p>
  <form id="loginForm"><label for="tok" hidden>Owner key</label><input id="tok" type="password" autocomplete="current-password" placeholder="Owner key" required><button class="btn pri">Sign in</button></form>
</section>

<div class="shell" id="appUi" hidden><template id="art">${HORIZON}</template>
  <header class="top">
    <button class="name" id="home" aria-label="Home"><svg viewBox="0 0 36 26" fill="currentColor"><path d="M0 2h9l8 13L24 2h12L18 25zm22 20L34 7l-4 13z"/></svg>Wingman</button><i class="lamp" id="lamp"></i><span class="state" id="status" aria-live="polite"></span>
    <span class="sp"></span>
    <button class="icon" id="back" aria-label="Return to conversation" hidden><svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linejoin="round"><path d="M4 18V6q0-2 2-2h12q2 0 2 2v10q0 2-2 2H9l-5 3z"/></svg></button>
    <button class="icon" id="runs" aria-label="Background runs"><svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round"><path d="M2 12h5l3-8 4 16 3-8h5"/></svg></button>
    <button class="icon" id="newBtn" aria-label="New conversation" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>
    <button class="icon" id="setBtn" aria-label="Settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button>
  </header>
  <main class="chat" id="chat" aria-live="polite"><div class="thread" id="thread"></div></main>
  <footer class="dock" id="dock">
    <form class="typing" id="typeForm"><label for="ask" hidden>Message Wingman</label><input id="ask" autocomplete="off" enterkeyhint="send" placeholder="Give Wingman a task…"><button class="go" id="send" disabled aria-label="Send"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>
      <button type="button" class="orb" id="orbBtn" aria-label="Talk to Wingman"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
      <button type="button" class="side" id="stopAll" aria-label="Stop everything Wingman is doing"><svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2"/></svg></button>
    </form>
    <div class="hint" id="hint">Tap and talk</div>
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
const S = { confirms: [], queue: [], tasks: [], products: [], conn: null, memory: [], numbers: null, audit: [], changelog: [], rules: [], devices: [] };
// The conversation on this device, oldest first. Nothing else lands here.
let chat = []; try { chat = JSON.parse(localStorage.wingmanChat || "[]"); } catch {}
if (!Array.isArray(chat)) chat = [];
localStorage.removeItem("wingmanLive");
let sheet = null, setTab = "connections", openQ = null;
const mic = { state: "idle", err: "", lvl: 0 };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = ts => { const s = (Date.now() - ts) / 1000; return s < 45 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" }); };
const since = ts => { const x = Math.max(0, Math.round((Date.now() - ts) / 1000)); return x < 60 ? x + "s" : x < 3600 ? Math.floor(x / 60) + "m " + (x % 60) + "s" : Math.floor(x / 3600) + "h"; };
const host = u => String(u || "").replace(/^https?:[/][/]/, "").replace(/[/].*$/, "");
const save = () => { chat = chat.slice(-60); localStorage.wingmanChat = JSON.stringify(chat); };
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { authorization: "Bearer " + token, "content-type": "application/json", ...(opts.headers || {}) } });
  if (r.status === 401) { logout(); throw new Error("Your key was rejected. Sign in again."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
  return j;
}
let speakOn = localStorage.wingmanVoice !== "0", spoke = false;
function speak(t) { if (!speakOn || !spoke || !t || !("speechSynthesis" in window)) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(String(t).slice(0, 300)); u.rate = 1.05; speechSynthesis.speak(u); }

// ---------- header, mic and hint ----------
let lvlS = 0, raf = 0;
function frame() { lvlS += (mic.lvl - lvlS) * 0.35; $("orbBtn").style.setProperty("--lvl", lvlS.toFixed(3)); raf = mic.state === "rec" ? requestAnimationFrame(frame) : 0; }
let home = true;
const working = () => chat.filter(m => m.status === "running" && !m.qid).length + S.queue.filter(q => q.status === "running").length;
function head() {
  const n = working(), asks = S.confirms.length;
  const online = ws && ws.readyState === 1;
  let st = !online ? "Reconnecting" : n ? (n > 1 ? "Working on " + n + " things" : "Working") : asks ? "Needs your OK" : S.queue.some(active) ? "Waiting" : "Online";
  $("back").hidden = !home || !chat.length;
  $("status").textContent = st;
  $("lamp").className = "lamp" + (!online ? " off" : n || mic.state !== "idle" ? " on" : "");
  const o = $("orbBtn");
  o.className = "orb" + (mic.state === "rec" ? " rec" : mic.state === "stt" ? " busy" : "");
  o.setAttribute("aria-label", mic.state === "rec" ? "Stop and send" : "Talk to Wingman");
  if (mic.state === "rec" && !raf) raf = requestAnimationFrame(frame);
  const h = mic.err ? mic.err : mic.state === "rec" ? "Listening. Tap when you're done" : mic.state === "stt" ? "Writing down what you said" : n ? "" : home ? "Tap the mic to talk" : "";
  $("hint").textContent = h; $("hint").className = "hint" + (mic.err ? " err" : "");
  $("stopAll").classList.toggle("ghost", !n && mic.state !== "rec");
  $("newBtn").hidden = home || !chat.length || n > 0;
  $("dock").classList.toggle("empty-dock", !chat.length && !asks && !needsSetup().length);
}

// ---------- live connection ----------
function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/v1/dot?token=" + encodeURIComponent(token));
  ws.onopen = () => { retry = 0; refresh(); head(); };
  ws.onclose = () => { head(); setTimeout(connect, Math.min(15000, 500 * 2 ** retry++)); };
  ws.onmessage = m => { let e; try { e = JSON.parse(m.data); } catch { return; } onEvent(e); };
}
function onEvent(e) {
  const j = chat.find(m => !m.qid && m.status === "running" && ((e.ref && m.id === e.ref) || (e.task && m.task === e.task)));
  if (e.type === "ack" && j) { j.task = e.task; save(); return; }
  if (e.type === "result" && j) return onEvent({ ...e, type:"done", ok: !e.error && e.ok, say: e.error || e.say, ms:e.doneMs });
  if (e.type === "status" && e.state === "working" && j) { j.steps.push(e.text); patch(j); return; }
  if (e.type === "delta") { if (j) { j.result = (j.result || "") + e.text; patch(j); } return; }
  else if (e.type === "step") {
    if (e.phase === "quiet") return;
    if (e.qid) { const q = S.queue.find(x => x.id === e.qid); if (q) { q.last_step = e.text; q.status = "running"; } if (e.phase !== "doing" && openQ && openQ.id === e.qid) { openQ.log.push({ ts: Date.now(), text: e.text }); drawSheet(); } }
    else if (j) { const before = j.steps || []; j.steps = (e.phase === "done" && j.doing ? before.slice(0, -1) : before).concat(e.text).slice(-30); j.doing = e.phase === "doing"; patch(j); return; }
    soon();
  }
  else if (e.type === "done") { if (j) { j.result = e.say || j.result || "Done."; j.status = e.ok === false ? "failed" : "done"; j.ms = e.ms; save(); speak(e.say); soon(); } if (e.lane === "control") refresh(); else refreshQueue().then(soon); }
  else if (e.type === "speak") speak(e.text);
  else if (e.type === "confirm") { home = false; S.confirms.push({ kind: "confirm", id: e.id, text: e.text }); speak("I need your OK: " + e.text); soon(); }
  else if (e.type === "rule-proposed") { home = false; S.confirms.push({ kind: "rule", id: e.id, text: "Make this a rule: " + e.text }); soon(); }
  head();
}
// A running reply changes many times a second: update its text in place so its buttons stay put under your finger.
function patch(m) {
  const el = m && $("m" + m.id); if (!el) return soon();
  const say = el.querySelector(".say.live"), step = el.querySelector(".step");
  if (say) { say.hidden = !m.result; say.textContent = m.result || ""; }
  if (step) step.textContent = (m.steps || []).slice(-1)[0] || "Working on it";
  const c = $("chat"); if (c.scrollHeight - c.scrollTop - c.clientHeight < 160) c.scrollTop = c.scrollHeight;
}
let soonT; function soon() { clearTimeout(soonT); soonT = setTimeout(() => { draw(); head(); }, 60); }

function send(text) {
  text = String(text || "").trim(); if (!text) return;
  mic.err = "";
  home = false;
  const ref = crypto.randomUUID?.() || Date.now() + "-" + Math.random();
  chat.push({ id: ref, ts: Date.now(), text, steps: [], result: "", status: "running" }); save();
  draw(true); head();
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "say", text, ref }));
  else api("/v1/say?json=1", { method: "POST", body: JSON.stringify({ text, ref }) }).then(r => onEvent({ type: "done", ref, ...r, ms: r.doneMs })).catch(err => onEvent({ type: "done", ref, say: "I couldn't reach the brain: " + err.message, ok: false }));
}

// ---------- the conversation ----------
// Background runs show up only when one of your own messages started them.
const mine = q => chat.some(m => m.qid === q.id || (q.parentTask && m.task === q.parentTask));
function syncBackground() {
  for (const q of S.queue) {
    if (!mine(q)) continue;
    let m = chat.find(x => x.qid === q.id);
    if (!m) { m = { id: Date.now() + q.id, qid: q.id, ts: q.ts, bg: true, text: q.title, steps: [], result: "", status: "running" }; chat.push(m); chat.sort((a, b) => a.ts - b.ts); }
    m.status = q.status === "done" ? "done" : q.status === "running" || q.status === "queued" ? "running" : "failed";
    m.step = q.last_step || (q.status === "queued" ? "Waiting for a free slot" : "");
    m.result = q.status === "cancelled" ? "Stopped." : q.result || "";
  }
  save();
}
function needsSetup() {
  const c = S.conn, out = [];
  if (c && !c.hasModel && !c.claude.ok) out.push({ text: "Connect a model to run AI tasks.", go: "connections" });
  return out;
}
function links(t) { const seen = {}; return (String(t || "").match(new RegExp("https?:[/][/][^\\\\s)<>\\"']+", "g")) || []).map(u => u.replace(new RegExp("[.,;:]$"), "")).filter(u => !seen[u] && (seen[u] = 1)).slice(0, 4); }
function wm(inner, cls, id) { return "<div class='wm " + (cls || "") + "'" + (id ? " id='" + id + "'" : "") + "><i class='av'></i><div class='body'>" + inner + "</div></div>"; }
function bubble(m) {
  let h = m.bg ? "" : "<div class='me'>" + esc(m.text) + "</div>";
  if (m.status === "running") {
    const step = m.bg ? m.step : (m.steps || []).slice(-1)[0];
    h += wm((m.bg ? "<div class='tag'>In the background: " + esc(m.text) + "</div>" : "") +
      "<div class='say live'" + (m.result && !m.bg ? "" : " hidden") + ">" + esc(m.bg ? "" : m.result) + "</div>" +
      "<div class='meta'><span class='step'>" + esc(step || "Working on it") + "</span><span data-since='" + m.ts + "'>" + since(m.ts) + "</span></div>" +
      "<div class='acts'>" + (m.qid ? "<button class='btn small' data-q='" + m.qid + "'>Watch</button><button class='btn small stop' data-cancel='" + m.qid + "'>Stop</button>" : "<button class='btn small stop' data-kill='1'>Stop everything</button>") + "</div>", "", "m" + m.id);
  } else {
    const ls = links(m.result), fail = m.status === "failed";
    h += wm((m.bg ? "<div class='tag'>Finished in the background: " + esc(m.text) + "</div>" : "") +
      "<div class='say'>" + esc(m.result || (fail ? "That didn't finish." : "Done.")) + "</div>" +
      (ls.length ? "<div class='links'>" + ls.map(u => "<a href='" + esc(u) + "' target='_blank' rel='noopener'>" + esc(host(u)) + "</a>").join("") + "</div>" : "") +
      (fail && !m.bg ? "<div class='acts'><button class='btn small' data-say='" + esc(m.text) + "'>Try again</button></div>" : "") +
      (m.qid ? "<div class='acts'><button class='btn small' data-q='" + m.qid + "'>See every step</button></div>" : ""), fail ? "fail" : "");
  }
  return h;
}
const active = q => q.status === "running" || q.status === "queued";
function runRow(q) {
  const detail = q.status === "queued" ? (S.conn?.paused ? "Autopilot paused" : S.conn?.hasModel === false ? "Waiting for a model" : q.waiting === "device" && q.device ? "Waiting for " + (q.device === "ipad" ? "iPad" : q.device === "iphone" ? "iPhone" : q.device) : "Queued") :
    q.status === "running" ? q.last_step || "Working" : q.result || q.status;
  const icon = { done: "✓", failed: "!", cancelled: "–", queued: "…", running: "" };
  return "<div class='runline'><button data-q='" + q.id + "'><span class='mark " + esc(q.status) + "'>" + (icon[q.status] || "") +
    "</span><span class='runtext'><strong>" + esc(q.title) + "</strong><span>" + esc(detail) + "</span></span><time>" + ago(q.ts) + "</time></button>" +
    (active(q) ? "<button class='btn small stop' data-cancel='" + q.id + "'>Stop</button>" : "") + "</div>";
}
function homeView() {
  const now = new Date(), hour = now.getHours(), c = S.conn;
  const date = now.toLocaleDateString(undefined, {weekday:"long", month:"long", day:"numeric"});
  const devices = c?.devices || [], d = devices.find(d => d.default) || devices[0];
  const live = S.queue.filter(active), recent = S.queue.filter(q => !active(q)).slice(0,3);
  const rows = live.length ? live : recent;
  const last = chat.slice().reverse().find(m => !m.qid);
  const resume = last ? "<div class='runline'><button data-back><span class='mark'>↩</span><span class='runtext'><strong>" + esc(last.text) + "</strong><span>" + esc(last.result || "Return to conversation") + "</span></span><time>" + ago(last.ts) + "</time></button></div>" : "";
  return "<div class='hero'><div class='eyebrow'>" + esc(date) + "</div><h1>Good " +
    (hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening") + ".</h1><div class='systems'>" +
    (c ? "<button data-open='devices'>" + (d ? esc(d.name === "ipad" ? "iPad" : d.name === "iphone" ? "iPhone" : d.name) + (d.connected ? " online" : " offline") : "Pair device") +
    "</button><button data-say='" + (c.paused ? "resume autopilot" : "pause autopilot") + "'>" + (c.paused ? "Resume Autopilot" : "Pause Autopilot") + "</button>" : "") +
    "</div></div><div class='runhead'>" + (live.length ? "In progress · " + live.length : "Recent work") +
    "<button data-runs>View runs →</button></div>" + (rows.length || resume ? (live.length ? "" : resume) + rows.map(runRow).join("") :
    "<p class='quiet'>No background runs yet. Try “Work on my project” or check your <button data-open='connections'>connections →</button></p>");
}
let lastHtml = "";
function draw(scroll) {
  const el = $("chat"), atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  let h = "";
  const setup = needsSetup();
  if (home) h = homeView();
  else for (const m of chat) h += bubble(m);
  for (const n of setup) h += wm("<div class='ask'><div class='say'>" + esc(n.text) + "</div><div class='acts'><button class='btn pri small' data-open='" + n.go + "'>Fix it</button></div></div>");
  for (const c of S.confirms) h += wm("<div class='ask'><div class='say'>" + esc(c.text) + "</div><div class='acts'><button class='btn pri small' data-yes='" + c.kind + ":" + esc(c.id) + "'>Yes, do it</button><button class='btn small' data-no='" + c.kind + ":" + esc(c.id) + "'>No</button></div></div>");
  const t = $("thread"); if (h === lastHtml && !scroll) return; lastHtml = h;
  t.className = "thread" + (home ? " empty" : ""); t.innerHTML = h;
  if (home) t.querySelector(".hero").prepend($("art").content.cloneNode(true));
  bind(t);
  if (home && scroll) el.scrollTop = 0;
  if (!home && (scroll || atEnd)) el.scrollTop = el.scrollHeight;
}

// ---------- settings ----------
const TABS = [["connections", "Connections"], ["voice", "Voice"], ["you", "About you"], ["sites", "Your sites"], ["rules", "Rules"], ["devices", "Devices"], ["usage", "Usage"], ["history", "History"], ["account", "Account"]];
function openSheet(kind, tab) { sheet = kind; if (tab) setTab = tab; $("sheetWrap").hidden = false; drawSheet(); loadSheet(); }
function closeSheet() { sheet = null; openQ = null; $("sheetWrap").hidden = true; }
const item = (dot, title, sub, right) => "<div class='item'>" + (dot != null ? "<span class='dot " + dot + "'></span>" : "") + "<div class='t'>" + title + (sub ? "<small>" + sub + "</small>" : "") + "</div>" + (right ? "<div class='r'>" + right + "</div>" : "") + "</div>";
const group = rows => "<div class='group'>" + rows + "</div>";
function drawSheet() {
  if (!sheet) return;
  let h = "", title = "Settings";
  if (sheet === "runs") {
    title = "Background runs";
    h = "<div class='sb'>" + (S.queue.slice().sort((a,b) => Number(active(b)) - Number(active(a))).map(runRow).join("") || "No runs yet.") + "</div>";
  } else if (sheet === "run" && openQ) {
    const t = openQ; title = "Background run";
    h += "<button class='btn small' data-runs>← All runs</button>";
    h += "<div class='sb'><p class='lbl'>" + esc(t.title) + ". " + esc(t.status) + ", started " + ago(t.ts) + ", " + t.log.length + " steps</p>" +
      (t.log.length ? group(t.log.map(s => item(null, esc(s.text))).join("")) : "") +
      (t.result ? "<p class='lbl'>Result</p>" + group(item(null, esc(t.result))) : "") + "</div>";
  } else {
    h += "<nav class='tabs'>" + TABS.map(([k, l]) => "<button data-set='" + k + "' aria-current='" + (setTab === k) + "'>" + l + "</button>").join("") + "</nav><div class='sb'>" + settings() + "</div>";
  }
  $("sheet").innerHTML = "<div class='sh'><h2>" + title + "</h2><button class='icon' id='closeS' aria-label='Close'><svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round'><path d='M6 6l12 12M18 6L6 18'/></svg></button></div>" + h;
  $("closeS").onclick = closeSheet; bind($("sheet"));
}
function settings() {
  const c = S.conn; let h = "";
  if (setTab === "connections") {
    if (!c) return "<p class='note'>Loading</p>";
    h += group(item(c.claude.ok ? "ok" : "bad", "Claude", esc(c.claude.ok ? "Signed in with your plan" : c.claude.error || "Off")) +
      item(c.tact.ok ? (c.tact.remote ? "ok" : "warn") : "bad", "Tact", esc(c.tact.ok ? (c.tact.remote ? "Built in, and linked to tactmcp.com" : "Built in. Link your tactmcp.com account so Wingman uses your memories, skills and lessons.") : (c.tact.error || "Not answering")), c.tact.remote ? "" : "<button class='btn small pri' data-signin='tact'>Link</button>") +
      item(c.transcription ? "ok" : "bad", "Speech to text", esc(c.transcription ? String(c.transcription) : "Off")) +
      c.mcps.filter(m => m.source === "app").map(m => item(m.ok === false ? "bad" : "ok", esc(m.name), esc(m.detail || host(m.url)), "<button class='btn small' data-signin='" + esc(m.name) + "'>Sign in again</button><button class='btn small stop' data-rm='" + esc(m.name) + "'>Remove</button>")).join(""));
    const more = (S.services || []).filter(k => k.state === 'available' && k.how === 'page' && k.id !== 'tact');
    if (more.length) h += "<p class='lbl'>Connect with one sign-in, no keys</p>" + group(more.map(k => item(null, esc(k.name), esc(k.what), "<button class='btn small pri' data-signin='" + esc(k.id) + "'>Connect</button>")).join(""));
    h += "<p class='lbl'>Another MCP server</p><form class='form' id='mcpForm'><div class='line'><input id='mName' placeholder='Name' required><input id='mUrl' type='url' placeholder='https://' required></div><button class='btn'>Connect</button><span class='note' id='mMsg'></span></form>";
  } else if (setTab === "voice") {
    h += group(item(c && c.transcription ? "ok" : "bad", "Speech to text", esc(c && c.transcription ? "Runs on your brain, no key needed" : "Off"), "<button class='btn small' id='micTest'>Test</button>") +
      item(null, "Speak replies", "Wingman answers out loud after you talk to it", "<input type='checkbox' class='sw' id='swSpeak'" + (speakOn ? " checked" : "") + ">") +
      item(null, "Listen for “Hey Wingman”", "Only while this page is open. Tapping the orb always works.", "<input type='checkbox' class='sw' id='swWake'" + (localStorage.wingmanWake === "1" ? " checked" : "") + ">"));
  } else if (setTab === "you") {
    h += "<form class='form' id='memForm'><div class='line'><input id='memT' placeholder='Something Wingman should know about you' required><button class='btn pri'>Save</button></div></form>";
    h += group(S.memory.filter(m => m.layer !== "episodic").map(m => item(null, esc(m.body), "", "<button class='btn small' data-forget='" + m.id + "'>Forget</button>")).join("") || item(null, "Nothing saved yet."));
  } else if (setTab === "sites") {
    const ps = S.products.slice().sort((a, b) => (a.health && !a.health.ok ? 0 : 1) - (b.health && !b.health.ok ? 0 : 1));
    h += group(ps.map(p => { const x = p.health; return item(!p.url ? "" : !x ? "warn" : x.ok ? "ok" : "bad", esc(p.name), esc(p.url ? host(p.url) : "No site"), (p.url ? "<a class='btn small' href='" + esc(p.url) + "' target='_blank' rel='noopener'>Open</a>" : "") + "<button class='btn small stop' data-delprod='" + esc(p.name) + "'>Remove</button>"); }).join("") || item(null, "Loading"));
  } else if (setTab === "rules") {
    h += group(S.rules.map(r => item(null, esc(r.text), esc(r.effect), "<input type='checkbox' class='sw' data-rule='" + r.id + "'" + (r.active ? " checked" : "") + ">")).join("") || item(null, "No rules yet.", "Say “always ask me before …” and Wingman will offer to make it a rule."));
  } else if (setTab === "devices") {
    h += group(S.devices.map(d => item(d.connected ? "ok" : "", esc(d.name === "ipad" ? "iPad" : d.name === "iphone" ? "iPhone" : d.name), (d.connected ? "Connected" : "Away") + (d.paired ? ", paired" : ""), d.paired ? "" : "<button class='btn small' data-pair='" + esc(d.name) + "'>Pair</button>")).join("") || item(null, "No devices yet."));
    h += group(item(null, "Background work", "Pause stops new background runs", "<button class='btn small' data-say='pause autopilot'>Pause</button><button class='btn small' data-say='resume autopilot'>Resume</button>"));
  } else if (setTab === "usage") {
    const n = S.numbers; if (!n) return "<p class='note'>Loading</p>";
    const u = n.usage_today || [], tot = u.reduce((a, x) => ({ t: a.t + (x.input || 0) + (x.output || 0), r: a.r + (x.requests || 0) }), { t: 0, r: 0 });
    h += "<div class='nums'><div><b>" + tot.r + "</b><small>model calls today</small></div><div><b>" + tot.t.toLocaleString() + "</b><small>tokens today</small></div><div><b>" + (n.last_eval ? Math.round(n.last_eval.passed / Math.max(1, n.last_eval.cases) * 100) + "%" : "-") + "</b><small>self-checks passing</small></div></div>";
  } else if (setTab === "history") {
    h += "<p class='lbl'>Everything Wingman did, from every device</p>" + group(S.tasks.map(t => item(t.ok === 0 ? "bad" : t.ok === 1 ? "ok" : "warn", esc(t.text), esc(ago(t.ts) + (t.reply ? ": " + String(t.reply).slice(0, 160) : t.error ? ": " + String(t.error).slice(0, 160) : "")))).join("") || item(null, "Nothing yet."));
  } else if (setTab === "account") {
    h += group(item(null, "Notifications when Wingman is closed", "Add this page to the Home Screen, open it from there, then turn them on once", "<button class='btn small pri' id='pushOn'>Turn on</button>"));
    h += group(item(null, "This device is signed in", "With your owner key", "<button class='btn small stop' id='logout'>Sign out</button>") + item(null, "Clear this conversation", "Only on this device", "<button class='btn small' id='clearChat'>Clear</button>"));
  }
  return h;
}
async function loadSheet() {
  try {
    if (sheet !== "settings") return;
    if (setTab === "you") S.memory = await api("/v1/memory");
    else if (setTab === "connections" || setTab === "voice") { S.conn = await api("/v1/connections"); S.services = await api("/v1/services?v=2").catch(() => []); }
    else if (setTab === "sites") S.products = await api("/v1/products");
    else if (setTab === "rules") S.rules = await api("/v1/rules");
    else if (setTab === "devices") S.devices = await api("/v1/devices");
    else if (setTab === "usage") S.numbers = await api("/v1/numbers");
    else if (setTab === "history") S.tasks = await api("/v1/tasks?n=150");
    drawSheet();
  } catch (e) { mic.err = "Couldn't load: " + e.message; head(); }
}
async function openRun(id) { try { openQ = await api("/v1/queue/" + id); sheet = "run"; $("sheetWrap").hidden = false; drawSheet(); } catch (e) { mic.err = "Couldn't open that run: " + e.message; head(); } }
$("scrim").onclick = closeSheet;
document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

function bind(root) {
  const on = (sel, fn) => root.querySelectorAll(sel).forEach(b => b.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); fn(b, ev); });
  on("[data-say]", b => { closeSheet(); send(b.dataset.say); });
  on("[data-back]", () => $("back").click());
  on("[data-runs]", showRuns);
  on("[data-q]", b => openRun(Number(b.dataset.q)));
  on("[data-kill]", () => stopAll());
  on("[data-open]", b => openSheet("settings", b.dataset.open));
  on("[data-signin]", b => signIn(b.dataset.signin, b.dataset.url, b));
  on("[data-cancel]", async b => {
    b.disabled = true; b.textContent = "Stopping";
    try {
      const r = await api("/v1/queue/" + b.dataset.cancel + "/cancel", { method: "POST" });
      if (!r.ok) throw new Error("Already finished or unable to stop");
      await refreshQueue(); draw(); head();
    } catch (e) { b.disabled = false; b.textContent = "Retry"; b.title = e.message; }
  });
  on("[data-yes]", b => answer(b.dataset.yes, true)); on("[data-no]", b => answer(b.dataset.no, false));
  on("[data-forget]", b => api("/v1/memory/" + b.dataset.forget, { method: "DELETE" }).then(loadSheet));
  on("[data-rm]", b => api("/v1/mcp/" + b.dataset.rm + "/remove", { method: "POST" }).then(loadSheet));
  on("[data-set]", b => { setTab = b.dataset.set; drawSheet(); loadSheet(); });
  on("[data-pair]", b => { b.textContent = "Tap Allow on the device"; api("/v1/devices/" + b.dataset.pair + "/pair", { method: "POST" }).then(loadSheet, loadSheet); });
  on("[data-delprod]", b => { const keep = S.products.filter(p => p.name !== b.dataset.delprod).map(p => ({ name: p.name, url: p.url, what: p.what, group: p.group })); api("/v1/products", { method: "POST", body: JSON.stringify(keep) }).then(loadSheet); });
  root.querySelectorAll("[data-rule]").forEach(x => x.onchange = () => api("/v1/rules/" + x.dataset.rule, { method: "POST", body: JSON.stringify({ active: x.checked }) }));
  const q = id => root.querySelector("#" + id);
  if (q("swSpeak")) q("swSpeak").onchange = e => { speakOn = e.target.checked; localStorage.wingmanVoice = speakOn ? "1" : "0"; };
  if (q("swWake")) q("swWake").onchange = e => { localStorage.wingmanWake = e.target.checked ? "1" : ""; if (e.target.checked) startWake(); else stopWake(); };
  if (q("micTest")) q("micTest").onclick = () => { closeSheet(); micTap(); };
  if (q("logout")) q("logout").onclick = logout;
  if (q("pushOn")) q("pushOn").onclick = async e => {
    const b = e.target;
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("Add this page to the Home Screen first, then open it from there.");
      if (await Notification.requestPermission() !== "granted") throw new Error("Notifications are off for this page in Settings.");
      const reg = await navigator.serviceWorker.register("/sw.js"), k = (await api("/v1/push/key")).key;
      const raw = atob(k.replace(/-/g, "+").replace(/_/g, "/")), key = Uint8Array.from(raw, c => c.charCodeAt(0));
      const sub = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await api("/v1/push/subscribe", { method: "POST", body: JSON.stringify(sub) });
      await api("/v1/push/test", { method: "POST" }); b.textContent = "On";
    } catch (x) { alert(x.message); }
  };
  if (q("clearChat")) q("clearChat").onclick = () => { chat = []; home = true; save(); closeSheet(); draw(); head(); };
  if (q("memForm")) q("memForm").onsubmit = ev => { ev.preventDefault(); api("/v1/memory", { method: "POST", body: JSON.stringify({ text: q("memT").value, layer: "semantic" }) }).then(loadSheet); };
  if (q("mcpForm")) q("mcpForm").onsubmit = ev => { ev.preventDefault(); const nm = q("mName").value.toLowerCase().replace(/[^a-z0-9_-]/g, ""); signIn(nm, q("mUrl").value, q("mMsg")); };
}
function signIn(name, url, el) {
  if (el) el.textContent = "Opening sign-in";
  api("/v1/oauth/" + name + "/start", { method: "POST", body: JSON.stringify(url ? { url } : {}) })
    .then(r => { if (r.url) location.href = r.url; else { if (el) el.textContent = "Connected"; loadSheet(); } })
    .catch(e => { if (el) el.textContent = e.message; });
}
function answer(k, ok) {
  if (ws?.readyState !== 1) { mic.err = "Connection lost. Try again when online."; head(); return; }
  const i = k.indexOf(":"), kind = k.slice(0, i), id = k.slice(i + 1); if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: kind === "rule" ? "rule" : "confirm", id: kind === "rule" ? Number(id) : id, ok })); S.confirms = S.confirms.filter(c => !(c.kind === kind && String(c.id) === id)); draw(); head(); }
async function stopAll() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (mic.state === "rec") cancelRec();
  try { await api("/v1/kill", { method: "POST" }); }
  catch { mic.err = "Stop could not be confirmed. Check your connection and try again."; head(); return; }
  S.confirms = [];
  for (const m of chat) if (m.status === "running" && !m.qid) { m.status = "failed"; m.result = (m.result ? m.result + "\\n\\n" : "") + "Stopped."; }
  for (const q of S.queue) if ((q.status === "running" || q.status === "queued") && mine(q)) api("/v1/queue/" + q.id + "/cancel", { method: "POST" }).catch(() => {});
  save(); draw(); head(); refresh();
}

$("setBtn").onclick = () => openSheet("settings");
$("newBtn").onclick = () => { chat = []; home = true; save(); draw(); head(); };
$("stopAll").onclick = stopAll;
function showRuns() { openQ = null; openSheet("runs"); refreshQueue().then(soon); }
$("runs").onclick = showRuns;
$("back").onclick = () => { home = false; draw(true); head(); };
$("home").onclick = () => { home = !S.confirms.length; draw(true); head(); };
$("ask").addEventListener("input", () => { $("send").disabled = !$("ask").value.trim(); });
$("typeForm").onsubmit = ev => { ev.preventDefault(); const v = $("ask").value; $("ask").value = ""; $("send").disabled = true; spoke = false; send(v); };
$("orbBtn").onclick = () => micTap();

async function refreshQueue() { try { S.queue = await api("/v1/queue?n=40&active=1"); syncBackground(); if (sheet === "runs") drawSheet(); if (openQ && sheet === "run") { openQ = await api("/v1/queue/" + openQ.id); drawSheet(); } } catch {} }
async function refresh() {
  try {
    const pending = chat.filter(m => m.status === "running" && !m.qid);
    if (pending.length) {
      const tasks = await api("/v1/tasks?n=100").catch(() => []);
      for (const m of pending) {
        if (m.status !== "running") continue;
        const task = tasks.find(t => t.id === m.task);
        if (task && task.ok != null) {
          m.status = task.ok ? "done" : "failed";
          m.result = task.reply || task.error || m.result;
        } else if (Date.now() - m.ts > 600000) {
          m.status = "failed"; m.result = m.result || "No answer came back. Check history before trying again.";
        }
      }
    }
    save();
    await refreshQueue();
    S.conn = await api("/v1/connections").catch(() => S.conn);
    draw(); head();
  } catch {}
}

// ---------- voice ----------
// Records raw audio with Web Audio, which works the same in iPhone and iPad Safari, the home-screen app and desktop
// browsers, and sends 16 kHz PCM to the brain. MediaRecorder is only a fallback if Web Audio delivers nothing.
const AC = window.AudioContext || window.webkitAudioContext;
let ac = null, src = null, proc = null, sink = null, stream = null, bufs = [], rate = 48000, recOn = false, t0 = 0, voiced = false, quiet = 0, mr = null, mrChunks = [], watchdog = 0;
function micFail(msg) { mic.err = msg; mic.state = "idle"; mic.lvl = 0; teardown(); head(); }
function micErrText(e) {
  const n = e && e.name;
  if (n === "NotAllowedError" || n === "SecurityError") return "Wingman isn't allowed to use the microphone. On iPhone or iPad: Settings > Apps > Safari > Microphone > Allow, then reload.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "No microphone found on this device.";
  if (n === "NotReadableError" || n === "AbortError") return "Another app is using the microphone. Close it and tap again.";
  return "The microphone didn't start: " + ((e && (e.message || e.name)) || "unknown error");
}
function micTap() { spoke = true; if (mic.state === "rec") finishRec(); else if (mic.state !== "stt") beginRec(); }
function beginRec() {
  mic.err = ""; stopWake();
  if (!window.isSecureContext) return micFail("The microphone needs the https:// address of Wingman.");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return micFail("This browser can't use the microphone. Open Wingman in Safari or Chrome.");
  // Create and resume the audio engine inside the tap itself: iOS only allows it here.
  try { if (AC && (!ac || ac.state === "closed")) ac = new AC(); if (ac && ac.state !== "running") ac.resume(); } catch {}
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  mic.state = "rec"; bufs = []; mrChunks = []; voiced = false; quiet = 0; t0 = Date.now(); head();
  navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(s => {
    if (mic.state !== "rec") { s.getTracks().forEach(t => t.stop()); return; }
    stream = s; recOn = true;
    if (ac) {
      try {
        rate = ac.sampleRate; src = ac.createMediaStreamSource(s); proc = ac.createScriptProcessor(4096, 1, 1); sink = ac.createGain(); sink.gain.value = 0;
        proc.onaudioprocess = ev => { if (!recOn || mr) return; const d = ev.inputBuffer.getChannelData(0); bufs.push(new Float32Array(d)); level(d, d.length / rate * 1000); };
        src.connect(proc); proc.connect(sink); sink.connect(ac.destination);
        if (ac.state !== "running") ac.resume();
      } catch { useRecorder(); }
      watchdog = setTimeout(() => { if (recOn && !bufs.length && !mr) useRecorder(); }, 1200);
    } else useRecorder();
  }).catch(e => micFail(micErrText(e)));
}
function level(d, ms) {
  let pk = 0; for (let i = 0; i < d.length; i += 4) { const v = Math.abs(d[i]); if (v > pk) pk = v; }
  mic.lvl = Math.min(1, pk * 3);
  if (pk > 0.04) { voiced = true; quiet = 0; } else if (voiced) quiet += ms;
  if ((voiced && quiet > 1800) || Date.now() - t0 > 120000) finishRec();
}
function useRecorder() {
  if (!window.MediaRecorder || !stream) return micFail("This browser can't record audio. Update Safari and try again.");
  const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/aac"].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
  try { mr = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream); } catch (e) { return micFail("Recording didn't start: " + e.message); }
  mr.ondataavailable = ev => { if (ev.data && ev.data.size) mrChunks.push(ev.data); };
  mr.onstop = () => { const b = new Blob(mrChunks, { type: (mr && mr.mimeType) || type || "audio/mp4" }); mr = null; teardown(); if (b.size < 1500) return micFail("I didn't catch anything. Check the mic isn't muted and try again."); upload(b); };
  mr.start(); voiced = true;
}
function teardown() {
  recOn = false; clearTimeout(watchdog); mic.lvl = 0;
  try { if (src) src.disconnect(); if (proc) { proc.onaudioprocess = null; proc.disconnect(); } if (sink) sink.disconnect(); } catch {}
  src = proc = sink = null;
  if (stream && !mr) { stream.getTracks().forEach(t => t.stop()); stream = null; }
}
function cancelRec() { if (mr) { mr.onstop = null; try { mr.stop(); } catch {} mr = null; } teardown(); mic.state = "idle"; head(); }
function finishRec() {
  if (mic.state !== "rec") return;
  if (mr) { mic.state = "stt"; head(); try { mr.stop(); } catch (e) { micFail("Recording didn't stop: " + e.message); } return; }
  const got = bufs; teardown();
  let n = 0; for (const b of got) n += b.length;
  if (n < rate * 0.4) return micFail(got.length ? "That was too short. Hold the thought a moment longer." : "I didn't get any sound from the mic. Tap and try again.");
  if (!voiced) return micFail("I didn't hear anything. Check the mic isn't muted and try again.");
  const all = new Float32Array(n); let o = 0; for (const b of got) { all.set(b, o); o += b.length; }
  const r = rate / 16000, out = new Float32Array(Math.floor(n / r));
  for (let i = 0; i < out.length; i++) { const a = Math.floor(i * r), z = Math.min(n, Math.floor((i + 1) * r)); let s = 0; for (let k = a; k < z; k++) s += all[k]; out[i] = s / Math.max(1, z - a); }
  upload(new Blob([out.buffer], { type: "audio/pcm" }));
}
async function upload(blob) {
  mic.state = "stt"; head();
  try {
    const r = await fetch("/v1/transcribe", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": blob.type || "audio/mp4" }, body: blob });
    const j = await r.json().catch(() => ({ error: "The brain sent back something unreadable (" + r.status + ")." }));
    if (!r.ok) return micFail(j.error || ("Transcription failed (" + r.status + ")."));
    if (!String(j.text || "").trim()) return micFail("I couldn't make out any words. Try again a little closer.");
    mic.state = "idle"; mic.err = ""; send(j.text);
    if (localStorage.wingmanWake === "1") setTimeout(startWake, 800);
  } catch (e) { micFail("Couldn't reach Wingman: " + e.message); }
}
// Optional "Hey Wingman" through the browser's speech engine. It only starts a recording.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let wake = null;
function startWake() {
  if (!SR) { localStorage.wingmanWake = ""; return micFail("“Hey Wingman” isn't supported in this browser. Tap the orb instead."); }
  stopWake(); wake = new SR(); wake.lang = navigator.language || "en-US"; wake.interimResults = true; wake.continuous = true;
  wake.onresult = ev => { let t = ""; for (let i = ev.resultIndex; i < ev.results.length; i++) t += ev.results[i][0].transcript; if (/(hey|hi|ok|okay)[ ,]*wing ?man/i.test(t)) { stopWake(); beginRec(); } };
  wake.onerror = ev => { if (ev.error === "no-speech" || ev.error === "aborted") return; micFail("“Hey Wingman” stopped: " + ev.error); };
  wake.onend = () => { if (wake && localStorage.wingmanWake === "1" && mic.state === "idle") setTimeout(() => { try { if (wake) wake.start(); } catch {} }, 400); };
  try { wake.start(); } catch (e) { micFail("“Hey Wingman” couldn't start: " + e.message); }
}
function stopWake() { const r = wake; wake = null; if (r) { r.onend = null; try { r.stop(); } catch {} } }
document.addEventListener("keydown", ev => { if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.code === "Space") { ev.preventDefault(); micTap(); } });

function logout() { localStorage.removeItem("wingmanChat"); localStorage.removeItem("wingmanToken"); token = ""; try { if (ws) ws.close(); } catch {} location.reload(); }
$("loginForm").onsubmit = ev => { ev.preventDefault(); token = $("tok").value.trim(); boot(); };
function boot() {
  if (!token) { $("login").hidden = false; $("appUi").hidden = true; return; }
  localStorage.wingmanToken = token;
  $("login").hidden = true; $("appUi").hidden = false;
  draw(true); head(); connect();
  setInterval(() => { document.querySelectorAll("[data-since]").forEach(e => { e.textContent = since(Number(e.dataset.since)); }); }, 1000);
  setInterval(refresh, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (S.queue.some(active)) refreshQueue().then(soon); }, 4000);
  if (localStorage.wingmanWake === "1") startWake();
  if (signedInTo) { mic.err = ""; $("hint").textContent = "Connected " + signedInTo + "."; }
}
boot();
})();
</script></body></html>`;

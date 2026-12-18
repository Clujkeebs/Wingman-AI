// The web dot: Wingman in any browser (iPad Safari, Add to Home Screen), no sideloading needed.
// Static page with no secrets in it. The owner token is entered once (or passed in the URL fragment,
// which browsers never send to the server) and kept in localStorage. Talks to /v1/dot over WebSocket.

export const MANIFEST = JSON.stringify({
  name: "Wingman", short_name: "Wingman", start_url: "/app", display: "standalone",
  background_color: "#0e1822", theme_color: "#0e1822",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
});

export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><radialGradient id="o" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#ffe2b0"/><stop offset=".55" stop-color="#ffb347"/><stop offset="1" stop-color="#b8701c"/></radialGradient></defs><rect width="512" height="512" rx="112" fill="#0e1822"/><circle cx="256" cy="256" r="182" fill="none" stroke="#2a3d50" stroke-width="10"/><path d="M256 74a182 182 0 0 1 182 182" fill="none" stroke="#ffb347" stroke-width="10" stroke-linecap="round"/><circle cx="256" cy="256" r="118" fill="url(#o)"/></svg>`;

export const CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' wss: ws:; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const APP_HTML = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#0e1822">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icon.svg">
<title>Wingman: talk, and it gets done</title>
<meta name="description" content="Your personal Wingman: say what you want and it does it on your iPad, on the web and across your projects.">
<style>
:root{
  --night:#0e1822;--panel:#152230;--rule:#243546;--ink:#eaf0f4;--dim:#8ea2b4;--faint:#5d7184;
  --amber:#ffb347;--sky:#72c8ff;--green:#7fe0a9;--red:#ff7b6b;
  --s:var(--faint);
  --round:ui-rounded,"SF Pro Rounded",system-ui,-apple-system,sans-serif;
  --text:system-ui,-apple-system,"SF Pro Text","Segoe UI",sans-serif;
}
*{box-sizing:border-box}
html{height:100%}html,body{margin:0;min-height:100%;background:var(--night);color:var(--ink);font:16px/1.5 var(--text);-webkit-font-smoothing:antialiased}
body{padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  background:radial-gradient(1200px 700px at 22% -10%,#18283a 0%,transparent 60%),var(--night)}
button,input,select{font:inherit;color:inherit}
[hidden]{display:none!important}
:focus-visible{outline:2px solid var(--sky);outline-offset:3px}

/* top bar */
.bar{display:flex;align-items:center;gap:14px;max-width:1240px;margin:0 auto;padding:18px 24px 6px}
.mark{font:700 21px/1 var(--round);letter-spacing:-.2px;margin:0;display:flex;align-items:center;gap:10px}
.mark i{width:14px;height:14px;border-radius:50%;background:var(--s);box-shadow:0 0 12px var(--s);transition:background .3s,box-shadow .3s}
.lamps{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.lamp{display:inline-flex;align-items:center;gap:7px;font-size:13px;color:var(--dim);padding:5px 11px;border-radius:999px;background:var(--panel);border:1px solid var(--rule)}
.lamp::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--faint)}
.lamp.on{color:var(--ink)}.lamp.on::before{background:var(--green);box-shadow:0 0 8px var(--green)}
.lamp.warn::before{background:var(--amber)}

/* layout */
.deck{max-width:1240px;margin:0 auto;padding:8px 24px 24px;display:grid;gap:28px}
@media (min-width:980px){.deck{grid-template-columns:minmax(420px,5fr) 6fr;align-items:start}.stage{position:sticky;top:16px}}

/* stage: the orb */
.stage{display:flex;flex-direction:column;align-items:center;gap:18px;padding:22px 8px 8px;text-align:center}
.controls{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center}
.seg{display:inline-flex;padding:4px;border-radius:14px;background:var(--panel);border:1px solid var(--rule)}
.seg button{border:0;background:none;color:var(--dim);border-radius:10px;padding:8px 20px;min-height:40px;cursor:pointer;font-weight:600}
.seg button[aria-pressed=true]{background:var(--ink);color:var(--night)}
select{background:var(--panel);border:1px solid var(--rule);border-radius:12px;padding:8px 12px;min-height:46px}
.orbwrap{position:relative;width:min(300px,68vw);aspect-ratio:1;display:grid;place-items:center;margin:6px 0 4px}
.orbwrap::before{content:"";position:absolute;inset:0;border-radius:50%;border:1.5px solid var(--rule);
  background:repeating-conic-gradient(from 0deg,transparent 0 9deg,color-mix(in srgb,var(--rule) 70%,transparent) 9deg 9.6deg);
  -webkit-mask:radial-gradient(circle,transparent 63%,#000 63.5%,#000 70%,transparent 70.5%);mask:radial-gradient(circle,transparent 63%,#000 63.5%,#000 70%,transparent 70.5%)}
.orbwrap::after{content:"";position:absolute;inset:0;border-radius:50%;opacity:0;transition:opacity .3s;
  background:conic-gradient(from 0deg,transparent 0 70%,color-mix(in srgb,var(--s) 70%,transparent) 100%);
  -webkit-mask:radial-gradient(circle,transparent 71%,#000 72%,#000 99%,transparent 100%);mask:radial-gradient(circle,transparent 71%,#000 72%,#000 99%,transparent 100%)}
.orbwrap[data-s=working]::after{opacity:1;animation:sweep 1.6s linear infinite}
#dot{position:relative;z-index:1;width:56%;aspect-ratio:1;border-radius:50%;border:0;cursor:pointer;-webkit-tap-highlight-color:transparent;
  background:radial-gradient(circle at 36% 30%,color-mix(in srgb,var(--s) 35%,#fff) 0%,var(--s) 48%,color-mix(in srgb,var(--s) 55%,#000) 100%);
  box-shadow:0 0 0 1px color-mix(in srgb,var(--s) 40%,transparent),0 18px 60px -10px color-mix(in srgb,var(--s) 55%,transparent);
  transition:background .3s,box-shadow .3s,transform .12s}
#dot:active{transform:scale(.96)}
#dot:focus-visible{outline:3px solid var(--ink);outline-offset:10px}
.orbwrap[data-s=listening] #dot{animation:breathe 1.3s ease-in-out infinite}
@keyframes sweep{to{transform:rotate(1turn)}}
@keyframes breathe{50%{box-shadow:0 0 0 22px color-mix(in srgb,var(--s) 14%,transparent),0 18px 60px -10px color-mix(in srgb,var(--s) 55%,transparent)}}
@media (prefers-reduced-motion:reduce){.orbwrap::after,#dot{animation:none!important}#dot{transition:none}}
body[data-s=listening]{--s:var(--sky)}body[data-s=working]{--s:var(--amber)}body[data-s=done]{--s:var(--green)}body[data-s=needs-you]{--s:var(--red)}
#state{font:600 15px/1.3 var(--round);color:var(--s);min-height:20px;letter-spacing:.1px}
body[data-s=idle] #state{color:var(--dim)}
#heard{font:600 clamp(22px,3.2vw,30px)/1.22 var(--round);letter-spacing:-.3px;max-width:26ch;min-height:1.22em;text-wrap:balance}
#said{font-size:18px;color:var(--ink);opacity:.86;max-width:40ch;min-height:1.5em;text-wrap:pretty}
.meta{font-size:13px;color:var(--faint);min-height:18px;font-variant-numeric:tabular-nums}
form.ask{display:flex;gap:8px;width:100%;max-width:560px}
input:not([type=checkbox]){flex:1;min-width:0;background:var(--panel);border:1px solid var(--rule);border-radius:14px;padding:12px 16px;min-height:52px}
input::placeholder{color:var(--faint)}
.btn{background:var(--panel);border:1px solid var(--rule);border-radius:14px;padding:10px 18px;min-height:46px;cursor:pointer;font-weight:600}
.btn.primary{background:var(--amber);border-color:var(--amber);color:#2a1700;min-height:52px;padding:0 22px}
.btn.stop{background:none;border-color:color-mix(in srgb,var(--red) 55%,var(--rule));color:var(--red)}
.switches{display:flex;gap:18px;flex-wrap:wrap;justify-content:center;align-items:center}
.sw{display:inline-flex;align-items:center;gap:10px;font-size:14px;color:var(--dim);cursor:pointer;min-height:44px}
.sw input{appearance:none;-webkit-appearance:none;width:42px;height:26px;border-radius:999px;background:var(--rule);position:relative;margin:0;cursor:pointer;transition:background .2s}
.sw input::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:var(--ink);transition:transform .2s}
.sw input:checked{background:var(--green)}.sw input:checked::after{transform:translateX(16px)}

/* the log */
.log{display:flex;flex-direction:column;gap:30px;padding-top:10px}
.log h2{font:700 18px/1.2 var(--round);margin:0 0 6px;display:flex;align-items:baseline;gap:10px}
.log h2 .n{font:600 13px var(--text);color:var(--faint);font-variant-numeric:tabular-nums}
.hint{font-size:14px;color:var(--dim);margin:6px 0 0;max-width:60ch}
ul{list-style:none;margin:0;padding:0}
li{display:flex;gap:14px;align-items:flex-start;justify-content:space-between;padding:12px 0;border-top:1px solid var(--rule);font-size:15.5px}
li:first-child{border-top:0}
li .t{min-width:0;flex:1}
li small{display:block;color:var(--dim);font-size:13.5px;margin-top:2px;overflow-wrap:anywhere}
li .acts{display:flex;gap:6px;flex-shrink:0}
li .acts button{background:none;border:1px solid var(--rule);border-radius:10px;padding:4px 12px;min-height:36px;font-size:13.5px;color:var(--dim);cursor:pointer}
li .acts button:hover{color:var(--ink);border-color:var(--dim)}
li.empty{color:var(--faint);display:block}
.needs{padding:16px 18px 6px;border-radius:18px;background:var(--panel);border:1px solid var(--rule)}
.needs.hot{border-color:color-mix(in srgb,var(--red) 50%,var(--rule));box-shadow:inset 4px 0 0 var(--red)}
.needs.hot h2{color:var(--red)}
.confirm{padding:16px 18px;border-radius:18px;background:color-mix(in srgb,var(--amber) 9%,var(--panel));border:1px solid color-mix(in srgb,var(--amber) 45%,var(--rule))}
.confirm h2{color:var(--amber)}.confirm p{margin:6px 0 12px}
.confirm .row{display:flex;gap:8px;flex-wrap:wrap}.confirm .btn.primary{min-height:46px}
#confirms{display:flex;flex-direction:column;gap:12px}#confirms:empty{display:none}
.proj li .t b{font-weight:600}
.proj .val{font:700 17px var(--round);font-variant-numeric:tabular-nums;color:var(--ink);text-align:right;flex-shrink:0}
.proj .val small{font:500 12px var(--text);color:var(--faint);text-align:right}
.tag{font-size:12px;border-radius:999px;padding:2px 9px;margin-left:8px;color:var(--dim);border:1px solid var(--rule);vertical-align:2px}
.tag.on{color:var(--green);border-color:color-mix(in srgb,var(--green) 45%,var(--rule))}
.flow{padding:18px;border-radius:18px;background:var(--panel);border:1px solid color-mix(in srgb,var(--sky) 35%,var(--rule))}
.flow h3{font:600 14px var(--round);color:var(--dim);margin:18px 0 2px}
.flowOut{white-space:pre-wrap;font:500 20px/1.45 var(--text);padding:14px 16px;margin:10px 0;border-radius:14px;background:var(--night);border:1px solid var(--rule);min-height:3.4em}
.flowOut:empty::before{content:"Your cleaned-up words land here.";color:var(--faint)}
.inline{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.mini{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}.mini input{min-height:44px;padding:8px 12px;min-width:140px}

/* telemetry footer */
footer{max-width:1240px;margin:0 auto;padding:18px 24px 34px;border-top:1px solid var(--rule);display:flex;gap:28px;flex-wrap:wrap;align-items:center}
#nums{display:flex;gap:28px;flex-wrap:wrap}
.num b{display:block;font:700 18px/1.1 var(--round);font-variant-numeric:tabular-nums}.num span{font-size:12.5px;color:var(--faint)}
footer .btn{margin-left:auto;font-weight:500;color:var(--dim);background:none}

/* sign in */
#login{max-width:440px;margin:0 auto;padding:8vh 24px 0;text-align:center}
#login .orbwrap{width:200px;margin:0 auto 26px}#login #dot2{width:56%;aspect-ratio:1;border-radius:50%;position:relative;z-index:1;
  background:radial-gradient(circle at 36% 30%,#ffe2b0 0%,var(--amber) 48%,#8c5a1c 100%);box-shadow:0 18px 60px -10px color-mix(in srgb,var(--amber) 55%,transparent)}
#login h1{font:700 34px/1.1 var(--round);letter-spacing:-.6px;margin:0 0 8px}
#login p{color:var(--dim);margin:0 0 22px}
#login form{max-width:none}

/* ---------- look: field. The whole screen is Wingman's state. ---------- */
body.look-field{--night:#0b0c12;--panel:rgba(255,255,255,.07);--rule:rgba(255,255,255,.12);--dim:rgba(255,255,255,.66);--faint:rgba(255,255,255,.42);background:transparent}html:has(body.look-field){background:#0b0c12}
body.look-field[data-s=idle]{--s:#5b5ff0}
body.look-field::before{content:"";position:fixed;inset:-20%;z-index:-1;pointer-events:none;transition:background 1s;
  background:radial-gradient(60% 55% at 75% 22%,var(--s),transparent 72%),radial-gradient(55% 50% at 12% 88%,color-mix(in srgb,var(--s) 70%,#3a1060),transparent 72%),radial-gradient(40% 35% at 45% 55%,color-mix(in srgb,var(--s) 30%,transparent),transparent 70%),#0b0c12;
  filter:blur(30px);animation:drift 18s ease-in-out infinite alternate}
body.look-field[data-s=working]::before{animation-duration:4s}
@keyframes drift{to{transform:translate(4%,-3%) scale(1.08)}}
@media (prefers-reduced-motion:reduce){body.look-field::before{animation:none}}
.look-field .bar{max-width:980px}.look-field .deck{grid-template-columns:1fr!important;max-width:980px}
.look-field .stage{position:static;min-height:calc(100svh - 80px);display:grid;align-content:end;justify-items:start;text-align:left;gap:14px;padding:0 0 28px;
  grid-template-columns:minmax(0,1fr) auto;width:100%;grid-template-areas:"controls controls" "gap gap" "state state" "heard heard" "said said" "meta meta" "ask orb" "sw sw"}
.look-field .controls{grid-area:controls;justify-content:flex-start;align-self:start;padding-top:6px}
.look-field .stage::before{content:"";grid-area:gap;height:16vh}
.look-field #state{grid-area:state;color:#fff;opacity:.8;font-size:17px}
.look-field #heard{grid-area:heard;font:800 clamp(40px,7vw,84px)/1.02 var(--round);letter-spacing:-2px;max-width:16ch;color:#fff}
.look-field #heard:empty::before{content:"What do you need?";opacity:.9}
.look-field #said{grid-area:said;font-size:clamp(19px,2.2vw,24px);max-width:36ch;color:#fff;opacity:.9}
.look-field .meta{grid-area:meta;color:rgba(255,255,255,.55)}
.look-field form.ask{grid-area:ask;max-width:none;align-self:center}
.look-field #ask{background:rgba(0,0,0,.28);border-color:rgba(255,255,255,.18);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);min-height:64px;border-radius:999px;padding:0 24px;font-size:17px}
.look-field #askForm .btn.primary{display:none}
.look-field .orbwrap{grid-area:orb;width:88px;margin:0 0 0 12px;align-self:center}
.look-field .orbwrap::before,.look-field .orbwrap::after{display:none}
.look-field #dot{width:100%;background:radial-gradient(circle at 38% 30%,#fff 0%,color-mix(in srgb,var(--s) 35%,#fff) 30%,var(--s) 75%);box-shadow:0 0 0 3px rgba(255,255,255,.9),0 0 0 10px rgba(255,255,255,.14),0 14px 50px -4px var(--s)}
.look-field .switches{grid-area:sw;justify-content:flex-start}
.look-field .btn{background:rgba(0,0,0,.25);border-color:rgba(255,255,255,.18)}
.look-field .btn.stop{color:#fff;border-color:rgba(255,255,255,.4)}
.look-field .sw{color:rgba(255,255,255,.8)}
.look-field .log{background:rgba(11,12,18,.86);backdrop-filter:blur(30px);-webkit-backdrop-filter:blur(30px);border:1px solid rgba(255,255,255,.08);border-radius:32px;padding:28px 28px 20px}
.look-field .needs{background:rgba(255,255,255,.05)}
.look-field footer{border-top:0}

/* ---------- look: device. A piece of hardware with one orange button. ---------- */
body.look-device{--night:#d6d8da;--panel:#e8eaeb;--rule:#bfc4c8;--ink:#141618;--dim:#555c63;--faint:#858c93;--amber:#ff5a1f;--sky:#1f7aff;--green:#14a659;--red:#e0321c;background:#d6d8da}
body.look-device[data-s=idle]{--s:#ff5a1f}
.look-device .lamp,.look-device .seg,.look-device select,.look-device .needs,.look-device .flow,.look-device input:not([type=checkbox]),.look-device .btn{background:var(--panel);box-shadow:inset 0 1px 0 #fff,0 1px 2px rgba(0,0,0,.12)}
.look-device .seg button[aria-pressed=true]{background:var(--ink);color:#fff}
.look-device .stage{background:#e3e5e6;border-radius:36px;padding:28px 22px 24px;box-shadow:inset 0 1px 0 #fff,0 2px 0 #b9bec2,0 18px 40px -20px rgba(0,0,0,.35)}
.look-device .orbwrap::before{border-color:#b6bbbf;background:repeating-conic-gradient(from 0deg,transparent 0 9deg,#9aa1a7 9deg 9.8deg)}
.look-device #dot{background:radial-gradient(circle at 40% 32%,color-mix(in srgb,var(--s) 55%,#fff) 0%,var(--s) 55%,color-mix(in srgb,var(--s) 70%,#000) 100%);
  box-shadow:0 0 0 10px #d0d3d6,0 0 0 11px #b6bbbf,0 14px 24px -6px rgba(0,0,0,.45),inset 0 -6px 14px rgba(0,0,0,.25),inset 0 4px 8px rgba(255,255,255,.45)}
.look-device #state{color:var(--ink)!important;font-weight:700}
.look-device .btn.primary{background:var(--ink);border-color:var(--ink);color:#fff}
.look-device .btn.stop{color:var(--red);border-color:color-mix(in srgb,var(--red) 40%,var(--rule))}
.look-device .sw input{background:#bfc4c8}.look-device .sw input:checked{background:var(--amber)}.look-device .sw input::after{background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3)}
.look-device .flowOut{background:#f4f5f6}
.look-device .mark i{box-shadow:none}
.look-device footer .btn{box-shadow:none}
#look{min-height:40px;font-size:14px}
@media (max-width:560px){.look-field .stage::before{height:6vh}.look-field .orbwrap{width:72px}.lamp{font-size:12px;padding:4px 9px}.switches{gap:4px 16px}.sw{font-size:13.5px}#nums{gap:18px}footer .btn{margin-left:0}.bar,.deck,footer{padding-left:16px;padding-right:16px}form.ask .btn.primary{padding:0 16px}}
</style></head>
<body data-s="idle">
<section id="login" hidden aria-labelledby="lt">
  <div class="orbwrap"><div id="dot2"></div></div>
  <h1 id="lt">Wingman</h1>
  <p>Enter your owner token to connect this device. It stays here.</p>
  <form class="ask" id="loginForm"><label for="tok" hidden>Owner token</label>
    <input id="tok" type="password" autocomplete="current-password" placeholder="Owner token" required>
    <button class="btn primary">Connect</button></form>
  <p class="hint" style="margin:16px auto 0">Find it in Railway under Variables, WINGMAN_TOKEN. Then Share, Add to Home Screen.</p>
</section>

<div id="appUi" hidden>
<header class="bar">
  <div class="mark"><i aria-hidden="true"></i>Wingman</div>
  <div class="lamps" id="lamps" aria-live="polite"><span class="lamp" id="conn">Offline</span></div>
</header>

<main class="deck">
<section class="stage" aria-label="Talk">
  <div class="controls">
    <div class="seg" role="group" aria-label="Mode"><button id="mCmd" aria-pressed="true">Command</button><button id="mFlow" aria-pressed="false">Flow</button></div>
    <label for="dev" hidden>Device</label><select id="dev" aria-label="Device"><option value="">Any device</option></select>
  </div>
  <div class="orbwrap" id="orb" data-s="idle"><button id="dot" data-s="idle" aria-label="Talk to Wingman"></button></div>
  <div id="state" aria-live="polite">Tap and talk</div>
  <div id="heard"></div>
  <div id="said" aria-live="polite"></div>
  <div class="meta" id="meta"></div>
  <form class="ask" id="askForm" autocomplete="off"><label for="ask" hidden>Type a command</label>
    <input id="ask" type="text" placeholder="Or type a command" enterkeyhint="send">
    <button class="btn primary">Do it</button></form>
  <div class="switches">
    <button class="btn stop" id="stop">Stop everything</button>
    <label class="sw"><input type="checkbox" id="wake"> Listen for "Hey Wingman"</label>
    <label class="sw"><input type="checkbox" id="voiceOn" checked> Speak replies</label>
  </div>
</section>

<div class="log">
  <section class="flow" id="flowCard" hidden aria-labelledby="ft"><h2 id="ft">Flow</h2>
    <p class="hint">Talk naturally. Wingman drops the ums, applies "no wait" corrections and your dictionary, then types it where your cursor is. With no device connected, it lands on your clipboard.</p>
    <div class="flowOut" id="flowOut" aria-live="polite"></div>
    <div class="inline"><button class="btn" id="flowCopy">Copy</button><label class="sw"><input type="checkbox" id="flowSend"> Send after typing</label></div>
    <h3>Recent</h3><ul id="flowHist"></ul>
    <h3>Dictionary</h3><ul id="dict"></ul>
    <form class="mini" id="dictForm"><input id="dictWord" placeholder="A word or name, spelled right" aria-label="Dictionary word"><button class="btn">Add word</button></form>
    <h3>Snippets</h3><ul id="snips"></ul>
    <form class="mini" id="snipForm"><input id="snipCue" placeholder="When I say" aria-label="Snippet cue"><input id="snipText" placeholder="Type this" aria-label="Snippet text"><button class="btn">Add snippet</button></form>
  </section>
  <div id="confirms"></div>
  <section class="needs" id="needsSec" aria-labelledby="nt"><h2 id="nt">Needs you <span class="n" id="needsN"></span></h2><ul id="needs"><li class="empty">Nothing waiting on you.</li></ul></section>
  <section aria-labelledby="dt"><h2 id="dt">Done for you <span class="n" id="doneN"></span></h2><ul id="done"><li class="empty">Nothing yet today.</li></ul></section>
  <section class="proj" aria-labelledby="pt"><h2 id="pt">Projects <span class="n" id="projN"></span></h2><ul id="projects"></ul></section>
  <section aria-labelledby="vt"><h2 id="vt">Devices</h2><ul id="devices"></ul><p class="hint">Open Wingman on a device once so it connects, then tap Pair here and Allow there.</p></section>
</div>
</main>
<footer><div id="nums"></div><label for="look" hidden>Look</label><select id="look" aria-label="Look"><option value="field">Look: Field</option><option value="device">Look: Device</option><option value="cockpit">Look: Cockpit</option></select><button class="btn" id="logout">Forget token on this device</button></footer>
</div>
<script>
(() => {
const $ = id => document.getElementById(id);
const frag = new URLSearchParams(location.hash.slice(1));
if (frag.get("token")) { localStorage.wingmanToken = frag.get("token"); history.replaceState(null, "", location.pathname); }
let token = localStorage.wingmanToken || "";
let ws, retry = 0, pending = new Map(), lastSay = "";
const LABEL = { idle: "Tap and talk", listening: "Listening", working: "Working", done: "Done", "needs-you": "Needs you" };

function setState(s, text) { $("dot").dataset.s = s; $("orb").dataset.s = s; document.body.dataset.s = s; $("state").textContent = (text && text.length <= 40 ? text : "") || LABEL[s] || s; }
function setConn(text, cls) { $("conn").textContent = text; $("conn").className = "lamp " + (cls || ""); }
const li = (text, sub, acts) => "<li><div class='t'>" + text + (sub ? "<small>" + sub + "</small>" : "") + "</div>" + (acts ? "<div class='acts'>" + acts + "</div>" : "") + "</li>";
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
  ws.onopen = () => { retry = 0; setConn("Brain on", "on"); refresh(); };
  ws.onclose = e => { setConn("Reconnecting", "warn"); if (e.code === 1006 && retry > 3) checkToken(); setTimeout(connect, Math.min(15000, 500 * 2 ** retry++)); };
  ws.onmessage = m => { let e; try { e = JSON.parse(m.data); } catch { return; } onEvent(e); };
}
async function checkToken() { try { await api("/v1/status"); } catch {} }

function onEvent(e) {
  if (e.type === "ack") { setState("working", e.say); $("meta").textContent = "Heard in " + Math.round(e.ms) + " ms"; }
  else if (e.type === "status") setState(e.state === "idle" ? "idle" : e.state, e.text);
  else if (e.type === "delta") { $("said").textContent += e.text; }
  else if (e.type === "done") { $("said").textContent = e.say; lastSay = e.say; setState(e.ok ? "done" : "needs-you", e.ok ? "Done" : "Needs you"); $("meta").textContent = "Heard in " + Math.round(e.ackMs) + " ms, done in " + (e.ms / 1000).toFixed(1) + " s" + (e.tokens ? ", " + e.tokens + " tokens" : ""); speak(e.say); setTimeout(() => { if ($("dot").dataset.s === "done") setState("idle"); }, 6000); refresh(); }
  else if (e.type === "speak") speak(e.text);
  else if (e.type === "confirm") showConfirm(e);
  else if (e.type === "rule-proposed") showCard("New rule", e.text + " (" + e.effect + ")", "Turn it on", "No", ok => ws.send(JSON.stringify({ type: "rule", id: e.id, ok })));
  else if (e.type === "report" || e.type === "brief") { if (e.type === "brief") speak(e.spoken); refresh(); }
  else if (e.type === "result" && e.ref && pending.has(e.ref)) pending.delete(e.ref);
  else if (e.type === "flow") onFlow(e);
}
function showCard(title, text, yesLabel, noLabel, answer, hint) {
  const box = document.createElement("section"); box.className = "confirm";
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
function setMode(f) { flowMode = f; $("mCmd").setAttribute("aria-pressed", String(!f)); $("mFlow").setAttribute("aria-pressed", String(f)); $("flowCard").hidden = !f; $("dot").setAttribute("aria-label", f ? "Dictate" : "Talk to Wingman"); setState("idle", f ? "Tap and dictate" : LABEL.idle); localStorage.wingmanMode = f ? "flow" : "cmd"; if (f) loadFlow(); }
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
  $("meta").textContent = "Cleaned in " + Math.round(e.ms) + " ms" + (e.changes && e.changes.length ? ": " + e.changes.join(", ") : "");
  setState("done", e.inserted ? "Typed" : "Ready"); setTimeout(() => { if ($("dot").dataset.s === "done") setState("idle", "Tap and dictate"); }, 4000);
  if (!e.inserted && navigator.clipboard) navigator.clipboard.writeText(e.text).then(() => { $("said").textContent = "Copied to clipboard"; }).catch(() => {});
  loadFlow();
}
async function loadFlow() {
  try {
    const [hist, set] = await Promise.all([api("/v1/flow/history?n=8"), api("/v1/flow/settings")]);
    $("flowHist").innerHTML = hist.map(h => li(esc(h.text), esc((h.inserted ? "Typed" : "Not typed") + (h.app ? " in " + h.app : "") + (h.device ? " on " + h.device : "")), "<button class='copy' data-t='" + esc(h.text) + "'>Copy</button>")).join("") || "<li class='empty'>Nothing dictated yet.</li>";
    $("flowHist").querySelectorAll("button.copy").forEach(b => b.onclick = () => navigator.clipboard && navigator.clipboard.writeText(b.dataset.t));
    const list = (obj, kind) => Object.entries(obj).map(([k, v]) => li(esc(kind === "dictionary" ? v : k), kind === "snippets" ? esc(v) : "", "<button class='x' data-k='" + esc(k) + "' data-kind='" + kind + "'>Remove</button>")).join("") || "<li class='empty'>None yet.</li>";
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
    const row = (r, x) => li(esc(r.text), esc([r.project, r.proof].filter(Boolean).join(", ")), x ? "<button class='x' data-id='" + r.id + "'>Handled</button>" : "");
    $("needs").innerHTML = rep.needs.length ? rep.needs.map(r => row(r, true)).join("") : "<li class='empty'>Nothing waiting on you.</li>";
    $("done").innerHTML = rep.done.length ? rep.done.map(r => row(r, false)).join("") : "<li class='empty'>Nothing yet today.</li>";
    $("needsN").textContent = rep.needs.length || ""; $("doneN").textContent = rep.done.length || "";
    $("needsSec").classList.toggle("hot", rep.needs.length > 0);
    $("needs").querySelectorAll("button.x").forEach(b => b.onclick = () => api("/v1/reports/" + b.dataset.id, { method: "POST" }).then(refresh));
    const devs = await api("/v1/devices");
    const cur = $("dev").value || localStorage.wingmanDevice || "";
    const nice = n => n === "ipad" ? "iPad" : n === "iphone" ? "iPhone" : n;
    $("dev").innerHTML = "<option value=''>Any device</option>" + devs.map(d => "<option value='" + esc(d.name) + "'>" + esc(nice(d.name)) + "</option>").join("");
    $("dev").value = devs.find(d => d.name === cur) ? cur : "";
    document.querySelectorAll("#lamps .dev").forEach(x => x.remove());
    devs.forEach(d => { const l = document.createElement("span"); l.className = "lamp dev" + (d.connected ? " on" : ""); l.textContent = nice(d.name) + (d.connected ? " ready" : " away"); $("lamps").prepend(l); });
    $("devices").innerHTML = devs.map(d => li(esc(nice(d.name)) + "<span class='tag" + (d.connected ? " on" : "") + "'>" + (d.connected ? "Connected" : "Away") + "</span>" + (d.paired ? "<span class='tag on'>Paired</span>" : "") + (d.default ? "<span class='tag'>Default</span>" : ""), d.last_seen ? "Last seen " + new Date(d.last_seen).toLocaleString() : "", (d.paired ? "" : "<button class='x' data-pair='" + esc(d.name) + "'>Pair</button>") + (d.default ? "" : "<button class='x' data-def='" + esc(d.name) + "'>Make default</button>"))).join("") || "<li class='empty'>No devices yet.</li>";
    $("devices").querySelectorAll("[data-pair]").forEach(b => b.onclick = () => { b.textContent = "Tap Allow on the device"; api("/v1/devices/" + b.dataset.pair + "/pair", { method: "POST" }).then(refresh, refresh); });
    $("devices").querySelectorAll("[data-def]").forEach(b => b.onclick = () => api("/v1/devices/default", { method: "POST", body: JSON.stringify({ name: b.dataset.def }) }).then(refresh));
    const metric = m => String(m || "").replace(/_/g, " ").replace(/ usd$/, " ($)").replace(/ pct$/, " (%)");
    $("projN").textContent = projects.filter(p => p.active).length + " live";
    $("projects").innerHTML = projects.map(p => "<li><div class='t'><b>" + esc(p.name) + "</b>" + (p.active ? "" : "<span class='tag'>Paused</span>") + "<small>" + esc(p.goal) + (p.metric_value != null ? "" : "<br>Tracks " + esc(metric(p.metric))) + "</small></div>" + (p.metric_value != null ? "<div class='val'>" + esc(p.metric_value) + "<small>" + esc(metric(p.metric)) + "</small></div>" : "") + "</li>").join("") || "<li class='empty'>No projects.</li>";
    const pr = nums.providers || {}, on = Object.keys(pr).filter(k => pr[k]);
    const cells = [["Heard in, p95", nums.ack_ms && nums.ack_ms.p95 != null ? Math.round(nums.ack_ms.p95) + " ms" : "–"], ["Tasks measured", nums.ack_ms ? nums.ack_ms.n : 0], ["Eval pass rate", nums.last_eval ? Math.round(nums.last_eval.pass_rate * 100) + "%" : "–"], ["Models", on.length ? on.join(", ") : "Not connected"]];
    $("nums").innerHTML = cells.map(c => "<div class='num'><b>" + esc(c[1]) + "</b><span>" + esc(c[0]) + "</span></div>").join("");
  } catch {}
}
function logout() { localStorage.removeItem("wingmanToken"); token = ""; try { ws && ws.close(); } catch {} location.reload(); }
$("logout").onclick = logout;
$("loginForm").onsubmit = ev => { ev.preventDefault(); token = $("tok").value.trim(); localStorage.wingmanToken = token; boot(); };

function applyLook(v) { document.body.classList.remove("look-field", "look-device", "look-cockpit"); document.body.classList.add("look-" + v); $("look").value = v; localStorage.wingmanLook = v; }
$("look").onchange = e => applyLook(e.target.value);
applyLook(new URLSearchParams(location.search).get("look") || localStorage.wingmanLook || "field");
function boot() {
  if (!token) { $("login").hidden = false; $("appUi").hidden = true; return; }
  $("login").hidden = true; $("appUi").hidden = false;
  $("voiceOn").checked = localStorage.wingmanVoice !== "0";
  connect(); setInterval(refresh, 30000);
  if (localStorage.wingmanMode === "flow") setMode(true);
  if (localStorage.wingmanWake === "1") { $("wake").checked = true; startRec("wake"); }
}
boot();
})();
</script></body></html>`;

// What a finger expects: a long press for the small menu, a sheet that is pulled away, and a page that ends above the keyboard.

/** Right click, the menu key, or a finger that rests on it. `finger`: only the finger, where a right click belongs to the browser. */
export function hold(el, f, finger = false) {
  let at = 0, x = 0, y = 0, did = 0; const go = () => { if (performance.now() - did < 900) return; did = performance.now(); navigator.vibrate?.(8); f(); }, off = () => clearTimeout(at);
  el.addEventListener("contextmenu", e => { if (finger && e.pointerType !== "touch") return; e.preventDefault(); off(); go(); });
  el.addEventListener("touchstart", e => { off(); if (e.touches.length > 1) return; x = e.touches[0].clientX; y = e.touches[0].clientY; at = setTimeout(go, 480); }, { passive: true });
  el.addEventListener("touchmove", e => { if (Math.hypot(e.touches[0].clientX - x, e.touches[0].clientY - y) > 9) off(); }, { passive: true });
  // The finger that opened the menu doesn't also open what is under it.
  el.addEventListener("touchend", e => { off(); if (performance.now() - did < 1500 && did) e.preventDefault(); }); el.addEventListener("touchcancel", off); return el;
}

/** `way()`: "y" for a sheet that comes from below, "x" for one from the side, null where it is no sheet. Pulled far or fast enough, it is gone. */
export function swipe(el, way, close) {
  let a = null, from = [0, 0], d = 0, on = false, began = 0;
  const free = t => { for (let e = t; e && e !== el; e = e.parentElement) if (e.scrollTop > 0 || e.matches("input,textarea,select,.segment,.mine img")) return false; return true; };
  el.addEventListener("touchstart", e => { a = e.touches.length === 1 && free(e.target) ? way() : null; from = [e.touches[0].clientX, e.touches[0].clientY]; d = 0; on = false; began = performance.now(); }, { passive: true });
  el.addEventListener("touchmove", e => {
    if (!a) return; const dx = e.touches[0].clientX - from[0], dy = e.touches[0].clientY - from[1]; d = a === "y" ? dy : dx; if (!on) { if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return; if (d <= 0 || Math.abs(a === "y" ? dx : dy) > d) { a = null; return; } on = true; el.style.transition = "none"; }
    if (e.cancelable) e.preventDefault(); el.style.transform = a === "y" ? `translateY(${Math.max(0, d)}px)` : `translateX(${Math.max(0, d)}px)`;
  }, { passive: false });
  const end = () => { if (!on) return; on = false; const gone = d > 130 || d > 40 && d / (performance.now() - began) > .55; el.style.transition = "transform 180ms ease-out"; el.style.transform = gone ? a === "y" ? "translateY(100%)" : "translateX(100%)" : "none"; setTimeout(() => { if (gone) close(); el.style.transition = el.style.transform = ""; }, 180); };
  el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
}

/** The keyboard of an iPhone covers the page instead of making it smaller. The page is made to end above it. */
export function fit(root) {
  const v = globalThis.visualViewport; if (!v) return; const set = () => { if (v.scale > 1.01) return; const less = innerHeight - v.height > 1 || v.offsetTop > 1; root.style.setProperty("--tall", less ? `${v.height}px` : "100dvh"); root.style.setProperty("--up", less ? `${v.offsetTop}px` : "0px"); };
  v.addEventListener("resize", set); v.addEventListener("scroll", set); set();
}

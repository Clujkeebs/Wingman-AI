const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: dark)");
let choice;
try { choice = localStorage.getItem("wingman-light"); } catch {}
const toggle = document.createElement("button");
toggle.className = "light-choice";
document.querySelector(".top")?.append(toggle);
function apply(){
  const dim = choice ? choice === "dim" : system.matches;
  root.dataset.light = dim ? "dim" : "day";
  toggle.textContent = dim ? "☀" : "☾";
  toggle.title = dim ? "Switch to day" : "Switch to dusk";
  toggle.setAttribute("aria-label",toggle.title);
  dispatchEvent(new Event("lightchange"));
}
toggle.onclick=()=>{
  choice = root.dataset.light === "day" ? "dim" : "day";
  try { localStorage.setItem("wingman-light",choice); } catch {}
  apply();
};
system.addEventListener("change", apply);
apply();

// Keep the server-rendered mark and links usable until their enhancements are ready.
const top = document.querySelector(".top");
const nav = top?.querySelector("nav");
if (nav) {
  const logo = new Image(36, 36);
  logo.className = "mark";
  logo.alt = "";
  logo.onload = () => top.querySelector(".home .mark")?.replaceWith(logo);
  logo.src = "/pictures/wingman.png";

  const menu = document.createElement("button");
  menu.type = "button";
  menu.className = "menu";
  menu.textContent = "Menu";
  nav.id = "site-links";
  if (nav.querySelector('a[href="/features"]')) {
    const demo = document.createElement("a");
    demo.href = "/demo";
    demo.textContent = "Demo";
    if (location.pathname === "/demo") demo.setAttribute("aria-current", "page");
    nav.append(demo);
  }
  menu.setAttribute("aria-controls", nav.id);
  const setOpen = open => {
    menu.setAttribute("aria-expanded", String(open));
    menu.textContent = open ? "Close" : "Menu";
  };
  setOpen(false);
  // Keep focus order in step with the visual order on narrow screens.
  const compact = matchMedia("(max-width: 1060px)");
  function layout() {
    setOpen(false);
    if (compact.matches) top.append(menu, nav);
    else { menu.remove(); top.querySelector(".home").after(nav); }
  }
  layout();
  compact.addEventListener("change", layout);
  menu.onclick = () => setOpen(menu.getAttribute("aria-expanded") !== "true");
  top.addEventListener("keydown", e => {
    if (e.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
      setOpen(false);
      menu.focus();
    }
  });
  document.addEventListener("click", e => {
    if (!top.contains(e.target)) setOpen(false);
  });
  const app = top.querySelector('a[href="/app"]');
  if (app) {
    app.textContent = "Open app";
    app.title = "Open your workspace or pair this browser";
  }
}

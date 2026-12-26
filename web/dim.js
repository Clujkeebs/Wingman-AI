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

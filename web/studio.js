import { bird, BIRDS, SHAPES, KINS, COLOURS } from "./flock.js";
import { h } from "./dom.js";

const groups = new Map();
for (const name of SHAPES) {
  const key = BIRDS[name].family ?? "Birds";
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(name);
}
const title = s => s === "pip" ? "Songbird" : (s[0].toUpperCase()+s.slice(1)).replace(/[A-Z]/g, " $&").trim();
let shape = "fox", kin = "tangerine";
try {
  const saved = JSON.parse(sessionStorage.getItem("sample-companion"));
  if (saved && SHAPES.includes(saved.shape) && KINS.includes(saved.kin)) ({ shape, kin } = saved);
} catch {}
const group = h("select", {"aria-label":"Animal group"}, [...groups.keys()].map(g => h("option", {}, g)));
group.value = BIRDS[shape].family ?? "Birds";
const grid = h("div", {class:"critters"}), canvas = h("div", {class:"portrait"}), status = h("p", {"aria-live":"polite"});
function pick(name) {
  const refocus = grid.contains(document.activeElement);
  shape = name;
  draw();
  if (refocus) grid.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
}
function draw() {
  try { sessionStorage.setItem("sample-companion", JSON.stringify({shape, kin})); } catch {}
  canvas.innerHTML = bird(shape, kin, {size:144});
  status.textContent = title(kin) + " " + title(shape);
  grid.replaceChildren(...groups.get(group.value).map(name => {
    const b = h("button", {onclick: () => pick(name), "aria-pressed":String(name === shape)});
    b.innerHTML = bird(name,kin,{size:58});
    b.append(title(name));
    return b;
  }));
  for(const button of colours.children) button.setAttribute("aria-pressed",String(button.title === title(kin)));
}
const colours = h("div",{class:"swatches"},KINS.map(k => {
  const b=h("button",{title:title(k),"aria-label":title(k),onclick:()=>{kin=k;draw();}});
  b.innerHTML='<svg width="32" height="32" aria-hidden="true"><circle cx="16" cy="16" r="14" fill="'+COLOURS[k][0]+'"/></svg>';
  return b;
}));
group.onchange = () => pick(groups.get(group.value)[0]);
const random = h("button",{class:"pill", onclick:()=>{
  const name=SHAPES[Math.floor(Math.random()*SHAPES.length)];
  group.value=BIRDS[name].family ?? "Birds";
  kin=KINS[Math.floor(Math.random()*KINS.length)];
  pick(name);
}},"Surprise me");
document.querySelector("#studio").append(h("section",{}, canvas,status,colours,random),h("section",{},group,grid));
draw();

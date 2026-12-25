// The land from above (land.js) behind the big moments: the way in, the welcome, an agent's computer. By day or by night, as the computer is
// set. Words never stand on it, only in the white window in front.
import { art, h } from "./dom.js";
import { DAY, land, NIGHT } from "./land.js";

const dark = matchMedia("(prefers-color-scheme: dark)"); let n = 0;
/** `W`, `H`: the piece of land that is drawn. It is cut to whatever room there is. */
export function ground({ W = 1000, H = 760, ...o } = {}) {
  const id = `g${n++}-`, box = h("div", { class: "ground", "aria-hidden": "true" }), draw = () => { if (box.isConnected || !box.firstChild) box.replaceChildren(art(land(W, H, { cell: 170, houses: 4, ...o, P: dark.matches ? NIGHT : DAY, id }))); else dark.removeEventListener("change", draw); };
  draw(); dark.addEventListener("change", draw); return box;
}
export const scene = (o, ...kids) => h("div", { class: "scene" }, ground(o), h("div", { class: "front" }, kids));

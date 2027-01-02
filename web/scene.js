// The land behind the way in, the welcome and an agent's computer.
// No page content or remote asset is embedded in this illustration.
import { h } from "./dom.js";
import { DAY, land, NIGHT } from "./land.js";

/** Keep the hundreds of paths out of the live page. A media source follows
 * light and dark changes without holding on to the previous screen. */
export function ground({ W = 1000, H = 760, ...o } = {}) {
  const source = P => "data:image/svg+xml," + encodeURIComponent(land(W, H, { cell: 170, houses: 4, ...o, P }));
  return h("picture", { class: "ground", "aria-hidden": "true" },
    h("source", { media: "(prefers-color-scheme: dark)", srcset: source(NIGHT) }),
    h("img", { alt: "", draggable: false, src: source(DAY) }));
}
export const scene = (o, ...kids) => h("div", { class: "scene" }, ground(o), h("div", { class: "front" }, kids));

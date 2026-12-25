// The land as a bird sees it: fields, round ones too, a river, a road, trees, houses, and clouds with their shadows on the ground.
// Drawn by us, always the same for the same seed. Behind the big moments: the website, the welcome, an agent at work.
export const DAY = { fields: ["#CDEB72", "#A6DB62", "#7CC95C", "#F8E27C", "#FBD14B", "#F9BFD6", "#C9B8FA", "#FCE9C4", "#8FD8C0", "#F59E6C"], river: "#4FB8F5", shine: "#9BDBFF", road: "#FFF6E0", hedge: "#FFFFFF", tree: "#2E9A57", treeHi: "#53BE73", cloud: "#FFFFFF", cloudLow: "#E4F1FF", shadow: "rgba(24,46,92,.16)", wall: "#FFFFFF", roof: ["#E8502E", "#F0386B", "#2F5BFF", "#8250F5"] };
export const NIGHT = { fields: ["#1F3A5C", "#1B3350", "#23466A", "#2B3F74", "#34407F", "#473A7C", "#2C2F66", "#1E2B52", "#1D4A66", "#54417C"], river: "#3C7FE0", shine: "#7DB4FF", road: "#55629B", hedge: "#16223F", tree: "#12385A", treeHi: "#1D5276", cloud: "#8C9BD6", cloudLow: "#6B7ABB", shadow: "rgba(4,8,28,.34)", wall: "#FFD979", roof: ["#5A6AB0", "#4A5AA0", "#6A5AB0", "#3F6BB0"] };
const rnd = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const f = n => +n.toFixed(1);
/** Smooth line through points. */
const smooth = p => { let d = `M${f(p[0][0])} ${f(p[0][1])}`; for (let i = 0; i < p.length - 1; i++) { const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], e = p[i + 2] ?? c; d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`; } return d; };
export function cloud(x, y, s, P, flip = 1) { // one flat side below
  const g = `M${f(x - 60 * s)} ${f(y)}a${f(22 * s)} ${f(22 * s)} 0 0 1 ${f(6 * s)} ${f(-43 * s)}a${f(34 * s)} ${f(34 * s)} 0 0 1 ${f(62 * s)} ${f(-14 * s)}a${f(27 * s)} ${f(27 * s)} 0 0 1 ${f(44 * s)} ${f(18 * s)}a${f(20 * s)} ${f(20 * s)} 0 0 1 ${f(2 * s)} ${f(39 * s)}z`;
  const t = flip < 0 ? ` transform="translate(${f(2 * x)} 0) scale(-1 1)"` : "";
  return { shadow: `<path d="${g}" fill="${P.shadow}" transform="translate(${f(46 * s)} ${f(70 * s)})${flip < 0 ? ` translate(${f(2 * x)} 0) scale(-1 1)` : ""}"/>`, body: `<path d="${g}" fill="${P.cloud}"${t}/>` };
}
export const gull = (x, y, s, c = "#fff", r = 0) => `<path transform="translate(${f(x)} ${f(y)}) rotate(${r}) scale(${s})" d="M0 0C-8 -13 -24 -17 -38 -10C-26 -10 -13 -4 -5 10L0 16L5 10C13 -4 26 -10 38 -10C24 -17 8 -13 0 0Z" fill="${c}"/>`;
export function land(W, H, { seed = 7, cell = 190, P = DAY, clouds = [], birds = [], river = true, road = true, houses = 3, id = "l" } = {}) {
  const r = rnd(seed), cols = Math.ceil(W / cell) + 2, rows = Math.ceil(H / (cell * .72)) + 2, tilt = .22, pts = [];
  for (let j = 0; j <= rows; j++) { pts.push([]); for (let i = 0; i <= cols; i++) pts[j].push([(i - 1) * cell + (r() - .5) * cell * .5 + (j - rows / 2) * cell * tilt, (j - 1) * cell * .72 + (r() - .5) * cell * .32 + (i - cols / 2) * cell * -.07]); }
  let defs = "", out = "", last = [];
  const pick = (i, j) => { let c, n = 0; do c = Math.floor(r() * P.fields.length); while (n++ < 12 && (c === last[i] || c === last[i - 1])); last[i] = c; return c; };
  let k = 0; const trees = [], spots = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const q = [pts[j][i], pts[j][i + 1], pts[j + 1][i + 1], pts[j + 1][i]], c = P.fields[pick(i, j)], d = q.map((p, n) => `${n ? "L" : "M"}${f(p[0])} ${f(p[1])}`).join("") + "Z", mx = q.reduce((s, p) => s + p[0], 0) / 4, my = q.reduce((s, p) => s + p[1], 0) / 4, kind = r(), ang = Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]) * 180 / Math.PI + (r() < .5 ? 0 : 78);
    out += `<path d="${d}" fill="${c}" stroke="${P.hedge}" stroke-width="5" stroke-linejoin="round"/>`;
    if (mx < -cell || mx > W + cell || my < -cell || my > H + cell) continue;
    if (kind < .42) { // rows of a crop
      const w = 9 + Math.floor(r() * 3) * 5, n = `${id}${k++}`; defs += `<pattern id="${n}" width="${w * 2}" height="${w * 2}" patternUnits="userSpaceOnUse" patternTransform="rotate(${f(ang)})"><rect width="${w * 2}" height="${w}" fill="#fff" fill-opacity="${P === NIGHT ? .07 : .34}"/></pattern>`; out += `<path d="${d}" fill="url(#${n})"/>`;
    } else if (kind < .56) { // watered in a circle
      const R = cell * .27; out += `<circle cx="${f(mx)}" cy="${f(my)}" r="${f(R)}" fill="${P.fields[Math.floor(r() * 3)]}"/><path d="M${f(mx)} ${f(my)}L${f(mx + R)} ${f(my)}A${f(R)} ${f(R)} 0 0 1 ${f(mx + R * .2)} ${f(my + R * .98)}Z" fill="#fff" fill-opacity="${P === NIGHT ? .1 : .4}"/>`;
    } else if (kind < .74) for (let t = 0; t < 7; t++) trees.push([mx + (r() - .5) * cell * .62, my + (r() - .5) * cell * .4, 7 + r() * 6]);
    else spots.push([mx, my]);
  }
  let wet = () => false;
  if (river) { const n = 7, y0 = H * (.3 + r() * .2), y1 = H * (.62 + r() * .25), p = Array.from({ length: n }, (_, i) => [W * (i / (n - 1) * 1.2 - .1), y0 + (y1 - y0) * i / (n - 1) + Math.sin(i * 1.9 + seed) * H * .13]), d = smooth(p), w = Math.max(26, cell * .3); wet = (x, y) => p.some((a, i) => { const b = p[i + 1]; if (!b || x < a[0] || x > b[0]) return false; const t = (x - a[0]) / (b[0] - a[0]), e = t * t * (3 - 2 * t); return Math.abs(y - (a[1] + (b[1] - a[1]) * e)) < w * .95; }); out += `<path d="${d}" fill="none" stroke="${P.hedge}" stroke-width="${f(w + 12)}"/><path d="${d}" fill="none" stroke="${P.river}" stroke-width="${f(w)}"/><path d="${d}" fill="none" stroke="${P.shine}" stroke-width="4" stroke-linecap="round" stroke-dasharray="34 90 14 60" transform="translate(0 ${f(-w * .18)})"/><path d="${d}" fill="none" stroke="${P.shine}" stroke-width="4" stroke-linecap="round" stroke-dasharray="20 120" transform="translate(0 ${f(w * .2)})"/>`; }
  if (road) { const x = W * (.2 + r() * .15), p = [[x - 60, -30], [x + 30, H * .3], [x - 30, H * .6], [x + 90, H + 30]], d = smooth(p); out += `<path d="${d}" fill="none" stroke="${P.road}" stroke-width="15"/><path d="${d}" fill="none" stroke="${P.fields[3]}" stroke-width="2.4" stroke-dasharray="14 12"/>`; }
  for (const [x, y, s] of trees) if (!wet(x, y)) out += `<circle cx="${f(x + s * .6)}" cy="${f(y + s * .7)}" r="${f(s)}" fill="${P.shadow}"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(s)}" fill="${P.tree}"/><circle cx="${f(x - s * .25)}" cy="${f(y - s * .25)}" r="${f(s * .5)}" fill="${P.treeHi}"/>`;
  spots.filter(([x, y]) => !wet(x, y) && x > 40 && x < W - 40 && y > 30 && y < H - 30).slice(0, houses * 2).forEach(([x, y], n) => { if (n % 2) return; for (let t = 0; t < 3; t++) { const hx = x + (t - 1) * 34 + r() * 8, hy = y + (r() - .5) * 26, a = f(r() * 40 - 20); out += `<g transform="translate(${f(hx)} ${f(hy)}) rotate(${a})"><rect x="-9" y="-5" width="28" height="22" fill="${P.shadow}"/><rect x="-13" y="-10" width="26" height="10" fill="${P.roof[(n + t) % 4]}"/><rect x="-13" y="0" width="26" height="10" fill="${P.roof[(n + t) % 4]}" fill-opacity=".72"/>${P === NIGHT ? `<circle cx="0" cy="13" r="4" fill="${P.wall}"/>` : ""}</g>`; } });
  const cs = clouds.map(c => cloud(...c.slice(0, 3), P, c[3])); out += cs.map(c => c.shadow).join("");
  out += birds.map(b => gull(b[0] + 30 * b[2], b[1] + 60 * b[2], b[2], P.shadow, b[3] ?? 0)).join("");
  out += cs.map(c => c.body).join("") + birds.map(b => gull(b[0], b[1], b[2], b[4] ?? "#fff", b[3] ?? 0)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${out}</svg>`;
}

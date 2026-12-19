// A single panoramic illustration, generated once on the server. Each ridge
// uses the same seeded contour at every viewport size.
function ridge(base: number, amplitude: number, seed: number, color: string) {
  let path = "M0 320";
  for (let x = 0; x <= 1200; x += 2) {
    let y = base;
    for (let i = 0; i < 7; i++) {
      y += amplitude * Math.sin(seed * (i + 1) + x * 2 ** i / 103) / 1.85 ** i;
    }
    path += `L${x} ${Math.round(y)}`;
  }
  return `<path d="${path}V320H0Z" fill="${color}"/>`;
}

export const HORIZON = `<svg aria-hidden="true" class="horizon" viewBox="0 0 1200 320" preserveAspectRatio="none">
<defs>
 <radialGradient id="sky" cx="73%" cy="72%" r="78%">
  <stop stop-color="#ffbb70"/><stop offset=".22" stop-color="#ed8666"/><stop offset=".48" stop-color="#754d65"/><stop offset=".8" stop-color="#253758"/><stop offset="1" stop-color="#162338"/>
 </radialGradient>
 <linearGradient id="shade"><stop stop-color="#0b101b" stop-opacity=".96"/><stop offset=".59" stop-color="#0b101b" stop-opacity="0"/></linearGradient>
 <linearGradient id="fade" x2="0" y2="1"><stop offset=".66" stop-color="#0b0e14" stop-opacity="0"/><stop offset="1" stop-color="#0b0e14"/></linearGradient>
</defs>
<rect width="1200" height="320" fill="url(#sky)"/>
<circle cx="876" cy="191" r="54" fill="#ffe3aa"/>
${ridge(200, 18, 2, "#ad5d58")}
${ridge(227, 30, 4, "#754357")}
${ridge(242, 36, 6, "#42344d")}
${ridge(258, 33, 1, "#24263e")}
${ridge(291, 38, 3, "#101826")}
<rect width="1200" height="320" fill="url(#shade)"/>
<rect width="1200" height="320" fill="url(#fade)"/>
<path d="M430 205 Q730 185 976 73" fill="none" stroke="#ffe7c5" stroke-opacity=".65" stroke-dasharray="5 7"/>
<path transform="translate(1000 62) rotate(-23)" d="M24 0Q22 -3 12 -3H5L-9 -18H-14L-7 -3H-18L-23 -8H-26L-23 0L-26 8H-23L-18 3H-7L-14 18H-9L5 3H12Q22 3 24 0" fill="#fff4dc"/>
</svg>`;

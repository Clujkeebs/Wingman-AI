// "Turn it down", "volume to 30", "make the screen brighter", "pause the music": said a hundred times a day, meant in one way only, and
// the Wingman app can do them itself. No model, no other app, no screen control.
export type Dial = { what: "volume" | "brightness"; /** 0 to 1. */ to?: number; /** -1 to 1. */ by?: number; mute?: boolean } | { what: "sound"; play: boolean } | { what: "light"; on: boolean };

const MY = "(?:(?:the|my|this) )?(?:ipad'?s? |iphone'?s? |phone'?s? |music |sound |media |screen'?s? |display )?";
const VOL = `${MY}(?:volume|sound level)`, LIGHT = `${MY}brightness`, SCREEN = "(?:the |my |this )?(?:screen|display|ipad|phone)";
const MUCH = "(?: (?:just )?(a (?:tiny |little )?bit|a little|a tad|slightly|some|a lot|way|much|all the way|more|a bit more|a little more|even more))?(?: please)?";
const LEVEL = "(?:(\\d{1,3}) ?(?:%|percent)?|(half|halfway|max|maximum|full|the max|the maximum|minimum|the minimum|zero|low|a low level|medium|high))";
const WORDS: Record<string, number> = { half: 0.5, halfway: 0.5, max: 1, maximum: 1, full: 1, "the max": 1, "the maximum": 1, minimum: 0, "the minimum": 0, zero: 0, low: 0.2, "a low level": 0.2, medium: 0.5, high: 0.8 };
const step = (much = "", up: boolean): { to?: number; by?: number } => much === "all the way" ? { to: up ? 1 : 0 } : { by: (up ? 1 : -1) * (/tiny|bit|little|tad|slightly/.test(much) ? 0.08 : /lot|way|much|even/.test(much) ? 0.3 : 0.15) };
const level = (n?: string, w?: string): number | undefined => n != null ? Number(n) <= 100 ? Number(n) / 100 : undefined : w ? WORDS[w] : undefined;
const SET = "(?:(?:set|turn|put|bring|change|take|crank) )?", MOVE = "(?:turn|put|bring|take|crank|make)";
const both = (name: string) => ({
  to: new RegExp(`^${SET}${name}(?: up| down)?(?: to| at)? ${LEVEL}(?: please)?$`), after: new RegExp(`^${MOVE} (up|down) ${name}${MUCH}$`), before: new RegExp(`^(?:${MOVE} )?${name} (up|down|higher|lower)${MUCH}$`),
  way: new RegExp(`^(?:${MOVE} )?${name} (all the way|a bit|a little|a lot|way) (up|down)(?: please)?$`), step: new RegExp(`^(raise|increase|lower|decrease|reduce) ${name}${MUCH}$`), stepTo: new RegExp(`^(?:raise|increase|lower|decrease|reduce|${MOVE.slice(3, -1)}) (?:(?:up|down) )?${name} to ${LEVEL}(?: please)?$`), full: new RegExp(`^(full|max|maximum|half|low|minimum) ${name}$`),
});
const NAMES = [["volume", both(VOL)], ["brightness", both(LIGHT)]] as const;
const PLAYING = "(?:the |my |this |that )?(?:music|song|audio|sound|track|podcast|playback|radio|audiobook)";

/** `u`: lower case, without the full stop. Null: it is not only about one of these. */
export function dial(u: string): Dial | null {
  let m: RegExpMatchArray | null;
  // Only a full request for the display or sound. Never treat an absolute target as a step.
  const es = u.match(/^(?:por favor,? )?(sube|aumenta|baja|reduce)( un poco)? (el volumen|el brillo(?: de (?:la |mi )?pantalla)?|la intensidad de (?:la |mi )?pantalla)( un poco)?(?:,? por favor)?$/);
  if (es) return { what: es[3] === "el volumen" ? "volume" : "brightness", ...step(es[2] || es[4] ? "a little" : "", /^(?:sube|aumenta)$/.test(es[1]!)) };
  for (const [what, r] of NAMES) {
    if ((m = u.match(r.to)) || (m = u.match(r.stepTo))) { const to = level(m[1], m[2]); return to == null ? null : { what, to }; }
    if ((m = u.match(r.after)) || (m = u.match(r.before))) return { what, ...step(m[2], /up|higher/.test(m[1]!)) };
    if ((m = u.match(r.way))) return { what, ...step(m[1], m[2] === "up") };
    if ((m = u.match(r.step))) return { what, ...step(m[2], /raise|increase/.test(m[1]!)) };
    if ((m = u.match(r.full))) return { what, to: WORDS[m[1]!]! };
  }
  if ((m = u.match(/^(?:(?:turn|switch|put) )?(on|off) (?:the |my |your )?(?:flash ?light|torch|flash)(?: please)?$/)) || (m = u.match(/^(?:(?:turn|switch|put) )?(?:the |my |your )?(?:flash ?light|torch) (on|off)(?: please)?$/))) return { what: "light", on: m[1] === "on" };
  if ((m = u.match(new RegExp(`^turn it (up|down)${MUCH}$`)))) return { what: "volume", ...step(m[2], m[1] === "up") };
  if ((m = u.match(/^(?:make it |play it |turn it |(?:it's|that's) (?:too|so) )?(?:(a bit|a little|a lot|much|way) )?(louder|quieter|softer|loud|quiet)(?: please)?$/))) {
    const too = /^(?:it's|that's)/.test(u); if (/^(?:loud|quiet)$/.test(m[2]!) && !too) return null; return { what: "volume", ...step(m[1], /loud/.test(m[2]!) !== too) };
  }
  if ((m = u.match(/^(?:talk|speak) (?:(a bit|a little|a lot|much|way) )?(louder|up|quieter|softer|more quietly)(?: please)?$/))) return { what: "volume", ...step(m[1], /louder|up/.test(m[2]!)) };
  if ((m = u.match(/^(mute|unmute|silence)(?: (?:it|(?:the |my |this )?(?:ipad|phone|sound|volume|audio|music|video)))?(?: please)?$/)) || (m = u.match(/^(?:turn|switch) (?:the |my )?(?:sound|audio) (off|on)$/))) return { what: "volume", mute: /^(?:mute|silence|off)$/.test(m[1]!) };
  if ((m = u.match(new RegExp(`^(dim|darken|brighten|lighten)(?: (?:up|down))? ${SCREEN}${MUCH}$`)))) return { what: "brightness", ...step(m[2], /bright|light/.test(m[1]!)) };
  if ((m = u.match(new RegExp(`^make ${SCREEN} (?:(a bit|a little|a lot|much|way) )?(brighter|lighter|darker|dimmer|less bright)(?: please)?$`)))) return { what: "brightness", ...step(m[1], /^(?:brighter|lighter)$/.test(m[2]!)) };
  if ((m = u.match(new RegExp(`^${SCREEN} is (?:way )?too (bright|dark|dim)$`)))) return { what: "brightness", ...step("", m[1] !== "bright") };
  if (/^(?:pause|stop) what (?:i'm|i am|we're|we are) listening to$/.test(u)) return { what: "sound", play: false };
  if (new RegExp(`^(?:pause|stop|turn off|switch off) ${PLAYING}(?: please)?$`).test(u)) return { what: "sound", play: false };
  if (new RegExp(`^(?:(?:resume|unpause|continue) ${PLAYING}|(?:play|start) ${PLAYING} again|turn ${PLAYING} back on|(?:keep|go on|carry on) playing)(?: please)?$`).test(u)) return { what: "sound", play: true };
  return null;
}

/** What is said once it is done, from what the device answered. */
export function dialed(d: Dial, now: unknown): string {
  const at = typeof now === "number" ? Math.round(now * 100) : null;
  if (d.what === "sound") return now === "still" ? "That app didn't let me. Tap pause there." : now === "nothing" ? (d.play ? "There is nothing I paused." : "Nothing is playing.") : d.play ? "Playing again." : "Paused.";
  if (d.what === "light") return d.on ? "The light is on." : "The light is off.";
  if (d.what === "volume" && d.mute != null) return d.mute ? "Muted." : `Sound is back on${at == null ? "" : `, at ${at} percent`}.`;
  const name = d.what === "volume" ? "Volume" : "Brightness"; return at == null ? "Done." : at >= 100 ? `${name} is all the way up.` : at <= 0 ? `${name} is all the way down.` : `${name} ${at} percent.`;
}

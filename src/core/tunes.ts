// "Play some Queen", "next song", "what's playing": the app on the device looks it up in their own music, then in Apple Music, and plays it
// by itself. Only for words that can mean nothing but music; a video, a game or "play it on Spotify" go other ways.
export type Tune = { do: "play"; what: string; kind?: "song" | "album" | "artist" | "playlist"; shuffle?: boolean } | { do: "now" | "next" | "back" };

const NOT_MUSIC = /\b(?:videos?|movies?|films?|trailers?|episodes?|shows?|series|games?|chess|cards?|poker|roblox|minecraft|fortnite|youtube|you tube|spotify|netflix|soundcloud|tik ?tok|hulu|podcasts?|audiobooks?|news|radio|white noise|recording|recordings|voice ?mails?|voice ?memos?|messages?|on my (?:mac|pc|computer|laptop|tv|speakers?)|role|tag|catch|part|dead|along|around|with (?:me|it|this|that|him|her|them|us|my \w+))\b/i;
const VAGUE = /^(?:it|this|that|those|these|them|something|anything|some|one|music|songs?|tunes?|again|on|off|next|sound|audio|back|the (?:next|last|previous|first|same)(?: one| song)?|(?:it|that|this) again|(?:my|the|some) (?:music|songs?|tunes?))$/i;

/** `u`: lower case, without the full stop. `cased`: the same as it was said. Null: it is not only about music. */
export function tune(u: string, cased = u): Tune | null {
  const low = u.replace(/^please /, "").replace(/ please$/, "").trim(); cased = cased.trim().replace(/[.!?]+$/, "").replace(/^please /i, "").replace(/ please$/i, "").trim();
  if (/^(?:(?:play |go to |skip to )?(?:the )?next (?:song|track|tune|one)|skip(?: (?:this|the|that|it))?(?: (?:song|track|tune|one))?|(?:i )?(?:don't|do not) (?:like|want) this song)$/.test(low)) return { do: "next" };
  if (/^(?:(?:play |go (?:back )?to )?(?:the )?(?:previous|last) (?:song|track|tune)(?: again)?|go back (?:a|one) (?:song|track)|back (?:a|one) (?:song|track))$/.test(low)) return { do: "back" };
  if (/^(?:what(?:'s| is) (?:playing|this song|that song|the name of this song|this track|on right now)(?: (?:right )?now)?|(?:what|which) (?:song|track|music) is (?:this|that|playing|on)(?: (?:right )?now)?|who (?:sings|is singing|plays|is) this(?: song)?|name (?:this|that) song|what am i listening to)$/.test(low)) return { do: "now" };
  const m = cased.match(/^(?:(shuffle)|play|put on|start playing|throw on)(?: me)? (.{2,90})$/i); if (!m || NOT_MUSIC.test(cased)) return null; let what = m[2]!.trim(), shuffle = !!m[1]; if (/^(?:it|this|that) (?:louder|quieter|again|back|on\b)/i.test(what)) return null;
  if (/ on shuffle$/i.test(what)) { what = what.replace(/ on shuffle$/i, ""); shuffle = true; } const more = shuffle ? { shuffle } : {};
  let k: RegExpMatchArray | null;
  if ((k = what.match(/^(?:the |my )?(.+?) playlist$/i)) || (k = what.match(/^(?:the |my )?playlist (?:called |named )?(.+)$/i))) return { do: "play", what: k[1]!, kind: "playlist", ...more };
  if ((k = what.match(/^(?:the )?album (?:called |named )?(.+)$/i)) || (k = what.match(/^(?:the |that )?(.+?) album$/i))) return { do: "play", what: k[1]!, kind: "album", ...more };
  if ((k = what.match(/^(?:the )?(?:song|track) (?:called |named )?(.+)$/i))) return { do: "play", what: k[1]!, kind: "song", ...more };
  if ((k = what.match(/^(?:(?:some )?(?:songs?|music|something|anything|tunes?) (?:by|from)|(?:some|a little|a bit of|more)) (.+)$/i)) && !VAGUE.test(k[1]!)) return { do: "play", what: k[1]!.replace(/ (?:music|songs|tunes)$/i, ""), ...(/ (?:by|from) /i.test(` ${what} `) && !/^some (?!songs? |music |something )/i.test(what) ? { kind: "artist" as const } : {}), ...more };
  // "Put on" and "play" with two plain words may be anything ("put on hold", "put on a timer"): only "play" goes on alone.
  if (!/^(?:play|shuffle|start playing)/i.test(cased) || VAGUE.test(what) || /^(?:a|an|to|for|at|in|with|the (?:first|second|third|last) )\b/i.test(what)) return null;
  return { do: "play", what, ...more };
}

const by = (r: any) => String(r?.by ?? "").trim().slice(0, 100), name = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
/** What is said when the device answered. */
export function tuned(t: Tune, r: any): string {
  if (t.do === "next") return "Next one."; if (t.do === "back") return "One back.";
  if (t.do === "now") return name(r?.title) ? `${r.paused ? "Paused: " : "This is "}${name(r.title)}${by(r) ? ` by ${by(r)}` : ""}.` : "Nothing is on in the Music app. Apple doesn't let me see what other apps play.";
  return `Playing ${name(r?.playing) || (t as { what: string }).what}${by(r) ? ` by ${by(r)}` : ""}.`;
}

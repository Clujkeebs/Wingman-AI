// "Open my card sales app", "show my replies", "go to your settings", "show me what you remember": places inside Wingman itself. The app goes
// there at once. None of it is an app on the iPad, and nothing for it is ever done with screen control.
export interface Room { /** things, today, files, notes, mail, tact, home, settings, settings:<page>, mini:<slug> */ to: string; name: string }
const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const YOURS = "(?:your|wingman(?:'s)?|the wingman|this app's|the app's)";
const PLACES: [RegExp, string, string][] = [
  [new RegExp(`^(?:${YOURS} settings|settings (?:of|for|in) (?:wingman|this app|here)|settings in here)$`), "settings", "Settings"],
  [/^(?:apps and accounts|(?:my |the )?(?:connected|linked) (?:apps|accounts|services)|(?:my |your )?connections|(?:my )?accounts and apps)$/, "settings:connections", "Apps and accounts"],
  [/^(?:(?:my|your) ais|(?:the |your )?ai settings|(?:my|the) ai models)$/, "settings:ais", "Your AIs"],
  [/^(?:your voice settings|(?:the )?voice settings)$/, "settings:voice", "Voice"],
  [/^(?:what (?:you|it) may do alone|(?:your|the) permissions|what you(?:'re| are) allowed to do)$/, "settings:alone", "What it may do alone"],
  [/^(?:the )?(?:screen control|screen control settings)$/, "settings:screen", "Screen control"],
  [/^(?:what (?:you|it) remembers?(?: about me)?|what you know about me|(?:your|my) memor(?:y|ies))$/, "settings:memory", "What it remembers"],
  [/^(?:everything (?:you|it) (?:did|have done|has done)|(?:your|the|my) (?:history|activity)(?: log)?|activity)$/, "settings:activity", "Everything it did"],
  [/^(?:my things|(?:my |the )?(?:small|little|mini) apps|(?:all )?(?:my|the) apps (?:you|we|i) (?:made|built)|my apps in (?:here|wingman))$/, "things", "My things"],
  [/^(?:today|(?:the |my )?today page)$/, "today", "Today"],
  [/^(?:(?:the |my |all )?(?:the )?files (?:you|my agents?|the agents?|it) (?:made|wrote|sent me|gave me|have made)|(?:your|wingman(?:'s)?) files|files from (?:you|my agents?))$/, "files", "Files"],
  [/^(?:(?:the |my )?(?:meeting|class|lecture|voice) notes|(?:the |my )?notes you (?:took|wrote|made)|(?:your|wingman(?:'s)?) notes)$/, "notes", "Notes"],
  [/^(?:(?:my |the )?repl(?:y|ies)|(?:the |my )?(?:drafts|answers) (?:you wrote|to send)|(?:the |my )?mails? (?:that )?(?:need|needs|wait|waits|waiting)(?: for)?(?: an?)?(?: answer| reply)?)$/, "mail", "Replies"],
  [/^(?:my )?tact(?: page)?$|^what (?:tact|all my ais) (?:knows?|remembers?)(?: about me)?$/, "tact", "Tact"],
  [new RegExp(`^(?:${YOURS} (?:home ?(?:page|screen)?|main (?:page|screen)|chat|talk)|the (?:main|first) (?:page|screen)|(?:our|the) (?:chat|conversation|talk)(?: with you)?)$`), "home", "Wingman"],
];
/** `minis`: the small apps they made here, the newest first. */
export function room(u: string, minis: readonly { slug: string; title: string }[]): Room | null {
  const m = u.toLowerCase().replace(/[’]/g, "'").replace(/[.!?,]+$/g, "").replace(/,/g, "").replace(/\s+/g, " ").trim().match(/^(?:(?:please|can you|could you|will you|would you|now|okay|ok|hey) )*(?:open up|open|go back to|go to|show me|show|take me to|bring up|pull up|switch to|let me see|back to|get me to|where(?:'s| is| are)) (.{2,60}?)(?: (?:please|again|now|for me))*$/); if (!m) return null;
  const said = m[1]!, place = PLACES.find(p => p[0].test(said) || p[0].test(said.replace(/ (?:page|screen|section)$/, ""))); if (place) return { to: place[1], name: place[2] };
  if (/^(?:the |my )?(?:new |last |latest |newest )?(?:small )?app (?:you|we|i) (?:just )?(?:made|built)(?: me| for me)?$|^my (?:new|newest|latest) app$/.test(said) && minis[0]) return { to: `mini:${minis[0].slug}`, name: minis[0].title };
  const k = flat(said.replace(/^(?:my|the|our) /, "").replace(/ (?:app|list|tracker|page)$/, "")), whole = flat(said.replace(/^(?:my|the|our) /, "")), hit = minis.filter(a => { const t = flat(a.title), s = flat(a.title.replace(/ (?:app|list|tracker)$/i, "")); return (t === whole || t === k || s === k) && (/^my /.test(said) || !/^(?:home|settings|mail|messages|photos|notes|calendar|camera|music|maps|files|clock|safari|phone|news|weather|reminders|health|books|contacts)$/.test(t)); });
  return hit.length ? { to: `mini:${hit[0]!.slug}`, name: hit[0]!.title } : null;
}
/** "Delete my card sales app": the slugs of the small apps that go. A title of one word needs "my" or "app", because it may be anything. */
export function clearing(u: string, minis: readonly { slug: string; title: string }[]): string[] | null {
  const m = u.toLowerCase().replace(/[’]/g, "'").replace(/[.!?,]+$/g, "").replace(/\s+/g, " ").trim().match(/^(?:(?:please|can you|could you|will you|would you|now|okay|ok|hey) )*(?:delete|remove|get rid of|trash|erase|ditch|scrap|throw away) (.{2,60}?)(?: (?:please|now|for me|completely|for good))*$|^(?:(?:okay|ok|hey|now) )*i (?:don't|do not) (?:need|want) (.{2,60}?) (?:anymore|any more|any longer)$/); if (!m || !minis.length) return null;
  const said = (m[1] ?? m[2])!; if (/^(?:all|every(?: one)?)(?: of)? (?:my |the )?(?:(?:small|little|mini) apps?|apps you (?:made|built))$/.test(said)) return minis.map(a => a.slug);
  const sure = /^(?:my|our) | (?:app|list|tracker)$/.test(said), k = flat(said.replace(/^(?:my|the|our) /, "")), short = flat(said.replace(/^(?:my|the|our) /, "").replace(/ (?:app|list|tracker)$/, "")), hit = minis.filter(a => { const t = flat(a.title), s = flat(a.title.replace(/ (?:app|list|tracker)$/i, "")); return (t === k || t === short || s === short) && (sure || / /.test(a.title)); });
  return hit.length === 1 ? [hit[0]!.slug] : null;
}
/** Where it is, for an app that can't go there by itself yet. */
export const whereIs = (r: Room): string => r.to === "settings" ? "That's behind the gear at the top." : r.to.startsWith("settings:") ? `That's behind the gear at the top, ${/^settings:(?:memory|activity)$/.test(r.to) ? `under More, ${r.name}` : `under ${r.name}`}.` : r.to === "things" ? "That's behind the four squares at the top." : r.to === "home" ? "That's here." : `That's behind the four squares at the top, under ${r.name}.`;

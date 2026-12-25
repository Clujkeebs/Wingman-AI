// Opening an app without touching the screen: most apps answer to an address of their own, and the Wingman app can open one by itself
// while it is in front. Nothing takes over the iPad for that, and Apple's "Automation Running" label never shows. Each list is tried in
// order; a web address comes last, and iPadOS opens the site's own app for it when there is one.
import { appKey } from "./apps.js";

const APPLE: Record<string, string[]> = {
  messages: ["messages://", "sms:"], safari: ["x-web-search://", "https://www.apple.com"], settings: ["App-prefs:"], notes: ["mobilenotes://"], mail: ["message://"], maps: ["maps://"],
  photos: ["photos-redirect://"], calendar: ["calshow://"], music: ["music://"], reminders: ["x-apple-reminderkit://"], "app store": ["itms-apps://apps.apple.com"], files: ["shareddocuments://"],
  clock: ["clock-alarm://"], shortcuts: ["shortcuts://"], facetime: ["facetime://"], podcasts: ["podcasts://"], books: ["ibooks://"], news: ["applenews://"], stocks: ["stocks://"], weather: ["weather://"],
  "apple tv": ["videos://"], "voice memos": ["voicememos://"], freeform: ["freeform://"], "find my": ["findmy://"], health: ["x-apple-health://"], contacts: ["contacts://"], camera: ["camera://"],
  translate: ["translate://"], calculator: ["calc://"], "test flight": ["itms-beta://"], testflight: ["itms-beta://"],
};
/** name, its own address, and the site. */
const OTHERS: [string, string, string?][] = [
  ["ebay", "ebay://", "https://www.ebay.com"], ["youtube", "youtube://", "https://www.youtube.com"], ["youtube music", "youtubemusic://", "https://music.youtube.com"], ["gmail", "googlegmail://", "https://mail.google.com"],
  ["google", "google://", "https://www.google.com"], ["chrome", "googlechrome://"], ["google chrome", "googlechrome://"], ["firefox", "firefox://"], ["google maps", "comgooglemaps://", "https://www.google.com/maps"], ["google drive", "googledrive://", "https://drive.google.com"],
  ["google docs", "googledocs://", "https://docs.google.com"], ["google sheets", "googlesheets://", "https://sheets.google.com"], ["google slides", "googleslides://", "https://slides.google.com"], ["google calendar", "com.google.calendar://", "https://calendar.google.com"], ["google photos", "googlephotos://", "https://photos.google.com"], ["google classroom", "gclassroom://", "https://classroom.google.com"],
  ["amazon", "com.amazon.mobile.shopping://", "https://www.amazon.com"], ["reddit", "reddit://", "https://www.reddit.com"], ["github", "github://", "https://github.com"], ["claude", "claude://", "https://claude.ai"], ["chatgpt", "chatgpt://", "https://chatgpt.com"], ["perplexity", "perplexity-app://", "https://www.perplexity.ai"], ["gemini", "", "https://gemini.google.com"], ["grok", "", "https://grok.com"],
  ["spotify", "spotify://", "https://open.spotify.com"], ["netflix", "nflx://", "https://www.netflix.com"], ["hulu", "hulu://", "https://www.hulu.com"], ["disney plus", "disneyplus://", "https://www.disneyplus.com"], ["prime video", "aiv://", "https://www.primevideo.com"], ["max", "", "https://www.max.com"], ["twitch", "twitch://", "https://www.twitch.tv"], ["audible", "audible://", "https://www.audible.com"], ["kindle", "kindle://", "https://read.amazon.com"],
  ["instagram", "instagram://", "https://www.instagram.com"], ["facebook", "fb://", "https://www.facebook.com"], ["messenger", "fb-messenger://", "https://www.messenger.com"], ["whatsapp", "whatsapp://", "https://web.whatsapp.com"], ["telegram", "tg://", "https://web.telegram.org"], ["twitter", "twitter://", "https://x.com"], ["x", "twitter://", "https://x.com"], ["tiktok", "snssdk1233://", "https://www.tiktok.com"], ["snapchat", "snapchat://", "https://web.snapchat.com"], ["pinterest", "pinterest://", "https://www.pinterest.com"], ["linkedin", "linkedin://", "https://www.linkedin.com"], ["discord", "discord://", "https://discord.com/app"], ["slack", "slack://", "https://app.slack.com"],
  ["zoom", "zoomus://", "https://app.zoom.us"], ["microsoft teams", "msteams://", "https://teams.microsoft.com"], ["teams", "msteams://", "https://teams.microsoft.com"], ["outlook", "ms-outlook://", "https://outlook.office.com"], ["onenote", "onenote://", "https://www.onenote.com"], ["word", "ms-word://", "https://word.cloud.microsoft"], ["excel", "ms-excel://", "https://excel.cloud.microsoft"], ["powerpoint", "ms-powerpoint://", "https://powerpoint.cloud.microsoft"],
  ["notion", "notion://", "https://www.notion.so"], ["todoist", "todoist://", "https://app.todoist.com"], ["trello", "trello://", "https://trello.com"], ["obsidian", "obsidian://"], ["goodnotes", "goodnotes://"], ["notability", "notability://"], ["procreate", "procreate://"], ["canva", "canva://", "https://www.canva.com"], ["figma", "figma://", "https://www.figma.com"], ["duolingo", "duolingo://", "https://www.duolingo.com"], ["quizlet", "quizlet://", "https://quizlet.com"], ["canvas student", "canvas-student://"],
  ["uber", "uber://", "https://m.uber.com"], ["uber eats", "ubereats://", "https://www.ubereats.com"], ["lyft", "lyft://", "https://www.lyft.com"], ["doordash", "doordash://", "https://www.doordash.com"], ["instacart", "instacart://", "https://www.instacart.com"], ["airbnb", "airbnb://", "https://www.airbnb.com"], ["expedia", "expda://", "https://www.expedia.com"], ["waze", "waze://", "https://www.waze.com"], ["yelp", "yelp://", "https://www.yelp.com"], ["strava", "strava://", "https://www.strava.com"],
  ["venmo", "venmo://", "https://venmo.com"], ["paypal", "paypal://", "https://www.paypal.com"], ["cash app", "cashapp://", "https://cash.app"], ["robinhood", "robinhood://", "https://robinhood.com"], ["coinbase", "coinbase://", "https://www.coinbase.com"], ["stripe", "stripe://", "https://dashboard.stripe.com"],
  ["etsy", "etsy://", "https://www.etsy.com"], ["walmart", "walmart://", "https://www.walmart.com"], ["target", "target://", "https://www.target.com"], ["best buy", "bestbuy://", "https://www.bestbuy.com"], ["temu", "temu://", "https://www.temu.com"], ["shein", "", "https://www.shein.com"], ["whatnot", "whatnot://", "https://www.whatnot.com"], ["shopify", "shopify://", "https://admin.shopify.com"], ["mercari", "mercari://", "https://www.mercari.com"], ["poshmark", "poshmark://", "https://poshmark.com"], ["tcgplayer", "", "https://www.tcgplayer.com"], ["depop", "depop://", "https://www.depop.com"],
  ["roblox", "roblox://", "https://www.roblox.com"], ["steam", "steammobile://", "https://store.steampowered.com"], ["railway", "", "https://railway.com/dashboard"], ["vercel", "", "https://vercel.com/dashboard"], ["sidestore", "sidestore://"], ["wireguard", "wireguard://"], ["goodreads", "goodreads://", "https://www.goodreads.com"], ["craigslist", "", "https://www.craigslist.org"], ["wikipedia", "wikipedia://", "https://www.wikipedia.org"],
];
const LINKS = new Map<string, string[]>([...Object.entries(APPLE), ...OTHERS.map(([n, own, site]): [string, string[]] => [n, [own, site ?? ""].filter(Boolean)])]);
const flat = (s: string) => appKey(s).replace(/[^a-z0-9]/g, "");
const FLAT = new Map([...LINKS].map(([n, l]) => [flat(n), l]));

/** What to open for an app by its name, the best first. Empty: only the screen gets there. */
export const appLinks = (name: string): string[] => FLAT.get(flat(name)) ?? FLAT.get(flat(name.replace(/\bapp$/i, ""))) ?? [];

/** The same on a computer, where only what has an address on the web can be opened: a site, a page of it, or the way somewhere. */
export function onTheWeb(step: { tool: string; args: any }): string | null {
  const at = step.tool === "open_app" ? appLinks(String(step.args.app)).find(u => u.startsWith("https://")) ?? "" : /^open_(?:url|site)$/.test(step.tool) ? String(step.args.url).replace(/^maps:\/\/\?daddr=/, "https://www.google.com/maps/dir/?api=1&destination=").replace(/^https:\/\/m\./, "https://www.") : "";
  return /^https:\/\/[^\s"'<>\\]+$/.test(at) && at.length < 2000 && mayOpen(at) ? at : null;
}

/** An address the Wingman app may open. Its own and the screen control's stay out: those start things. */
export function mayOpen(url: string): boolean {
  const scheme = url.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  return !!scheme && url.length < 4000 && !/^(?:javascript|data|file|blob|about|wingman|ictrl|sideload|apple-magnifier)$/.test(scheme) && !/[\u0000-\u001f]/.test(url);
}

// Finding the right app by the name the owner says. A wrong app is worse than none: a name must match, never just look alike.
/** Apps that come with the device, so opening them needs no search. */
const BUNDLES: Record<string, string> = {
  messages: "com.apple.MobileSMS", safari: "com.apple.mobilesafari", settings: "com.apple.Preferences", notes: "com.apple.mobilenotes",
  mail: "com.apple.mobilemail", maps: "com.apple.Maps", photos: "com.apple.mobileslideshow", calendar: "com.apple.mobilecal",
  music: "com.apple.Music", reminders: "com.apple.reminders", "app store": "com.apple.AppStore", files: "com.apple.DocumentsApp",
  clock: "com.apple.mobiletimer", camera: "com.apple.camera", shortcuts: "com.apple.shortcuts",
};
export const appKey = (s: string) => s.replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
export const builtIn = (name: string): string | undefined => Object.hasOwn(BUNDLES, appKey(name)) ? BUNDLES[appKey(name)] : undefined;
/** com.apple.calculator, but not Trip.com. */
export const isBundle = (s: string) => /^[a-z][\w-]*(\.[\w-]+){2,}$/i.test(s);

/** The found app that carries this name: exactly, before a separator ("Gmail - Email by Google"), or as the name in its
 *  bundle id ("eBay online shopping", com.ebay.iphone). YouTube never opens YouTube Music. */
export function matchApp(name: string, apps: { name?: unknown; bundle_id?: unknown }[]): string | undefined {
  const key = appKey(name);
  if (!key) return;
  const all = apps.filter(a => typeof a?.bundle_id === "string" && a.bundle_id).map(a => ({ name: appKey(String(a.name ?? "")), id: String(a.bundle_id) }));
  const named = ({ name: n, id }: { name: string; id: string }) => {
    const parts = id.toLowerCase().split("."), last = parts.at(-1), word = key.replace(/ /g, "");
    return ` ${n} `.includes(` ${key} `) && (last === word || (/^(ios|iphone|ipad|app|mobile)$/.test(last!) && parts.at(-2) === word));
  };
  return (all.find(a => a.name === key) ?? all.find(a => a.name.startsWith(key) && /^\s*[:\-–—|(,·]/.test(a.name.slice(key.length))) ?? all.find(named))?.id;
}

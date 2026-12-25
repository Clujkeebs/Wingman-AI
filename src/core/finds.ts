// "Search YouTube for card grading", "find a Charizard on eBay", "open Amazon and look for sleeves": the page with the results opens at
// once, on the site they named. Finding out something about the results is for a model.
const GO: [RegExp, string, string][] = [
  [/^you ?tube$/, "YouTube", "https://m.youtube.com/results?search_query="], [/^e ?bay sold(?: listings| items| prices)?$|^sold (?:listings|items) on e ?bay$/, "eBay for what sold", "https://www.ebay.com/sch/i.html?LH_Sold=1&LH_Complete=1&_nkw="],
  [/^e ?bay$/, "eBay", "https://www.ebay.com/sch/i.html?_nkw="], [/^amazon$/, "Amazon", "https://www.amazon.com/s?k="], [/^reddit$/, "Reddit", "https://www.reddit.com/search/?q="],
  [/^google images$/, "Google Images", "https://www.google.com/search?udm=2&q="], [/^(?:google|the web|the internet|online|the net)$/, "Google", "https://www.google.com/search?q="], [/^wikipedia$/, "Wikipedia", "https://en.wikipedia.org/w/index.php?search="],
  [/^spotify$/, "Spotify", "https://open.spotify.com/search/"], [/^apple music$/, "Apple Music", "https://music.apple.com/us/search?term="], [/^netflix$/, "Netflix", "https://www.netflix.com/search?q="],
  [/^etsy$/, "Etsy", "https://www.etsy.com/search?q="], [/^walmart$/, "Walmart", "https://www.walmart.com/search?q="], [/^target$/, "Target", "https://www.target.com/s?searchTerm="], [/^best buy$/, "Best Buy", "https://www.bestbuy.com/site/searchpage.jsp?st="],
  [/^(?:facebook )?marketplace$/, "Marketplace", "https://www.facebook.com/marketplace/search/?query="], [/^tik ?tok$/, "TikTok", "https://www.tiktok.com/search?q="], [/^pinterest$/, "Pinterest", "https://www.pinterest.com/search/pins/?q="],
  [/^(?:twitter|x)$/, "X", "https://x.com/search?q="], [/^git ?hub$/, "GitHub", "https://github.com/search?q="], [/^tcg ?player$/, "TCGplayer", "https://www.tcgplayer.com/search/all/product?q="], [/^(?:google |apple )?maps$/, "Maps", "maps://?q="],
];
const AT = "(you ?tube|e ?bay sold(?: listings| items| prices)?|e ?bay|amazon|reddit|google images|google|the web|the internet|online|wikipedia|spotify|apple music|netflix|etsy|walmart|target|best buy|facebook marketplace|marketplace|tik ?tok|pinterest|twitter|x|git ?hub|tcg ?player|google maps|apple maps|maps)";
/** Theirs, or a question about what is there, or a second thing to do with it. */
const NOT = /^(?:my|our|his|her|their|this|that|these|those|it|them|out|something|anything|someone|what|how|who|why|where|when|if|whether|which)\b|\b(?:cheapest|best|newest|latest price|lowest|highest|average|price of|how much|worth|under \$?\d+.*\bthat\b)\b/, THEN = /\b(?:and|then) (?:then )?(?:buy|add|send|tell|open|text|list|read|play|save|order|bid|put|give|make|compare|write|let|show|message|check|see|find)\b/;
/** A web search and nothing more: no second job behind it, and not "reddit for sleeves", which was not understood. */
export const plain = (what: string) => !THEN.test(what) && !new RegExp(`^${AT} for `).test(what);

/** `u`: lower case, without the full stop. Null: no plain search on a site that is known. */
export function finds(u: string): { url: string; say: string } | null {
  const s = u.replace(/^(?:please |can you |could you )+/, "").replace(/,? (?:please|for me|real quick)$/, ""); let what = "", at = "", m: RegExpMatchArray | null;
  if ((m = s.match(new RegExp(`^search (?:on |in |up )?${AT} (?:for|and find) (.+)$`))) || (m = s.match(new RegExp(`^(?:open(?: up)?|go to|pull up) ${AT},? and (?:then )?(?:search(?: for)?|find|look for|look up) (?:me )?(.+)$`)))) { at = m[1]!; what = m[2]!; }
  else if ((m = s.match(new RegExp(`^(?:search(?: for)?|look up|look for|find) (?:me )?(.+?) (?:on|in) ${AT}$`)))) { what = m[1]!; at = m[2]!; if (/^(?:the web|the internet|online)$/.test(at) && !/^search/.test(s)) return null; } // "find a plumber online" is a job
  if (!what || NOT.test(what) || THEN.test(what) || what.length > 90) return null;
  const to = GO.find(g => g[0].test(at)); if (!to) return null; const top = /eBay/.test(to[1]) ? what.match(/^(.+?) (?:for )?(?:under|below|less than) \$?(\d{1,6})(?: dollars| bucks)?$/) : null; // eBay reads "under 500" as words of the title
  return { url: `${to[2]}${encodeURIComponent((top ? top[1]! : what).replace(/^(?:some|a|an) /, ""))}${top ? `&_udhi=${top[2]}` : ""}`, say: `Searching ${to[1]}.` };
}

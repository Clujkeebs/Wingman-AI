// A post they saw somewhere, by its link: what it says and who wrote it, read the way the site itself offers it to other pages. No sign-in,
// no browser, and nothing of the owner's goes along but the link. What comes back is a stranger's words, always.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface Post { text: string; by: string; at: string; link: string }
const plain = (h: string) => h.replace(/<(?:br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, "\n").replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;|&rsquo;/g, "'").replace(/&mdash;/g, " - ").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n)))).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
const FEEDS: [RegExp, string, (u: string) => string][] = [
  [/^(?:[a-z]+\.)?(?:x|twitter)\.com$/, "X", u => `https://publish.twitter.com/oembed?omit_script=1&dnt=true&url=${encodeURIComponent(u.replace("//x.com", "//twitter.com"))}`], [/^(?:[a-z]+\.)?tiktok\.com$/, "TikTok", u => `https://www.tiktok.com/oembed?url=${encodeURIComponent(u)}`],
  [/^(?:(?:www|m|music)\.)?youtube\.com$|^youtu\.be$/, "YouTube", u => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}`], [/^(?:[a-z]+\.)?reddit\.com$/, "Reddit", u => `https://www.reddit.com/oembed?url=${encodeURIComponent(u)}`]];
/** Our own network is nobody's post. */
async function outside(host: string): Promise<void> {
  const all = isIP(host) ? [host] : (await lookup(host, { all: true })).map(a => a.address), own = (ip: string) => /^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.|^::1?$|^f[cde]|^::ffff:/i.test(ip) || /^(?:22[4-9]|2[3-5]\d)\./.test(ip);
  if (!all.length || all.some(own)) throw new Error("That address can't be opened.");
}
export async function readPost(link: string, fetcher: typeof fetch = fetch, check = outside): Promise<Post> {
  let u: URL; try { u = new URL(link.trim()); } catch { throw new Error("That is no link."); } if (!/^https?:$/.test(u.protocol) || u.username || u.port && !/^(?:80|443)$/.test(u.port)) throw new Error("That is no link to a page."); const host = u.hostname.toLowerCase(), feed = FEEDS.find(f => f[0].test(host)), head = { "user-agent": "Wingman/1.0", accept: "text/html,application/json" };
  const get = async (at: string, most = 2_000_000): Promise<string> => { for (let i = 0; i < 4; i++) { const to = new URL(at); if (!/^https?:$/.test(to.protocol)) break; await check(to.hostname); const r = await fetcher(at, { headers: head, redirect: "manual", signal: AbortSignal.timeout(12_000) }); const next = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null; if (next) { at = new URL(next, at).href; continue; } if (!r.ok) throw new Error(`the page answered ${r.status}`); return (await r.text()).slice(0, most); } throw new Error("the page leads nowhere"); };
  if (feed) { const j = JSON.parse(await get(feed[2](u.href))) as any, text = [String(j.title ?? ""), plain(String(j.html ?? ""))].map(x => x.trim()).filter((x, i, l) => x && l.indexOf(x) === i).join("\n"); if (text.length < 8) throw new Error(`${feed[1]} doesn't show that one to others. A screenshot of it works.`); return { text: text.slice(0, 12_000), by: String(j.author_name ?? "").slice(0, 80), at: feed[1], link: u.href }; }
  if (/(?:^|\.)(?:instagram|facebook|linkedin|threads)\.(?:com|net)$/.test(host)) throw new Error("That site shows posts only to people who are signed in. A screenshot of it works.");
  const page = await get(u.href), meta = (n: string) => plain(page.match(new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]+content=["']([^"']{3,2000})`, "i"))?.[1] ?? ""), body = plain(page.match(/<(article|main)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] ?? page.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? page);
  const text = [meta("og:title"), meta("og:description"), body].filter(Boolean).join("\n").slice(0, 16_000); if (text.length < 40) throw new Error("There is nothing to read on that page. A screenshot of it works."); return { text, by: meta("author").slice(0, 80), at: host.replace(/^www\./, ""), link: u.href };
}

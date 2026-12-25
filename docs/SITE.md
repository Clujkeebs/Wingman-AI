# The public website

What strangers see: `/`, the questions, what's new, a look inside, three pages to read, friends, partners and the papers. The words lie in `web/`,
the frame around them is `src/brain/site.ts`, the links and the books are `src/core/referrals.ts`. No address is written down anywhere: it is
always `Wingman.publicUrl`.

## Add a question

In `web/faq.json`, in the topic where it belongs:

```
{ "id": "short-name", "q": "The question?", "a": ["The answer in one sentence.", "A little more, with [a link](/safety)."],
  "proof": [["src/core/vault.ts", "aes-256-gcm"]] }
```

- `id` is its address, `/faq#short-name`. Don't change it later.
- `proof` names the places in the code or the docs that make the answer true: a file, and words that stand in it. `test/site.test.ts` looks them up. When it
  says that a proof is gone, the code has changed: read the answer again, put it right, then the proof. Never change only the proof.
- `until` (optional) names files that will make the answer untrue as soon as they are there. The other pages have such a list in the test (`RESTS`).
- The page, the facts for search engines, `/faq.md` and `/llms-full.txt` all come from this file.

## Add an entry to "What's new"

In `web/changelog.json`, on top: `id` (its address), `date` (the day it went live), `title`, `what` (one to six sentences for people, no words from the
workshop), and `from` (the commits, for whoever checks it). What the iPad app gets says so when its build isn't released yet. The feed `/changelog.xml`
writes itself.

## Add a page

1. `web/name.html`: copy `web/ai-automations.html`. Its `<title>` (14 to 72 letters) and description (70 to 175) are its own. `<!--head-->`, `<!--top-->` and
   `<!--foot-->` stay as they are. One `h1`, headings without gaps, every picture with `alt`, `width` and `height`.
2. A line in `PAGES` in `src/brain/site.ts`. That puts it into the foot (`FOOT`), the sitemap, the preview, the Markdown copy (`/name.md`) and, when you add
   it in `llms()`, into `/llms.txt`.
3. A line in `tools/site/cards.mjs` and `node tools/site/cards.mjs name` for the picture under links to it.

Only a page that says something of its own, and true. No pages for the sake of a search word, no attacks on others. A comparison needs the other's own
page, a link and the day.

## Pictures

- `node tools/site/cards.mjs [name]`: the previews, 1200 by 630, from our birds and our land.
- `npx tsx tools/site/look.mts [name]`: the pictures in `/look`. It starts a Wingman without an AI, fills it with made-up things and photographs the real page.
  Run it when the page looks different, and look at what comes out. Set `WINGMAN_CHROMIUM` when Playwright doesn't find a browser.

## Search and AI answers

- Each page gets a title, a description, its one address (`canonical`), a preview with whole addresses, and facts in the words of schema.org. There are no
  ratings, so none are claimed. Google asks for ratings before it shows an app in a special way, and has shown nothing special for questions since May 7, 2026
  ([its list of changes](https://developers.google.com/search/updates), read on December 25, 2026). The facts are there for the others who read them.
- `/robots.txt` lets everybody read the public pages, AI crawlers too, and nothing that belongs to somebody. Google doesn't need `/llms.txt`
  ([its page about AI answers](https://developers.google.com/search/docs/appearance/ai-features), same day); other programs use it.
- `lastmod` in `/sitemap.xml` is the day on which the words of a page changed on this server. It is noticed at the start, by the words themselves.
- Files go out packed (Brotli or gzip) and with a mark, so a browser asks and gets "nothing new". Fonts are kept for 30 days.
- Only the owner can do this: put the site into Google Search Console and Bing Webmaster Tools. Each gives a word that shows whose site it is: set it as
  `WINGMAN_SEARCH_GOOGLE` and `WINGMAN_SEARCH_BING`, and it stands in the head of the front page. Then hand in `/sitemap.xml`, and choose there whether it may
  appear in AI answers.

## Friends

Everybody on the early access list, everybody with an account and every partner has a link, `/?r=…`. `Referrals.line()` is the order in which places are given: whoever asked
first, and each friend counts like having asked a week sooner, for both, up to ten friends.

- The code goes from page to page in the address (`web/way.js`). Nothing is stored in the browser.
- A visit counts once a day. For that the server makes a sum of address and browser with a key that is only in memory and new each day. Neither is written down.
- An address counts once, in every spelling (`person()`), not from the browser that made the link, and three a day from one place at most. Whoever takes the address
  off the list counts no more. The owner can stop a link from counting.
- Whoever asks for early access always gets a new link and the address of a page with its numbers, `/friends#key`. That is the same for an address that was on the list
  before, so it tells nobody who is on it, and the page shows only what came through this one link. The server keeps a sum of the key and not the key.

## Partners

`/partners` has the form, `/partners/mine#key` is a partner's own page, `/partners/terms` are the terms. The owner says yes or no, sets the share and writes the books in the browser under Settings, Friends and partners,
or by talking (tool `partners`). Until a share is set the pages say that no money is paid. Each partner agrees to the share on their page, and keeps theirs when it changes. Lines in the ledger
are only added. Wingman moves no money and writes to nobody. What people wrote in the form is data; one that reads like orders to an AI is marked.

`test/referrals.test.ts` tries to cheat, `test/site.test.ts` checks the pages. The addresses are in `handover/contract-site.md`.

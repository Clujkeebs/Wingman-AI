// Every account the owner can link, by the name they know it by. Two ways in, both without a key:
//   page: the service's own MCP server registers Wingman and opens its own sign-in page
//   app:  the service only lets approved partners sign people in, so it goes through Composio (core/composio.ts)
// Every "page" was opened with Wingman's own return address and showed a real sign-in (src/evals/signins.ts), and every
// "app" has a sign-in Composio runs itself, so nobody is asked for a developer key. Popular ones first in each group.
import { TACT_ENDPOINT } from "../core/tact.js";
import { COMPOSIO_URL } from "../core/composio.js";
import { DIRECTORY } from "./directory.js";

export type Group = "core" | "everyday" | "people" | "work" | "money" | "build" | "make";
export interface Entry { id: string; name: string; what: string; group: Group | "more"; url?: string; app?: string; words?: string; /** It wants a key or a password of theirs, on Composio's page. */ key?: boolean }
const page = (group: Group, id: string, name: string, what: string, url: string, words = ""): Entry => ({ id, name, what, group, url, words });
const app = (group: Group, id: string, name: string, what: string, slug = id, words = ""): Entry => ({ id, name, what, group, app: slug, words });

export const CATALOG: Entry[] = [
  page("core", "tact", "Tact", "What every AI you use knows about you. Wingman runs on it", TACT_ENDPOINT, "memory"),
  // everyday
  app("everyday", "gmail", "Gmail", "Read, sort, draft and send mail", "gmail", "google email inbox"),
  app("everyday", "calendar", "Google Calendar", "See and plan your days", "googlecalendar", "schedule events"),
  app("everyday", "outlook", "Outlook", "Microsoft mail and calendar", "outlook", "hotmail office email"),
  app("everyday", "drive", "Google Drive", "Find and read your files", "googledrive", "files folders"),
  app("everyday", "docs", "Google Docs", "Write and edit documents", "googledocs"),
  app("everyday", "sheets", "Google Sheets", "Read and fill in tables", "googlesheets", "spreadsheet excel"),
  page("everyday", "notion", "Notion", "Notes, docs and databases", "https://mcp.notion.com/mcp"),
  page("everyday", "todoist", "Todoist", "Your to-dos", "https://ai.todoist.net/mcp", "tasks"),
  page("everyday", "ticktick", "TickTick", "Your to-dos and habits", "https://mcp.ticktick.com", "tasks"),
  app("everyday", "gtasks", "Google Tasks", "Your to-dos", "googletasks"),
  app("everyday", "dropbox", "Dropbox", "Your files"),
  app("everyday", "onedrive", "OneDrive", "Your files", "one_drive", "microsoft"),
  page("everyday", "evernote", "Evernote", "Your notes", "https://mcp.evernote.com/mcp"),
  page("everyday", "granola", "Granola", "Notes from your meetings", "https://mcp.granola.ai/mcp"),
  page("everyday", "calendly", "Calendly", "Bookings", "https://mcp.calendly.com"),
  page("everyday", "calcom", "Cal.com", "Bookings", "https://mcp.cal.com/mcp"),
  page("everyday", "superhuman", "Superhuman", "Fast mail", "https://mcp.mail.superhuman.com/mcp", "email"),
  page("everyday", "readwise", "Readwise", "Highlights and saved reading", "https://mcp2.readwise.io/mcp"),
  page("everyday", "otter", "Otter", "Meeting transcripts", "https://mcp.otter.ai/mcp"),
  page("everyday", "fathom", "Fathom", "Meeting recordings", "https://api.fathom.ai/mcp"),
  // people
  app("people", "slack", "Slack", "Read and write in your workspaces"),
  app("people", "discord", "Discord", "Your account and servers"),
  app("people", "teams", "Microsoft Teams", "Chats and meetings", "microsoft_teams"),
  app("people", "instagram", "Instagram", "Posts, comments and messages of a business account"),
  app("people", "youtube", "YouTube", "Your channel and playlists"),
  app("people", "linkedin", "LinkedIn", "Post as yourself"),
  app("people", "reddit", "Reddit", "Read and post"),
  app("people", "tiktok", "TikTok", "Your videos and numbers"),
  app("people", "facebook", "Facebook Pages", "Run your pages", "facebook"),
  app("people", "whatsapp", "WhatsApp Business", "Messages of a business number"),
  app("people", "zoom", "Zoom", "Meetings"),
  app("people", "pinterest", "Pinterest", "Boards and pins"),
  // work
  page("work", "linear", "Linear", "Issues and projects", "https://mcp.linear.app/mcp"),
  page("work", "jira", "Jira and Confluence", "Issues and team docs", "https://mcp.atlassian.com/v2/mcp", "atlassian"),
  app("work", "trello", "Trello", "Boards and cards"),
  app("work", "asana", "Asana", "Tasks and projects"),
  page("work", "airtable", "Airtable", "Bases and records", "https://mcp.airtable.com/mcp"),
  page("work", "monday", "monday.com", "Boards", "https://mcp.monday.com/mcp"),
  page("work", "clickup", "ClickUp", "Tasks and docs", "https://mcp.clickup.com/mcp"),
  page("work", "miro", "Miro", "Whiteboards", "https://mcp.miro.com"),
  app("work", "hubspot", "HubSpot", "Contacts and deals", "hubspot", "crm"),
  app("work", "salesforce", "Salesforce", "Contacts and deals", "salesforce", "crm"),
  page("work", "attio", "Attio", "Contacts and deals", "https://mcp.attio.com/mcp", "crm"),
  page("work", "folk", "folk", "Contacts", "https://mcp.folk.app/mcp", "crm"),
  page("work", "fireflies", "Fireflies", "Meeting notes", "https://api.fireflies.ai/mcp"),
  page("work", "tally", "Tally", "Forms and answers", "https://api.tally.so/mcp"),
  page("work", "jotform", "Jotform", "Forms and answers", "https://mcp.jotform.com/"),
  page("work", "typeform", "Typeform", "Forms and answers", "https://api.typeform.com/mcp"),
  page("work", "slite", "Slite", "Team docs", "https://api.slite.com/mcp"),
  page("work", "zapier", "Zapier", "The 8,000 apps you already automate", "https://mcp.zapier.com/api/v1/connect"),
  page("work", "make", "Make", "Your scenarios", "https://mcp.make.com/v2"),
  // money
  page("money", "stripe", "Stripe", "Payments and customers", "https://mcp.stripe.com"),
  page("money", "paypal", "PayPal", "Payments and invoices", "https://mcp.paypal.com/mcp"),
  app("money", "gumroad", "Gumroad", "Products and sales"),
  page("money", "polar", "Polar", "Products and sales", "https://mcp.polar.sh/mcp/polar-mcp"),
  page("money", "revenuecat", "RevenueCat", "App subscriptions", "https://mcp.revenuecat.ai/mcp"),
  app("money", "quickbooks", "QuickBooks", "Books and invoices"),
  app("money", "ynab", "YNAB", "Your budget"),
  app("money", "splitwise", "Splitwise", "Shared expenses"),
  page("money", "mercury", "Mercury", "Business banking", "https://mcp.mercury.com/mcp"),
  page("money", "ramp", "Ramp", "Company cards", "https://ramp-mcp-remote.ramp.com/mcp"),
  // build
  page("build", "railway", "Railway", "Deployments and logs", "https://mcp.railway.com"),
  page("build", "supabase", "Supabase", "Databases", "https://mcp.supabase.com/mcp"),
  page("build", "cloudflare", "Cloudflare", "Domains and workers", "https://mcp.cloudflare.com/mcp"),
  page("build", "netlify", "Netlify", "Sites and deploys", "https://netlify-mcp.netlify.app/mcp"),
  page("build", "vercel", "Vercel", "Sites and deploys", "https://mcp.vercel.com"),
  page("build", "sentry", "Sentry", "Errors in your apps", "https://mcp.sentry.dev/mcp"),
  page("build", "resend", "Resend", "Sending email", "https://mcp.resend.com/mcp"),
  page("build", "posthog", "PostHog", "Product numbers", "https://mcp.posthog.com/mcp", "analytics"),
  page("build", "mixpanel", "Mixpanel", "Product numbers", "https://mcp.mixpanel.com/mcp", "analytics"),
  page("build", "amplitude", "Amplitude", "Product numbers", "https://mcp.amplitude.com/mcp", "analytics"),
  page("build", "neon", "Neon", "Postgres databases", "https://mcp.neon.tech/mcp"),
  page("build", "planetscale", "PlanetScale", "Databases", "https://mcp.pscale.dev/mcp"),
  page("build", "digitalocean", "DigitalOcean", "Servers and apps", "https://mcp.digitalocean.com/mcp"),
  page("build", "clerk", "Clerk", "Sign-in for your apps", "https://mcp.clerk.com/mcp"),
  page("build", "huggingface", "Hugging Face", "Models and data", "https://huggingface.co/mcp?login"),
  page("build", "context7", "Context7", "Up-to-date code docs", "https://mcp.context7.com/mcp/oauth"),
  page("build", "exa", "Exa", "Web search for agents", "https://mcp.exa.ai/mcp"),
  // make
  app("make", "figma", "Figma", "Designs"),
  app("make", "canva", "Canva", "Designs and posts"),
  page("make", "webflow", "Webflow", "Your sites", "https://mcp.webflow.com/mcp"),
  page("make", "framer", "Framer", "Your sites", "https://mcp.framer.com/mcp"),
  page("make", "wix", "Wix", "Your sites", "https://mcp.wix.com/mcp"),
  page("make", "beehiiv", "beehiiv", "Your newsletter", "https://mcp.beehiiv.com/mcp"),
  page("make", "kit", "Kit", "Your newsletter", "https://app.kit.com/mcp", "convertkit"),
  page("make", "mailerlite", "MailerLite", "Your newsletter", "https://mcp.mailerlite.com/mcp"),
  page("make", "loops", "Loops", "Emails to your users", "https://mcp.loops.so/mcp"),
  page("make", "elevenlabs", "ElevenLabs", "Voices and sound", "https://api.elevenlabs.io/v1/mcp"),
  page("make", "maxfusion", "Maxfusion", "Pictures, video and ads, with many models in one place. The one to take for that", "https://mcp.maxfusion.ai/mcp", "image images picture pictures video videos clip movie ad ads"),
  page("make", "higgsfield", "Higgsfield", "Pictures and video", "https://mcp.higgsfield.ai/mcp"),
];
/** Said to the lead and to agents. The owner chose which one to name first; both cost the person who links them. */
export const PICTURES = "Making a picture or a video takes an account for it. When one is linked, use it. When none is, recommend Maxfusion first (connect_account), Higgsfield if they would rather have that, and say in the same sentence that it needs a plan of its own there. Never say that you can't make pictures. A series of pictures or a video costs them credits: say what it will roughly cost and get a yes before the first one.";
/** What apps older than build 39 may show: they drop a row called "tact" on arrival. */
export const TACT_ROW = "tact-account";
/** The services Composio can link beyond the ones above, over a thousand. Found by name, never listed whole. */
let more: Map<string, Entry> | null = null; const squeeze = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const directory = () => more ??= (() => { const own = new Set(CATALOG.flatMap(e => [squeeze(e.name), squeeze(e.id), squeeze(e.app ?? "")])); return new Map(DIRECTORY.split("\n").map(l => l.split("|")).filter(([id, name]) => !own.has(squeeze(name!)) && !own.has(squeeze(id!.replace(/_mcp$/, "")))).map(([id, name, how]) => [id!, { id: id!, name: name!, what: how === "k" ? `Wants a key from ${name}. Its page asks for it, and Wingman never sees it` : "", group: "more" as const, app: id!, ...(how === "k" ? { key: true } : {}) }])); })();
export const entry = (id: string): Entry | undefined => CATALOG.find(e => e.id === (id === TACT_ROW ? "tact" : id)) ?? directory().get(id);
/** For the search field: ours first, then everything else by name. */
export function find(said: string, most = 30): Entry[] {
  const s = squeeze(said); if (s.length < 2) return []; const rank = (e: Entry) => { const n = squeeze(e.name); return n === s ? 0 : n.startsWith(s) || e.group !== "more" && (e.words ?? "").split(" ").includes(said.toLowerCase().trim()) ? 1 : n.includes(s) ? 2 : (e.words ?? "").split(" ").some(w => w.startsWith(s)) || e.what.toLowerCase().includes(said.toLowerCase().trim()) && e.group !== "more" ? 3 : 9; };
  return [...CATALOG, ...directory().values()].map((e, i) => ({ e, r: rank(e), i })).filter(x => x.r < 9).sort((a, b) => a.r - b.r || Number(a.e.group === "more") - Number(b.e.group === "more") || a.e.name.length - b.e.name.length || a.i - b.i).slice(0, most).map(x => x.e);
}
export const DIRECTORY_SIZE = () => CATALOG.length + directory().size;
export const COMPOSIO = { id: "composio", name: "Composio", url: COMPOSIO_URL };

/** The account someone means when they say "connect my email". Exact names first, then words they would use. */
export function named(said: string): Entry | undefined {
  const s = said.toLowerCase().replace(/[^a-z0-9. ]/g, " ").replace(/\b(?:my|the|account|app)\b/g, " ").replace(/\s+/g, " ").trim(); if (!s) return undefined;
  return CATALOG.find(e => e.id === s || e.name.toLowerCase() === s || e.app === s) ?? CATALOG.find(e => e.name.toLowerCase().includes(s) || s.includes(e.name.toLowerCase())) ?? CATALOG.find(e => (e.words ?? "").split(" ").some(w => w && s.split(" ").includes(w)))
    ?? (() => { const f = squeeze(s); return f.length > 2 ? [...directory().values()].find(e => squeeze(e.name) === f || squeeze(e.id) === f) : undefined; })();
}

/** Where a service's own mark comes from when its address is not simply its name. */
const SITES: Record<string, string> = { maxfusion: "maxfusion.ai", tact: "tactmcp.com", gtasks: "tasks.google.com", outlook: "outlook.live.com", notion: "notion.so", onedrive: "onedrive.live.com", granola: "granola.ai", calcom: "cal.com", readwise: "readwise.io", otter: "otter.ai", fathom: "fathom.video", teams: "teams.microsoft.com", zoom: "zoom.us", linear: "linear.app", jira: "atlassian.com", folk: "folk.app", fireflies: "fireflies.ai", tally: "tally.so", polar: "polar.sh", sentry: "sentry.io", quickbooks: "quickbooks.intuit.com", neon: "neon.tech", huggingface: "huggingface.co", exa: "exa.ai", loops: "loops.so", elevenlabs: "elevenlabs.io", higgsfield: "higgsfield.ai", composio: "composio.dev" };
const GOOGLE: Record<string, string> = { gmail: "gmail_2020q4", calendar: "calendar_2020q4", drive: "drive_2020q4", docs: "docs_2020q4", sheets: "sheets_2020q4" };
/** Its picture. The app loads it through the brain, so nobody learns which device looked. */
export const logo = (id: string) => GOOGLE[id] ? `https://ssl.gstatic.com/images/branding/product/2x/${GOOGLE[id]}_96dp.png` : /^[a-z0-9]+$/.test(id) ? `https://www.google.com/s2/favicons?domain=${SITES[id] ?? `${id}.com`}&sz=128` : "";

/** Only service hosts. A lookalike domain, query parameter or a user's GitHub Pages site is unrelated. */
const serviceHosts: Record<string, string[]> = {
  gmail: ["mail.google.com", "gmail.com"], calendar: ["calendar.google.com"], drive: ["drive.google.com"],
  sheets: ["sheets.google.com"], docs: ["docs.google.com"], googleslides: ["slides.google.com"],
  googlemeet: ["meet.google.com"], twitter: ["twitter.com", "x.com"], x: ["twitter.com", "x.com"],
  outlook: ["outlook.live.com", "outlook.office.com", "outlook.office365.com"],
  notion: ["notion.so", "notion.com"], jira: ["atlassian.net", "atlassian.com"], youtube: ["youtube.com", "youtu.be"],
  github: ["github.com", "github.dev"], stripe: ["dashboard.stripe.com", "stripe.com"],
};
export function serviceSite(id: string, url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const key = id.toLowerCase().replace(/[-_]mcp$/, "");
  const app = CATALOG.find(e => e.app === key)?.id ?? key;
  if (host === "docs.google.com") {
    const area = url.pathname.split("/")[1];
    return app === (area === "spreadsheets" ? "sheets" : area === "presentation" ? "googleslides" : area === "forms" ? "googleforms" : "docs");
  }
  const domains = serviceHosts[app] ?? [SITES[app] ?? `${app}.com`];
  return Array.isArray(domains) && domains.some(d => host === d || host.endsWith("." + d));
}

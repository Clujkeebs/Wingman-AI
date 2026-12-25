// Settings that are said: what comes of it, and one sentence about how it is now. Nearly all of it can be undone. Money, access and what is
// posted in public keep their question whatever is said, and forgetting everything asks once.
import { kvGet, kvSet } from "../core/db.js";
import type { Kind } from "../core/kinds.js";
import { sayHours } from "../core/steer.js";
import type { Wish } from "../core/wishes.js";
import { makeBrief } from "./brief.js";
import { named } from "./catalog.js";
import type { Wingman } from "./wingman.js";

const clock = (h: number) => h === 12 ? "noon" : h === 0 || h === 24 ? "midnight" : `${h % 12} ${h < 12 ? "AM" : "PM"}`, DOES: Record<Kind, string> = { send: "send", post: "post", delete: "delete", buy: "buy" }, or = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} or ${l.at(-1)}`;
export const nightWords = (q: string) => { const m = q.match(/^(\d+)-(\d+)$/); return m ? `from ${clock(Number(m[1]))} to ${clock(Number(m[2]))}` : ""; };

/** Null: it is about something that isn't here, so somebody who knows more looks at it. */
export async function settle(w: Wingman, a: Wish, task: number | null, /** A model passed it on: then what lets go of a question asks for a yes. */ passed = false): Promise<{ ok: boolean; say: string } | null> {
  const yes = (say: string) => ({ ok: true, say }), db = w.db, keep = (keys: string[], say: string, rules: number[] = []) => w.back.note({ on: "set", kv: keys.map(k => [k, kvGet(db, k) ?? null]), rules: rules.map(id => [id, w.rules.isActive(id)]) }, say, task);
  switch (a.what) {
    case "night": {
      const had = w.notices.quiet, [from, to] = had === "off" ? ["22", "8"] : had.split("-"), [f, t] = a.hours.split("-"), now = a.hours === "off" ? "off" : a.hours === "on" ? `${from}-${to}` : `${f || from}-${t || to}`;
      if (now === had) return yes(now === "off" ? "I ring at night already." : `It's quiet ${nightWords(now)} already. Only reminders ring then, and what you're waiting for while you're up.`);
      keep(["notify:quiet"], had === "off" ? "I ring at night again." : `It's quiet ${nightWords(had)} again.`); w.notices.setQuiet(now); return yes(now === "off" ? "I ring at night too now." : `It's quiet ${nightWords(now)} now. Only reminders ring then.`);
    }
    case "hush": keep(["notify:hush"], "I ring again."); kvSet(db, "notify:hush", String(a.until)); return yes(`Quiet until ${w.sayMoment(a.until).replace(/^at /, "").replace(/^in (.+)$/, (_s, x) => `in ${x}`)}. Only reminders ring until then.`.replace("until in ", "for "));
    case "unhush": { const was = Number(kvGet(db, "notify:hush") ?? 0) > Date.now(); db.prepare("delete from kv where k='notify:hush'").run(); w.notices.flush(true); return yes(w.lock.on ? "You're locked in, so small news waits until that's over." : was ? "I ring again." : "I'm not quiet right now. Nothing new has come in."); }
    case "brief": {
      if (a.kind === "now") { const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: w.ownerZone() ?? "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(Date.now())), b = await makeBrief(w, h < 16 ? "morning" : "evening"); return yes(b.spoken || (h < 16 ? "Nothing needs you right now." : "Nothing to tell about today.")); }
      const kinds = a.kind === "both" ? ["morning", "evening"] as const : [a.kind] as const, called = a.kind === "both" ? "brief" : `${a.kind} brief`, on = kinds.filter(k => w.briefOn(k)), keys = kinds.flatMap(k => [`brief:on:${k}`, `brief:at:${k}`, `brief:${k}`]);
      if (!a.on) { if (!on.length) return yes(`There is no ${called} set up.`); keep(keys, `Your ${called} comes again.`); for (const k of kinds) kvSet(db, `brief:on:${k}`, "0"); return yes(a.kind === "both" ? "No more briefs." : `No more ${called}.`); }
      keep(keys, on.length ? `Your ${called} is as it was.` : `No ${called}.`); for (const k of kinds) { kvSet(db, `brief:on:${k}`, "1"); if (a.at) kvSet(db, `brief:at:${k}`, a.at); db.prepare("delete from kv where k=?").run(`brief:${k}`); }
      return yes(`Your ${called} comes ${sayHours(w.briefAt(kinds[0]))} now. It says what the day brings and who waits for you, in three things at most.`);
    }
    case "ask": {
      const fixed = a.kinds.filter(k => k === "buy" || k === "post"), free = a.kinds.filter(k => k !== "buy" && k !== "post"), always = fixed.length === 2 ? "Spending money and posting in public I always ask about" : fixed[0] === "buy" ? "Spending money I always ask about" : "Posting in public I always ask about";
      const rules = w.rules.about(free); if (!a.on) {
        if (!free.length) return yes(`${always}. That stays.`); const all = !w.lenient; if (passed && await w.askConfirm(`${free.map(k => DOES[k]).join(" and ").replace(/^./, c => c.toUpperCase())} without asking you from now on?`, [], false, undefined, ["grant"]) !== "approved") return { ok: false, say: "Okay, I keep asking." };
        keep(["ask:level"], `I ask before I ${or(free.map(k => DOES[k]))} again.`, rules); for (const id of rules) w.rules.setActive(id, false); w.setAskLevel("big");
        return yes(`I ${free.map(k => DOES[k]).join(" and ")} without asking now. When something I read looks wrong, I still ask.${all ? " For the rest I only ask about big things again." : ""}${fixed.length ? ` ${always}.` : ""}`);
      }
      if (free.length) { keep(["ask:level"], "I ask as before.", rules); for (const id of rules) w.rules.setActive(id, true); w.setAskLevel("everything"); return yes(`I ask before I ${or(a.kinds.map(k => DOES[k]))} anything now.`); } return yes(`${always} already.`);
    }
    case "asking": {
      if (a.more === !w.lenient) return yes(a.more ? "I ask before everything that lasts already." : "I only ask about big things already: money, access, posts in public, and sending or deleting when you didn't just ask for it. Say “stop asking before you send” to end that too.");
      if (passed && !a.more && await w.askConfirm("Only ask you about big things from now on?", [], false, undefined, ["grant"]) !== "approved") return { ok: false, say: "Okay, I keep asking." };
      keep(["ask:level"], a.more ? "I only ask about big things again." : "I ask before every send or delete again."); w.setAskLevel(a.more ? "everything" : "big"); return yes(a.more ? "I ask before every send, post and delete now. Looking and opening things needs no question." : "I only ask about big things now: money, access and posts in public, and before I send or delete something you didn't just ask for.");
    }
    case "ahead": if (w.proactive === a.on) return yes(a.on ? "I'm looking ahead for you already." : "I only do what you ask already."); keep(["proactive"], a.on ? "I only do what you ask again." : "I look ahead for you again."); w.setProactive(a.on); return yes(a.on ? "I'll look at what is going on a few times a day, and offer to help when something is worth it." : "I only do what you ask now.");
    case "signout": {
      const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ""), k = flat(a.from.replace(/\.(?:com|org|net|io)$/, "")), site = k.length < 2 ? undefined : w.sites.find(s => flat(s.split(".").at(-2) ?? s) === k) ?? w.sites.find(s => flat(s).startsWith(k)), e = named(a.from), linked = e && (Object.keys(w.mcpAll()).includes(e.id) || w.linkedApps().includes(e.id)) ? e : null; if (!site && !linked) return a.out ? yes(`You aren't signed in to ${e?.name ?? a.from.replace(/^\p{L}/u, c => c.toUpperCase())} in Wingman. Its own app on your iPad is separate: you sign out there.`) : null;
      const out: string[] = []; if (linked) { await w.disconnect(linked.id); out.push(linked.name); }
      if (site) { const gone = await w.forgetSite(site); if (!gone) return { ok: out.length > 0, say: `${out.length ? `${out[0]} is disconnected. ` : ""}Your sign-in at ${site} lies on your iPad, and I can't reach it right now. It's under Settings, Apps and accounts, ${site}.` }; out.push(site); }
      return yes(out.length === 1 && linked ? `${linked.name} is disconnected. Say “connect my ${linked.name}” to bring it back.` : `You're signed out of ${site} in Wingman. In its own app nothing changed.`);
    }
    case "forget": {
      const rows = db.prepare("select id, key from memory where scope='me'").all() as { id: number; key: string | null }[], here = rows.filter(r => !r.key?.startsWith("tact:")), tact = rows.length - here.length;
      if (!rows.length) return yes("I don't know anything about you yet."); if (tact) { const there = await w.goTo("settings:memory"); return yes(`Nearly all I know about you lies in Tact, where your other AIs use it too, so I don't throw it away with one sentence. ${there ? "Here it all is, and you can take out what you like." : "You find it all under Settings, More, What it remembers."} Or tell me what to forget.`); }
      const answer = await w.askConfirm(`Forget ${here.length === 1 ? "the one thing" : `all ${here.length} things`} I know about you?`, ["This can't be undone."], false, undefined, ["delete"]); if (answer !== "approved") return yes("Okay, I keep it."); for (const r of here) await w.core.forget(r.id); w.audit.log("owner", "memory.forget", "everything", `${here.length} removed`); w.refreshWarm(); return yes("It's forgotten. I start from nothing.");
    }
  }
}

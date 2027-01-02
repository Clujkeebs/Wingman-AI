// Read saved recurrence clocks separately from the instant shown to the person
// asking. A relative countdown cannot identify a scheduled wall time.
import {validAgentSchedule} from "../core/schedule.js";
import {sayHours} from "../core/steer.js";
import {sayWhen} from "../core/when.js";
import type {Routine} from "./routines.js";

function place(zone: string) { return zone.split("/").at(-1)!.replaceAll("_", " ") + " time"; }
function clocked(schedule: string | null) { return /\b(?:daily|weekly|weekdays)\b/i.test(schedule ?? ""); }
export function recurrence(schedule: string, zone: string | undefined, viewer: string, explicit = false) {
  return sayHours(schedule) + (clocked(schedule) && zone && (explicit || zone !== viewer) ? " " + place(zone) : "");
}

function slot(at: number, now: number, viewer: string, explicit: boolean) {
  const clock = sayWhen(at, now, viewer, true).replace(/^at /, "today at ");
  const value = at < now && !clock.startsWith("today ") ?
    new Date(at).toLocaleString("en-US", {timeZone:viewer, dateStyle:"medium", timeStyle:"short"}) : clock;
  return value + (explicit ? " " + place(viewer) : "");
}

// A timer can advance its clock without requesting any work. A recorded miss and a
// catch-up admission are both independent of the next slot and its result.
function missedHours(name: string, timed: Routine[], viewer: string, now: number, mixed: boolean) {
  const misses = timed.filter(r=>r.missed && Number.isFinite(r.missed.at));
  if (!misses.length) return "";
  if (misses.length > 1) {
    const accepted = misses.filter(r=>r.recovery?.accepted).length;
    return `${name} missed runs in ${misses.length} routines. ` +
      (accepted ? `Accepted catch-up requests cover ${accepted} of them. ` : "") +
      "Check the agent’s routines for details.";
  }
  const row = misses[0]!, {at,reason} = row.missed!;
  const why = {
    question:"it needed your answer", model:"no AI was available", paused:"it was paused",
    busy:"it was busy", review:"the instructions needed review"
  }[reason];
  const when = slot(at,now,viewer,mixed);
  return `${name} missed a run ${when.startsWith("today ") ? "" : "on "}${when}` +
    (why ? ` because ${why}. ` : ". ") +
    (row.recovery?.accepted ? "A catch-up request was accepted. Check the agent’s chat for its status." :
      "Check the agent’s routines.");
}

export function describeHours(name: string, rows: Routine[], viewer: string, paused: boolean, until: number, now = Date.now()) {
  const timed = rows.filter(r=>r.on && r.schedule);
  const mixed = timed.some(r=>clocked(r.schedule) && r.timezone && r.timezone !== viewer);
  const rules = rows.filter(r=>r.on && !r.id.startsWith("o")).map(r=>{
    const when = r.schedule ? recurrence(r.schedule, r.timezone, viewer, mixed) :
      r.when.charAt(0).toLowerCase() + r.when.slice(1);
    return r.id==="m1" ? when : when + " (" + r.title + ")";
  });
  const usual = rules.length < 2 ? rules.join("") : rules.slice(0,-1).join(", ") + " and " + rules.at(-1);
  const off = rows.find(r=>r.id==="m1" && !r.on);
  const disabled = !off ? "" : off.schedule && validAgentSchedule(off.schedule) ?
    `${name} has a routine switched off (${recurrence(off.schedule, off.timezone, viewer)}).` : "Check the saved schedule in the agent’s routines.";
  const missed = missedHours(name,timed,viewer,now,mixed);
  if (paused) {
    const end = until > now ? " until " + slot(until,now,viewer,mixed).replace(/^today at /,"") : "";
    return [`${name} is paused${end}.`, usual ? `Its usual schedule is ${usual}.` : "", missed, disabled]
      .filter(Boolean).join(" ");
  }

  // One-offs, including ones held for review, must not be reported as
  // the next occurrence of a different recurring job.
  const first = (list: Routine[]) => list.filter(r=>r.on && r.next != null).sort((a,b)=>a.next!-b.next!)[0]?.next;
  const next = first(timed);
  const once = first(rows.filter(r=>r.id.startsWith("o") && !r.missed));
  const held = rows.some(r=>r.id.startsWith("o") && r.missed);
  const phrases: string[] = [];
  if (usual) {
    phrases.push(`${name} runs ${usual}.`);
    if (next != null) phrases.push(next > now
      ? `The next recurring run is scheduled for ${slot(next,now,viewer,mixed)}.`
      : `A recurring run is due ${slot(next,now,viewer,mixed)}.`);
  }
  if (once != null) phrases.push(`${name} has a one-time run ${once<=now?"due ":""}${slot(once,now,viewer,mixed)}.`);
  if (held) phrases.push(`${name} has a one-time run held for review.`);
  if (missed) phrases.push(missed);
  if (disabled) phrases.push(disabled);
  return phrases.join(" ") || `${name} only runs when you ask for it. Say “run every morning at 8” and it does.`;
}

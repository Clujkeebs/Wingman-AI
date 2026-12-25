// A call, a FaceTime or a text to somebody in their contacts. The app opens it filled in, and the last tap is theirs: iOS asks before every
// call by itself, and a message goes out only when they send it. Null: a model that knows them better has to hear it.
import { fits, type Person, type Reach } from "../core/reach.js";
import type { Wingman } from "./wingman.js";

export async function reachOut(w: Wingman, r: Reach, task: number | null): Promise<string | null> {
  const plain = (n: string) => n.replace(/[^\d+]/g, ""); if (r.how === "call" && /^\+?\d+$/.test(r.who)) return w.world.open(`tel:${r.who}`, "the call", `Tap Call to ring ${r.who}.`, "This device can't make calls.");
  const v: any = await w.onDeviceApp("contacts", { name: r.who }, 8000, w.device.name), all = (Array.isArray(v) ? v : []) as Person[], hit = fits(r.who, all.filter(p => p.phones?.length || r.how === "facetime" && p.emails?.length)); if (!hit.length) return null;
  if (hit.length > 1) { if (r.how === "text") return null; w.show({ kind: "choices", title: "", button: r.how === "call" ? "Call" : "FaceTime", items: hit.slice(0, 8).map(p => ({ title: p.name.slice(0, 80), note: (p.phones?.[0] ?? p.emails?.[0] ?? "").slice(0, 80) || undefined })) }, { task }); return `Which ${r.who[0]!.toUpperCase()}${r.who.slice(1)}?`; }
  const p = hit[0]!, n = p.phones?.[0] ? plain(p.phones[0]) : "", name = p.name.trim() || r.who; w.audit.log("owner", `app.${r.how}`, name);
  if (r.how === "text") return w.world.open(`sms:${n}&body=${encodeURIComponent(r.words)}`, "the text", `Your text to ${name} is ready. Tap Send.`, "Messages didn't open.");
  // An iPad without an iPhone next to it can't ring a number, but it can ring the person.
  return r.how === "call" ? w.world.open([`tel:${n}`, `facetime-audio:${n}`], "the call", `Tap Call to ring ${name}.`, `This device can't make calls. The number is ${p.phones![0]}.`) : w.world.open(`facetime:${n || p.emails![0]}`, "FaceTime", `Tap to FaceTime ${name}.`, "FaceTime didn't open.");
}

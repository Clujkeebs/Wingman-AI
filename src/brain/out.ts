// "Print this", "sign this PDF", "AirDrop the flyer to Nate": something Wingman has goes to Apple's own sheet on the device, where they
// tap the last button themselves. It can be a file, the picture they showed, a photo that was found, or words.
import { randomUUID } from "node:crypto";
import type { Attached } from "../hands/browser.js";
import { theirFiles } from "./attach.js";
import type { Wingman } from "./wingman.js";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"), line = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)");
/** Words on paper: headings, lists and paragraphs, nothing that could load or run. */
export function onPaper(text: string, title = ""): string {
  const out: string[] = []; let list = ""; const end = () => { if (list) out.push(`</${list}>`); list = ""; };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const l = raw.trim(), item = l.match(/^(?:[-*•]|(\d{1,3})[.)]) +(?:\[[ xX]?\] +)?(.+)$/), head = l.match(/^#{1,4} +(.+)$/); if (item) { const kind = item[1] ? "ol" : "ul"; if (list !== kind) { end(); out.push(`<${kind}>`); list = kind; } out.push(`<li>${line(item[2]!)}</li>`); continue; }
    end(); if (head) out.push(`<h2>${line(head[1]!)}</h2>`); else if (l) out.push(`<p>${line(l)}</p>`);
  } end();
  return `<html><body style="font-family:-apple-system;font-size:13pt;line-height:1.45">${title ? `<h1 style="font-size:20pt">${esc(title)}</h1>` : ""}${out.join("")}</body></html>`;
}

export class Outbox {
  /** Signing can take a day: they are called away with the pen in their hand. */
  private waits = new Map<string, { until: number; files: Attached[] }>();
  constructor(private w: Wingman) {}
  async hand(how: "print" | "sign" | "share", a: { file?: string; text?: string; title?: string }): Promise<string> {
    if (!this.w.has("out")) throw new Error(this.w.has("open") ? "their Wingman app is too old for that and has to be updated" : "Wingman isn't open on their device");
    const text = a.text?.trim() ?? "", files = a.file?.trim() ? theirFiles(this.w, "me", a.file) : []; if (!files.length && !text) throw new Error("say what: file or text"); if (how === "sign" && (!files.length || !files.every(f => f.type === "application/pdf" || f.type.startsWith("image/")))) throw new Error("only a PDF or a picture can be signed");
    const ticket = randomUUID(); for (const [k, v] of this.waits) if (Date.now() > v.until) this.waits.delete(k); this.waits.set(ticket, { until: Date.now() + (how === "sign" ? 24 * 60 : 15) * 60_000, files });
    const how_: any = await this.w.onDeviceApp("out", { how, ticket, names: files.map(f => f.name), ...(files.length ? {} : how === "print" ? { html: onPaper(text, a.title), title: a.title ?? "Wingman" } : { text }) }, 60_000, this.w.device.name); this.w.audit.log("owner", `out.${how}`, files.map(f => f.name).join(", ").slice(0, 120) || "text");
    return how_ === "none" ? "there is no printer sheet on this device" : how === "print" ? "the print sheet is open: they pick the printer and tap Print" : how === "sign" ? "it is open to sign: the pen, then plus, then Add Signature; the signed copy comes back to their files" : "the share sheet is open: they pick AirDrop, a person or an app";
  }
  get(ticket: string, i: number): Attached | null { return this.waits.get(ticket)?.files[i] ?? null; }
  /** The copy they signed or wrote on. The one before stays as it was. */
  signed(ticket: string, i: number, data: Buffer): string | null {
    const f = this.get(ticket, i); if (!f || !data.length) return null; const dot = f.name.lastIndexOf("."), name = `${(dot > 0 ? f.name.slice(0, dot) : f.name).replace(/ signed$/, "")} signed${dot > 0 ? f.name.slice(dot) : ".pdf"}`; const kept = this.w.shelf.take(name, data, true); this.w.notices.add({ kind: "done", title: "The signed copy is with your files", body: kept.name, key: `signed:${kept.id}` }); return kept.name;
  }
}

// Notifications that arrive when Wingman's app is closed. A free Apple Account cannot use Apple's push service for an app,
// but a page added to the Home Screen can (iOS 16.4 and later), so the brain's own page is the second way to reach the
// owner. It is used only when none of their devices is listening, so nothing arrives twice.
import * as webpush from "web-push";
import { kvGet, kvSet } from "../core/db.js";
import type { Wingman } from "./wingman.js";

type Sub = { endpoint: string; keys: { p256dh: string; auth: string }; /** The computer it rings on. Signed out, it rings no more. */ door?: number };
const list = (w: Wingman): Sub[] => { try { return (JSON.parse(kvGet(w.db, "push:subs") ?? "[]") as Sub[]).filter(s => s.door === undefined || w.doors.has(s.door)); } catch { return []; } };
function keys(w: Wingman) {
  const saved = kvGet(w.db, "vapid"); if (saved) return JSON.parse(saved) as { publicKey: string; privateKey: string };
  const k = webpush.generateVAPIDKeys(); kvSet(w.db, "vapid", JSON.stringify(k)); return k;
}
export const pushKey = (w: Wingman) => keys(w).publicKey;
export const pushCount = (w: Wingman) => list(w).length;
/** The computers whose browser shows them. */
export const pushDoors = (w: Wingman) => new Set(list(w).map(s => s.door).filter((d): d is number => d !== undefined));
/** Only the push services of browsers: the address comes from a page, and the brain will call it. */
const SERVICE = /^https:\/\/(?:[\w.-]+\.)?(?:push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
export function subscribe(w: Wingman, s: any, door?: number): boolean {
  if (!SERVICE.test(String(s?.endpoint ?? "")) || typeof s?.keys?.p256dh !== "string" || typeof s?.keys?.auth !== "string") return false;
  kvSet(w.db, "push:subs", JSON.stringify([{ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, ...(door === undefined ? {} : { door }) }, ...list(w).filter(x => x.endpoint !== s.endpoint)].slice(0, 6)));
  w.audit.log("owner", "push.on");
  return true;
}
export function startPush(w: Wingman, send: typeof webpush.sendNotification = webpush.sendNotification) {
  const k = keys(w);
  w.pushOut = n => {
    for (const s of list(w)) void send(s, JSON.stringify(n), { vapidDetails: { subject: w.publicUrl.startsWith("https://") ? w.publicUrl : "https://example.com", publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 6 * 3600, urgency: "high" })
      .catch((e: any) => { if (e?.statusCode === 404 || e?.statusCode === 410) kvSet(w.db, "push:subs", JSON.stringify(list(w).filter(x => x.endpoint !== s.endpoint))); else w.log(`push: ${e?.statusCode ?? e?.message}`); });
  };
}
/** The page's helper: shows the notification and opens the page when it is tapped. */
export const SERVICE_WORKER = `self.addEventListener("push",e=>{let n={};try{n=e.data.json()}catch{}e.waitUntil(self.registration.showNotification(n.title||"Wingman",{body:n.body||"",tag:n.tag,data:{url:n.url||"/app"},icon:"/icon-512.png",badge:"/icon-180.png"}))});
self.addEventListener("notificationclick",e=>{e.notification.close();const u=new URL((e.notification.data||{}).url||"/app",self.location.origin);if(u.origin!==self.location.origin)return;e.waitUntil(clients.matchAll({type:"window"}).then(l=>{for(const c of l)if("focus" in c){c.navigate(u.href);return c.focus()}return clients.openWindow(u.href)}))});
self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(clients.claim()));`;

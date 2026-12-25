// Wingman as an app of its own: the browser asks when it can, and Safari on an iPhone is told how. Offered once, and after that only in Settings.
import { changed } from "./api.js";

let ask = null; const there = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true, iphone = /iP(?:hone|od)/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
addEventListener("beforeinstallprompt", e => { e.preventDefault(); ask = e; changed("install"); });
addEventListener("appinstalled", () => { ask = null; quiet(); changed("install"); });
export const quiet = () => localStorage.setItem("install", "0");
/** "ask": there is a button for it. "tell": only words. Null: it is installed already, or this browser can't. */
export const way = () => there ? null : ask ? "ask" : iphone ? "tell" : null;
export const offered = () => localStorage.getItem("install") === "0";
export async function install() { const e = ask; if (!e) return; ask = null; quiet(); await e.prompt(); changed("install"); }
export const HOW = "Tap Share, then “Add to Home Screen”.";

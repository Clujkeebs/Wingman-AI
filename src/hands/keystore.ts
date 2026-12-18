import { readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { KeyRecord } from "../ictrl/crypto.js";

/** Pairing key for the iPad runner. WINGMAN_HANDS_KEY (JSON) wins; else ~/.wingman/hands-key.json. */
export function keyPath() { return process.env.WINGMAN_HANDS_KEY_FILE ?? join(process.env.WINGMAN_DATA ?? join(homedir(), ".wingman"), "hands-key.json"); }
export function loadKey(): KeyRecord | null {
  if (process.env.WINGMAN_HANDS_KEY) return JSON.parse(process.env.WINGMAN_HANDS_KEY);
  try { return JSON.parse(readFileSync(keyPath(), "utf8")); } catch { return null; }
}
export function saveKey(rec: KeyRecord) {
  const p = keyPath(); mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(rec, null, 2)); chmodSync(p, 0o600);
}

// Run only after draining ingress and stopping every process owning the DB.
// Never pass a URI, a new path, or a live database. No automatic thaw or task replay.
import { DatabaseSync } from "node:sqlite";
import { lstatSync } from "node:fs";
import { resolve } from "node:path";
import { quarantineForRollback } from "../src/brain/rollback.js";
const [, , flag, file, backup] = process.argv;
if (flag !== "--offline" || !file || !backup || process.argv.length!==5 ||
    !lstatSync(file).isFile() || resolve(file)===resolve(backup))
  throw Error("Usage: hold-rollback --offline existing.db NEW-private-backup.db");
process.umask(0o077);
const db = new DatabaseSync(resolve(file));
try {
  if (db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") throw Error("Database check failed");
  db.prepare("SELECT fingerprint FROM owner_work LIMIT 0").all();
  // SQLite includes WAL pages. Never replace an existing backup.
  const {openSync,closeSync} = await import("node:fs");
  closeSync(openSync(resolve(backup),"wx",0o600));
  db.prepare("VACUUM INTO ?").run(resolve(backup));
  const check = new DatabaseSync(resolve(backup),{readOnly:true});
  try {
    if (check.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") throw Error("Backup check failed");
  } finally {check.close()}
  console.log("Maintenance hold. Keep all services stopped.",quarantineForRollback(db));
} finally { db.close() }

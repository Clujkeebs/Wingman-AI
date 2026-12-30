import { type DB, kvGet, kvSet } from "../core/db.js";

// Operator-only offline interlock. No HTTP route, scheduler, worker, or automatic release.
// A source revert cannot undo an external effect. Never start the old binary on this DB.
const key = "maintenance:rollback:v1";
export function requireWritableService(db: DB) {
  if (kvGet(db,key) !== undefined) throw Error("Rollback hold: reconcile interrupted work offline before starting a service.");
}

export function quarantineForRollback(db: DB) {
  db.exec("BEGIN EXCLUSIVE");
  try {
    requireWritableService(db);
    // Refuse the wrong schema or a partial export before recording anything.
    db.prepare("SELECT ref,task,thread,fingerprint,state,reason FROM owner_work LIMIT 0").all();
    db.prepare("SELECT id,client_ref,done_ms FROM tasks LIMIT 0").all();
    db.exec(`
      CREATE TABLE rollback_queue_v1(id INTEGER PRIMARY KEY, previous TEXT NOT NULL);
      CREATE TABLE rollback_work_v1(ref TEXT PRIMARY KEY, previous TEXT NOT NULL, reason TEXT NOT NULL);
      INSERT INTO rollback_queue_v1 SELECT id,status FROM queue WHERE status IN ('running','queued');
      INSERT INTO rollback_work_v1 SELECT ref,state,reason FROM owner_work WHERE state IN ('queued','running','waiting');
      UPDATE queue SET status='held' WHERE id IN (SELECT id FROM rollback_queue_v1);
      UPDATE owner_work SET state='uncertain', reason='Rollback hold. Check original.'
        WHERE ref IN (SELECT ref FROM rollback_work_v1);
      CREATE TRIGGER rollback_no_dispatch_v1 BEFORE INSERT ON queue
        BEGIN SELECT RAISE(ABORT,'Rollback hold'); END;
      CREATE TRIGGER rollback_no_requeue_v1 BEFORE UPDATE OF status ON queue
        WHEN new.status IN ('running','queued') OR old.status='held'
        BEGIN SELECT RAISE(ABORT,'Rollback hold'); END;
      CREATE TRIGGER rollback_no_task_v1 BEFORE INSERT ON tasks
        BEGIN SELECT RAISE(ABORT,'Rollback hold'); END;
      CREATE TRIGGER rollback_no_work_v1 BEFORE INSERT ON owner_work
        BEGIN SELECT RAISE(ABORT,'Rollback hold'); END;
    `);
    kvSet(db,key,String(Date.now()));
    const held = db.prepare("SELECT (SELECT count(*) FROM rollback_queue_v1) AS queue, (SELECT count(*) FROM rollback_work_v1) AS work").get()!;
    db.exec("COMMIT");
    return held;
  } catch(error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

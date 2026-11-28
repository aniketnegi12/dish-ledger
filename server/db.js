import { DatabaseSync } from "node:sqlite";
import { mkdirSync, statfsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations, schemaVersion as migrationVersion } from "./migrations.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");

// The ledger is a real SQLite file and needs a real disk. Set DATA_DIR to the
// mounted volume on the host (e.g. /var/data on Render); locally it defaults to
// ./data. Set DB_PATH to point at one exact file instead.
export const dataDir = process.env.DATA_DIR || path.join(ROOT, "data");
mkdirSync(dataDir, { recursive: true });

export const DB_PATH = process.env.DB_PATH || path.join(dataDir, "dish-ledger.db");

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
`);

export const appliedMigrations = runMigrations(db);
export const schemaVersion = () => migrationVersion(db);

const stmtCache = new Map();

export function sql(text) {
  let stmt = stmtCache.get(text);
  if (!stmt) {
    stmt = db.prepare(text);
    stmtCache.set(text, stmt);
  }
  return stmt;
}

export const all = (text, ...params) => sql(text).all(...params);
export const get = (text, ...params) => sql(text).get(...params);
export const run = (text, ...params) => sql(text).run(...params);

let depth = 0;

/** Run `fn` atomically. Nested calls reuse the outer transaction. */
export function tx(fn) {
  if (depth > 0) return fn();
  depth++;
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  } finally {
    depth--;
  }
}

export function audit({ entity, entityId = null, action, summary, actorId = null }) {
  run(
    `INSERT INTO audit_log (entity, entity_id, action, summary, actor_id) VALUES (?, ?, ?, ?, ?)`,
    entity,
    entityId,
    action,
    summary,
    actorId,
  );
}

/** Fold the write-ahead log back into the main file so the volume stays tidy. */
export function checkpoint() {
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    return true;
  } catch (err) {
    console.error(`[db] checkpoint failed: ${err.message}`);
    return false;
  }
}

const LOW_DISK_BYTES = Number(process.env.LOW_DISK_BYTES || 200 * 1024 * 1024);

/** Capacity of the disk holding the ledger, plus a low-space flag. */
export function diskStatus() {
  try {
    const stats = statfsSync(dataDir);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    const totalBytes = Number(stats.blocks) * Number(stats.bsize);
    return { ok: freeBytes > LOW_DISK_BYTES, freeBytes, totalBytes, lowDiskThreshold: LOW_DISK_BYTES };
  } catch (err) {
    return { ok: true, error: err.message, lowDiskThreshold: LOW_DISK_BYTES };
  }
}

export function databaseSize() {
  try {
    return statSync(DB_PATH).size;
  } catch {
    return 0;
  }
}

import { createClient } from "@libsql/client";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync, statfsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations, schemaVersion as migrationVersion } from "./migrations.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");

/**
 * One SQLite dialect, two homes.
 *
 *  - Local development: a file on disk (`file:./data/dish-ledger.db`).
 *  - Vercel: a Turso/libSQL database, because serverless functions have no
 *    durable disk and several instances run at once. Set TURSO_DATABASE_URL and
 *    TURSO_AUTH_TOKEN (Vercel's Turso integration adds them for you).
 *
 * Both paths speak the same SQL, so routes and reports are identical.
 */
export const dataDir = process.env.DATA_DIR || path.join(ROOT, "data");
export const LOCAL_DB_PATH = process.env.DB_PATH || path.join(dataDir, "dish-ledger.db");

export const DATABASE_URL =
  process.env.TURSO_DATABASE_URL ||
  process.env.LIBSQL_URL ||
  process.env.DATABASE_URL ||
  `file:${LOCAL_DB_PATH}`;

const AUTH_TOKEN =
  process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN || process.env.DATABASE_AUTH_TOKEN || "";

export const isRemoteDatabase = !DATABASE_URL.startsWith("file:");

if (!isRemoteDatabase) mkdirSync(path.dirname(LOCAL_DB_PATH), { recursive: true });

export const client = createClient({
  url: DATABASE_URL,
  authToken: AUTH_TOKEN || undefined,
  intMode: "number",
});

// Transactions carry their connection through async calls, so `run()`/`get()`
// inside `tx()` automatically talk to the open transaction.
const txStorage = new AsyncLocalStorage();

function normalize(params) {
  return params.map((value) => {
    if (value === undefined) return null;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (typeof value === "bigint") return Number(value);
    return value;
  });
}

const runner = () => txStorage.getStore() || client;

export async function all(text, ...params) {
  const result = await runner().execute({ sql: text, args: normalize(params) });
  return result.rows;
}

export async function get(text, ...params) {
  const rows = await all(text, ...params);
  return rows[0] ?? null;
}

export async function run(text, ...params) {
  const result = await runner().execute({ sql: text, args: normalize(params) });
  return {
    changes: Number(result.rowsAffected ?? 0),
    lastInsertRowid: Number(result.lastInsertRowid ?? 0),
  };
}

/** Execute a raw statement (DDL, PRAGMA) without parameters. */
export async function exec(text) {
  return runner().executeMultiple(text);
}

let depth = 0;

/** Run `fn` atomically. Nested calls reuse the outer transaction. */
export async function tx(fn) {
  if (depth > 0) return fn();
  depth++;
  const transaction = await client.transaction("write");
  try {
    const result = await txStorage.run(transaction, fn);
    await transaction.commit();
    return result;
  } catch (err) {
    try {
      await transaction.rollback();
    } catch {
      /* connection already gone */
    }
    throw err;
  } finally {
    depth--;
  }
}

export async function audit({ entity, entityId = null, action, summary, actorId = null, ownerId = null }) {
  await run(
    `INSERT INTO audit_log (entity, entity_id, action, summary, actor_id, owner_id) VALUES (?, ?, ?, ?, ?, ?)`,
    entity,
    entityId,
    action,
    summary,
    actorId,
    ownerId,
  );
}

export async function checkpoint() {
  if (isRemoteDatabase) return true;
  try {
    await client.execute("PRAGMA wal_checkpoint(TRUNCATE)");
    return true;
  } catch (err) {
    console.error(`[db] checkpoint failed: ${err.message}`);
    return false;
  }
}

const LOW_DISK_BYTES = Number(process.env.LOW_DISK_BYTES || 200 * 1024 * 1024);

export function diskStatus() {
  if (isRemoteDatabase) return { ok: true, remote: true, lowDiskThreshold: LOW_DISK_BYTES };
  try {
    const capacity = statfsSync(dataDir);
    const freeBytes = Number(capacity.bavail) * Number(capacity.bsize);
    const totalBytes = Number(capacity.blocks) * Number(capacity.bsize);
    return { ok: freeBytes > LOW_DISK_BYTES, freeBytes, totalBytes, lowDiskThreshold: LOW_DISK_BYTES };
  } catch (err) {
    return { ok: true, error: err.message, lowDiskThreshold: LOW_DISK_BYTES };
  }
}

const MIGRATION_API = {
  execute: (sql, args) => (args === undefined ? client.execute(sql) : client.execute({ sql, args })),
  executeMultiple: (sql) => client.executeMultiple(sql),
  all: (sql, ...params) => all(sql, ...params),
  batch: (statements) => client.batch(statements, "write"),
};

/** Resolves once the schema is up to date. Awaited before the app serves traffic. */
export const ready = runMigrations(MIGRATION_API).then((applied) => {
  if (applied.length) console.log(`[db] applied migrations: ${applied.join(", ")}`);
  return applied;
});

export const schemaVersion = () => migrationVersion(MIGRATION_API);

export function databaseSize() {
  if (isRemoteDatabase) return 0;
  try {
    return statSync(LOCAL_DB_PATH).size;
  } catch {
    return 0;
  }
}

/** Exposed for migrations that need to inspect the schema. */
export const migrationApi = MIGRATION_API;

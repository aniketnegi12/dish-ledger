import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import {
  LOCAL_DB_PATH,
  all,
  client,
  dataDir,
  databaseSize,
  get,
  isRemoteDatabase,
  run,
  schemaVersion,
  tx,
} from "./db.js";

/**
 * Backups.
 *
 *  - Local file database: `VACUUM INTO` a consistent copy on disk, pruned to
 *    BACKUP_KEEP, optionally uploaded to an S3-compatible bucket.
 *  - Remote database (Vercel + Turso): there is no local disk, so a JSON
 *    snapshot is stored in the `ledger_snapshots` table inside the same
 *    database. It can always be downloaded and restored from Settings.
 *
 * Export and restore are per account: a file holds one ledger only.
 */

export const backupDir = process.env.BACKUP_DIR || path.join(dataDir, "backups");
const KEEP = Math.max(1, Number(process.env.BACKUP_KEEP || 14));
const PREFIX = process.env.S3_PREFIX || "dish-ledger";
const INTERVAL_HOURS = Math.max(1, Number(process.env.BACKUP_INTERVAL_HOURS || 24));
const SNAPSHOT_KEEP = Math.max(1, Number(process.env.SNAPSHOT_KEEP || 5));

let lastRun = null;
let lastError = null;
let lastUpload = null;

function offsiteConfig() {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) return null;
  return {
    bucket,
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
    credentials:
      process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
        ? {
            accessKeyId: process.env.S3_ACCESS_KEY_ID,
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
          }
        : undefined,
    prefix: PREFIX,
  };
}

export function offsiteEnabled() {
  return Boolean(offsiteConfig());
}

function stamp() {
  return new Date().toISOString().replace(/[:]/g, "-").replace(/\..+$/, "").replace("T", "_");
}

async function listSnapshots(ownerId) {
  const rows = await all(
    `SELECT id, reason, size_bytes, created_at FROM ledger_snapshots
      WHERE owner_id = ? ORDER BY id DESC LIMIT 50`,
    ownerId,
  );
  return rows.map((row) => ({
    name: `snapshot-${row.id}.json`,
    sizeBytes: Number(row.size_bytes),
    createdAt: new Date(`${String(row.created_at).replace(" ", "T")}Z`).toISOString(),
    reason: row.reason,
  }));
}

export async function listBackups(ownerId) {
  if (isRemoteDatabase) return listSnapshots(ownerId);
  if (!existsSync(backupDir)) return [];
  return readdirSync(backupDir)
    .filter((name) => name.endsWith(".db"))
    .map((name) => {
      const file = path.join(backupDir, name);
      const stats = statSync(file);
      return { name, sizeBytes: stats.size, createdAt: stats.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function pruneFileBackups() {
  const keepNames = new Set((await listBackups(null)).slice(0, KEEP).map((item) => item.name));
  for (const entry of await listBackups(null)) {
    if (!keepNames.has(entry.name)) {
      try {
        unlinkSync(path.join(backupDir, entry.name));
      } catch (err) {
        console.error(`[backup] could not prune ${entry.name}: ${err.message}`);
      }
    }
  }
}

async function pruneSnapshots(ownerId) {
  const rows = await all(`SELECT id FROM ledger_snapshots WHERE owner_id = ? ORDER BY id DESC`, ownerId);
  for (const row of rows.slice(SNAPSHOT_KEEP)) {
    await run(`DELETE FROM ledger_snapshots WHERE id = ? AND owner_id = ?`, row.id, ownerId);
  }
}

async function uploadBackup(filePath) {
  const config = offsiteConfig();
  if (!config) return { uploaded: false, reason: "offsite storage not configured" };
  try {
    const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
    const s3 = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: config.credentials,
    });
    const key = `${config.prefix}/${path.basename(filePath)}`;
    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: readFileSync(filePath),
        ContentType: "application/vnd.sqlite3",
      }),
    );
    return { uploaded: true, bucket: config.bucket, key };
  } catch (err) {
    lastError = `offsite upload failed: ${err.message}`;
    console.error(`[backup] ${lastError}`);
    return { uploaded: false, error: err.message };
  }
}

export async function createBackup({ reason = "manual", ownerId } = {}) {
  lastRun = new Date().toISOString();
  try {
    if (isRemoteDatabase) {
      const payload = JSON.stringify(await exportLedger(ownerId));
      const result = await run(
        `INSERT INTO ledger_snapshots (owner_id, reason, payload, size_bytes) VALUES (?, ?, ?, ?)`,
        ownerId ?? null,
        reason,
        payload,
        Buffer.byteLength(payload),
      );
      await pruneSnapshots(ownerId);
      lastError = null;
      return {
        name: `snapshot-${result.lastInsertRowid}.json`,
        path: null,
        sizeBytes: Buffer.byteLength(payload),
        createdAt: lastRun,
        reason,
        uploaded: false,
        remote: true,
      };
    }

    mkdirSync(backupDir, { recursive: true });
    const name = `dish-ledger-${ownerId ?? "all"}-${stamp()}.db`;
    const filePath = path.join(backupDir, name);
    await client.execute(`VACUUM INTO '${filePath.replace(/'/g, "''")}'`);
    const sizeBytes = statSync(filePath).size;
    lastError = null;
    const upload = await uploadBackup(filePath);
    lastUpload = upload;
    await pruneFileBackups();
    return { name, path: filePath, sizeBytes, createdAt: lastRun, reason, ...upload };
  } catch (err) {
    lastError = err.message;
    throw err;
  }
}

export async function backupStatus(ownerId) {
  const backups = await listBackups(ownerId);
  return {
    directory: isRemoteDatabase ? "ledger_snapshots (in database)" : backupDir,
    databasePath: isRemoteDatabase ? "Turso / libSQL (remote)" : LOCAL_DB_PATH,
    remote: isRemoteDatabase,
    databaseSizeBytes: databaseSize(),
    schemaVersion: await schemaVersion(),
    keep: isRemoteDatabase ? SNAPSHOT_KEEP : KEEP,
    intervalHours: INTERVAL_HOURS,
    count: backups.length,
    latest: backups[0] || null,
    lastRun,
    lastError,
    offsite: { enabled: offsiteEnabled(), bucket: process.env.S3_BUCKET || null, last: lastUpload },
  };
}

/** Reads one stored snapshot payload (remote databases only). */
export async function readSnapshot(name, ownerId) {
  const match = /^snapshot-(\d+)\.json$/.exec(String(name));
  if (!match) return null;
  const row = await get(
    `SELECT payload FROM ledger_snapshots WHERE id = ? AND owner_id = ?`,
    Number(match[1]),
    ownerId,
  );
  return row?.payload ?? null;
}

/* ------------------------------ full export ------------------------------ */

const BUSINESS_TABLES = ["packages", "subscribers", "payments", "package_changes", "reminders", "audit_log"];

export async function exportLedger(ownerId) {
  const tables = {};
  for (const table of BUSINESS_TABLES) {
    tables[table] = await all(`SELECT * FROM ${table} WHERE owner_id = ? ORDER BY id`, ownerId);
  }
  return {
    format: "dish-ledger-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    schemaVersion: await schemaVersion(),
    tables,
  };
}

export async function importLedger(payload, actorId, ownerId) {
  if (!payload || payload.format !== "dish-ledger-backup" || payload.version !== 1) {
    throw new Error("That file is not a Dish Ledger backup.");
  }
  const tables = payload.tables || {};
  for (const table of BUSINESS_TABLES) {
    if (!Array.isArray(tables[table])) throw new Error(`Backup is missing the "${table}" table.`);
    if (tables[table].length > 500_000) throw new Error(`Backup table "${table}" is too large.`);
  }

  // Rows that point at other people's accounts are cut, and the account of
  // this request owns every restored row.
  const USER_COLUMNS = new Set(["actor_id", "recorded_by", "changed_by", "sent_by"]);

  const counts = {};
  await tx(async () => {
    for (const table of ["reminders", "package_changes", "payments", "subscribers", "packages", "audit_log"]) {
      await run(`DELETE FROM ${table} WHERE owner_id = ?`, ownerId);
    }

    const restoredIds = new Map();
    const remapId = (table, sourceId, required = false) => {
      if (sourceId == null) {
        if (required) throw new Error(`Backup is missing a required "${table}" reference.`);
        return null;
      }
      const restoredId = restoredIds.get(table)?.get(Number(sourceId));
      if (restoredId === undefined) {
        throw new Error(`Backup references a missing "${table}" row.`);
      }
      return restoredId;
    };
    const insertRows = async (table, rows, transforms = {}) => {
      const ids = new Map();
      counts[table] = rows.length;
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) {
          throw new Error(`Backup contains an invalid row in "${table}".`);
        }
        const sourceId = Number(row.id);
        if (!Number.isSafeInteger(sourceId) || sourceId < 1 || ids.has(sourceId)) {
          throw new Error(`Backup contains an invalid or duplicate ID in "${table}".`);
        }
        const keys = Object.keys(row).filter((key) => key !== "id" && key !== "owner_id");
        const columns = ["owner_id", ...keys];
        const placeholders = columns.map(() => "?").join(", ");
        const values = keys.map((key) => {
          if (USER_COLUMNS.has(key)) return actorId ?? null;
          if (transforms[key]) return transforms[key](row[key], row);
          return row[key];
        });
        const result = await run(
          `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`,
          ownerId,
          ...values,
        );
        ids.set(sourceId, result.lastInsertRowid);
      }
      restoredIds.set(table, ids);
    };

    await insertRows("packages", tables.packages);
    await insertRows("subscribers", tables.subscribers, {
      package_id: (id) => remapId("packages", id),
    });
    await insertRows("payments", tables.payments, {
      subscriber_id: (id) => remapId("subscribers", id, true),
      package_id: (id) => remapId("packages", id),
    });
    await insertRows("package_changes", tables.package_changes, {
      subscriber_id: (id) => remapId("subscribers", id, true),
      old_package_id: (id) => remapId("packages", id),
      new_package_id: (id) => remapId("packages", id, true),
    });
    await insertRows("reminders", tables.reminders, {
      subscriber_id: (id) => remapId("subscribers", id, true),
    });
    await insertRows("audit_log", tables.audit_log, {
      entity_id: (id, row) => {
        const table = {
          package: "packages",
          payment: "payments",
          reminder: "subscribers",
          subscriber: "subscribers",
        }[row.entity];
        if (table) return remapId(table, id);
        return row.entity === "auth" ? actorId ?? null : id;
      },
    });

    try {
      await run(
        `DELETE FROM sqlite_sequence WHERE name IN (${BUSINESS_TABLES.map(() => "?").join(", ")})`,
        ...BUSINESS_TABLES,
      );
    } catch {
      /* sqlite_sequence only exists once an AUTOINCREMENT row was inserted */
    }
    await run(
      `INSERT INTO audit_log (entity, entity_id, action, summary, actor_id, owner_id)
       VALUES ('backup', NULL, 'restore', ?, ?, ?)`,
      `Ledger restored from a JSON backup (${counts.subscribers} subscribers, ${counts.payments} receipts)`,
      actorId ?? null,
      ownerId,
    );
  });
  counts.audit_log = counts.audit_log + 1;
  return counts;
}

/* ------------------------------- scheduler ------------------------------- */

const CHECK_EVERY_MS = 30 * 60_000;

async function isDue(ownerId) {
  const [latest] = await listBackups(ownerId);
  if (!latest) return true;
  return Date.now() - new Date(latest.createdAt).getTime() > INTERVAL_HOURS * 3600_000;
}

export function startBackupScheduler() {
  if (!isRemoteDatabase) mkdirSync(backupDir, { recursive: true });
  const tick = async () => {
    try {
      const owners = await all(`SELECT id FROM users ORDER BY id`);
      for (const owner of owners) {
        if (!(await isDue(owner.id))) continue;
        const result = await createBackup({ reason: "scheduled", ownerId: owner.id });
        console.log(`[backup] wrote ${result.name}`);
      }
    } catch (err) {
      lastError = err.message;
      console.error(`[backup] scheduled backup failed: ${err.message}`);
    }
  };
  const startup = setTimeout(tick, 20_000);
  startup.unref?.();
  const timer = setInterval(tick, CHECK_EVERY_MS);
  timer.unref?.();
  return () => {
    clearTimeout(startup);
    clearInterval(timer);
  };
}

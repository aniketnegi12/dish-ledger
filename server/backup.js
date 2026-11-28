import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import { DB_PATH, all, dataDir, databaseSize, db, run, schemaVersion, tx } from "./db.js";

/**
 * Backups of the ledger file.
 *
 * `VACUUM INTO` writes a consistent copy of the SQLite database without
 * stopping the app. Copies live on the mounted volume (fast restore) and are
 * optionally pushed to an S3-compatible bucket (survives losing the volume).
 * Configure the bucket with S3_BUCKET, S3_REGION, S3_ENDPOINT,
 * S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY and optionally S3_PREFIX.
 */

export const backupDir = process.env.BACKUP_DIR || path.join(dataDir, "backups");
const KEEP = Math.max(1, Number(process.env.BACKUP_KEEP || 14));
const PREFIX = process.env.S3_PREFIX || "dish-ledger";
const INTERVAL_HOURS = Math.max(1, Number(process.env.BACKUP_INTERVAL_HOURS || 24));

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

export function listBackups() {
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

function pruneBackups() {
  const keep = listBackups().slice(0, KEEP);
  const keepNames = new Set(keep.map((item) => item.name));
  for (const entry of listBackups()) {
    if (!keepNames.has(entry.name)) {
      try {
        unlinkSync(path.join(backupDir, entry.name));
      } catch (err) {
        console.error(`[backup] could not prune ${entry.name}: ${err.message}`);
      }
    }
  }
  return listBackups().length;
}

async function uploadBackup(filePath) {
  const config = offsiteConfig();
  if (!config) return { uploaded: false, reason: "offsite storage not configured" };
  try {
    const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: config.credentials,
    });
    const key = `${config.prefix}/${path.basename(filePath)}`;
    await client.send(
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

export async function createBackup({ reason = "manual" } = {}) {
  mkdirSync(backupDir, { recursive: true });
  const name = `dish-ledger-${stamp()}.db`;
  const filePath = path.join(backupDir, name);
  try {
    db.exec(`VACUUM INTO '${filePath.replace(/'/g, "''")}'`);
  } catch (err) {
    lastError = err.message;
    throw err;
  }
  const sizeBytes = statSync(filePath).size;
  lastRun = new Date().toISOString();
  lastError = null;
  const upload = await uploadBackup(filePath);
  lastUpload = upload;
  pruneBackups();
  return {
    name,
    path: filePath,
    sizeBytes,
    createdAt: lastRun,
    reason,
    ...upload,
  };
}

export function backupStatus() {
  const backups = listBackups();
  return {
    directory: backupDir,
    databasePath: DB_PATH,
    databaseSizeBytes: databaseSize(),
    schemaVersion: schemaVersion(db),
    keep: KEEP,
    intervalHours: INTERVAL_HOURS,
    count: backups.length,
    latest: backups[0] || null,
    lastRun,
    lastError,
    offsite: { enabled: offsiteEnabled(), bucket: process.env.S3_BUCKET || null, last: lastUpload },
  };
}

/* ------------------------------ full export ------------------------------ */

const BUSINESS_TABLES = ["packages", "subscribers", "payments", "package_changes", "reminders", "audit_log"];

export function exportLedger() {
  const tables = {};
  for (const table of BUSINESS_TABLES) {
    tables[table] = all(`SELECT * FROM ${table} ORDER BY id`);
  }
  return {
    format: "dish-ledger-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    schemaVersion: schemaVersion(db),
    tables,
  };
}

export function importLedger(payload, actorId) {
  if (!payload || payload.format !== "dish-ledger-backup" || payload.version !== 1) {
    throw new Error("That file is not a Dish Ledger backup.");
  }
  const tables = payload.tables || {};
  for (const table of BUSINESS_TABLES) {
    if (!Array.isArray(tables[table])) throw new Error(`Backup is missing the "${table}" table.`);
    if (tables[table].length > 500_000) throw new Error(`Backup table "${table}" is too large.`);
  }

  const counts = {};
  tx(() => {
    // Order matters: children before parents.
    for (const table of ["reminders", "package_changes", "payments", "subscribers", "packages", "audit_log"]) {
      run(`DELETE FROM ${table}`);
    }
    for (const table of BUSINESS_TABLES) {
      const rows = tables[table];
      counts[table] = rows.length;
      for (const row of rows) {
        const keys = Object.keys(row).filter((key) => key !== "id");
        const columns = ["id", ...keys];
        const placeholders = columns.map(() => "?").join(", ");
        run(
          `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`,
          row.id,
          ...keys.map((key) => row[key]),
        );
      }
    }
    run(`DELETE FROM sqlite_sequence WHERE name IN (${BUSINESS_TABLES.map(() => "?").join(", ")})`, ...BUSINESS_TABLES);
    run(
      `INSERT INTO audit_log (entity, entity_id, action, summary, actor_id) VALUES ('backup', NULL, 'restore', ?, ?)`,
      `Ledger restored from a JSON backup (${counts.subscribers} subscribers, ${counts.payments} receipts)`,
      actorId ?? null,
    );
  });
  counts.audit_log = counts.audit_log + 1;
  return counts;
}

/* ------------------------------- scheduler ------------------------------- */

const CHECK_EVERY_MS = 30 * 60_000;

function isDue() {
  const latest = listBackups()[0];
  if (!latest) return true;
  return Date.now() - new Date(latest.createdAt).getTime() > INTERVAL_HOURS * 3600_000;
}

/** Starts the periodic backup loop; safe to call once per process. */
export function startBackupScheduler() {
  mkdirSync(backupDir, { recursive: true });
  const tick = async () => {
    if (!isDue()) return;
    try {
      await createBackup({ reason: "scheduled" });
      console.log(`[backup] wrote ${listBackups()[0]?.name}`);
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

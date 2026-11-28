import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");

// Vercel's function filesystem is read-only apart from /tmp, so the ledger file
// lives there when hosted serverless. Set DB_PATH (or DATA_DIR) to use a
// mounted persistent volume instead.
const defaultDataDir = process.env.VERCEL ? path.join("/tmp", "dish-ledger") : path.join(ROOT, "data");
const dataDir = process.env.DATA_DIR || defaultDataDir;
mkdirSync(dataDir, { recursive: true });

export const DB_PATH = process.env.DB_PATH || path.join(dataDir, "dish-ledger.db");

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
`);

/**
 * One relational schema, written to behave like a real ledger:
 * money is stored as INTEGER paise (never floats), every child row
 * declares a foreign key with an explicit ON DELETE policy, every
 * column that is filtered or joined on has an index, and write paths
 * that touch more than one table run inside a transaction.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT    NOT NULL,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'admin' CHECK (role IN ('admin','operator')),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS packages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  price_paise   INTEGER NOT NULL CHECK (price_paise >= 0),
  duration_days INTEGER NOT NULL DEFAULT 30 CHECK (duration_days > 0),
  channels      INTEGER CHECK (channels IS NULL OR channels >= 0),
  description   TEXT,
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subscribers (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  name              TEXT    NOT NULL,
  vc_no             TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  stb_no            TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  mobile            TEXT,
  address           TEXT,
  status            TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active','deactivated')),
  package_id        INTEGER REFERENCES packages(id) ON DELETE SET NULL,
  activation_date   TEXT,
  next_renewal_date TEXT,
  notes             TEXT,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  subscriber_id INTEGER NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  package_id    INTEGER REFERENCES packages(id) ON DELETE SET NULL,
  amount_paise  INTEGER NOT NULL CHECK (amount_paise > 0),
  method        TEXT    NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','upi','card','bank','other')),
  reference     TEXT,
  paid_on       TEXT    NOT NULL,
  period_start  TEXT,
  period_end    TEXT,
  note          TEXT,
  recorded_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS package_changes (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  subscriber_id  INTEGER NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  old_package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
  new_package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE RESTRICT,
  changed_on     TEXT    NOT NULL,
  note           TEXT,
  changed_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  entity     TEXT    NOT NULL,
  entity_id  INTEGER,
  action     TEXT    NOT NULL,
  summary    TEXT    NOT NULL,
  actor_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_subscribers_status       ON subscribers(status);
CREATE INDEX IF NOT EXISTS idx_subscribers_renewal      ON subscribers(next_renewal_date);
CREATE INDEX IF NOT EXISTS idx_subscribers_package      ON subscribers(package_id);
CREATE INDEX IF NOT EXISTS idx_subscribers_name         ON subscribers(name);
CREATE INDEX IF NOT EXISTS idx_payments_subscriber      ON payments(subscriber_id, paid_on DESC);
CREATE INDEX IF NOT EXISTS idx_payments_paid_on         ON payments(paid_on DESC);
CREATE INDEX IF NOT EXISTS idx_package_changes_sub      ON package_changes(subscriber_id, changed_on DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry          ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_created            ON audit_log(created_at DESC);

-- Read model: dashboard + detail pages read this view instead of
-- re-deriving aggregates in application code.
CREATE VIEW IF NOT EXISTS v_subscriber_overview AS
SELECT
  s.id, s.name, s.vc_no, s.stb_no, s.mobile, s.address, s.status,
  s.package_id, s.activation_date, s.next_renewal_date, s.notes,
  s.created_at, s.updated_at,
  p.name        AS package_name,
  p.price_paise AS package_price_paise,
  COALESCE((SELECT SUM(pay.amount_paise) FROM payments pay WHERE pay.subscriber_id = s.id), 0) AS total_paid_paise,
  (SELECT COUNT(*) FROM payments pay WHERE pay.subscriber_id = s.id) AS payment_count,
  (SELECT MAX(pay.paid_on) FROM payments pay WHERE pay.subscriber_id = s.id) AS last_payment_on
FROM subscribers s
LEFT JOIN packages p ON p.id = s.package_id;
`;

db.exec(SCHEMA);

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

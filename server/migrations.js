/**
 * Versioned schema migrations.
 *
 * The app used to run one big `CREATE TABLE IF NOT EXISTS` block, which means a
 * change like "add a column" was silently skipped on a database that already
 * existed. Every schema change now goes in `MIGRATIONS` as a new entry and is
 * applied once, in order, recorded in `schema_migrations`.
 */

export const MIGRATIONS = [
  {
    version: 1,
    name: "initial ledger schema",
    sql: `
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
`,
  },
  {
    version: 2,
    name: "renewal reminders",
    sql: `
CREATE TABLE IF NOT EXISTS reminders (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  subscriber_id INTEGER NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  channel       TEXT    NOT NULL DEFAULT 'whatsapp'
                        CHECK (channel IN ('whatsapp','sms','call','in_person','other')),
  sent_on       TEXT    NOT NULL,
  note          TEXT,
  sent_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_reminders_subscriber ON reminders(subscriber_id, sent_on DESC);
CREATE INDEX IF NOT EXISTS idx_reminders_sent_on    ON reminders(sent_on DESC);
`,
    // Column additions must survive a database that already has the table.
    after(db) {
      addColumnIfMissing(db, "subscribers", "last_reminded_on", "TEXT");
    },
  },
  {
    version: 3,
    name: "expose last reminder in the overview view",
    sql: `
DROP VIEW IF EXISTS v_subscriber_overview;
CREATE VIEW v_subscriber_overview AS
SELECT
  s.id, s.name, s.vc_no, s.stb_no, s.mobile, s.address, s.status,
  s.package_id, s.activation_date, s.next_renewal_date, s.notes,
  s.last_reminded_on, s.created_at, s.updated_at,
  p.name        AS package_name,
  p.price_paise AS package_price_paise,
  COALESCE((SELECT SUM(pay.amount_paise) FROM payments pay WHERE pay.subscriber_id = s.id), 0) AS total_paid_paise,
  (SELECT COUNT(*) FROM payments pay WHERE pay.subscriber_id = s.id) AS payment_count,
  (SELECT MAX(pay.paid_on) FROM payments pay WHERE pay.subscriber_id = s.id) AS last_payment_on
FROM subscribers s
LEFT JOIN packages p ON p.id = s.package_id;
`,
  },
];

function columnExists(db, table, column) {
  return db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .some((row) => row.name === column);
}

function addColumnIfMissing(db, table, column, type) {
  if (!columnExists(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

/** Applies every migration not yet recorded, each one inside its own transaction. */
export function runMigrations(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  const applied = new Set(
    db.prepare(`SELECT version FROM schema_migrations`).all().map((row) => Number(row.version)),
  );
  const ran = [];

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      if (migration.sql) db.exec(migration.sql);
      migration.after?.(db);
      db.prepare(`INSERT INTO schema_migrations (version, name) VALUES (?, ?)`).run(
        migration.version,
        migration.name,
      );
      db.exec("COMMIT");
      ran.push(migration.version);
    } catch (err) {
      db.exec("ROLLBACK");
      throw new Error(`Migration ${migration.version} (${migration.name}) failed: ${err.message}`);
    }
  }

  return ran;
}

export function schemaVersion(db) {
  const row = db.prepare(`SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations`).get();
  return Number(row?.v || 0);
}

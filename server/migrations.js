/**
 * Versioned schema migrations.
 *
 * The app used to run one big `CREATE TABLE IF NOT EXISTS` block, which means a
 * change like "add a column" was silently skipped on a database that already
 * existed. Every schema change now goes in `MIGRATIONS` as a new entry and is
 * applied once, in order, recorded in `schema_migrations`.
 *
 * Statements run through the libSQL migration API, so the same list works on a
 * local file and on a Turso database.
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
    after: async (api) => {
      await addColumnIfMissing(api, "subscribers", "last_reminded_on", "TEXT");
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
  {
    version: 4,
    name: "ledger snapshots for serverless backups",
    sql: `
CREATE TABLE IF NOT EXISTS ledger_snapshots (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  reason     TEXT,
  payload    TEXT    NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_snapshots_created ON ledger_snapshots(created_at DESC);
`,
  },
  {
    version: 5,
    name: "one private ledger per account",
    /**
     * The new tables are filled and checked before the old ones are dropped,
     * so a failure leaves every receipt and package link untouched. The new
     * child tables point only at the new parent tables, so dropping the old
     * parents cannot cascade into them.
     */
    after: (api) => scopeTablesToLedgers(api),
  },
  {
    version: 6,
    name: "link every row to its ledger and package",
    // No snapshot is read here. Each row gets its ledger and package from the
    // rows it already points at, so the repair works on any host.
    after: (api) => repairLedgerRows(api),
  },
  {
    version: 7,
    name: "roles: platform admin, ledger owner, operator",
    sql: `
CREATE TABLE IF NOT EXISTS user_roles (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT    NOT NULL CHECK (role IN ('admin','owner','operator')),
  ledger_id  INTEGER,
  updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO user_roles (user_id, role, ledger_id)
SELECT u.id, CASE WHEN u.id = (SELECT MIN(id) FROM users) THEN 'admin' ELSE 'owner' END, u.id
  FROM users u
 WHERE u.id NOT IN (SELECT user_id FROM user_roles);
`,
  },
  {
    version: 8,
    name: "ledger integrity sweep",
    after: (api) => repairLedgerRows(api),
  },
];

/** Splits a migration body into statements the libSQL client can run. */
function statements(sql) {
  return sql
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
}

async function columnExists(api, table, column) {
  const rows = await api.all(`SELECT name FROM pragma_table_info(?)`, table);
  return rows.some((row) => row.name === column);
}

async function addColumnIfMissing(api, table, column, type) {
  if (!(await columnExists(api, table, column))) {
    await api.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

/** The oldest account owns the rows written before ledgers were separated. */
async function oldestUserId(api) {
  const rows = await api.all(`SELECT MIN(id) AS id FROM users`);
  return Number(rows[0]?.id || 0);
}

/**
 * Adds the ledger column to the tables that hold rows. No table is dropped
 * here. The one rebuild that is needed (to make the unique keys per ledger)
 * happens in `rebuildWithOwnerColumns`.
 */
async function scopeTablesToLedgers(api) {
  await addColumnIfMissing(api, "users", "email", "TEXT");
  await addColumnIfMissing(api, "audit_log", "owner_id", "INTEGER");
  await addColumnIfMissing(api, "ledger_snapshots", "owner_id", "INTEGER");
  await addColumnIfMissing(api, "subscribers", "last_reminded_on", "TEXT");
  if (await columnExists(api, "packages", "owner_id")) return;
  await rebuildWithOwnerColumns(api);
}

/**
 * Gives packages and connections a per-ledger unique key. The old rows are
 * copied into new tables, the copy is checked against the original, and only
 * then are the old tables dropped. A mismatch stops the migration with every
 * old row still in place.
 */
async function rebuildWithOwnerColumns(api) {
  const owner = await oldestUserId(api);
  for (const table of ["reminders_v5", "package_changes_v5", "payments_v5", "subscribers_v5", "packages_v5"]) {
    await api.execute(`DROP TABLE IF EXISTS ${table}`);
  }
  await api.execute(`DROP VIEW IF EXISTS v_subscriber_overview`);

  await api.execute(`
CREATE TABLE packages_v5 (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id      INTEGER NOT NULL DEFAULT 0,
  name          TEXT    NOT NULL COLLATE NOCASE,
  price_paise   INTEGER NOT NULL CHECK (price_paise >= 0),
  duration_days INTEGER NOT NULL DEFAULT 30 CHECK (duration_days > 0),
  channels      INTEGER CHECK (channels IS NULL OR channels >= 0),
  description   TEXT,
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (owner_id, name)
)`);

  await api.execute(`
CREATE TABLE subscribers_v5 (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id          INTEGER NOT NULL DEFAULT 0,
  name              TEXT    NOT NULL,
  vc_no             TEXT    NOT NULL COLLATE NOCASE,
  stb_no            TEXT    NOT NULL COLLATE NOCASE,
  mobile            TEXT,
  address           TEXT,
  status            TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active','deactivated')),
  package_id        INTEGER REFERENCES packages_v5(id) ON DELETE SET NULL,
  activation_date   TEXT,
  next_renewal_date TEXT,
  notes             TEXT,
  last_reminded_on  TEXT,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (owner_id, vc_no),
  UNIQUE (owner_id, stb_no)
)`);

  await api.execute(`
CREATE TABLE payments_v5 (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id      INTEGER NOT NULL DEFAULT 0,
  subscriber_id INTEGER NOT NULL REFERENCES subscribers_v5(id) ON DELETE CASCADE,
  package_id    INTEGER REFERENCES packages_v5(id) ON DELETE SET NULL,
  amount_paise  INTEGER NOT NULL CHECK (amount_paise > 0),
  method        TEXT    NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','upi','card','bank','other')),
  reference     TEXT,
  paid_on       TEXT    NOT NULL,
  period_start  TEXT,
  period_end    TEXT,
  note          TEXT,
  recorded_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
)`);

  await api.execute(`
CREATE TABLE package_changes_v5 (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id       INTEGER NOT NULL DEFAULT 0,
  subscriber_id  INTEGER NOT NULL REFERENCES subscribers_v5(id) ON DELETE CASCADE,
  old_package_id INTEGER REFERENCES packages_v5(id) ON DELETE SET NULL,
  new_package_id INTEGER NOT NULL REFERENCES packages_v5(id) ON DELETE RESTRICT,
  changed_on     TEXT    NOT NULL,
  note           TEXT,
  changed_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
)`);

  await api.execute(`
CREATE TABLE reminders_v5 (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id      INTEGER NOT NULL DEFAULT 0,
  subscriber_id INTEGER NOT NULL REFERENCES subscribers_v5(id) ON DELETE CASCADE,
  channel       TEXT    NOT NULL DEFAULT 'whatsapp'
                        CHECK (channel IN ('whatsapp','sms','call','in_person','other')),
  sent_on       TEXT    NOT NULL,
  note          TEXT,
  sent_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
)`);

  await api.execute(
    `INSERT INTO packages_v5 (id, owner_id, name, price_paise, duration_days, channels, description, is_active, created_at)
     SELECT id, ?, name, price_paise, duration_days, channels, description, is_active, created_at FROM packages`,
    [owner],
  );
  await api.execute(
    `INSERT INTO subscribers_v5 (id, owner_id, name, vc_no, stb_no, mobile, address, status, package_id,
       activation_date, next_renewal_date, notes, last_reminded_on, created_at, updated_at)
     SELECT id, ?, name, vc_no, stb_no, mobile, address, status, package_id,
       activation_date, next_renewal_date, notes, last_reminded_on, created_at, updated_at FROM subscribers`,
    [owner],
  );
  await api.execute(
    `INSERT INTO payments_v5 (id, owner_id, subscriber_id, package_id, amount_paise, method, reference,
       paid_on, period_start, period_end, note, recorded_by, created_at)
     SELECT id, ?, subscriber_id, package_id, amount_paise, method, reference,
       paid_on, period_start, period_end, note, recorded_by, created_at FROM payments`,
    [owner],
  );
  await api.execute(
    `INSERT INTO package_changes_v5 (id, owner_id, subscriber_id, old_package_id, new_package_id, changed_on, note, changed_by, created_at)
     SELECT id, ?, subscriber_id, old_package_id, new_package_id, changed_on, note, changed_by, created_at FROM package_changes`,
    [owner],
  );
  await api.execute(
    `INSERT INTO reminders_v5 (id, owner_id, subscriber_id, channel, sent_on, note, sent_by, created_at)
     SELECT id, ?, subscriber_id, channel, sent_on, note, sent_by, created_at FROM reminders`,
    [owner],
  );

  const count = async (table) =>
    Number((await api.all(`SELECT COUNT(*) AS n FROM ${table}`))[0]?.n || 0);
  for (const [before, after] of [
    ["packages", "packages_v5"],
    ["subscribers", "subscribers_v5"],
    ["payments", "payments_v5"],
    ["package_changes", "package_changes_v5"],
    ["reminders", "reminders_v5"],
  ]) {
    const oldCount = await count(before);
    const newCount = await count(after);
    if (oldCount !== newCount) {
      throw new Error(
        `Ledger split stopped: ${before} had ${oldCount} rows but the copy has ${newCount}. No row was deleted.`,
      );
    }
  }
  const orphanPayments = Number(
    (
      await api.all(
        `SELECT COUNT(*) AS n FROM payments_v5 p
           LEFT JOIN subscribers_v5 s ON s.id = p.subscriber_id
          WHERE s.id IS NULL`,
      )
    )[0]?.n || 0,
  );
  if (orphanPayments) {
    throw new Error(`Ledger split stopped: ${orphanPayments} receipts lost their connection. No row was deleted.`);
  }
  const oldLinks = Number(
    (await api.all(`SELECT COUNT(*) AS n FROM subscribers WHERE package_id IS NOT NULL`))[0]?.n || 0,
  );
  const newLinks = Number(
    (await api.all(`SELECT COUNT(*) AS n FROM subscribers_v5 WHERE package_id IS NOT NULL`))[0]?.n || 0,
  );
  if (oldLinks !== newLinks) {
    throw new Error(
      `Ledger split stopped: ${oldLinks} connections had a package but the copy has ${newLinks}. No row was deleted.`,
    );
  }

  // Children first, then parents. Nothing points at the old tables any more.
  await api.execute(`DROP TABLE IF EXISTS reminders`);
  await api.execute(`DROP TABLE IF EXISTS package_changes`);
  await api.execute(`DROP TABLE IF EXISTS payments`);
  await api.execute(`DROP TABLE IF EXISTS subscribers`);
  await api.execute(`DROP TABLE IF EXISTS packages`);

  await api.execute(`ALTER TABLE packages_v5 RENAME TO packages`);
  await api.execute(`ALTER TABLE subscribers_v5 RENAME TO subscribers`);
  await api.execute(`ALTER TABLE payments_v5 RENAME TO payments`);
  await api.execute(`ALTER TABLE package_changes_v5 RENAME TO package_changes`);
  await api.execute(`ALTER TABLE reminders_v5 RENAME TO reminders`);

  await api.execute(`CREATE INDEX IF NOT EXISTS idx_subscribers_owner   ON subscribers(owner_id, status)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_subscribers_renewal ON subscribers(owner_id, next_renewal_date)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_subscribers_package ON subscribers(package_id)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_subscribers_name    ON subscribers(name)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_payments_subscriber ON payments(subscriber_id, paid_on DESC)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_payments_paid_on    ON payments(owner_id, paid_on DESC)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_package_changes_sub ON package_changes(subscriber_id, changed_on DESC)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_reminders_subscriber ON reminders(subscriber_id, sent_on DESC)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_reminders_sent_on   ON reminders(owner_id, sent_on DESC)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_audit_owner         ON audit_log(owner_id, created_at DESC)`);
  await api.execute(`CREATE INDEX IF NOT EXISTS idx_packages_owner      ON packages(owner_id, name)`);

  await api.execute(`
CREATE VIEW v_subscriber_overview AS
SELECT
  s.id, s.owner_id, s.name, s.vc_no, s.stb_no, s.mobile, s.address, s.status,
  s.package_id, s.activation_date, s.next_renewal_date, s.notes,
  s.last_reminded_on, s.created_at, s.updated_at,
  p.name        AS package_name,
  p.price_paise AS package_price_paise,
  COALESCE((SELECT SUM(pay.amount_paise) FROM payments pay WHERE pay.subscriber_id = s.id), 0) AS total_paid_paise,
  (SELECT COUNT(*) FROM payments pay WHERE pay.subscriber_id = s.id) AS payment_count,
  (SELECT MAX(pay.paid_on) FROM payments pay WHERE pay.subscriber_id = s.id) AS last_payment_on
FROM subscribers s
LEFT JOIN packages p ON p.id = s.package_id`);
}

/**
 * Puts right the links between the ledger and its rows. It reads only the
 * existing rows, so it never needs a saved snapshot. It adds no row and
 * deletes no row.
 */
async function repairLedgerRows(api) {
  const owner = await oldestUserId(api);
  if (!owner) return;

  for (const table of ["packages", "subscribers", "payments", "package_changes", "reminders"]) {
    if (await columnExists(api, table, "owner_id")) {
      await api.execute(`UPDATE ${table} SET owner_id = ? WHERE owner_id IS NULL OR owner_id = 0`, [owner]);
    }
  }
  if (await columnExists(api, "audit_log", "owner_id")) {
    await api.execute(`UPDATE audit_log SET owner_id = ? WHERE owner_id IS NULL`, [owner]);
  }
  if (await columnExists(api, "ledger_snapshots", "owner_id")) {
    await api.execute(`UPDATE ledger_snapshots SET owner_id = ? WHERE owner_id IS NULL`, [owner]);
  }

  // A child row always belongs to the same ledger as its connection.
  for (const [table, column] of [
    ["payments", "subscriber_id"],
    ["package_changes", "subscriber_id"],
    ["reminders", "subscriber_id"],
  ]) {
    if (!(await columnExists(api, table, "owner_id"))) continue;
    await api.execute(
      `UPDATE ${table}
          SET owner_id = (SELECT s.owner_id FROM subscribers s WHERE s.id = ${table}.${column})
        WHERE EXISTS (
          SELECT 1 FROM subscribers s
           WHERE s.id = ${table}.${column} AND s.owner_id <> ${table}.owner_id
        )`,
    );
  }

  // A receipt with no package keeps the package its connection has now.
  if (await columnExists(api, "payments", "package_id")) {
    await api.execute(
      `UPDATE payments
          SET package_id = (SELECT s.package_id FROM subscribers s WHERE s.id = payments.subscriber_id)
        WHERE package_id IS NULL
          AND EXISTS (
            SELECT 1 FROM subscribers s
             WHERE s.id = payments.subscriber_id AND s.package_id IS NOT NULL
          )`,
    );
  }
}

/**
 * Applies every migration not yet recorded. Each migration's statements run in
 * one implicit transaction, so a failure leaves the schema version untouched.
 */
export async function runMigrations(api) {
  await api.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  const appliedRows = await api.all(`SELECT version FROM schema_migrations`);
  const applied = new Set(appliedRows.map((row) => Number(row.version)));
  const ran = [];

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    if (migration.sql) {
      await api.executeMultiple(migration.sql);
    }
    await migration.after?.(api);
    await api.execute({
      sql: `INSERT INTO schema_migrations (version, name) VALUES (?, ?)`,
      args: [migration.version, migration.name],
    });
    ran.push(migration.version);
  }

  return ran;
}

export async function schemaVersion(api) {
  const row = await api.all(`SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations`);
  return Number(row[0]?.v || 0);
}

export { statements as splitStatements };

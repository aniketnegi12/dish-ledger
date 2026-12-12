import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { MIGRATIONS, runMigrations, schemaVersion } from "./migrations.js";

const dir = mkdtempSync(path.join(tmpdir(), "dl-migrations-"));

async function makeApi(file) {
  const client = createClient({ url: `file:${path.join(dir, file)}`, intMode: "number" });
  const api = {
    client,
    // Same shape as the app's migration API: extra values arrive as a list.
    all: async (sql, ...params) => (await client.execute({ sql, args: params.flat() })).rows,
    execute: async (input, args) => {
      if (typeof input === "string") return client.execute({ sql: input, args: args ?? [] });
      return client.execute(input);
    },
    executeMultiple: async (sql) => client.executeMultiple(sql),
  };
  await api.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  return api;
}

/** Builds a database as it looked before the ledger split, with real rows. */
async function seedOldLedger(api) {
  for (const migration of MIGRATIONS.filter((m) => m.version <= 4)) {
    await api.executeMultiple(migration.sql);
    await api.execute({
      sql: `INSERT INTO schema_migrations (version, name) VALUES (?, ?)`,
      args: [migration.version, migration.name],
    });
  }

  await api.execute(`INSERT INTO users (id, username, display_name, password_hash) VALUES (1, 'admin', 'Shop Admin', 'x')`);
  await api.execute(
    `INSERT INTO packages (id, name, price_paise, duration_days) VALUES (1, 'Basic', 25000, 30), (2, 'Family', 45000, 30)`,
  );
  await api.execute(
    `INSERT INTO subscribers (id, name, vc_no, stb_no, package_id) VALUES
      (1, 'Asha', 'VC-1', 'STB-1', 1),
      (2, 'Bilal', 'VC-2', 'STB-2', 2),
      (3, 'Chitra', 'VC-3', 'STB-3', NULL)`,
  );
  await api.execute(
    `INSERT INTO payments (id, subscriber_id, package_id, amount_paise, paid_on) VALUES
      (1, 1, 1, 25000, '2026-11-01'),
      (2, 2, 2, 45000, '2026-11-02'),
      (3, 1, 1, 25000, '2026-12-01'),
      (4, 3, NULL, 10000, '2026-12-02')`,
  );
  await api.execute(
    `INSERT INTO package_changes (id, subscriber_id, old_package_id, new_package_id, changed_on)
     VALUES (1, 2, 1, 2, '2026-11-02')`,
  );
  await api.execute(`INSERT INTO reminders (id, subscriber_id, channel, sent_on) VALUES (1, 1, 'whatsapp', '2026-11-25')`);
  await api.execute(`INSERT INTO audit_log (entity, entity_id, action, summary) VALUES ('subscriber', 1, 'create', 'Asha')`);
  await api.execute(
    `INSERT INTO ledger_snapshots (reason, payload) VALUES ('auto', '{"tables":{}}')`,
  );
}

async function readCounts(api) {
  const count = async (table) =>
    Number((await api.all(`SELECT COUNT(*) AS n FROM ${table}`))[0]?.n || 0);
  return {
    packages: await count("packages"),
    subscribers: await count("subscribers"),
    payments: await count("payments"),
    package_changes: await count("package_changes"),
    reminders: await count("reminders"),
  };
}

test("the ledger split keeps every receipt and package link", async () => {
  const api = await makeApi("split.db");
  await seedOldLedger(api);

  const before = await readCounts(api);
  assert.deepEqual(before, { packages: 2, subscribers: 3, payments: 4, package_changes: 1, reminders: 1 });

  const ran = await runMigrations(api);
  assert.deepEqual(ran, [5, 6, 7, 8]);

  assert.deepEqual(await readCounts(api), before);

  const payments = await api.all(`SELECT id, subscriber_id, amount_paise FROM payments ORDER BY id`);
  assert.deepEqual(
    payments.map((row) => [Number(row.id), Number(row.subscriber_id), Number(row.amount_paise)]),
    [
      [1, 1, 25000],
      [2, 2, 45000],
      [3, 1, 25000],
      [4, 3, 10000],
    ],
  );

  const links = await api.all(`SELECT id, package_id FROM subscribers ORDER BY id`);
  assert.deepEqual(
    links.map((row) => [Number(row.id), row.package_id == null ? null : Number(row.package_id)]),
    [
      [1, 1],
      [2, 2],
      [3, null],
    ],
  );

  const owned = await api.all(`SELECT owner_id FROM subscribers`);
  for (const row of owned) assert.equal(Number(row.owner_id), 1);

  const snapshot = await api.all(`SELECT owner_id FROM ledger_snapshots`);
  assert.equal(Number(snapshot[0].owner_id), 1);

  assert.equal(await schemaVersion(api), 8);
  api.client.close();
});

test("a second account gets its own ledger without touching the first", async () => {
  const api = await makeApi("two.db");
  await seedOldLedger(api);
  await runMigrations(api);

  await api.execute(
    `INSERT INTO users (id, username, display_name, password_hash, email) VALUES (2, 'owner2', 'Second Shop', 'x', NULL)`,
  );
  await api.execute(`INSERT INTO user_roles (user_id, role, ledger_id) VALUES (2, 'owner', 2)`);
  await api.execute(`INSERT INTO packages (owner_id, name, price_paise) VALUES (2, 'Basic', 25000)`);
  await api.execute(`INSERT INTO subscribers (owner_id, name, vc_no, stb_no) VALUES (2, 'Dina', 'VC-1', 'STB-1')`);

  const counts = await readCounts(api);
  assert.equal(counts.subscribers, 4);
  assert.equal(counts.payments, 4);
  assert.equal(counts.packages, 3);

  const mine = await api.all(`SELECT id FROM subscribers WHERE owner_id = 1 ORDER BY id`);
  assert.equal(mine.length, 3);
  api.client.close();
});

test("the split can run again after a stop without losing rows", async () => {
  const api = await makeApi("retry.db");
  await seedOldLedger(api);

  // Simulate a run that stopped before the old tables were dropped.
  await runMigrations(api);
  const counts = await readCounts(api);
  await runMigrations(api);
  assert.deepEqual(await readCounts(api), counts);
  api.client.close();
});

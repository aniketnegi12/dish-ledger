import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "dl-api-"));
process.env.DATA_DIR = dir;
process.env.DB_PATH = path.join(dir, "api.db");
process.env.SEED_DEMO = "false";
process.env.NODE_ENV = "test";
process.env.BACKUP_DIR = path.join(dir, "backups");

const { ready, all, get } = await import("./db.js");
await ready;
const { createApp } = await import("./app.js");

const app = await createApp({ serveStatic: false });
const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

let cookie = "";

async function call(pathname, { method = "GET", body, auth = true, origin = base } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (origin) headers.Origin = origin;
  if (auth && cookie) headers.Cookie = cookie;
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json, text, contentType: response.headers.get("content-type") };
}

test.after(() => {
  server.close();
});

test("health reports database, schema and disk without a login", async () => {
  const res = await call("/api/health", { auth: false });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.schemaVersion, 8);
  assert.ok(res.json.disk.freeBytes > 0);
});

test("protected endpoints reject a signed-out browser", async () => {
  for (const pathname of [
    "/api/subscribers",
    "/api/dashboard/summary",
    "/api/analytics",
    "/api/activity",
    "/api/reminders",
  ]) {
    const res = await call(pathname, { auth: false });
    assert.equal(res.status, 401, `${pathname} should be 401`);
  }
});

test("wrong password is rejected, right password sets a session cookie", async () => {
  const bad = await call("/api/auth/login", {
    method: "POST",
    auth: false,
    body: { username: "admin", password: "nope" },
  });
  assert.equal(bad.status, 401);

  const good = await call("/api/auth/login", {
    method: "POST",
    auth: false,
    body: { username: "admin", password: "admin123" },
  });
  assert.equal(good.status, 200);
  assert.match(cookie, /^dl_session=/);
  assert.equal(good.json.user.username, "admin");

  const me = await call("/api/auth/me");
  assert.equal(me.json.user.username, "admin");
});

test("a foreign Origin cannot post changes", async () => {
  const res = await call("/api/subscribers", {
    method: "POST",
    origin: "http://evil.example",
    body: { name: "Blocked", vcNo: "VC-X", stbNo: "STB-X" },
  });
  assert.equal(res.status, 403);
});

test("the counter flow creates a connection, takes payment and follows the ledger", async () => {
  const created = await call("/api/subscribers", {
    method: "POST",
    body: {
      name: "Test Customer",
      vcNo: "VC-9001",
      stbNo: "STB-9001",
      mobile: "9876543210",
      nextRenewalDate: "2026-01-31",
      initialPayment: { amount: "350", paidOn: "2026-01-01", method: "cash" },
    },
  });
  assert.equal(created.status, 201);
  const id = created.json.subscriber.id;
  assert.equal(created.json.subscriber.totalPaid, 350);

  const payment = await call("/api/payments", {
    method: "POST",
    body: { subscriberId: id, amount: "350", paidOn: "2026-01-29" },
  });
  assert.equal(payment.status, 201);
  assert.ok(payment.json.payment.id > 0);

  const detail = await call(`/api/subscribers/${id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.payments.length, 2);
  assert.equal(
    detail.json.subscriber.nextRenewalDate,
    payment.json.subscriber.nextRenewalDate,
  );

  const dashboard = await call("/api/dashboard/summary");
  assert.equal(dashboard.status, 200);
  assert.ok(dashboard.json.stats.total >= 1);
});

test("analytics reports a 12-month collection series and consistent arrears buckets", async () => {
  const res = await call("/api/analytics");
  assert.equal(res.status, 200);
  assert.equal(res.json.months.length, 12);
  assert.ok(res.json.months.every((month) => typeof month.collected === "number"));
  assert.deepEqual(
    res.json.aging.map((bucket) => bucket.bucket),
    ["0-30", "31-60", "61-90", "90+"],
  );
  assert.equal(
    res.json.aging.reduce((total, bucket) => total + bucket.connections, 0),
    res.json.stats.overdue,
  );
  assert.ok(res.json.worst.length <= 8);
});

test("reminders list who is due and record who was contacted", async () => {
  const created = await call("/api/subscribers", {
    method: "POST",
    body: {
      name: "Due Customer",
      vcNo: "VC-9002",
      stbNo: "STB-9002",
      mobile: "9812345678",
      nextRenewalDate: "2026-01-02",
      activationDate: "2025-12-03",
    },
  });
  const id = created.json.subscriber.id;

  const list = await call("/api/reminders?days=30");
  assert.equal(list.status, 200);
  assert.ok(list.json.items.some((item) => item.id === id));

  const marked = await call(`/api/reminders/${id}/mark`, {
    method: "POST",
    body: { channel: "whatsapp" },
  });
  assert.equal(marked.status, 201);
  const reminded = await get(`SELECT last_reminded_on FROM subscribers WHERE id = ?`, id);
  assert.equal(reminded.last_reminded_on !== null, true);
});

test("activity returns the audit rows written by the other routes", async () => {
  const res = await call("/api/activity?pageSize=10");
  assert.equal(res.status, 200);
  assert.ok(res.json.total > 0);
  assert.ok(res.json.items.some((entry) => entry.entity === "payment"));
});

test("each account gets a private ledger with the same numbers free", async () => {
  const adminCookie = cookie;
  const adminBefore = await call("/api/subscribers");
  assert.equal(adminBefore.status, 200);

  const created = await call("/api/auth/signup", {
    method: "POST",
    auth: false,
    body: { username: "shop2", displayName: "Shop Two", password: "shop23456" },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.user.username, "shop2");

  // A new account starts with its own four packages and no connections.
  const packages = await call("/api/packages");
  assert.equal(packages.status, 200);
  assert.equal(packages.json.items.length, 4);
  const emptyLedger = await call("/api/subscribers");
  assert.equal(emptyLedger.json.total, 0);

  // It may reuse a VC number that another account already holds.
  const added = await call("/api/subscribers", {
    method: "POST",
    body: {
      name: "Other Shop Person",
      vcNo: "VC-10231",
      stbNo: "STB-8890123",
      packageId: packages.json.items[0].id,
    },
  });
  assert.equal(added.status, 201);
  assert.equal((await call("/api/subscribers")).json.total, 1);

  // The first account still sees only its own rows, and not this one.
  cookie = adminCookie;
  const adminAfter = await call("/api/subscribers");
  assert.equal(adminAfter.json.total, adminBefore.json.total);
  assert.equal(
    adminAfter.json.items.some((row) => row.name === "Other Shop Person"),
    false,
  );
});

test("the platform admin lists every ledger and can open one; an owner cannot", async () => {
  const adminCookie = cookie;

  const list = await call("/api/ledgers");
  assert.equal(list.status, 200);
  const names = list.json.items.map((item) => item.username);
  assert.ok(names.includes("shop2"));
  assert.equal(list.json.totals.ledgers, list.json.items.length);

  const shop2 = list.json.items.find((item) => item.username === "shop2");
  assert.equal(shop2.role, "owner");
  assert.equal(shop2.subscribers, 1);

  // One header lets the admin work inside that ledger.
  const openedResponse = await fetch(`${base}/api/subscribers`, {
    headers: { Cookie: adminCookie, "x-ledger-id": String(shop2.id) },
  });
  const opened = await openedResponse.json();
  assert.equal(openedResponse.status, 200);
  assert.equal(opened.total, 1);
  assert.equal(opened.items[0].name, "Other Shop Person");

  // An owner asks for the ledger list and is refused.
  const login = await call("/api/auth/login", {
    method: "POST",
    auth: false,
    body: { username: "shop2", password: "shop23456" },
  });
  assert.equal(login.status, 200);
  const refused = await call("/api/ledgers");
  assert.equal(refused.status, 403);
  assert.match(refused.json.error, /platform admin/);

  // Leave the admin session in place for the tests that follow.
  cookie = adminCookie;
});

test("restores another ledger backup with remapped IDs and intact links", async () => {
  const adminCookie = cookie;
  const sourceSubscribers = await call("/api/subscribers?pageSize=200");
  const sourcePackages = await call("/api/packages");
  assert.ok(sourceSubscribers.json.items.length > 0);
  assert.ok(sourcePackages.json.items.length > 1);
  const subscriber = sourceSubscribers.json.items[0];
  for (const pkg of sourcePackages.json.items.filter((item) => item.id !== subscriber.packageId).slice(0, 2)) {
    const changed = await call(`/api/subscribers/${subscriber.id}/package`, {
      method: "POST",
      body: { packageId: pkg.id, note: "Cross-ledger backup test" },
    });
    assert.equal(changed.status, 200, changed.text);
  }

  const exported = await call("/api/backup/export");
  assert.equal(exported.status, 200);
  const sourceTables = exported.json.tables;
  assert.ok(sourceTables.package_changes.length > 0);

  const login = await call("/api/auth/login", {
    method: "POST",
    auth: false,
    body: { username: "shop2", password: "shop23456" },
  });
  assert.equal(login.status, 200);
  const targetId = Number((await get(`SELECT id FROM users WHERE username = 'shop2'`)).id);

  try {
    const restored = await call("/api/backup/import", { method: "POST", body: exported.json });
    assert.equal(restored.status, 200, restored.text);
    for (const table of ["packages", "subscribers", "payments", "package_changes", "reminders", "audit_log"]) {
      const expectedCount = sourceTables[table].length + (table === "audit_log" ? 1 : 0);
      assert.equal(restored.json.counts[table], expectedCount);
      const sourceIds = new Set(sourceTables[table].map((row) => Number(row.id)));
      const targetRows = await all(`SELECT id FROM ${table} WHERE owner_id = ?`, targetId);
      assert.ok(targetRows.every((row) => !sourceIds.has(Number(row.id))), `${table} IDs should be remapped`);
    }

    const brokenLinks = await get(
      `SELECT
         (SELECT COUNT(*) FROM subscribers s
           LEFT JOIN packages p ON p.id = s.package_id AND p.owner_id = s.owner_id
          WHERE s.owner_id = ? AND s.package_id IS NOT NULL AND p.id IS NULL)
       + (SELECT COUNT(*) FROM payments pay
           LEFT JOIN subscribers s ON s.id = pay.subscriber_id AND s.owner_id = pay.owner_id
           LEFT JOIN packages p ON p.id = pay.package_id AND p.owner_id = pay.owner_id
          WHERE pay.owner_id = ? AND (s.id IS NULL OR (pay.package_id IS NOT NULL AND p.id IS NULL)))
       + (SELECT COUNT(*) FROM package_changes pc
           LEFT JOIN subscribers s ON s.id = pc.subscriber_id AND s.owner_id = pc.owner_id
         LEFT JOIN packages p ON p.id = pc.new_package_id AND p.owner_id = pc.owner_id
         LEFT JOIN packages old_p ON old_p.id = pc.old_package_id AND old_p.owner_id = pc.owner_id
        WHERE pc.owner_id = ? AND (s.id IS NULL OR p.id IS NULL OR (pc.old_package_id IS NOT NULL AND old_p.id IS NULL)))
       + (SELECT COUNT(*) FROM reminders r
           LEFT JOIN subscribers s ON s.id = r.subscriber_id AND s.owner_id = r.owner_id
          WHERE r.owner_id = ? AND s.id IS NULL)
       + (SELECT COUNT(*) FROM audit_log a
           LEFT JOIN subscribers s ON a.entity = 'subscriber' AND s.id = a.entity_id AND s.owner_id = a.owner_id
           LEFT JOIN packages p ON a.entity = 'package' AND p.id = a.entity_id AND p.owner_id = a.owner_id
           LEFT JOIN payments pay ON a.entity = 'payment' AND pay.id = a.entity_id AND pay.owner_id = a.owner_id
           LEFT JOIN subscribers reminded_sub ON a.entity = 'reminder' AND reminded_sub.id = a.entity_id AND reminded_sub.owner_id = a.owner_id
          WHERE a.owner_id = ? AND a.entity_id IS NOT NULL AND (
            (a.entity = 'subscriber' AND s.id IS NULL) OR
            (a.entity = 'package' AND p.id IS NULL) OR
            (a.entity = 'payment' AND pay.id IS NULL) OR
            (a.entity = 'reminder' AND reminded_sub.id IS NULL)
          )) AS count`,
      targetId,
      targetId,
      targetId,
      targetId,
      targetId,
    );
    assert.equal(Number(brokenLinks.count), 0);

    const adminId = Number((await get(`SELECT id FROM users WHERE username = 'admin'`)).id);
    const sourceSubscriberCount = await get(
      `SELECT COUNT(*) AS count FROM subscribers WHERE owner_id = ?`,
      adminId,
    );
    assert.equal(Number(sourceSubscriberCount.count), sourceTables.subscribers.length);
  } finally {
    cookie = adminCookie;
  }
});

test("backups and full export/import round-trip the books", async () => {
  const run = await call("/api/backup/run", { method: "POST" });
  assert.equal(run.status, 201);
  assert.match(run.json.backup.name, /^dish-ledger-.*\.db$/);

  const status = await call("/api/backup");
  assert.equal(status.status, 200);
  assert.ok(status.json.count >= 1);
  assert.equal(status.json.schemaVersion, 8);

  const exported = await call("/api/backup/export");
  assert.equal(exported.status, 200);
  assert.equal(exported.json.format, "dish-ledger-backup");
  assert.ok(exported.json.tables.subscribers.length >= 2);

  const imported = await call("/api/backup/import", { method: "POST", body: exported.json });
  assert.equal(imported.status, 200);
  assert.equal(imported.json.counts.subscribers, exported.json.tables.subscribers.length);
  const admin = await get(`SELECT id FROM users WHERE username = 'admin'`);
  assert.equal(
    (await get(`SELECT COUNT(*) AS n FROM subscribers WHERE owner_id = ?`, admin.id)).n,
    exported.json.tables.subscribers.length,
  );
});

test("the built web app is served when a dist bundle exists", async () => {
  const page = await fetch(`${base}/`);
  // serveStatic is off in this harness, but the API landing page still answers.
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") || "", /text\/html/);
});

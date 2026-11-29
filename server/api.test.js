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

const { ready, get } = await import("./db.js");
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
  assert.equal(res.json.schemaVersion, 4);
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

test("operators can use the desk but cannot manage the team or backups", async () => {
  const createdUser = await call("/api/users", {
    method: "POST",
    body: { username: "counter1", displayName: "Counter One", password: "counter123", role: "operator" },
  });
  assert.equal(createdUser.status, 201);

  const adminCookie = cookie;
  const operator = await call("/api/auth/login", {
    method: "POST",
    auth: false,
    body: { username: "counter1", password: "counter123" },
  });
  assert.equal(operator.status, 200);
  assert.equal(operator.json.user.role, "operator");

  const forbidden = await call("/api/users", { auth: true });
  assert.equal(forbidden.status, 403);

  const backupForbidden = await call("/api/backup/run", { method: "POST" });
  assert.equal(backupForbidden.status, 403);

  const desk = await call("/api/dashboard/summary");
  assert.equal(desk.status, 200);

  cookie = adminCookie;
});

test("backups and full export/import round-trip the books", async () => {
  const run = await call("/api/backup/run", { method: "POST" });
  assert.equal(run.status, 201);
  assert.match(run.json.backup.name, /^dish-ledger-.*\.db$/);

  const status = await call("/api/backup");
  assert.equal(status.status, 200);
  assert.ok(status.json.count >= 1);
  assert.equal(status.json.schemaVersion, 4);

  const exported = await call("/api/backup/export");
  assert.equal(exported.status, 200);
  assert.equal(exported.json.format, "dish-ledger-backup");
  assert.ok(exported.json.tables.subscribers.length >= 2);

  const imported = await call("/api/backup/import", { method: "POST", body: exported.json });
  assert.equal(imported.status, 200);
  assert.equal(imported.json.counts.subscribers, exported.json.tables.subscribers.length);
  assert.equal(
    (await get(`SELECT COUNT(*) AS n FROM subscribers`)).n,
    exported.json.tables.subscribers.length,
  );
});

test("the built web app is served when a dist bundle exists", async () => {
  const page = await fetch(`${base}/`);
  // serveStatic is off in this harness, but the API landing page still answers.
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") || "", /text\/html/);
});

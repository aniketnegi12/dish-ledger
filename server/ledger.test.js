import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "dl-ledger-"));
process.env.DATA_DIR = dir;
process.env.DB_PATH = path.join(dir, "ledger.db");
process.env.SEED_DEMO = "false";
process.env.NODE_ENV = "test";

const { ready, all, get, run } = await import("./db.js");
await ready;
const { ensureSeed } = await import("./seed.js");
const { changePackageCore, deletePaymentCore, recordPaymentCore } = await import("./ledger.js");

await ensureSeed();

const owner = (await get(`SELECT id FROM users ORDER BY id LIMIT 1`)).id;
const monthly = await get(
  `SELECT * FROM packages WHERE owner_id = ? AND duration_days = 30 ORDER BY price_paise LIMIT 1`,
  owner,
);
const yearly = await get(
  `SELECT * FROM packages WHERE owner_id = ? AND duration_days >= 30 ORDER BY price_paise DESC LIMIT 1`,
  owner,
);

async function addSubscriber({ vc, stb, packageId = monthly.id, nextRenewal = null }) {
  const info = await run(
    `INSERT INTO subscribers (owner_id, name, vc_no, stb_no, status, package_id, activation_date, next_renewal_date)
     VALUES (?, ?, ?, ?, 'active', ?, '2026-01-01', ?)`,
    owner,
    `Test ${vc}`,
    vc,
    stb,
    packageId,
    nextRenewal,
  );
  return Number(info.lastInsertRowid);
}

test("a first payment sets the renewal date from the package duration", async () => {
  const id = await addSubscriber({ vc: "VC-L1", stb: "STB-L1" });
  const result = await recordPaymentCore(
    {
      subscriberId: id,
      amountPaise: 25000,
      paidOn: "2026-01-05",
      durationDays: 30,
      advanceRenewal: true,
    },
    1,
    owner,
  );

  assert.equal(result.periodStart, "2026-01-05");
  assert.equal(result.periodEnd, "2026-02-04");
  assert.equal(result.nextRenewalDate, "2026-02-04");
  const row = await get(`SELECT next_renewal_date FROM subscribers WHERE id = ?`, id);
  assert.equal(row.next_renewal_date, "2026-02-04");
});

test("paying early extends from the existing renewal date, not from today", async () => {
  const id = await addSubscriber({ vc: "VC-L2", stb: "STB-L2", nextRenewal: "2026-03-01" });
  const result = await recordPaymentCore(
    { subscriberId: id, amountPaise: 25000, paidOn: "2026-02-20", durationDays: 30 },
    1,
    owner,
  );

  assert.equal(result.periodStart, "2026-03-01");
  assert.equal(result.nextRenewalDate, "2026-03-31");
});

test("a payment can reactivate a deactivated connection", async () => {
  const id = await addSubscriber({ vc: "VC-L3", stb: "STB-L3" });
  await run(`UPDATE subscribers SET status = 'deactivated' WHERE id = ?`, id);

  const result = await recordPaymentCore(
    { subscriberId: id, amountPaise: 25000, paidOn: "2026-01-10", durationDays: 30 },
    1,
    owner,
  );

  assert.equal(result.reactivated, true);
  assert.equal((await get(`SELECT status FROM subscribers WHERE id = ?`, id)).status, "active");
});

test("deleting the latest receipt recalculates the renewal date", async () => {
  const id = await addSubscriber({ vc: "VC-L4", stb: "STB-L4" });
  const first = await recordPaymentCore(
    { subscriberId: id, amountPaise: 25000, paidOn: "2026-01-01", durationDays: 30 },
    1,
    owner,
  );
  const second = await recordPaymentCore(
    { subscriberId: id, amountPaise: 25000, paidOn: "2026-01-02", durationDays: 30 },
    1,
    owner,
  );

  const afterSecond = await get(`SELECT next_renewal_date FROM subscribers WHERE id = ?`, id);
  assert.equal(afterSecond.next_renewal_date, second.nextRenewalDate);

  await deletePaymentCore(second.paymentId, 1, owner);
  const afterDelete = await get(`SELECT next_renewal_date FROM subscribers WHERE id = ?`, id);
  assert.equal(afterDelete.next_renewal_date, first.nextRenewalDate);

  await deletePaymentCore(first.paymentId, 1, owner);
  const afterAll = await get(`SELECT next_renewal_date FROM subscribers WHERE id = ?`, id);
  assert.equal(afterAll.next_renewal_date, null);
});

test("changing a package writes an immutable history row", async () => {
  const id = await addSubscriber({ vc: "VC-L5", stb: "STB-L5" });
  await changePackageCore({ subscriberId: id, packageId: yearly.id, note: "Upgrade" }, 1, owner);

  const history = await all(`SELECT * FROM package_changes WHERE subscriber_id = ?`, id);
  assert.equal(history.length, 1);
  assert.equal(history[0].old_package_id, monthly.id);
  assert.equal(history[0].new_package_id, yearly.id);
  assert.equal((await get(`SELECT package_id FROM subscribers WHERE id = ?`, id)).package_id, yearly.id);
});

test("a failed write inside a transaction is rolled back", async () => {
  const { tx } = await import("./db.js");
  const before = (await get(`SELECT COUNT(*) AS n FROM subscribers`)).n;

  await assert.rejects(
    tx(async () => {
      await run(
        `INSERT INTO subscribers (name, vc_no, stb_no) VALUES ('Rolled Back', 'VC-RB', 'STB-RB')`,
      );
      throw new Error("boom");
    }),
  );

  const after = (await get(`SELECT COUNT(*) AS n FROM subscribers`)).n;
  assert.equal(after, before);
});

test("amount parsing rejects bad input and accepts Indian formatting", async () => {
  const { parseAmountPaise, addDays, daysBetween, isIsoDate } = await import("./utils.js");
  assert.equal(parseAmountPaise("₹1,250.50"), 125050);
  assert.equal(parseAmountPaise("350"), 35000);
  assert.throws(() => parseAmountPaise("0"));
  assert.throws(() => parseAmountPaise("-5"));
  assert.throws(() => parseAmountPaise("12.345"));
  assert.equal(addDays("2026-02-27", 2), "2026-03-01");
  assert.equal(daysBetween("2026-01-31", "2026-02-01"), 1);
  assert.equal(isIsoDate("2026-02-30"), false);
  assert.equal(isIsoDate("2026-02-28"), true);
});

test("passwords hash and verify, and never store the plain text", async () => {
  const { hashPassword, verifyPassword } = await import("./auth.js");
  const stored = hashPassword("admin123");
  assert.match(stored, /^scrypt:/);
  assert.equal(verifyPassword("admin123", stored), true);
  assert.equal(verifyPassword("wrong", stored), false);
});

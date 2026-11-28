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

const { ensureSeed } = await import("./seed.js");
const { all, get, run } = await import("./db.js");
const { changePackageCore, deletePaymentCore, recordPaymentCore } = await import("./ledger.js");

ensureSeed();

const monthly = get(`SELECT * FROM packages WHERE duration_days = 30 ORDER BY price_paise LIMIT 1`);
const yearly = get(`SELECT * FROM packages WHERE duration_days >= 30 ORDER BY price_paise DESC LIMIT 1`);

function addSubscriber({ vc, stb, packageId = monthly.id, nextRenewal = null }) {
  const info = run(
    `INSERT INTO subscribers (name, vc_no, stb_no, status, package_id, activation_date, next_renewal_date)
     VALUES (?, ?, ?, 'active', ?, '2026-01-01', ?)`,
    `Test ${vc}`,
    vc,
    stb,
    packageId,
    nextRenewal,
  );
  return Number(info.lastInsertRowid);
}

test("a first payment sets the renewal date from the package duration", () => {
  const id = addSubscriber({ vc: "VC-L1", stb: "STB-L1" });
  const result = recordPaymentCore(
    {
      subscriberId: id,
      amountPaise: 25000,
      paidOn: "2026-01-05",
      durationDays: 30,
      advanceRenewal: true,
    },
    1,
  );

  assert.equal(result.periodStart, "2026-01-05");
  assert.equal(result.periodEnd, "2026-02-04");
  assert.equal(result.nextRenewalDate, "2026-02-04");
  assert.equal(get(`SELECT next_renewal_date FROM subscribers WHERE id = ?`, id).next_renewal_date, "2026-02-04");
});

test("paying early extends from the existing renewal date, not from today", () => {
  const id = addSubscriber({ vc: "VC-L2", stb: "STB-L2", nextRenewal: "2026-03-01" });
  const result = recordPaymentCore(
    { subscriberId: id, amountPaise: 25000, paidOn: "2026-02-20", durationDays: 30 },
    1,
  );

  assert.equal(result.periodStart, "2026-03-01");
  assert.equal(result.nextRenewalDate, "2026-03-31");
});

test("a payment can reactivate a deactivated connection", () => {
  const id = addSubscriber({ vc: "VC-L3", stb: "STB-L3" });
  run(`UPDATE subscribers SET status = 'deactivated' WHERE id = ?`, id);

  const result = recordPaymentCore(
    { subscriberId: id, amountPaise: 25000, paidOn: "2026-01-10", durationDays: 30 },
    1,
  );

  assert.equal(result.reactivated, true);
  assert.equal(get(`SELECT status FROM subscribers WHERE id = ?`, id).status, "active");
});

test("deleting the latest receipt recalculates the renewal date", () => {
  const id = addSubscriber({ vc: "VC-L4", stb: "STB-L4" });
  const first = recordPaymentCore(
    { subscriberId: id, amountPaise: 25000, paidOn: "2026-01-01", durationDays: 30 },
    1,
  );
  const second = recordPaymentCore(
    { subscriberId: id, amountPaise: 25000, paidOn: "2026-01-02", durationDays: 30 },
    1,
  );

  const afterSecond = get(`SELECT next_renewal_date FROM subscribers WHERE id = ?`, id).next_renewal_date;
  assert.equal(afterSecond, second.nextRenewalDate);

  deletePaymentCore(second.paymentId, 1);
  assert.equal(
    get(`SELECT next_renewal_date FROM subscribers WHERE id = ?`, id).next_renewal_date,
    first.nextRenewalDate,
  );

  deletePaymentCore(first.paymentId, 1);
  assert.equal(get(`SELECT next_renewal_date FROM subscribers WHERE id = ?`, id).next_renewal_date, null);
});

test("changing a package writes an immutable history row", () => {
  const id = addSubscriber({ vc: "VC-L5", stb: "STB-L5" });
  changePackageCore({ subscriberId: id, packageId: yearly.id, note: "Upgrade" }, 1);

  const history = all(`SELECT * FROM package_changes WHERE subscriber_id = ?`, id);
  assert.equal(history.length, 1);
  assert.equal(history[0].old_package_id, monthly.id);
  assert.equal(history[0].new_package_id, yearly.id);
  assert.equal(get(`SELECT package_id FROM subscribers WHERE id = ?`, id).package_id, yearly.id);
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

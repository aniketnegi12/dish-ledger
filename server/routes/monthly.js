import { Router } from "express";
import { all, get } from "../db.js";
import { badRequest, handler, localToday } from "../utils.js";

export const monthlyRouter = Router();

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function monthBounds(month) {
  const [y, m] = month.split("-").map(Number);
  const start = `${month}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start, end: `${month}-${String(lastDay).padStart(2, "0")}` };
}

function shiftMonth(month, delta) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

monthlyRouter.get(
  "/",
  handler(async (req, res) => {
    const month = String(req.query.month || localToday().slice(0, 7));
    if (!MONTH_RE.test(month)) {
      throw badRequest("Month must look like YYYY-MM.", { month: "Invalid month" });
    }
    const search = String(req.query.search || "").trim();
    const filter = String(req.query.filter || "all");
    const { start, end } = monthBounds(month);

    const where = ["s.owner_id = ?"];
    const params = [req.user.ledgerId];
    if (search) {
      const like = `%${search}%`;
      where.push(`(s.name LIKE ? OR s.vc_no LIKE ? OR s.stb_no LIKE ? OR IFNULL(s.mobile,'') LIKE ?)`);
      params.push(like, like, like, like);
    }
    const clause = `WHERE ${where.join(" AND ")}`;

    // One row per connection, with that month's receipts aggregated in SQL.
    const rows = await all(
      `SELECT s.id, s.name, s.vc_no, s.stb_no, s.status,
              pkg.name AS package_name, pkg.price_paise AS expected_paise,
              COALESCE(SUM(CASE WHEN pay.paid_on BETWEEN ? AND ? THEN pay.amount_paise END), 0) AS paid_paise,
              COUNT(CASE WHEN pay.paid_on BETWEEN ? AND ? THEN 1 END) AS receipts,
              MAX(CASE WHEN pay.paid_on BETWEEN ? AND ? THEN pay.paid_on END) AS last_paid_on
         FROM subscribers s
         LEFT JOIN packages pkg ON pkg.id = s.package_id
         LEFT JOIN payments pay ON pay.subscriber_id = s.id
         ${clause}
        GROUP BY s.id
        ORDER BY s.name COLLATE NOCASE`,
      start,
      end,
      start,
      end,
      start,
      end,
      ...params,
    );

    let items = rows.map((row) => {
      const expected = Number(row.expected_paise || 0);
      const paid = Number(row.paid_paise || 0);
      let state;
      if (paid <= 0) state = "unpaid";
      else if (expected > 0 && paid < expected) state = "partial";
      else if (expected === 0 && paid > 0) state = "paid";
      else state = "paid";
      return {
        id: row.id,
        name: row.name,
        vcNo: row.vc_no,
        stbNo: row.stb_no,
        status: row.status,
        packageName: row.package_name,
        expected: expected / 100,
        paid: paid / 100,
        balance: Math.max(0, expected - paid) / 100,
        receipts: Number(row.receipts),
        lastPaidOn: row.last_paid_on,
        paymentState: state,
        hasPackage: Boolean(row.package_name),
      };
    });

    if (filter === "paid") items = items.filter((item) => item.paymentState !== "unpaid");
    else if (filter === "unpaid") items = items.filter((item) => item.paymentState === "unpaid");

    // Unpaid first so the counter can chase the right people.
    const rank = { unpaid: 0, partial: 1, paid: 2 };
    items.sort((a, b) => rank[a.paymentState] - rank[b.paymentState] || a.name.localeCompare(b.name));

    const totals = {
      subscribers: rows.length,
      paid: rows.filter((row) => Number(row.paid_paise) > 0).length,
      fullyPaid: rows.filter((row) => {
        const expected = Number(row.expected_paise || 0);
        return Number(row.paid_paise) > 0 && (expected === 0 || Number(row.paid_paise) >= expected);
      }).length,
      unpaid: rows.filter((row) => Number(row.paid_paise) === 0).length,
      expected: rows.reduce((sum, row) => sum + Number(row.expected_paise || 0), 0) / 100,
      collected:
        rows.reduce((sum, row) => sum + Number(row.paid_paise || 0), 0) / 100,
      active: rows.filter((row) => row.status === "active").length,
    };

    const months = [];
    for (let i = 11; i >= 0; i--) {
      const key = shiftMonth(month, -i);
      months.push({ month: key, collected: 0, receipts: 0 });
    }
    const monthRow = await get(
      `SELECT COALESCE(SUM(amount_paise),0) AS collected, COUNT(*) AS receipts
         FROM payments WHERE owner_id = ? AND paid_on BETWEEN ? AND ?`,
      req.user.ledgerId,
      `${months[0].month}-01`,
      monthBounds(months[months.length - 1].month).end,
    );
    const series = await all(
      `SELECT strftime('%Y-%m', paid_on) AS month,
              COALESCE(SUM(amount_paise),0) AS collected, COUNT(*) AS receipts
         FROM payments
        WHERE owner_id = ? AND paid_on >= ? AND paid_on <= ?
        GROUP BY month`,
      req.user.ledgerId,
      `${months[0].month}-01`,
      monthBounds(months[months.length - 1].month).end,
    );
    const byMonth = new Map(series.map((row) => [row.month, row]));
    for (const entry of months) {
      const found = byMonth.get(entry.month);
      entry.collected = Number(found?.collected || 0) / 100;
      entry.receipts = Number(found?.receipts || 0);
    }

    res.json({
      month,
      range: { start, end },
      today: localToday(),
      totals,
      overall: {
        collected: Number(monthRow.collected) / 100,
        receipts: Number(monthRow.receipts),
      },
      months,
      items,
    });
  }),
);

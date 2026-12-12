import { Router } from "express";
import { all, get } from "../db.js";
import { daysBetween, handler, localToday } from "../utils.js";

export const analyticsRouter = Router();

function shiftMonth(month, delta) {
  const [year, value] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, value - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

analyticsRouter.get(
  "/",
  handler(async (req, res) => {
    const today = localToday();
    const currentMonth = today.slice(0, 7);
    const monthStart = `${currentMonth}-01`;
    const months = Array.from({ length: 12 }, (_, index) => shiftMonth(currentMonth, index - 11)).map(
      (month) => ({ month, collected: 0, receipts: 0 }),
    );

    const [stats, collection, lifetime, monthlyRows, packageRows, overdueRows] = await Promise.all([
      get(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(s.status = 'active'), 0) AS active,
                COALESCE(SUM(s.status = 'active' AND s.next_renewal_date < ?), 0) AS overdue,
                COALESCE(SUM(CASE WHEN s.status = 'active' THEN pkg.price_paise ELSE 0 END), 0) AS expected_paise
           FROM subscribers s
           LEFT JOIN packages pkg ON pkg.id = s.package_id
          WHERE s.owner_id = ?`,
        today,
        req.user.ledgerId,
      ),
      get(
        `SELECT COALESCE(SUM(amount_paise), 0) AS collected_paise, COUNT(*) AS receipts
           FROM payments
          WHERE owner_id = ? AND paid_on >= ? AND paid_on <= ?`,
        req.user.ledgerId,
        monthStart,
        today,
      ),
      get(
        `SELECT COALESCE(SUM(amount_paise), 0) AS collected_paise FROM payments WHERE owner_id = ?`,
        req.user.ledgerId,
      ),
      all(
        `SELECT strftime('%Y-%m', paid_on) AS month,
                COALESCE(SUM(amount_paise), 0) AS collected_paise,
                COUNT(*) AS receipts
           FROM payments
          WHERE owner_id = ? AND paid_on >= ? AND paid_on <= ?
          GROUP BY month`,
        req.user.ledgerId,
        `${months[0].month}-01`,
        today,
      ),
      all(
        `SELECT pkg.id, pkg.name, COUNT(DISTINCT s.id) AS connections,
                COALESCE(SUM(pay.amount_paise), 0) AS collected_paise
           FROM packages pkg
           LEFT JOIN subscribers s ON s.package_id = pkg.id AND s.owner_id = pkg.owner_id
           LEFT JOIN payments pay ON pay.subscriber_id = s.id AND pay.owner_id = pkg.owner_id
          WHERE pkg.owner_id = ?
          GROUP BY pkg.id
          ORDER BY connections DESC, pkg.name COLLATE NOCASE`,
        req.user.ledgerId,
      ),
      all(
        `SELECT s.id, s.name, s.vc_no, s.next_renewal_date, COALESCE(pkg.price_paise, 0) AS package_price_paise
           FROM subscribers s
           LEFT JOIN packages pkg ON pkg.id = s.package_id
          WHERE s.owner_id = ?
            AND s.status = 'active'
            AND s.next_renewal_date IS NOT NULL
            AND s.next_renewal_date < ?
          ORDER BY s.next_renewal_date ASC, s.id ASC`,
        req.user.ledgerId,
        today,
      ),
    ]);

    const byMonth = new Map(monthlyRows.map((row) => [row.month, row]));
    for (const entry of months) {
      const row = byMonth.get(entry.month);
      entry.collected = Number(row?.collected_paise || 0) / 100;
      entry.receipts = Number(row?.receipts || 0);
    }

    const aging = [
      { bucket: "0-30", connections: 0, value: 0 },
      { bucket: "31-60", connections: 0, value: 0 },
      { bucket: "61-90", connections: 0, value: 0 },
      { bucket: "90+", connections: 0, value: 0 },
    ];
    const oldest = overdueRows.map((row) => {
      const daysLate = daysBetween(row.next_renewal_date, today);
      const group = aging[daysLate <= 30 ? 0 : daysLate <= 60 ? 1 : daysLate <= 90 ? 2 : 3];
      group.connections += 1;
      group.value += Number(row.package_price_paise || 0) / 100;
      return {
        id: row.id,
        name: row.name,
        vcNo: row.vc_no,
        nextRenewalDate: row.next_renewal_date,
        due: Number(row.package_price_paise || 0) / 100,
      };
    });

    const expectedThisMonth = Number(stats.expected_paise || 0) / 100;
    const collectedThisMonth = Number(collection.collected_paise || 0) / 100;
    res.json({
      today,
      stats: {
        collectedThisMonth,
        receiptsThisMonth: Number(collection.receipts || 0),
        expectedThisMonth,
        collectionRate:
          expectedThisMonth > 0 ? Math.round((collectedThisMonth / expectedThisMonth) * 100) : 0,
        lifetimeCollected: Number(lifetime.collected_paise || 0) / 100,
        overdue: Number(stats.overdue || 0),
        total: Number(stats.total || 0),
        active: Number(stats.active || 0),
      },
      months,
      aging,
      packages: packageRows.map((row) => ({
        id: row.id,
        name: row.name,
        connections: Number(row.connections || 0),
        collected: Number(row.collected_paise || 0) / 100,
      })),
      worst: oldest.slice(0, 8),
    });
  }),
);

import { Router } from "express";
import { all, get } from "../db.js";
import { mapAudit } from "../serialize.js";
import { addDays, handler, localToday } from "../utils.js";

export const dashboardRouter = Router();

const monthStart = (date) => `${date.slice(0, 7)}-01`;

function shiftMonth(isoMonthStart, delta) {
  const [y, m] = isoMonthStart.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 10);
}

dashboardRouter.get(
  "/summary",
  handler(async (_req, res) => {
    const today = localToday();
    const in7 = addDays(today, 7);
    const month = monthStart(today);
    const trendStart = shiftMonth(month, -5);

    const stats = await get(
      `SELECT
         COUNT(*)                                                              AS total,
         COALESCE(SUM(status = 'active'), 0)                                   AS active,
         COALESCE(SUM(status = 'deactivated'), 0)                              AS deactivated,
         COALESCE(SUM(total_paid_paise), 0)                                    AS collected,
         COALESCE(SUM(status = 'active' AND next_renewal_date < ?), 0)          AS overdue,
         COALESCE(SUM(status = 'active' AND next_renewal_date BETWEEN ? AND ?), 0) AS due_soon,
         COALESCE(SUM(status = 'active' AND next_renewal_date IS NULL), 0)      AS unscheduled
       FROM v_subscriber_overview`,
      today,
      today,
      in7,
    );

    const money = await get(
      `SELECT
         COALESCE(SUM(CASE WHEN paid_on = ? THEN amount_paise END), 0) AS today_total,
         COALESCE(SUM(CASE WHEN paid_on >= ? THEN amount_paise END), 0) AS month_total,
         COUNT(CASE WHEN paid_on >= ? THEN 1 END) AS month_count
       FROM payments`,
      today,
      month,
      month,
    );

    const trendRows = await all(
      `SELECT strftime('%Y-%m', paid_on) AS month, COALESCE(SUM(amount_paise),0) AS total,
              COUNT(*) AS receipts
         FROM payments WHERE paid_on >= ?
        GROUP BY month ORDER BY month`,
      trendStart,
    );
    const trendMap = new Map(trendRows.map((r) => [r.month, r]));
    const monthly = [];
    for (let i = 5; i >= 0; i--) {
      const key = shiftMonth(month, -i).slice(0, 7);
      const row = trendMap.get(key);
      monthly.push({
        month: key,
        total: Number(row?.total || 0) / 100,
        receipts: Number(row?.receipts || 0),
      });
    }

    const upcoming = await all(
      `SELECT id, name, vc_no, next_renewal_date, package_name, total_paid_paise
         FROM v_subscriber_overview
        WHERE status = 'active' AND next_renewal_date IS NOT NULL
        ORDER BY next_renewal_date ASC LIMIT 6`,
    );

    const activity = await all(
      `SELECT a.*, u.display_name AS actor_name
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
        ORDER BY a.id DESC LIMIT 8`,
    );

    const packageBreakdown = await all(
      `SELECT pkg.id, pkg.name, pkg.price_paise,
              COUNT(DISTINCT s.id) AS connections,
              COALESCE(SUM(pay.amount_paise), 0) AS revenue
         FROM packages pkg
         LEFT JOIN subscribers s ON s.package_id = pkg.id
         LEFT JOIN payments pay ON pay.subscriber_id = s.id
        GROUP BY pkg.id
        ORDER BY connections DESC, pkg.name`,
    );

    res.json({
      today,
      stats: {
        total: Number(stats.total),
        active: Number(stats.active),
        deactivated: Number(stats.deactivated),
        overdue: Number(stats.overdue),
        dueSoon: Number(stats.due_soon),
        unscheduled: Number(stats.unscheduled),
        collected: Number(stats.collected) / 100,
      },
      money: {
        today: Number(money.today_total) / 100,
        thisMonth: Number(money.month_total) / 100,
        receiptsThisMonth: Number(money.month_count),
      },
      monthly,
      upcoming: upcoming.map((row) => ({
        id: row.id,
        name: row.name,
        vcNo: row.vc_no,
        nextRenewalDate: row.next_renewal_date,
        packageName: row.package_name,
        totalPaid: Number(row.total_paid_paise) / 100,
      })),
      activity: activity.map(mapAudit),
      packages: packageBreakdown.map((row) => ({
        id: row.id,
        name: row.name,
        price: Number(row.price_paise) / 100,
        connections: Number(row.connections),
        revenue: Number(row.revenue) / 100,
      })),
    });
  }),
);

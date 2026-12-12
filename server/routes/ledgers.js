import { Router } from "express";
import { all } from "../db.js";
import { requireSuperAdmin } from "../auth.js";
import { handler } from "../utils.js";

export const ledgersRouter = Router();

/**
 * The platform admin can open any ledger. This lists every account with the
 * numbers that belong to its ledger, so the admin sees the whole shop in one
 * place. Only the admin role may call it.
 */
ledgersRouter.get(
  "/",
  requireSuperAdmin,
  handler(async (_req, res) => {
    const rows = await all(
      `SELECT u.id,
              u.username,
              u.display_name,
              u.email,
              u.created_at,
              COALESCE(r.role, u.role) AS role,
              r.ledger_id,
              (SELECT COUNT(*) FROM subscribers s WHERE s.owner_id = u.id) AS subscribers,
              (SELECT COUNT(*) FROM subscribers s WHERE s.owner_id = u.id AND s.status = 'active') AS active_subscribers,
              (SELECT COUNT(*) FROM packages p WHERE p.owner_id = u.id) AS packages,
              (SELECT COUNT(*) FROM payments pay WHERE pay.owner_id = u.id) AS payments,
              (SELECT COALESCE(SUM(pay.amount_paise), 0) FROM payments pay WHERE pay.owner_id = u.id) AS collected_paise,
              (SELECT MAX(pay.paid_on) FROM payments pay WHERE pay.owner_id = u.id) AS last_payment_on
         FROM users u
         LEFT JOIN user_roles r ON r.user_id = u.id
        ORDER BY u.id`,
    );

    const items = rows.map((row) => ({
      id: Number(row.id),
      username: row.username,
      displayName: row.display_name,
      email: row.email ?? null,
      role: row.role,
      ledgerId: row.ledger_id == null ? Number(row.id) : Number(row.ledger_id),
      subscribers: Number(row.subscribers || 0),
      activeSubscribers: Number(row.active_subscribers || 0),
      packages: Number(row.packages || 0),
      payments: Number(row.payments || 0),
      collectedPaise: Number(row.collected_paise || 0),
      lastPaymentOn: row.last_payment_on ?? null,
      createdAt: row.created_at,
    }));

    res.json({
      items,
      totals: {
        ledgers: items.length,
        subscribers: items.reduce((sum, item) => sum + item.subscribers, 0),
        collectedPaise: items.reduce((sum, item) => sum + item.collectedPaise, 0),
      },
    });
  }),
);

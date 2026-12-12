import { Router } from "express";
import { all } from "../db.js";
import { requireSuperAdmin } from "../auth.js";
import { handler } from "../utils.js";

export const ledgersRouter = Router();

/** The platform admin can open any ledger; this lists them for the picker. */
ledgersRouter.get(
  "/",
  requireSuperAdmin,
  handler(async (_req, res) => {
    const rows = await all(
      `SELECT u.id, u.username, u.display_name,
              COALESCE(r.role, u.role) AS role,
              (SELECT COUNT(*) FROM subscribers s WHERE s.owner_id = u.id) AS subscribers
         FROM users u
         LEFT JOIN user_roles r ON r.user_id = u.id
        ORDER BY u.id`,
    );
    res.json({
      items: rows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        subscribers: Number(row.subscribers || 0),
      })),
    });
  }),
);

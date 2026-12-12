import { Router } from "express";
import { all, get } from "../db.js";
import { mapAudit } from "../serialize.js";
import { handler } from "../utils.js";

export const activityRouter = Router();

/** The ledger already writes an audit row for every change; this exposes them. */
activityRouter.get(
  "/",
  handler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(200, Math.max(10, Number(req.query.pageSize) || 40));
    const entity = String(req.query.entity || "").trim();
    const action = String(req.query.action || "").trim();
    const search = String(req.query.search || "").trim();

    const where = ["a.owner_id = ?"];
    const params = [req.user.ledgerId];
    if (entity) {
      where.push(`a.entity = ?`);
      params.push(entity);
    }
    if (action) {
      where.push(`a.action = ?`);
      params.push(action);
    }
    if (search) {
      const like = `%${search}%`;
      where.push(`(a.summary LIKE ? OR IFNULL(u.display_name,'') LIKE ?)`);
      params.push(like, like);
    }
    const clause = `WHERE ${where.join(" AND ")}`;

    const total = await get(
      `SELECT COUNT(*) AS n FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ${clause}`,
      ...params,
    );
    const rows = await all(
      `SELECT a.*, u.display_name AS actor_name
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
         ${clause}
        ORDER BY a.id DESC
        LIMIT ? OFFSET ?`,
      ...params,
      pageSize,
      (page - 1) * pageSize,
    );

    res.json({
      items: rows.map(mapAudit),
      total: Number(total.n),
      page,
      pageSize,
      entities: (
        await all(`SELECT DISTINCT entity FROM audit_log WHERE owner_id = ? ORDER BY entity`, req.user.ledgerId)
      ).map((row) => row.entity),
      actions: (
        await all(`SELECT DISTINCT action FROM audit_log WHERE owner_id = ? ORDER BY action`, req.user.ledgerId)
      ).map((row) => row.action),
    });
  }),
);

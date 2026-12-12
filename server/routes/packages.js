import { Router } from "express";
import { all, audit, get, run, tx } from "../db.js";
import { mapPackage } from "../serialize.js";
import {
  HttpError,
  badRequest,
  handler,
  notFound,
  requireId,
  requireText,
} from "../utils.js";

export const packagesRouter = Router();

const SELECT_PACKAGES = `
  SELECT pkg.*, (SELECT COUNT(*) FROM subscribers s WHERE s.package_id = pkg.id AND s.owner_id = pkg.owner_id) AS subscriber_count
    FROM packages pkg
   WHERE pkg.owner_id = ?
`;

function parsePricePaise(value) {
  const text = String(value ?? "").replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw badRequest("Price must be 0 or more, with up to 2 decimals.", { price: "Invalid price" });
  }
  return Math.round(Number(text) * 100);
}

function parsePackage(body, { partial = false } = {}) {
  const out = {};
  const pick = (key) => body[key] !== undefined;

  if (!partial || pick("name")) {
    out.name = requireText(body.name, "name", { max: 80, label: "Package name" });
  }
  if (!partial || pick("price")) {
    out.price_paise = parsePricePaise(body.price);
  }
  if (!partial || pick("durationDays")) {
    const days = Number(body.durationDays ?? 30);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      throw badRequest("Duration must be between 1 and 3650 days.", {
        durationDays: "Invalid duration",
      });
    }
    out.duration_days = days;
  }
  if (!partial || pick("channels")) {
    if (body.channels === "" || body.channels === null || body.channels === undefined) {
      out.channels = null;
    } else {
      const channels = Number(body.channels);
      if (!Number.isInteger(channels) || channels < 0 || channels > 2000) {
        throw badRequest("Channels must be a whole number.", { channels: "Invalid" });
      }
      out.channels = channels;
    }
  }
  if (!partial || pick("description")) {
    out.description = requireText(body.description, "description", { max: 400, optional: true });
  }
  if (!partial || pick("isActive")) {
    out.is_active = body.isActive === false ? 0 : 1;
  }
  return out;
}

packagesRouter.get(
  "/",
  handler(async (req, res) => {
    const rows = await all(
      `${SELECT_PACKAGES} ORDER BY pkg.is_active DESC, pkg.price_paise ASC, pkg.name`,
      req.user.ledgerId,
    );
    res.json({ items: rows.map(mapPackage) });
  }),
);

packagesRouter.post(
  "/",
  handler(async (req, res) => {
    const values = parsePackage(req.body || {});
    try {
      const result = await tx(async () => {
        const info = await run(
          `INSERT INTO packages (owner_id, name, price_paise, duration_days, channels, description, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          req.user.ledgerId,
          values.name,
          values.price_paise,
          values.duration_days,
          values.channels ?? null,
          values.description ?? null,
          values.is_active ?? 1,
        );
        await audit({
          entity: "package",
          entityId: Number(info.lastInsertRowid),
          action: "create",
          summary: `Package "${values.name}" created`,
          actorId: req.user.id,
          ownerId: req.user.ledgerId,
        });
        return Number(info.lastInsertRowid);
      });
      const row = await get(`${SELECT_PACKAGES} AND pkg.id = ?`, req.user.ledgerId, result);
      res.status(201).json({ package: mapPackage(row) });
    } catch (err) {
      if (/UNIQUE constraint failed/i.test(String(err.message))) {
        throw new HttpError(409, "A package with that name already exists.", {
          name: "Already exists",
        });
      }
      throw err;
    }
  }),
);

packagesRouter.patch(
  "/:id",
  handler(async (req, res) => {
    const id = requireId(req.params.id);
    const existing = await get(`SELECT * FROM packages WHERE id = ? AND owner_id = ?`, id, req.user.ledgerId);
    if (!existing) throw notFound("Package not found.");
    const values = parsePackage(req.body || {}, { partial: true });
    const entries = Object.entries(values);
    if (!entries.length) throw badRequest("Nothing to update.");

    try {
      await tx(async () => {
        await run(
          `UPDATE packages SET ${entries.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ? AND owner_id = ?`,
          ...entries.map(([, v]) => v),
          id,
          req.user.ledgerId,
        );
        await audit({
          entity: "package",
          entityId: id,
          action: "update",
          summary: `Package "${existing.name}" updated`,
          actorId: req.user.id,
          ownerId: req.user.ledgerId,
        });
      });
    } catch (err) {
      if (/UNIQUE constraint failed/i.test(String(err.message))) {
        throw new HttpError(409, "A package with that name already exists.", {
          name: "Already exists",
        });
      }
      throw err;
    }

    res.json({ package: mapPackage(await get(`${SELECT_PACKAGES} AND pkg.id = ?`, req.user.ledgerId, id)) });
  }),
);

packagesRouter.delete(
  "/:id",
  handler(async (req, res) => {
    const id = requireId(req.params.id);
    const existing = await get(`SELECT * FROM packages WHERE id = ? AND owner_id = ?`, id, req.user.ledgerId);
    if (!existing) throw notFound("Package not found.");
    const inUse = await get(
      `SELECT COUNT(*) AS n FROM subscribers WHERE package_id = ? AND owner_id = ?`,
      id,
      req.user.ledgerId,
    );
    if (Number(inUse.n) > 0) {
      throw new HttpError(
        409,
        `"${existing.name}" is assigned to ${inUse.n} connection(s). Move them to another package first, or mark this package inactive.`,
      );
    }
    try {
      await tx(async () => {
        await run(`DELETE FROM packages WHERE id = ? AND owner_id = ?`, id, req.user.ledgerId);
        await audit({
          entity: "package",
          entityId: null,
          action: "delete",
          summary: `Package "${existing.name}" deleted`,
          actorId: req.user.id,
          ownerId: req.user.ledgerId,
        });
      });
    } catch (err) {
      if (/FOREIGN KEY constraint failed/i.test(String(err.message))) {
        throw new HttpError(
          409,
          "This package appears in package-change history, so it cannot be deleted. Mark it inactive instead.",
        );
      }
      throw err;
    }
    res.json({ ok: true });
  }),
);

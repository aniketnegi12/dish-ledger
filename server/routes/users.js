import { Router } from "express";
import { all, audit, get, run, tx } from "../db.js";
import { hashPassword, requireAdmin } from "../auth.js";
import {
  HttpError,
  badRequest,
  handler,
  notFound,
  requireEnum,
  requireId,
  requireText,
} from "../utils.js";

export const usersRouter = Router();

const ROLES = ["admin", "operator"];

const mapUser = (row) => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  role: row.role,
  createdAt: row.created_at,
});

function parsePassword(value, field = "password") {
  if (typeof value !== "string" || value.length < 8) {
    throw badRequest("Password must be at least 8 characters.", { [field]: "At least 8 characters" });
  }
  if (value.length > 200) {
    throw badRequest("Password is too long.", { [field]: "Too long" });
  }
  return value;
}

function adminCount() {
  return Number(get(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin'`).n);
}

usersRouter.get(
  "/",
  requireAdmin,
  handler((_req, res) => {
    const rows = all(`SELECT * FROM users ORDER BY role, username COLLATE NOCASE`);
    res.json({ items: rows.map(mapUser) });
  }),
);

usersRouter.post(
  "/",
  requireAdmin,
  handler((req, res) => {
    const username = requireText(req.body?.username, "username", { max: 60, label: "Username" });
    const displayName = requireText(req.body?.displayName, "displayName", {
      max: 80,
      label: "Display name",
    });
    const role = requireEnum(req.body?.role, "role", ROLES, { optional: true, fallback: "operator" });
    const password = parsePassword(req.body?.password);

    if (!/^[a-zA-Z0-9._-]{3,60}$/.test(username)) {
      throw badRequest("Username may only use letters, numbers, dot, dash or underscore.", {
        username: "Invalid username",
      });
    }

    try {
      const id = tx(() => {
        const info = run(
          `INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)`,
          username,
          displayName,
          hashPassword(password),
          role,
        );
        const userId = Number(info.lastInsertRowid);
        audit({
          entity: "user",
          entityId: userId,
          action: "create",
          summary: `${displayName} (${username}) added as ${role}`,
          actorId: req.user.id,
        });
        return userId;
      });
      res.status(201).json({ user: mapUser(get(`SELECT * FROM users WHERE id = ?`, id)) });
    } catch (err) {
      if (/UNIQUE constraint failed/i.test(String(err.message))) {
        throw new HttpError(409, "That username is already taken.", { username: "Already in use" });
      }
      throw err;
    }
  }),
);

usersRouter.patch(
  "/:id",
  requireAdmin,
  handler((req, res) => {
    const id = requireId(req.params.id);
    const existing = get(`SELECT * FROM users WHERE id = ?`, id);
    if (!existing) throw notFound("User not found.");

    const updates = [];
    const params = [];
    if (req.body?.displayName !== undefined) {
      updates.push("display_name = ?");
      params.push(requireText(req.body.displayName, "displayName", { max: 80, label: "Display name" }));
    }
    if (req.body?.role !== undefined) {
      const role = requireEnum(req.body.role, "role", ROLES);
      if (existing.role === "admin" && role !== "admin" && adminCount() <= 1) {
        throw new HttpError(400, "The ledger needs at least one administrator.");
      }
      updates.push("role = ?");
      params.push(role);
    }
    if (req.body?.password !== undefined) {
      updates.push("password_hash = ?");
      params.push(hashPassword(parsePassword(req.body.password)));
    }
    if (!updates.length) throw badRequest("Nothing to update.");

    tx(() => {
      run(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`, ...params, id);
      // A password reset signs that person out everywhere.
      if (req.body?.password !== undefined) run(`DELETE FROM sessions WHERE user_id = ?`, id);
      audit({
        entity: "user",
        entityId: id,
        action: "update",
        summary: `Updated ${existing.display_name} (${existing.username})`,
        actorId: req.user.id,
      });
    });

    res.json({ user: mapUser(get(`SELECT * FROM users WHERE id = ?`, id)) });
  }),
);

usersRouter.delete(
  "/:id",
  requireAdmin,
  handler((req, res) => {
    const id = requireId(req.params.id);
    if (id === req.user.id) throw new HttpError(400, "You cannot remove your own account.");
    const existing = get(`SELECT * FROM users WHERE id = ?`, id);
    if (!existing) throw notFound("User not found.");
    if (existing.role === "admin" && adminCount() <= 1) {
      throw new HttpError(400, "The ledger needs at least one administrator.");
    }
    tx(() => {
      run(`DELETE FROM users WHERE id = ?`, id);
      audit({
        entity: "user",
        entityId: null,
        action: "delete",
        summary: `Removed ${existing.display_name} (${existing.username})`,
        actorId: req.user.id,
      });
    });
    res.json({ ok: true });
  }),
);

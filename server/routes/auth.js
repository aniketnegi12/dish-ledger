import { Router } from "express";
import {
  clearSessionCookie,
  createSession,
  currentUser,
  destroySession,
  hashPassword,
  loginLimiter,
  noteLoginFailure,
  noteLoginSuccess,
  parseCookies,
  requireAuth,
  SESSION_TTL_SECONDS,
  sessionCookie,
  verifyPassword,
} from "../auth.js";
import { audit, get, run } from "../db.js";
import { createDefaultPackages } from "../seed.js";
import { HttpError, badRequest, handler, requireText } from "../utils.js";

export const authRouter = Router();

const publicUser = (u) => ({
  id: u.id,
  username: u.username,
  displayName: u.display_name,
  email: u.email ?? null,
  role: u.role,
});

authRouter.post(
  "/signup",
  loginLimiter,
  handler(async (req, res) => {
    const username = requireText(req.body?.username, "username", { max: 60, label: "Username" });
    const displayName = requireText(req.body?.displayName, "displayName", {
      max: 80,
      label: "Your name",
    });
    const email = requireText(req.body?.email, "email", { max: 120, optional: true });
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!/^[a-zA-Z0-9._-]{3,60}$/.test(username)) {
      throw badRequest("Username may only use letters, numbers, dot, dash or underscore.", {
        username: "Invalid username",
      });
    }
    if (password.length < 8) {
      throw badRequest("Password must be at least 8 characters.", {
        password: "At least 8 characters",
      });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw badRequest("Enter a valid email address.", { email: "Invalid email" });
    }

    const existing = await get(`SELECT id FROM users WHERE username = ?`, username);
    if (existing) {
      throw new HttpError(409, "That username is already taken.", { username: "Already in use" });
    }

    const info = await run(
      `INSERT INTO users (username, display_name, password_hash, email, role) VALUES (?, ?, ?, ?, 'admin')`,
      username,
      displayName,
      hashPassword(password),
      email ?? null,
    );
    const userId = Number(info.lastInsertRowid);
    await run(
      `INSERT INTO user_roles (user_id, role, ledger_id) VALUES (?, 'owner', ?)`,
      userId,
      userId,
    );
    await createDefaultPackages(userId);

    const { token } = await createSession(userId);
    sessionCookie(res, token, SESSION_TTL_SECONDS);
    await audit({
      entity: "auth",
      entityId: userId,
      action: "signup",
      summary: `${displayName} created the account ${username}`,
      actorId: userId,
      ownerId: userId,
    });

    const user = await get(
      `SELECT u.*, COALESCE(r.role, u.role) AS role
         FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
        WHERE u.id = ?`,
      userId,
    );
    res.status(201).json({ user: publicUser(user) });
  }),
);

authRouter.post(
  "/login",
  loginLimiter,
  handler(async (req, res) => {
    const username = requireText(req.body?.username, "username", { max: 60, label: "Username" });
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!password) throw new HttpError(400, "Password is required.", { password: "Required" });

    const user = await get(
      `SELECT u.*, COALESCE(r.role, u.role) AS role
         FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
        WHERE u.username = ?`,
      username,
    );
    if (!user || !verifyPassword(password, user.password_hash)) {
      noteLoginFailure(req.loginAttemptKey);
      throw new HttpError(401, "Invalid username or password.");
    }
    noteLoginSuccess(req.loginAttemptKey);
    const { token } = await createSession(user.id);
    sessionCookie(res, token, SESSION_TTL_SECONDS);
    await audit({
      entity: "auth",
      entityId: user.id,
      action: "login",
      summary: `${user.display_name} signed in`,
      actorId: user.id,
      ownerId: user.id,
    });
    res.json({ user: publicUser(user) });
  }),
);

authRouter.post(
  "/logout",
  handler(async (req, res) => {
    const token = parseCookies(req.headers.cookie).dl_session;
    const user = await currentUser(req);
    await destroySession(token);
    clearSessionCookie(res);
    if (user) {
      await audit({
        entity: "auth",
        entityId: user.id,
        action: "logout",
        summary: `${user.display_name} signed out`,
        actorId: user.id,
        ownerId: user.id,
      });
    }
    res.json({ ok: true });
  }),
);

authRouter.get(
  "/me",
  handler(async (req, res) => {
    const user = await currentUser(req);
    res.json({ user: user ? publicUser(user) : null });
  }),
);

authRouter.post(
  "/password",
  requireAuth,
  handler(async (req, res) => {
    const current = String(req.body?.currentPassword || "");
    const next = String(req.body?.newPassword || "");
    const user = await get(`SELECT * FROM users WHERE id = ?`, req.user.id);
    if (!user || !verifyPassword(current, user.password_hash)) {
      throw new HttpError(400, "Current password is incorrect.", {
        currentPassword: "Incorrect password",
      });
    }
    if (next.length < 8) {
      throw new HttpError(400, "New password must be at least 8 characters.", {
        newPassword: "At least 8 characters",
      });
    }
    await run(`UPDATE users SET password_hash = ? WHERE id = ?`, hashPassword(next), user.id);
    await run(`DELETE FROM sessions WHERE user_id = ?`, user.id);
    const { token } = await createSession(user.id);
    sessionCookie(res, token, SESSION_TTL_SECONDS);
    await audit({
      entity: "auth",
      entityId: user.id,
      action: "password_change",
      summary: `${user.display_name} changed their password`,
      actorId: user.id,
      ownerId: user.id,
    });
    res.json({ ok: true });
  }),
);

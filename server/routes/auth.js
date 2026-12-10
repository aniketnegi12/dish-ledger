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
import { HttpError, handler, requireText } from "../utils.js";

export const authRouter = Router();

const publicUser = (u) => ({
  id: u.id,
  username: u.username,
  displayName: u.display_name,
  role: u.role,
});

authRouter.post(
  "/login",
  loginLimiter,
  handler(async (req, res) => {
    const username = requireText(req.body?.username, "username", { max: 60, label: "Username" });
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!password) throw new HttpError(400, "Password is required.", { password: "Required" });

    const user = await get(`SELECT * FROM users WHERE username = ?`, username);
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
    });
    res.json({ ok: true });
  }),
);

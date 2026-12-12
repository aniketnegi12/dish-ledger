import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { all, get, run } from "./db.js";

const SCRYPT_KEYLEN = 64;
export const SESSION_COOKIE = "dl_session";
// A counter shift is about 12 hours. A shorter session asks for the password
// again the next working day instead of leaving the ledger open for a week.
// Override with SESSION_TTL_HOURS (for example 8 or 24) without editing code.
const DEFAULT_SESSION_TTL_HOURS = 12;
const configuredTtlHours = Number.parseFloat(process.env.SESSION_TTL_HOURS ?? "");
const sessionTtlHours =
  Number.isFinite(configuredTtlHours) && configuredTtlHours > 0
    ? configuredTtlHours
    : DEFAULT_SESSION_TTL_HOURS;
export const SESSION_TTL_SECONDS = Math.max(60, Math.round(sessionTtlHours * 60 * 60));

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored || "").split(":");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

export async function createSession(userId) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  await run(
    `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`,
    sha256(token),
    userId,
    expiresAt,
  );
  // Opportunistic garbage collection keeps the table bounded.
  await run(`DELETE FROM sessions WHERE expires_at < datetime('now')`);
  return { token, expiresAt };
}

export async function destroySession(token) {
  if (token) await run(`DELETE FROM sessions WHERE token_hash = ?`, sha256(token));
}

export function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function sessionCookie(res, token, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`,
  );
}

export function clearSessionCookie(res) {
  sessionCookie(res, "", 0);
}

export async function currentUser(req) {
  const token = parseCookies(req.headers.cookie).dl_session;
  if (!token) return null;
  const row = await get(
    `SELECT u.id, u.username, u.display_name, u.email,
            COALESCE(r.role, u.role) AS role, r.ledger_id, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_roles r ON r.user_id = u.id
      WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
    sha256(token),
  );
  if (!row) return null;

  // An employee works in the ledger of the account that added them.
  let ledgerId = row.role === "operator" ? Number(row.ledger_id || row.id) : row.id;

  // The platform admin may open any ledger. The header is only honoured for
  // that role, so no other account can reach another ledger.
  if (row.role === "admin") {
    const requested = Number(req.headers["x-ledger-id"]);
    if (Number.isInteger(requested) && requested > 0) {
      const target = await get(`SELECT id FROM users WHERE id = ?`, requested);
      if (target) ledgerId = requested;
    }
  }

  return { ...row, ledgerId };
}

export async function requireAuth(req, res, next) {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: "Not signed in." });
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** Admin or owner: the account that runs a ledger. */
export async function requireAdmin(req, res, next) {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: "Not signed in." });
    if (user.role !== "admin" && user.role !== "owner") {
      return res.status(403).json({ error: "Only the ledger owner can do that." });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** The platform admin only: sees and opens every ledger. */
export async function requireSuperAdmin(req, res, next) {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: "Not signed in." });
    if (user.role !== "admin") {
      return res.status(403).json({ error: "Only the platform admin can do that." });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Cookie is SameSite=Strict, and mutating requests must also carry a JSON
 * body and (when the browser sends one) a matching Origin header.
 */
export function requireSameOrigin(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const host = new URL(origin).host;
    if (host !== req.headers.host) {
      return res.status(403).json({ error: "Cross-origin request blocked." });
    }
  } catch {
    return res.status(403).json({ error: "Invalid origin." });
  }
  next();
}

const attempts = new Map();

export function loginLimiter(req, res, next) {
  const key = `${req.ip}|${String(req.body?.username || "").toLowerCase()}`;
  const now = Date.now();
  const entry = attempts.get(key);
  if (entry && entry.resetAt > now && entry.count >= 8) {
    const retry = Math.ceil((entry.resetAt - now) / 1000);
    res.setHeader("Retry-After", String(retry));
    return res.status(429).json({ error: `Too many attempts. Try again in ${retry}s.` });
  }
  req.loginAttemptKey = key;
  next();
}

export function noteLoginFailure(key) {
  if (!key) return;
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + 15 * 60_000 });
  } else {
    entry.count += 1;
  }
  if (attempts.size > 5000) attempts.clear();
}

export function noteLoginSuccess(key) {
  if (key) attempts.delete(key);
}

export async function pruneSessions() {
  const { changes } = await run(`DELETE FROM sessions WHERE expires_at < datetime('now')`);
  return Number(changes);
}

export function listUsers() {
  return all(`SELECT id, username, display_name, role, created_at FROM users ORDER BY id`);
}

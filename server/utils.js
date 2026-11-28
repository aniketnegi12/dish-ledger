export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const badRequest = (message, fields) => new HttpError(400, message, fields);
export const notFound = (message = "Not found.") => new HttpError(404, message);
export const conflict = (message, fields) => new HttpError(409, message, fields);

export function localToday(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function requireDate(value, field, { optional = false, label } = {}) {
  if (value === undefined || value === null || value === "") {
    if (optional) return null;
    throw badRequest(`${label || field} is required.`, { [field]: "Required" });
  }
  if (!isIsoDate(value)) {
    throw badRequest(`${label || field} must be a valid date (YYYY-MM-DD).`, {
      [field]: "Invalid date",
    });
  }
  return value;
}

export function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Number(days));
  return dt.toISOString().slice(0, 10);
}

export const laterDate = (a, b) => (!a ? b : !b ? a : a >= b ? a : b);

export function daysBetween(fromIso, toIso) {
  const a = Date.UTC(...fromIso.split("-").map((v, i) => (i === 1 ? Number(v) - 1 : Number(v))));
  const b = Date.UTC(...toIso.split("-").map((v, i) => (i === 1 ? Number(v) - 1 : Number(v))));
  return Math.round((b - a) / 86400_000);
}

/** "1,250.50" -> 125050 paise. Rejects non-positive / > 2 decimal places. */
export function parseAmountPaise(value, field = "amount") {
  if (value === undefined || value === null || value === "") {
    throw badRequest("Amount is required.", { [field]: "Required" });
  }
  const text = String(value).replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw badRequest("Amount must be a positive number with up to 2 decimals.", {
      [field]: "Invalid amount",
    });
  }
  const paise = Math.round(Number(text) * 100);
  if (!Number.isFinite(paise) || paise <= 0) {
    throw badRequest("Amount must be greater than zero.", { [field]: "Invalid amount" });
  }
  if (paise > 100_000_000_00) {
    throw badRequest("Amount is unreasonably large.", { [field]: "Invalid amount" });
  }
  return paise;
}

export function requireText(value, field, { max = 200, optional = false, label } = {}) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    if (optional) return null;
    throw badRequest(`${label || field} is required.`, { [field]: "Required" });
  }
  if (text.length > max) {
    throw badRequest(`${label || field} must be at most ${max} characters.`, {
      [field]: "Too long",
    });
  }
  return text;
}

export function requireId(value, field = "id") {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw badRequest("Invalid identifier.", { [field]: "Invalid" });
  }
  return n;
}

export function optionalId(value, field = "id") {
  if (value === undefined || value === null || value === "") return null;
  return requireId(value, field);
}

export const STATUSES = ["active", "deactivated"];
export const PAYMENT_METHODS = ["cash", "upi", "card", "bank", "other"];

export function requireEnum(value, field, allowed, { optional = false, fallback } = {}) {
  if (value === undefined || value === null || value === "") {
    if (optional) return fallback ?? null;
    throw badRequest(`${field} is required.`, { [field]: "Required" });
  }
  if (!allowed.includes(value)) {
    throw badRequest(`Invalid ${field}.`, { [field]: "Invalid value" });
  }
  return value;
}

/** Route wrapper so thrown (or rejected) errors become clean JSON responses. */
export const handler = (fn) => (req, res, next) => {
  try {
    const result = fn(req, res, next);
    if (result && typeof result.then === "function") result.catch(next);
  } catch (err) {
    next(err);
  }
};

import { randomUUID } from "node:crypto";

/**
 * Plain structured logging plus optional alerts.
 *
 * Render collects stdout, so one JSON object per request is enough to search
 * by status or request id. Set ALERT_WEBHOOK_URL (Slack-compatible JSON) to be
 * told about 5xx responses and failed backups instead of finding out later.
 */

const ALERT_URL = process.env.ALERT_WEBHOOK_URL || "";
const ALERT_INTERVAL_MS = 5 * 60_000;
let lastAlertAt = 0;

function emit(level, message, fields = {}) {
  const line = JSON.stringify({ level, message, time: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
}

export const log = {
  info: (message, fields) => emit("info", message, fields),
  warn: (message, fields) => emit("warn", message, fields),
  error: (message, fields) => emit("error", message, fields),
};

/** Fire-and-forget alert, throttled so a broken deploy cannot spam the channel. */
export function alert(message, fields = {}) {
  log.error(message, fields);
  if (!ALERT_URL) return;
  const now = Date.now();
  if (now - lastAlertAt < ALERT_INTERVAL_MS) return;
  lastAlertAt = now;
  fetch(ALERT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: `Dish Ledger: ${message}`, ...fields }),
  }).catch((err) => log.warn("alert webhook failed", { error: err.message }));
}

/** Tags every request with an id and logs one line when the response finishes. */
export function requestLogger(req, res, next) {
  const started = process.hrtime.bigint();
  req.id = randomUUID().slice(0, 8);
  res.setHeader("X-Request-Id", req.id);

  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
    emit(level, "request", {
      id: req.id,
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      ms: Math.round(ms),
      ip: req.ip,
    });
  });

  next();
}

export function installProcessHandlers() {
  process.on("unhandledRejection", (reason) => {
    alert("unhandled promise rejection", { error: String(reason?.message || reason) });
  });
  process.on("uncaughtException", (err) => {
    alert("uncaught exception", { error: err.message, stack: err.stack?.split("\n").slice(0, 4).join(" | ") });
  });
}

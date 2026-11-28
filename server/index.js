import { createApp } from "./app.js";
import { DB_PATH } from "./db.js";
import { pruneSessions } from "./auth.js";

// Some sandboxes export PORT=0 (pick any free port); treat that as unset so the
// documented 3001 default is used and the Vite proxy keeps working.
const requestedPort = Number(process.env.PORT);
const PORT = Number.isInteger(requestedPort) && requestedPort > 0 ? requestedPort : 3001;
const isProd = process.env.NODE_ENV === "production";
// Local development stays on loopback; a container platform must accept traffic
// from its proxy, so production listens on every interface.
const HOST = process.env.HOST || (isProd ? "0.0.0.0" : "127.0.0.1");

const app = createApp();

const server = app.listen(PORT, HOST, () => {
  console.log(`Dish Ledger listening on http://${HOST}:${PORT} (${isProd ? "production" : "development"})`);
  console.log(`Database: ${DB_PATH}`);
});

const pruneTimer = setInterval(() => {
  try {
    pruneSessions();
  } catch (err) {
    console.error("Session cleanup failed", err);
  }
}, 6 * 3600_000);
pruneTimer.unref?.();

const shutdown = (signal) => {
  console.log(`\n${signal} received, closing server.`);
  server.close(() => process.exit(0));
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

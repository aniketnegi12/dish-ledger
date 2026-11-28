import { createApp } from "./app.js";
import { DATABASE_URL, checkpoint, diskStatus, isRemoteDatabase } from "./db.js";
import { pruneSessions } from "./auth.js";
import { startBackupScheduler } from "./backup.js";
import { installProcessHandlers, log } from "./log.js";

// Some sandboxes export PORT=0 (pick any free port); treat that as unset so the
// documented 3001 default is used and the Vite proxy keeps working.
const requestedPort = Number(process.env.PORT);
const PORT = Number.isInteger(requestedPort) && requestedPort > 0 ? requestedPort : 3001;
const isProd = process.env.NODE_ENV === "production";
// Local development stays on loopback; a container platform must accept traffic
// from its proxy, so production listens on every interface.
const HOST = process.env.HOST || (isProd ? "0.0.0.0" : "127.0.0.1");

installProcessHandlers();

const app = await createApp();

const server = app.listen(PORT, HOST, () => {
  log.info("listening", {
    host: HOST,
    port: PORT,
    mode: isProd ? "production" : "development",
    storage: isRemoteDatabase ? "turso" : DATABASE_URL.replace(/^file:/, ""),
  });
  const disk = diskStatus();
  if (disk.ok === false) {
    log.warn("low disk space", { freeBytes: disk.freeBytes, threshold: disk.lowDiskThreshold });
  }
});

startBackupScheduler();

const pruneTimer = setInterval(() => {
  Promise.all([pruneSessions(), checkpoint()]).catch((err) =>
    log.error("maintenance failed", { error: err.message }),
  );
}, 6 * 3600_000);
pruneTimer.unref?.();

const shutdown = (signal) => {
  log.info("shutting down", { signal });
  server.close(() => process.exit(0));
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

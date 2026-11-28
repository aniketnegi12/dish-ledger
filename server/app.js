import express from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { DB_PATH, ROOT, databaseSize, diskStatus, schemaVersion } from "./db.js";
import { requireAuth, requireSameOrigin } from "./auth.js";
import { authRouter } from "./routes/auth.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { monthlyRouter } from "./routes/monthly.js";
import { packagesRouter } from "./routes/packages.js";
import { paymentsRouter } from "./routes/payments.js";
import { subscribersRouter } from "./routes/subscribers.js";
import { activityRouter } from "./routes/activity.js";
import { remindersRouter } from "./routes/reminders.js";
import { usersRouter } from "./routes/users.js";
import { backupRouter } from "./routes/backup.js";
import { ensureSeed } from "./seed.js";
import { HttpError } from "./utils.js";
import { alert, log, requestLogger } from "./log.js";
import { backupStatus } from "./backup.js";

/**
 * The Express application, independent of how it is hosted. `server/index.js`
 * listens on a port; there is no serverless entrypoint any more, because the
 * ledger needs one process and one disk.
 */
export function createApp({ serveStatic = true } = {}) {
  const app = express();
  app.disable("x-powered-by");

  // Behind a platform proxy (Render, Railway, Fly) the client address arrives in
  // X-Forwarded-For; without this every visitor looks like the same proxy.
  const trustProxy = process.env.TRUST_PROXY;
  app.set(
    "trust proxy",
    trustProxy !== undefined ? trustProxy : process.env.NODE_ENV === "production" ? 1 : false,
  );

  app.use(requestLogger);
  app.use(express.json({ limit: "8mb" }));

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    if (req.path.startsWith("/api")) res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use("/api", requireSameOrigin);
  app.use("/api/auth", authRouter);
  app.get("/api/health", (_req, res) => {
    const disk = diskStatus();
    const backup = backupStatus();
    const healthy = disk.ok !== false;
    res.status(healthy ? 200 : 503).json({
      ok: healthy,
      db: path.basename(DB_PATH),
      schemaVersion: schemaVersion(),
      databaseSizeBytes: databaseSize(),
      disk: { freeBytes: disk.freeBytes, totalBytes: disk.totalBytes, low: disk.ok === false },
      backup: { count: backup.count, latest: backup.latest?.createdAt || null, offsite: backup.offsite.enabled },
      uptimeSeconds: Math.round(process.uptime()),
    });
  });
  app.use("/api/dashboard", requireAuth, dashboardRouter);
  app.use("/api/subscribers", requireAuth, subscribersRouter);
  app.use("/api/payments", requireAuth, paymentsRouter);
  app.use("/api/monthly", requireAuth, monthlyRouter);
  app.use("/api/packages", requireAuth, packagesRouter);
  app.use("/api/activity", requireAuth, activityRouter);
  app.use("/api/reminders", requireAuth, remindersRouter);
  app.use("/api/users", requireAuth, usersRouter);
  app.use("/api/backup", requireAuth, backupRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Unknown API route." }));

  const dist = path.join(ROOT, "dist");
  if (serveStatic && existsSync(dist)) {
    app.use(
      express.static(dist, {
        index: false,
        maxAge: "1h",
        setHeaders(res, filePath) {
          if (filePath.endsWith("index.html")) res.setHeader("Cache-Control", "no-store");
        },
      }),
    );
    app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
  } else {
    app.get("/", (_req, res) => {
      res
        .status(200)
        .type("html")
        .send(
          `<body style="font-family:system-ui;background:#070b17;color:#e8ecff;padding:40px">
             <h2>Dish Ledger API is running</h2>
             <p>The web UI is served separately. Run <code>npm run build</code> and
             <code>npm start</code> for a single-server deploy, or <code>npm run dev</code>
             and open <code>http://localhost:5173</code>.</p>
           </body>`,
        );
    });
  }

  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, fields: err.fields });
    }
    if (err?.type === "entity.parse.failed" || err instanceof SyntaxError) {
      return res.status(400).json({ error: "Malformed JSON body." });
    }
    if (/UNIQUE constraint failed/i.test(String(err?.message))) {
      return res.status(409).json({ error: "That value is already in use." });
    }
    log.error("unhandled route error", {
      id: req.id,
      method: req.method,
      path: req.originalUrl,
      error: err?.message,
    });
    alert(`500 on ${req.method} ${req.originalUrl}`, { requestId: req.id, error: err?.message });
    res.status(500).json({ error: "Something went wrong on the server." });
  });

  // Creates the admin user and demo packages on a fresh database, so a new
  // deployment can be signed into immediately.
  ensureSeed();

  return app;
}

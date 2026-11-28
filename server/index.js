import express from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DB_PATH, ROOT } from "./db.js";
import { pruneSessions, requireAuth, requireSameOrigin } from "./auth.js";
import { authRouter } from "./routes/auth.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { monthlyRouter } from "./routes/monthly.js";
import { packagesRouter } from "./routes/packages.js";
import { paymentsRouter } from "./routes/payments.js";
import { subscribersRouter } from "./routes/subscribers.js";
import { ensureSeed } from "./seed.js";
import { HttpError } from "./utils.js";

// Some sandboxes export PORT=0 (pick any free port); treat that as unset so the
// documented 3001 default is used and the Vite proxy keeps working.
const requestedPort = Number(process.env.PORT);
const PORT = Number.isInteger(requestedPort) && requestedPort > 0 ? requestedPort : 3001;
const isProd = process.env.NODE_ENV === "production";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", false);
app.use(express.json({ limit: "256kb" }));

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
app.get("/api/health", (_req, res) => res.json({ ok: true, db: path.basename(DB_PATH) }));
app.use("/api/dashboard", requireAuth, dashboardRouter);
app.use("/api/subscribers", requireAuth, subscribersRouter);
app.use("/api/payments", requireAuth, paymentsRouter);
app.use("/api/monthly", requireAuth, monthlyRouter);
app.use("/api/packages", requireAuth, packagesRouter);
app.use("/api", (_req, res) => res.status(404).json({ error: "Unknown API route." }));

const dist = path.join(ROOT, "dist");
if (existsSync(dist)) {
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
           <p>The web UI has not been built yet. Run <code>npm run build</code>, or use
           <code>npm run dev</code> and open <code>http://localhost:5173</code>.</p>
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
  console.error(`[api] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: "Something went wrong on the server." });
});

ensureSeed();

export { app };

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const server = app.listen(PORT, "127.0.0.1", () => {
    console.log(`Dish Ledger listening on http://127.0.0.1:${PORT} (${isProd ? "production" : "development"})`);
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
}

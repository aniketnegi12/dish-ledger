import { existsSync } from "node:fs";
import path from "node:path";
import { Router } from "express";
import { requireAdmin } from "../auth.js";
import {
  backupDir,
  backupStatus,
  createBackup,
  exportLedger,
  importLedger,
  listBackups,
} from "../backup.js";
import { handler, localToday, notFound } from "../utils.js";
import { log } from "../log.js";

export const backupRouter = Router();

backupRouter.get(
  "/",
  handler((_req, res) => {
    res.json({ ...backupStatus(), backups: listBackups().slice(0, 10) });
  }),
);

backupRouter.post(
  "/run",
  requireAdmin,
  handler(async (req, res) => {
    const result = await createBackup({ reason: `manual:${req.user.username}` });
    res.status(201).json({ backup: result, status: backupStatus() });
  }),
);

backupRouter.get(
  "/download/:name",
  requireAdmin,
  handler((req, res) => {
    const name = path.basename(String(req.params.name));
    const file = path.join(backupDir, name);
    if (!name.endsWith(".db") || !existsSync(file)) throw notFound("Backup not found.");
    res.download(file, name);
  }),
);

backupRouter.get(
  "/export",
  requireAdmin,
  handler((_req, res) => {
    const payload = exportLedger();
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="dish-ledger-${localToday()}.json"`,
    );
    res.send(JSON.stringify(payload));
  }),
);

backupRouter.post(
  "/import",
  requireAdmin,
  handler((req, res) => {
    const counts = importLedger(req.body, req.user.id);
    log.info("ledger restored from JSON", { by: req.user.username, counts });
    res.json({ ok: true, counts });
  }),
);

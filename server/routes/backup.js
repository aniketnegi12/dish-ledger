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
  readSnapshot,
} from "../backup.js";
import { handler, localToday, notFound } from "../utils.js";
import { log } from "../log.js";

export const backupRouter = Router();

backupRouter.get(
  "/",
  handler(async (req, res) => {
    res.json({
      ...(await backupStatus(req.user.ledgerId)),
      backups: (await listBackups(req.user.ledgerId)).slice(0, 10),
    });
  }),
);

backupRouter.post(
  "/run",
  requireAdmin,
  handler(async (req, res) => {
    const result = await createBackup({ reason: `manual:${req.user.username}`, ownerId: req.user.ledgerId });
    res.status(201).json({ backup: result, status: await backupStatus(req.user.ledgerId) });
  }),
);

backupRouter.get(
  "/download/:name",
  requireAdmin,
  handler(async (req, res) => {
    const name = path.basename(String(req.params.name));

    // Remote databases keep snapshots as JSON rows.
    const snapshot = await readSnapshot(name, req.user.ledgerId);
    if (snapshot) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
      return res.send(snapshot);
    }

    const file = path.join(backupDir, name);
    if (!name.endsWith(".db") || !existsSync(file)) throw notFound("Backup not found.");
    res.download(file, name);
  }),
);

backupRouter.get(
  "/export",
  requireAdmin,
  handler(async (req, res) => {
    const payload = await exportLedger(req.user.ledgerId);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="dish-ledger-${localToday()}.json"`);
    res.send(JSON.stringify(payload));
  }),
);

backupRouter.post(
  "/import",
  requireAdmin,
  handler(async (req, res) => {
    const counts = await importLedger(req.body, req.user.id, req.user.ledgerId);
    log.info("ledger restored from JSON", { by: req.user.username, counts });
    res.json({ ok: true, counts });
  }),
);

import { Router } from "express";
import { all, get } from "../db.js";
import { deletePaymentCore, recordPaymentCore, subscriberRow } from "../ledger.js";
import { mapPayment, mapSubscriber } from "../serialize.js";
import {
  HttpError,
  PAYMENT_METHODS,
  handler,
  localToday,
  optionalId,
  parseAmountPaise,
  requireDate,
  requireEnum,
  requireId,
  requireText,
} from "../utils.js";

export const paymentsRouter = Router();

paymentsRouter.get(
  "/",
  handler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(200, Math.max(5, Number(req.query.pageSize) || 25));
    const search = String(req.query.search || "").trim();
    const from = req.query.from ? requireDate(req.query.from, "from") : null;
    const to = req.query.to ? requireDate(req.query.to, "to") : null;
    const subscriberId = req.query.subscriberId ? requireId(req.query.subscriberId, "subscriberId") : null;

    const where = ["p.owner_id = ?"];
    const params = [req.user.ledgerId];
    if (search) {
      const like = `%${search}%`;
      where.push(`(s.name LIKE ? OR s.vc_no LIKE ? OR s.stb_no LIKE ? OR IFNULL(p.reference,'') LIKE ?)`);
      params.push(like, like, like, like);
    }
    if (subscriberId) {
      where.push(`p.subscriber_id = ?`);
      params.push(subscriberId);
    }
    if (from) {
      where.push(`p.paid_on >= ?`);
      params.push(from);
    }
    if (to) {
      where.push(`p.paid_on <= ?`);
      params.push(to);
    }
    const clause = `WHERE ${where.join(" AND ")}`;

    const totalRow = await get(
      `SELECT COUNT(*) AS n, COALESCE(SUM(p.amount_paise),0) AS sum
         FROM payments p JOIN subscribers s ON s.id = p.subscriber_id ${clause}`,
      ...params,
    );
    const rows = await all(
      `SELECT p.*, s.name AS subscriber_name, s.vc_no, pkg.name AS package_name,
              u.display_name AS recorded_by_name
         FROM payments p
         JOIN subscribers s ON s.id = p.subscriber_id
         LEFT JOIN packages pkg ON pkg.id = p.package_id
         LEFT JOIN users u ON u.id = p.recorded_by
         ${clause}
        ORDER BY p.paid_on DESC, p.id DESC
        LIMIT ? OFFSET ?`,
      ...params,
      pageSize,
      (page - 1) * pageSize,
    );

    res.json({
      items: rows.map(mapPayment),
      total: Number(totalRow.n),
      totalAmount: Number(totalRow.sum) / 100,
      page,
      pageSize,
      today: localToday(),
    });
  }),
);

paymentsRouter.post(
  "/",
  handler(async (req, res) => {
    const body = req.body || {};
    const subscriberId = requireId(body.subscriberId, "subscriberId");
    const amountPaise = parseAmountPaise(body.amount, "amount");
    const paidOn = body.paidOn ? requireDate(body.paidOn, "paidOn") : localToday();
    const packageId = optionalId(body.packageId, "packageId");
    const method = requireEnum(body.method, "method", PAYMENT_METHODS, {
      optional: true,
      fallback: "cash",
    });
    const reference = requireText(body.reference, "reference", { max: 80, optional: true });
    const note = requireText(body.note, "note", { max: 300, optional: true });
    const periodStart = body.periodStart ? requireDate(body.periodStart, "periodStart") : null;
    const durationDays =
      body.durationDays === undefined || body.durationDays === ""
        ? undefined
        : Number(body.durationDays);
    if (durationDays !== undefined && (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650)) {
      throw new HttpError(400, "Duration must be between 1 and 3650 days.", {
        durationDays: "Invalid duration",
      });
    }

    const result = await recordPaymentCore(
      {
        subscriberId,
        amountPaise,
        packageId,
        method,
        reference,
        note,
        paidOn,
        periodStart,
        durationDays,
        applyPackage: body.applyPackage !== false,
        advanceRenewal: body.advanceRenewal !== false,
      },
      req.user.id,
      req.user.ledgerId,
    );

    const payment = await get(
      `SELECT p.*, s.name AS subscriber_name, s.vc_no, pkg.name AS package_name,
              u.display_name AS recorded_by_name
         FROM payments p
         JOIN subscribers s ON s.id = p.subscriber_id
         LEFT JOIN packages pkg ON pkg.id = p.package_id
         LEFT JOIN users u ON u.id = p.recorded_by
        WHERE p.id = ? AND p.owner_id = ?`,
      result.paymentId,
      req.user.ledgerId,
    );

    res.status(201).json({
      ...result,
      payment: mapPayment(payment),
      subscriber: mapSubscriber(await subscriberRow(subscriberId, req.user.ledgerId)),
    });
  }),
);

paymentsRouter.delete(
  "/:id",
  handler(async (req, res) => {
    const id = requireId(req.params.id);
    if (req.user.role !== "admin") {
      throw new HttpError(403, "Only an admin can delete a payment.");
    }
    const result = await deletePaymentCore(id, req.user.id, req.user.ledgerId);
    res.json({
      ok: true,
      ...result,
      subscriber: mapSubscriber(await subscriberRow(result.subscriberId, req.user.ledgerId)),
    });
  }),
);

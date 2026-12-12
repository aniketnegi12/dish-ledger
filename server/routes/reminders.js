import { Router } from "express";
import { all, audit, get, run, tx } from "../db.js";
import {
  addDays,
  handler,
  localToday,
  notFound,
  requireEnum,
  requireId,
  requireText,
} from "../utils.js";

export const remindersRouter = Router();

const CHANNELS = ["whatsapp", "sms", "call", "in_person", "other"];

/**
 * Renewal reminders.
 *
 * The desk needs a list of who is due and a record of who was already
 * contacted. Messages are handed to WhatsApp/SMS by the browser (wa.me links),
 * so no messaging account or API key is required to start; every "sent" press
 * is stored here with the date and the person who sent it.
 */
remindersRouter.get(
  "/",
  handler(async (req, res) => {
    const days = Math.min(60, Math.max(0, Number(req.query.days ?? 7)));
    const today = localToday();
    const horizon = addDays(today, days);

    const rows = await all(
      `SELECT id, name, vc_no, stb_no, mobile, package_name, package_price_paise,
              next_renewal_date, status, last_reminded_on, total_paid_paise
         FROM v_subscriber_overview
        WHERE owner_id = ?
          AND status = 'active'
          AND next_renewal_date IS NOT NULL
          AND next_renewal_date <= ?
        ORDER BY next_renewal_date ASC, name COLLATE NOCASE`,
      req.user.ledgerId,
      horizon,
    );

    const history = await all(
      `SELECT r.*, s.name AS subscriber_name, u.display_name AS sent_by_name
         FROM reminders r
         JOIN subscribers s ON s.id = r.subscriber_id
         LEFT JOIN users u ON u.id = r.sent_by
        WHERE r.owner_id = ?
        ORDER BY r.id DESC LIMIT 12`,
      req.user.ledgerId,
    );

    const items = rows.map((row) => ({
      id: row.id,
      name: row.name,
      vcNo: row.vc_no,
      stbNo: row.stb_no,
      mobile: row.mobile,
      packageName: row.package_name,
      packagePrice: row.package_price_paise == null ? null : Number(row.package_price_paise) / 100,
      nextRenewalDate: row.next_renewal_date,
      lastRemindedOn: row.last_reminded_on,
      totalPaid: Number(row.total_paid_paise) / 100,
      overdue: row.next_renewal_date < today,
    }));

    res.json({
      today,
      days,
      horizon,
      items,
      totals: {
        due: items.length,
        overdue: items.filter((item) => item.overdue).length,
        remindedToday: items.filter((item) => item.lastRemindedOn === today).length,
      },
      history: history.map((row) => ({
        id: row.id,
        subscriberId: row.subscriber_id,
        subscriberName: row.subscriber_name,
        channel: row.channel,
        sentOn: row.sent_on,
        note: row.note,
        sentByName: row.sent_by_name,
      })),
    });
  }),
);

remindersRouter.post(
  "/:id/mark",
  handler(async (req, res) => {
    const id = requireId(req.params.id);
    const channel = requireEnum(req.body?.channel, "channel", CHANNELS, {
      optional: true,
      fallback: "whatsapp",
    });
    const note = requireText(req.body?.note, "note", { max: 300, optional: true });
    const subscriber = await get(
      `SELECT id, name FROM subscribers WHERE id = ? AND owner_id = ?`,
      id,
      req.user.ledgerId,
    );
    if (!subscriber) throw notFound("Subscriber not found.");

    const today = localToday();
    await tx(async () => {
      await run(
        `INSERT INTO reminders (owner_id, subscriber_id, channel, sent_on, note, sent_by) VALUES (?, ?, ?, ?, ?, ?)`,
        req.user.ledgerId,
        id,
        channel,
        today,
        note,
        req.user.ledgerId,
      );
      await run(
        `UPDATE subscribers SET last_reminded_on = ? WHERE id = ? AND owner_id = ?`,
        today,
        id,
        req.user.ledgerId,
      );
      await audit({
        entity: "reminder",
        entityId: id,
        action: "send",
        summary: `Renewal reminder sent to ${subscriber.name} (${channel.replace("_", " ")})`,
        actorId: req.user.id,
        ownerId: req.user.ledgerId,
      });
    });

    res.status(201).json({ ok: true, subscriberId: id, sentOn: today, channel });
  }),
);

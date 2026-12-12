import { Router } from "express";
import { audit, all, get, run, tx } from "../db.js";
import { changePackageCore, recordPaymentCore } from "../ledger.js";
import { mapSubscriber, renewalState } from "../serialize.js";
import {
  HttpError,
  PAYMENT_METHODS,
  STATUSES,
  addDays,
  badRequest,
  conflict,
  handler,
  localToday,
  notFound,
  optionalId,
  parseAmountPaise,
  requireDate,
  requireEnum,
  requireId,
  requireText,
} from "../utils.js";

export const subscribersRouter = Router();

function mapConstraint(err) {
  const message = String(err?.message || "");
  if (!/UNIQUE constraint failed/i.test(message)) return null;
  if (message.includes("vc_no")) {
    return conflict("That VC number is already registered to another connection.", {
      vcNo: "Already in use",
    });
  }
  if (message.includes("stb_no")) {
    return conflict("That STB number is already registered to another connection.", {
      stbNo: "Already in use",
    });
  }
  return conflict("That value is already in use.");
}

async function parsePackageId(value, ownerId) {
  const id = optionalId(value, "packageId");
  if (id === null) return null;
  const pkg = await get(`SELECT * FROM packages WHERE id = ? AND owner_id = ?`, id, ownerId);
  if (!pkg) throw badRequest("Selected package does not exist.", { packageId: "Invalid" });
  return pkg;
}

async function parseSubscriber(body, { partial = false, ownerId } = {}) {
  const out = {};
  let pickedPackage = null;
  const pick = (key) => body[key] !== undefined;

  if (!partial || pick("name")) {
    out.name = requireText(body.name, "name", { max: 120, label: "Subscriber name" });
  }
  if (!partial || pick("vcNo")) {
    out.vc_no = requireText(body.vcNo, "vcNo", { max: 40, label: "VC number" });
  }
  if (!partial || pick("stbNo")) {
    out.stb_no = requireText(body.stbNo, "stbNo", { max: 40, label: "STB number" });
  }
  if (!partial || pick("mobile")) {
    out.mobile = requireText(body.mobile, "mobile", { max: 20, optional: true });
  }
  if (!partial || pick("address")) {
    out.address = requireText(body.address, "address", { max: 400, optional: true });
  }
  if (!partial || pick("notes")) {
    out.notes = requireText(body.notes, "notes", { max: 1000, optional: true });
  }
  if (!partial || pick("status")) {
    out.status = requireEnum(body.status, "status", STATUSES, { optional: true, fallback: "active" });
  }
  if (!partial || pick("activationDate")) {
    out.activation_date = requireDate(body.activationDate, "activationDate", { optional: true });
  }
  if (!partial || pick("nextRenewalDate")) {
    out.next_renewal_date = requireDate(body.nextRenewalDate, "nextRenewalDate", { optional: true });
  }
  if (!partial || pick("packageId")) {
    pickedPackage = await parsePackageId(body.packageId, ownerId);
    out.package_id = pickedPackage?.id ?? null;
  }
  return { values: out, pkg: pickedPackage };
}

subscribersRouter.get(
  "/",
  handler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(200, Math.max(5, Number(req.query.pageSize) || 25));
    const search = String(req.query.search || "").trim();
    const status = String(req.query.status || "all");
    const due = String(req.query.due || "");
    const packageId = req.query.packageId ? requireId(req.query.packageId, "packageId") : null;

    const where = ["owner_id = ?"];
    const params = [req.user.ledgerId];
    if (search) {
      const like = `%${search}%`;
      where.push(`(name LIKE ? OR vc_no LIKE ? OR stb_no LIKE ? OR IFNULL(mobile,'') LIKE ?)`);
      params.push(like, like, like, like);
    }
    if (STATUSES.includes(status)) {
      where.push(`status = ?`);
      params.push(status);
    }
    if (packageId) {
      where.push(`package_id = ?`);
      params.push(packageId);
    }
    const today = localToday();
    if (due === "overdue") {
      where.push(`status = 'active' AND next_renewal_date IS NOT NULL AND next_renewal_date < ?`);
      params.push(today);
    } else if (due === "week") {
      where.push(
        `status = 'active' AND next_renewal_date IS NOT NULL AND next_renewal_date BETWEEN ? AND ?`,
      );
      params.push(today, addDays(today, 7));
    } else if (due === "month") {
      where.push(
        `status = 'active' AND next_renewal_date IS NOT NULL AND next_renewal_date BETWEEN ? AND ?`,
      );
      params.push(today, addDays(today, 30));
    }

    const clause = `WHERE ${where.join(" AND ")}`;
    const sortKey = String(req.query.sort || "renewal");
    const sortCols = {
      name: "name COLLATE NOCASE",
      vc: "vc_no COLLATE NOCASE",
      stb: "stb_no COLLATE NOCASE",
      renewal: "next_renewal_date",
      paid: "total_paid_paise",
      created: "created_at",
    };
    const sortCol = sortCols[sortKey] || sortCols.renewal;
    const dir = String(req.query.dir || "asc").toLowerCase() === "desc" ? "DESC" : "ASC";

    const totalRow = await get(`SELECT COUNT(*) AS n FROM v_subscriber_overview ${clause}`, ...params);
    const agg = await get(
      `SELECT COALESCE(SUM(total_paid_paise),0) AS paid FROM v_subscriber_overview ${clause}`,
      ...params,
    );
    const rows = await all(
      `SELECT * FROM v_subscriber_overview ${clause}
        ORDER BY ${sortCol} ${dir}, id ASC
        LIMIT ? OFFSET ?`,
      ...params,
      pageSize,
      (page - 1) * pageSize,
    );

    res.json({
      items: rows.map(mapSubscriber),
      total: Number(totalRow.n),
      totalPaid: Number(agg.paid) / 100,
      page,
      pageSize,
      today,
    });
  }),
);

subscribersRouter.get(
  "/export.csv",
  handler(async (req, res) => {
    const rows = await all(
      `SELECT * FROM v_subscriber_overview WHERE owner_id = ? ORDER BY name COLLATE NOCASE`,
      req.user.ledgerId,
    );
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = [
      "Sr No",
      "Name",
      "VC No",
      "STB No",
      "Mobile",
      "Status",
      "Package",
      "Next Renewal",
      "Total Paid (INR)",
      "Payments",
    ];
    const lines = [head.map(esc).join(",")];
    rows.forEach((row, i) => {
      lines.push(
        [
          i + 1,
          row.name,
          row.vc_no,
          row.stb_no,
          row.mobile,
          row.status,
          row.package_name,
          row.next_renewal_date,
          (Number(row.total_paid_paise) / 100).toFixed(2),
          row.payment_count,
        ]
          .map(esc)
          .join(","),
      );
    });
    const stamp = localToday();
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="subscribers-${stamp}.csv"`);
    res.send(`\uFEFF${lines.join("\r\n")}`);
  }),
);

subscribersRouter.post(
  "/",
  handler(async (req, res) => {
    const body = req.body || {};
    const { values, pkg } = await parseSubscriber(body, { ownerId: req.user.ledgerId });

    const activationDate = values.activation_date || localToday();

    const initial = body.initialPayment;
    let initialAmount = null;
    if (initial && initial.amount !== undefined && initial.amount !== "") {
      initialAmount = parseAmountPaise(initial.amount, "initialPayment.amount");
    }

    // Let the payment engine place the first renewal period when the user did
    // not pin a date explicitly, otherwise respect the date they typed.
    const willRenew = Boolean(initialAmount) && !values.next_renewal_date;
    let nextRenewal = values.next_renewal_date;
    if (!nextRenewal && pkg && !willRenew) nextRenewal = addDays(activationDate, pkg.duration_days);

    const created = await tx(async () => {
      const result = await run(
        `INSERT INTO subscribers
          (owner_id, name, vc_no, stb_no, mobile, address, status, package_id, activation_date, next_renewal_date, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        req.user.ledgerId,
        values.name,
        values.vc_no,
        values.stb_no,
        values.mobile || null,
        values.address || null,
        values.status || "active",
        pkg?.id ?? null,
        activationDate,
        nextRenewal || null,
        values.notes || null,
      );
      const id = Number(result.lastInsertRowid);

      await audit({
        entity: "subscriber",
        entityId: id,
        action: "create",
        summary: `${values.name} added (VC ${values.vc_no})`,
        actorId: req.user.id,
        ownerId: req.user.ledgerId,
      });

      if (initialAmount) {
        await recordPaymentCore(
          {
            subscriberId: id,
            amountPaise: initialAmount,
            packageId: pkg?.id ?? null,
            method: PAYMENT_METHODS.includes(initial.method) ? initial.method : "cash",
            reference: initial.reference || null,
            paidOn: initial.paidOn || activationDate,
            note: initial.note || "Opening payment",
            advanceRenewal: willRenew,
          },
          req.user.ledgerId,
          req.user.ledgerId,
        );
      }
      return id;
    });

    const row = await get(`SELECT * FROM v_subscriber_overview WHERE id = ? AND owner_id = ?`, created, req.user.ledgerId);
    res.status(201).json({ subscriber: mapSubscriber(row) });
  }),
);

subscribersRouter.get(
  "/:id",
  handler(async (req, res) => {
    const id = requireId(req.params.id);
    const row = await get(`SELECT * FROM v_subscriber_overview WHERE id = ? AND owner_id = ?`, id, req.user.ledgerId);
    if (!row) throw notFound("Subscriber not found.");

    const payments = await all(
      `SELECT p.*, pkg.name AS package_name, u.display_name AS recorded_by_name
         FROM payments p
         LEFT JOIN packages pkg ON pkg.id = p.package_id
         LEFT JOIN users u ON u.id = p.recorded_by
        WHERE p.subscriber_id = ? AND p.owner_id = ?
        ORDER BY p.paid_on DESC, p.id DESC`,
      id,
      req.user.ledgerId,
    );

    const history = await all(
      `SELECT pc.*, oldp.name AS old_package_name, newp.name AS new_package_name,
              u.display_name AS changed_by_name
         FROM package_changes pc
         LEFT JOIN packages oldp ON oldp.id = pc.old_package_id
         LEFT JOIN packages newp ON newp.id = pc.new_package_id
         LEFT JOIN users u ON u.id = pc.changed_by
        WHERE pc.subscriber_id = ? AND pc.owner_id = ?
        ORDER BY pc.changed_on DESC, pc.id DESC`,
      id,
      req.user.ledgerId,
    );

    const paymentsOut = payments.map((p) => ({
      id: p.id,
      subscriberId: p.subscriber_id,
      packageId: p.package_id,
      packageName: p.package_name,
      amount: Number(p.amount_paise) / 100,
      method: p.method,
      reference: p.reference,
      paidOn: p.paid_on,
      periodStart: p.period_start,
      periodEnd: p.period_end,
      note: p.note,
      recordedByName: p.recorded_by_name,
      createdAt: p.created_at,
    }));

    res.json({
      subscriber: mapSubscriber(row),
      payments: paymentsOut,
      packageHistory: history.map((h) => ({
        id: h.id,
        oldPackageId: h.old_package_id,
        oldPackageName: h.old_package_name,
        newPackageId: h.new_package_id,
        newPackageName: h.new_package_name,
        changedOn: h.changed_on,
        note: h.note,
        changedByName: h.changed_by_name,
      })),
      metrics: {
        averagePayment: paymentsOut.length
          ? paymentsOut.reduce((sum, p) => sum + p.amount, 0) / paymentsOut.length
          : 0,
        renewalState: renewalState(row.next_renewal_date, row.status),
      },
    });
  }),
);

subscribersRouter.post(
  "/:id/package",
  handler(async (req, res) => {
    const id = requireId(req.params.id);
    const packageId = requireId(req.body?.packageId, "packageId");
    const note = requireText(req.body?.note, "note", { max: 300, optional: true });
    const changedOn = req.body?.changedOn
      ? requireDate(req.body.changedOn, "changedOn")
      : localToday();
    const result = await tx(() =>
      changePackageCore({ subscriberId: id, packageId, note, changedOn }, req.user.ledgerId, req.user.ledgerId),
    );
    const row = await get(`SELECT * FROM v_subscriber_overview WHERE id = ? AND owner_id = ?`, id, req.user.ledgerId);
    res.json({ ...result, subscriber: mapSubscriber(row) });
  }),
);

subscribersRouter.patch(
  "/:id",
  handler(async (req, res) => {
    const id = requireId(req.params.id);
    const existing = await get(`SELECT * FROM subscribers WHERE id = ? AND owner_id = ?`, id, req.user.ledgerId);
    if (!existing) throw notFound("Subscriber not found.");

    const { values } = await parseSubscriber(req.body || {}, { partial: true, ownerId: req.user.ledgerId });
    const entries = Object.entries(values).filter(([, v]) => v !== undefined);
    if (!entries.length) throw badRequest("Nothing to update.");

    try {
      await tx(async () => {
        await run(
          `UPDATE subscribers SET ${entries.map(([k]) => `${k} = ?`).join(", ")},
             updated_at = datetime('now') WHERE id = ? AND owner_id = ?`,
          ...entries.map(([, v]) => v),
          id,
          req.user.ledgerId,
        );
        const changed = entries.map(([k]) => k).join(", ");
        await audit({
          entity: "subscriber",
          entityId: id,
          action: "update",
          summary: `Updated ${existing.name} (${changed.replaceAll("_", " ")})`,
          actorId: req.user.id,
          ownerId: req.user.ledgerId,
        });
      });
    } catch (err) {
      const mapped = mapConstraint(err);
      if (mapped) throw mapped;
      throw err;
    }

    const row = await get(`SELECT * FROM v_subscriber_overview WHERE id = ? AND owner_id = ?`, id, req.user.ledgerId);
    res.json({ subscriber: mapSubscriber(row) });
  }),
);

subscribersRouter.delete(
  "/:id",
  handler(async (req, res) => {
    const id = requireId(req.params.id);
    if (req.user.role !== "admin") {
      throw new HttpError(403, "Only an admin can delete a subscriber record.");
    }
    const existing = await get(
      `SELECT * FROM v_subscriber_overview WHERE id = ? AND owner_id = ?`,
      id,
      req.user.ledgerId,
    );
    if (!existing) throw notFound("Subscriber not found.");
    await tx(async () => {
      await run(`DELETE FROM subscribers WHERE id = ? AND owner_id = ?`, id, req.user.ledgerId);
      await audit({
        entity: "subscriber",
        entityId: null,
        action: "delete",
        summary: `Deleted ${existing.name} (VC ${existing.vc_no}, STB ${existing.stb_no})`,
        actorId: req.user.id,
        ownerId: req.user.ledgerId,
      });
    });
    res.json({ ok: true });
  }),
);

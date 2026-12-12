import { audit, get, run, tx } from "./db.js";
import { HttpError, addDays, laterDate, localToday, notFound } from "./utils.js";

export async function subscriberRow(id, ownerId) {
  const row = await get(`SELECT * FROM v_subscriber_overview WHERE id = ? AND owner_id = ?`, id, ownerId);
  if (!row) throw notFound("Subscriber not found.");
  return row;
}

export async function packageRow(id, ownerId) {
  const row = await get(`SELECT * FROM packages WHERE id = ? AND owner_id = ?`, id, ownerId);
  if (!row) throw new HttpError(400, "Selected package does not exist.", { packageId: "Invalid" });
  return row;
}

/** Assign a new package and keep an immutable history row. */
export async function changePackageCore({ subscriberId, packageId, note, changedOn }, actorId, ownerId) {
  const sub = await get(`SELECT * FROM subscribers WHERE id = ? AND owner_id = ?`, subscriberId, ownerId);
  if (!sub) throw notFound("Subscriber not found.");
  const pkg = await packageRow(packageId, ownerId);
  if (sub.package_id === pkg.id) {
    throw new HttpError(400, "That package is already active on this connection.", {
      packageId: "Already active",
    });
  }
  const when = changedOn || localToday();
  await run(
    `UPDATE subscribers SET package_id = ?, updated_at = datetime('now') WHERE id = ? AND owner_id = ?`,
    pkg.id,
    sub.id,
    ownerId,
  );
  await run(
    `INSERT INTO package_changes (owner_id, subscriber_id, old_package_id, new_package_id, changed_on, note, changed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ownerId,
    sub.id,
    sub.package_id,
    pkg.id,
    when,
    note || null,
    actorId ?? null,
  );
  await audit({
    entity: "subscriber",
    entityId: sub.id,
    action: "package_change",
    summary: `Package changed to ${pkg.name} for ${sub.name}`,
    actorId,
    ownerId,
  });
  return { subscriberId: sub.id, oldPackageId: sub.package_id, newPackageId: pkg.id, changedOn: when };
}

/**
 * Post a payment. By default this also:
 *  - advances the renewal date from the later of today / current renewal date
 *  - switches the connection to the paid-for package
 *  - reactivates a deactivated connection
 * Everything happens in a single transaction.
 */
export async function recordPaymentCore(input, actorId, ownerId) {
  return tx(async () => {
    const sub = await get(`SELECT * FROM subscribers WHERE id = ? AND owner_id = ?`, input.subscriberId, ownerId);
    if (!sub) throw notFound("Subscriber not found.");

    const pkg = input.packageId
      ? await packageRow(input.packageId, ownerId)
      : sub.package_id
        ? await packageRow(sub.package_id, ownerId)
        : null;
    const paidOn = input.paidOn || localToday();
    const duration = Number(input.durationDays || pkg?.duration_days || 30);

    const applyPackage = Boolean(input.applyPackage && pkg);
    const advanceRenewal = input.advanceRenewal !== false;

    let periodStart = input.periodStart || null;
    let periodEnd = input.periodEnd || null;
    let nextRenewalDate = sub.next_renewal_date;

    if (advanceRenewal) {
      periodStart = periodStart || laterDate(sub.next_renewal_date, paidOn);
      periodEnd = addDays(periodStart, duration);
      nextRenewalDate = periodEnd;
    }

    const result = await run(
      `INSERT INTO payments
        (owner_id, subscriber_id, package_id, amount_paise, method, reference, paid_on, period_start, period_end, note, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ownerId,
      sub.id,
      pkg?.id ?? null,
      input.amountPaise,
      input.method || "cash",
      input.reference || null,
      paidOn,
      periodStart,
      periodEnd,
      input.note || null,
      actorId ?? null,
    );

    const reactivated = advanceRenewal && sub.status === "deactivated";

    await run(
      `UPDATE subscribers
          SET next_renewal_date = ?,
              package_id = CASE WHEN ? THEN ? ELSE package_id END,
              status = CASE WHEN ? THEN 'active' ELSE status END,
              updated_at = datetime('now')
        WHERE id = ? AND owner_id = ?`,
      nextRenewalDate,
      applyPackage ? 1 : 0,
      applyPackage ? pkg.id : null,
      reactivated ? 1 : 0,
      sub.id,
      ownerId,
    );

    if (applyPackage && sub.package_id !== pkg.id) {
      await run(
        `INSERT INTO package_changes (owner_id, subscriber_id, old_package_id, new_package_id, changed_on, note, changed_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ownerId,
        sub.id,
        sub.package_id,
        pkg.id,
        paidOn,
        "Applied with payment",
        actorId ?? null,
      );
    }

    await audit({
      entity: "payment",
      entityId: Number(result.lastInsertRowid),
      action: "create",
      summary: `₹${(input.amountPaise / 100).toFixed(2)} received from ${sub.name}${pkg ? ` for ${pkg.name}` : ""}`,
      actorId,
      ownerId,
    });

    return {
      paymentId: Number(result.lastInsertRowid),
      subscriberId: sub.id,
      periodStart,
      periodEnd,
      nextRenewalDate,
      reactivated,
      packageChanged: applyPackage && sub.package_id !== pkg.id,
    };
  });
}

/** Removing a receipt recalculates the renewal date from what is left. */
export async function deletePaymentCore(paymentId, actorId, ownerId) {
  return tx(async () => {
    const payment = await get(
      `SELECT p.*, s.name AS subscriber_name FROM payments p
         JOIN subscribers s ON s.id = p.subscriber_id WHERE p.id = ? AND p.owner_id = ?`,
      paymentId,
      ownerId,
    );
    if (!payment) throw notFound("Payment not found.");
    await run(`DELETE FROM payments WHERE id = ? AND owner_id = ?`, paymentId, ownerId);
    const remaining = await get(
      `SELECT MAX(period_end) AS last_end FROM payments WHERE subscriber_id = ? AND owner_id = ?`,
      payment.subscriber_id,
      ownerId,
    );
    await run(
      `UPDATE subscribers SET next_renewal_date = ?, updated_at = datetime('now') WHERE id = ? AND owner_id = ?`,
      remaining?.last_end ?? null,
      payment.subscriber_id,
      ownerId,
    );
    await audit({
      entity: "payment",
      entityId: paymentId,
      action: "delete",
      summary: `Deleted ₹${(payment.amount_paise / 100).toFixed(2)} payment from ${payment.subscriber_name}`,
      actorId,
      ownerId,
    });
    return { subscriberId: payment.subscriber_id, nextRenewalDate: remaining?.last_end ?? null };
  });
}

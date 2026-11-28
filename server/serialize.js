import { localToday } from "./utils.js";

export const toRupees = (paise) => Math.round(Number(paise || 0)) / 100;

export function renewalState(nextRenewalDate, status) {
  if (!nextRenewalDate) return "unscheduled";
  if (status !== "active") return "inactive";
  const today = localToday();
  if (nextRenewalDate < today) return "overdue";
  const diff = (new Date(`${nextRenewalDate}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400_000;
  return diff <= 7 ? "due-soon" : "ok";
}

export function mapSubscriber(row) {
  return {
    id: row.id,
    name: row.name,
    vcNo: row.vc_no,
    stbNo: row.stb_no,
    mobile: row.mobile,
    address: row.address,
    status: row.status,
    packageId: row.package_id,
    packageName: row.package_name ?? null,
    packagePrice: row.package_price_paise == null ? null : toRupees(row.package_price_paise),
    activationDate: row.activation_date,
    nextRenewalDate: row.next_renewal_date,
    notes: row.notes,
    totalPaid: toRupees(row.total_paid_paise),
    paymentCount: Number(row.payment_count ?? 0),
    lastPaymentOn: row.last_payment_on ?? null,
    renewalState: renewalState(row.next_renewal_date, row.status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPackage(row) {
  return {
    id: row.id,
    name: row.name,
    price: toRupees(row.price_paise),
    durationDays: row.duration_days,
    channels: row.channels,
    description: row.description,
    isActive: Boolean(row.is_active),
    subscriberCount: row.subscriber_count == null ? undefined : Number(row.subscriber_count),
    createdAt: row.created_at,
  };
}

export function mapPayment(row) {
  return {
    id: row.id,
    subscriberId: row.subscriber_id,
    subscriberName: row.subscriber_name ?? undefined,
    vcNo: row.vc_no ?? undefined,
    packageId: row.package_id,
    packageName: row.package_name ?? null,
    amount: toRupees(row.amount_paise),
    method: row.method,
    reference: row.reference,
    paidOn: row.paid_on,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    note: row.note,
    recordedBy: row.recorded_by,
    recordedByName: row.recorded_by_name ?? null,
    createdAt: row.created_at,
  };
}

export function mapAudit(row) {
  return {
    id: row.id,
    entity: row.entity,
    entityId: row.entity_id,
    action: row.action,
    summary: row.summary,
    actorName: row.actor_name ?? null,
    createdAt: row.created_at,
  };
}

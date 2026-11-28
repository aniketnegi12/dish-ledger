import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { useAuth, useToast } from "../App";
import { Avatar, EmptyState, RenewalBadge, StatCard, StatusPill } from "../components/Bits";
import CopyButton from "../components/CopyButton";
import { Field, FormError } from "../components/Form";
import Modal from "../components/Modal";
import {
  IconAlert,
  IconArrow,
  IconCalendar,
  IconCheck,
  IconChevronLeft,
  IconClose,
  IconEdit,
  IconPackage,
  IconPhone,
  IconPlus,
  IconPrinter,
  IconReceipt,
  IconTrash,
  IconWallet,
} from "../components/Icons";
import { addDaysIso, formatDate, formatDateTime, money, todayIso } from "../format";
import { useApi, useDocumentTitle } from "../hooks";

const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "bank", label: "Bank transfer" },
  { value: "other", label: "Other" },
];

const methodLabel = (value: string) => METHODS.find((m) => m.value === value)?.label || value;

export default function SubscriberDetail() {
  const { id } = useParams();
  const subscriberId = Number(id);
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const detail = useApi(() => api.subscribers.get(subscriberId), [subscriberId]);
  const packages = useApi(() => api.packages.list(), []);

  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayIso());
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [packageId, setPackageId] = useState("");
  const [durationDays, setDurationDays] = useState("");
  const [payError, setPayError] = useState("");
  const [payFields, setPayFields] = useState<Record<string, string>>({});
  const [paying, setPaying] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [packageOpen, setPackageOpen] = useState(false);
  const [deletePaymentId, setDeletePaymentId] = useState<number | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [paySuccess, setPaySuccess] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const subscriber = detail.data?.subscriber;
  const packageList = packages.data?.items ?? [];

  useDocumentTitle(subscriber ? subscriber.name : "Connection");

  useEffect(() => {
    if (!subscriber) return;
    setPackageId(subscriber.packageId ? String(subscriber.packageId) : "");
    const pack = (packages.data?.items ?? []).find((p) => p.id === subscriber.packageId);
    setDurationDays(String(pack?.durationDays ?? 30));
    // Only re-prefill when the connection itself changes, not after each reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscriber?.id, packages.data]);

  const activePack = packageList.find((p) => String(p.id) === packageId) || null;

  const projectedRenewal = useMemo(() => {
    if (!subscriber) return null;
    const base =
      subscriber.nextRenewalDate && subscriber.nextRenewalDate > paidOn
        ? subscriber.nextRenewalDate
        : paidOn;
    const duration = Number(durationDays) || activePack?.durationDays || 30;
    return addDaysIso(base || todayIso(), duration);
  }, [subscriber, paidOn, durationDays, activePack]);

  const onRecordPayment = async (event: FormEvent) => {
    event.preventDefault();
    if (!subscriber) return;
    setPayError("");
    setPayFields({});
    setPaying(true);
    try {
      const result = await api.payments.create({
        subscriberId: subscriber.id,
        amount,
        paidOn,
        packageId: activePack?.id ?? subscriber.packageId,
        method,
        reference,
        note,
        durationDays: Number(durationDays) || undefined,
      });
      toast({
        title: `${money(result.payment.amount)} recorded`,
        message: result.nextRenewalDate
          ? `Renewal moved to ${formatDate(result.nextRenewalDate)}${result.reactivated ? " · connection reactivated" : ""}.`
          : "Payment saved.",
      });
      setPaySuccess(
        result.nextRenewalDate
          ? `${money(result.payment.amount)} recorded · renewal is now ${formatDate(result.nextRenewalDate)}${
              result.reactivated ? " · connection reactivated" : ""
            }`
          : `${money(result.payment.amount)} recorded.`,
      );
      setPayError("");
      setAmount("");
      setReference("");
      setNote("");
      detail.reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setPayError(err.message);
        setPayFields(err.fields || {});
      } else {
        setPayError("Could not record the payment.");
      }
    } finally {
      setPaying(false);
    }
  };

  const toggleStatus = async () => {
    if (!subscriber) return;
    const next = subscriber.status === "active" ? "deactivated" : "active";
    setStatusConfirmOpen(false);
    setBusyAction(true);
    try {
      await api.subscribers.update(subscriber.id, { status: next });
      toast({
        title: next === "active" ? "Connection activated" : "Connection deactivated",
        message: `${subscriber.name} is now ${next}.`,
        tone: "info",
      });
      detail.reload();
    } catch (err) {
      toast({
        title: "Could not update status",
        message: err instanceof Error ? err.message : undefined,
        tone: "error",
      });
    } finally {
      setBusyAction(false);
    }
  };

  const removePayment = async () => {
    if (!deletePaymentId) return;
    setBusyAction(true);
    try {
      await api.payments.remove(deletePaymentId);
      toast({ title: "Receipt deleted", message: "Renewal date recalculated from remaining receipts.", tone: "info" });
      setDeletePaymentId(null);
      detail.reload();
    } catch (err) {
      toast({ title: "Could not delete receipt", message: err instanceof Error ? err.message : undefined, tone: "error" });
    } finally {
      setBusyAction(false);
    }
  };

  const removeSubscriber = async () => {
    if (!subscriber) return;
    setBusyAction(true);
    try {
      await api.subscribers.remove(subscriber.id);
      toast({ title: "Connection deleted", message: `${subscriber.name} was removed from the ledger.`, tone: "info" });
      navigate("/");
    } catch (err) {
      toast({ title: "Could not delete connection", message: err instanceof Error ? err.message : undefined, tone: "error" });
      setBusyAction(false);
    }
  };

  if (detail.loading && !detail.data) {
    return (
      <div className="page">
        <div className="card glass loading-card">
          <span className="skeleton skeleton--lg" />
          <span className="skeleton" />
        </div>
      </div>
    );
  }

  if (detail.error || !subscriber) {
    return (
      <div className="page">
        <div className="card glass">
          <EmptyState
            icon={<IconAlert size={22} />}
            title="Connection not found"
            message={detail.error || "That subscriber may have been deleted."}
            action={
              <Link to="/" className="btn btn--ghost btn--small">
                Back to dashboard
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const payments = detail.data?.payments ?? [];
  const history = detail.data?.packageHistory ?? [];
  const currentPack = packageList.find((p) => p.id === subscriber.packageId);
  const overdue = subscriber.renewalState === "overdue";
  const dueSoon = subscriber.renewalState === "due-soon";

  return (
    <div className="page">
      <Link to="/" className="back-link">
        <IconChevronLeft size={14} /> Dashboard
      </Link>

      <section className="card glass profile-card">
        <div className="profile-card__main">
          <Avatar name={subscriber.name} />
          <div className="profile-card__id">
            <div className="profile-card__title">
              <h1>{subscriber.name}</h1>
              <StatusPill status={subscriber.status} />
            </div>
            <div className="chips">
              <span className="chip mono">
                VC {subscriber.vcNo}
                <CopyButton text={subscriber.vcNo} ariaLabel={`Copy VC number ${subscriber.vcNo}`} small />
              </span>
              <span className="chip mono">
                STB {subscriber.stbNo}
                <CopyButton text={subscriber.stbNo} ariaLabel={`Copy STB number ${subscriber.stbNo}`} small />
              </span>
              {subscriber.mobile ? (
                <span className="chip">
                  <IconPhone size={13} /> {subscriber.mobile}
                  <CopyButton text={subscriber.mobile} ariaLabel={`Copy mobile number ${subscriber.mobile}`} small />
                </span>
              ) : null}
              <span className="chip">
                <IconCalendar size={13} /> Since {formatDate(subscriber.activationDate)}
              </span>
            </div>
            {subscriber.address ? <p className="profile-card__address">{subscriber.address}</p> : null}
          </div>
        </div>
        <div className="profile-card__actions">
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setEditOpen(true)}>
            <IconEdit size={15} /> Edit
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setPackageOpen(true)}>
            <IconPackage size={15} /> Change package
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={() => setStatusConfirmOpen(true)}
            disabled={busyAction}
          >
            {subscriber.status === "active" ? "Deactivate" : "Activate"}
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={() => window.print()}>
            <IconPrinter size={15} /> Print
          </button>
          {user?.role === "admin" ? (
            <button type="button" className="icon-btn icon-btn--danger" onClick={() => setDeleteOpen(true)} title="Delete connection" aria-label="Delete connection">
              <IconTrash />
            </button>
          ) : null}
        </div>
      </section>

      {overdue || dueSoon ? (
        <div className={`banner ${overdue ? "banner--bad" : "banner--warn"}`}>
          <span className="banner__icon">
            <IconAlert size={18} />
          </span>
          <div>
            <strong>{overdue ? "Renewal is overdue" : "Renewal coming up"}</strong>
            <p>
              Due {formatDate(subscriber.nextRenewalDate)} · {subscriber.packageName || "no package"} ·{" "}
              {money(currentPack?.price ?? subscriber.packagePrice ?? 0)} expected. Collect below to extend the
              date.
            </p>
          </div>
        </div>
      ) : null}

      <section className="stats-grid stats-grid--four">
        <StatCard
          label="Total paid"
          value={money(subscriber.totalPaid)}
          hint={`${subscriber.paymentCount} receipts`}
          icon={<IconWallet size={20} />}
          tone="cyan"
        />
        <StatCard
          label="Current package"
          value={subscriber.packageName || "None"}
          hint={currentPack ? `${money(currentPack.price)} · ${currentPack.durationDays} days` : "Assign a package"}
          icon={<IconPackage size={20} />}
          tone="violet"
        />
        <StatCard
          label="Next renewal"
          value={formatDate(subscriber.nextRenewalDate)}
          hint={<RenewalBadge date={subscriber.nextRenewalDate} state={subscriber.renewalState} />}
          icon={<IconCalendar size={20} />}
          tone={overdue ? "rose" : dueSoon ? "amber" : "green"}
        />
        <StatCard
          label="Average receipt"
          value={money(detail.data?.metrics.averagePayment ?? 0)}
          hint={`Last paid ${formatDate(subscriber.lastPaymentOn)}`}
          icon={<IconReceipt size={20} />}
          tone="green"
        />
      </section>

      <div className="detail-layout">
        <div className="detail-main">
          <section className="card glass table-card">
            <header className="card__head">
              <div>
                <h2>Payment history</h2>
                <p>Every rupee received, newest first</p>
              </div>
              <span className="pill pill--soft">{payments.length} receipts</span>
            </header>

            {payments.length ? (
              <div className="table-wrap">
                <table className="data-table data-table--compact">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="th-right">Amount</th>
                      <th>Package</th>
                      <th>Covered</th>
                      <th>Mode</th>
                      <th>Taken by</th>
                      {user?.role === "admin" ? <th aria-label="Actions" /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((payment) => (
                      <tr key={payment.id}>
                        <td>{formatDate(payment.paidOn)}</td>
                        <td className="td-right">
                          <strong>{money(payment.amount)}</strong>
                          {payment.note ? <span className="paid-count">{payment.note}</span> : null}
                        </td>
                        <td>{payment.packageName || "—"}</td>
                        <td className="muted-cell">
                          {payment.periodStart && payment.periodEnd
                            ? `${formatDate(payment.periodStart)} → ${formatDate(payment.periodEnd)}`
                            : "—"}
                        </td>
                        <td>{methodLabel(payment.method)}</td>
                        <td className="muted-cell">{payment.recordedByName || "—"}</td>
                        {user?.role === "admin" ? (
                          <td>
                            <button
                              type="button"
                              className="icon-btn icon-btn--small icon-btn--danger"
                              onClick={() => setDeletePaymentId(payment.id)}
                              aria-label={`Delete payment of ${money(payment.amount)}`}
                            >
                              <IconTrash size={15} />
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={<IconReceipt size={20} />}
                title="No payments yet"
                message="Record the first payment using the form beside this card."
              />
            )}
          </section>

          <section className="card glass">
            <header className="card__head">
              <div>
                <h2>Package history</h2>
                <p>Plan changes are kept as an audit trail</p>
              </div>
            </header>
            {history.length ? (
              <ol className="timeline">
                {history.map((change) => (
                  <li key={change.id}>
                    <span className="timeline__dot" />
                    <div className="timeline__body">
                      <strong>
                        {change.oldPackageName || "No package"} <IconArrow size={13} /> {change.newPackageName}
                      </strong>
                      <span>
                        {formatDate(change.changedOn)}
                        {change.changedByName ? ` · ${change.changedByName}` : ""}
                      </span>
                      {change.note ? <p>{change.note}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted-note">No package changes recorded yet.</p>
            )}
          </section>
        </div>

        <aside className="detail-side">
          <section className="card glass" id="collect">
            <header className="card__head">
              <div>
                <h2>Collect payment</h2>
                <p>Posts a receipt and moves the renewal date</p>
              </div>
              <IconWallet size={18} />
            </header>

            <form className="form" onSubmit={onRecordPayment}>
              {paySuccess ? (
                <div className="form-success" role="status">
                  <span className="form-success__icon">
                    <IconCheck size={15} />
                  </span>
                  <div>
                    <strong>Payment recorded</strong>
                    <p>{paySuccess}</p>
                  </div>
                  <button type="button" className="icon-btn icon-btn--small" onClick={() => setPaySuccess(null)} aria-label="Dismiss success message">
                    <IconClose size={14} />
                  </button>
                </div>
              ) : null}
              <FormError>{payError}</FormError>
              <Field label="Amount (₹)" htmlFor="p-amount" error={payFields.amount} required>
                <input
                  id="p-amount"
                  className="input"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  inputMode="decimal"
                  placeholder={String(currentPack?.price ?? 250)}
                  required
                />
              </Field>

              <div className="grid-2 grid-2--tight">
                <Field label="Paid on" htmlFor="p-date" error={payFields.paidOn}>
                  <input
                    id="p-date"
                    className="input"
                    type="date"
                    value={paidOn}
                    onChange={(e) => setPaidOn(e.target.value)}
                  />
                </Field>
                <Field label="Mode" htmlFor="p-method">
                  <select id="p-method" className="select" value={method} onChange={(e) => setMethod(e.target.value)}>
                    {METHODS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="grid-2 grid-2--tight">
                <Field label="Package paid for" htmlFor="p-package" hint="Switching pack? It updates the connection.">
                  <select
                    id="p-package"
                    className="select"
                    value={packageId}
                    onChange={(e) => {
                      setPackageId(e.target.value);
                      const pkg = packageList.find((p) => String(p.id) === e.target.value);
                      if (pkg) setDurationDays(String(pkg.durationDays));
                    }}
                  >
                    <option value="">Keep current</option>
                    {packageList.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.name} — {money(pkg.price)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Days covered" htmlFor="p-days" error={payFields.durationDays}>
                  <input
                    id="p-days"
                    className="input"
                    type="number"
                    min={1}
                    max={3650}
                    value={durationDays}
                    onChange={(e) => setDurationDays(e.target.value)}
                  />
                </Field>
              </div>

              <Field label="Reference" htmlFor="p-ref" hint="UPI reference or receipt number (optional)">
                <input
                  id="p-ref"
                  className="input"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. UPI 4412…"
                />
              </Field>

              <Field label="Note" htmlFor="p-note" hint="Optional">
                <input
                  id="p-note"
                  className="input"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. paid at counter"
                />
              </Field>

              <div className="renewal-projection">
                <span>Renewal will move to</span>
                <strong>{projectedRenewal ? formatDate(projectedRenewal) : "—"}</strong>
              </div>

              <button type="submit" className="btn btn--primary btn--block" disabled={paying}>
                <IconPlus size={16} /> {paying ? "Posting…" : "Post payment"}
              </button>
            </form>
          </section>

          <section className="card glass">
            <header className="card__head">
              <div>
                <h2>Connection notes</h2>
                <p>Saved with the subscriber</p>
              </div>
            </header>
            <p className="note-body">{subscriber.notes || "No notes saved for this connection."}</p>
            <dl className="preview-meta preview-meta--dense">
              <div>
                <dt>Added</dt>
                <dd>{formatDateTime(subscriber.createdAt)}</dd>
              </div>
              <div>
                <dt>Last updated</dt>
                <dd>{formatDateTime(subscriber.updatedAt)}</dd>
              </div>
              <div>
                <dt>Last payment</dt>
                <dd>{formatDate(subscriber.lastPaymentOn)}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>

      <EditSubscriberModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        subscriber={subscriber}
        onSaved={() => {
          setEditOpen(false);
          detail.reload();
        }}
      />

      <ChangePackageModal
        open={packageOpen}
        onClose={() => setPackageOpen(false)}
        subscriberId={subscriber.id}
        currentPackageId={subscriber.packageId}
        packages={packageList}
        onSaved={() => {
          setPackageOpen(false);
          detail.reload();
        }}
      />

      <Modal
        open={deletePaymentId !== null}
        onClose={() => setDeletePaymentId(null)}
        title="Delete this receipt?"
        subtitle="The renewal date will be recalculated from the receipts that remain."
        footer={
          <div className="modal__inline-actions">
            <button type="button" className="btn btn--ghost" onClick={() => setDeletePaymentId(null)}>
              Keep it
            </button>
            <button type="button" className="btn btn--danger" onClick={removePayment} disabled={busyAction}>
              Delete receipt
            </button>
          </div>
        }
      >
        <p className="modal-text">
          This permanently removes the payment record from the ledger. The money total and renewal date change
          immediately.
        </p>
      </Modal>

      <Modal
        open={statusConfirmOpen}
        onClose={() => setStatusConfirmOpen(false)}
        title={subscriber.status === "active" ? `Deactivate ${subscriber.name}?` : `Activate ${subscriber.name}?`}
        subtitle={
          subscriber.status === "active"
            ? "The connection stops counting as active. Receipts are kept."
            : "The connection starts counting as active again with its current renewal date."
        }
        footer={
          <div className="modal__inline-actions">
            <button type="button" className="btn btn--ghost" onClick={() => setStatusConfirmOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={toggleStatus} disabled={busyAction}>
              {subscriber.status === "active" ? "Deactivate connection" : "Activate connection"}
            </button>
          </div>
        }
      >
        <p className="modal-text">
          {subscriber.status === "active"
            ? "You can reactivate at any time, or record a new payment to bring it back automatically."
            : "Renewal reminders will include this connection again."}
        </p>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={`Delete ${subscriber.name}?`}
        subtitle="This removes the connection, all payments and package history."
        footer={
          <div className="modal__inline-actions">
            <button type="button" className="btn btn--ghost" onClick={() => setDeleteOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn--danger" onClick={removeSubscriber} disabled={busyAction}>
              Delete permanently
            </button>
          </div>
        }
      >
        <p className="modal-text">
          Deactivating is usually better — it keeps the payment history. Delete only for records created by
          mistake.
        </p>
      </Modal>
    </div>
  );
}

function EditSubscriberModal({
  open,
  onClose,
  subscriber,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  subscriber: { id: number; name: string; vcNo: string; stbNo: string; mobile: string | null; address: string | null; activationDate: string | null; nextRenewalDate: string | null; notes: string | null };
  onSaved: () => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: subscriber.name,
    vcNo: subscriber.vcNo,
    stbNo: subscriber.stbNo,
    mobile: subscriber.mobile || "",
    address: subscriber.address || "",
    activationDate: subscriber.activationDate || "",
    nextRenewalDate: subscriber.nextRenewalDate || "",
    notes: subscriber.notes || "",
  });
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      name: subscriber.name,
      vcNo: subscriber.vcNo,
      stbNo: subscriber.stbNo,
      mobile: subscriber.mobile || "",
      address: subscriber.address || "",
      activationDate: subscriber.activationDate || "",
      nextRenewalDate: subscriber.nextRenewalDate || "",
      notes: subscriber.notes || "",
    });
    setError("");
    setFields({});
  }, [open, subscriber]);

  const set = (key: keyof typeof form) => (event: ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFields({});
    try {
      await api.subscribers.update(subscriber.id, {
        ...form,
        nextRenewalDate: form.nextRenewalDate || undefined,
        activationDate: form.activationDate || undefined,
      });
      toast({ title: "Connection updated", message: "Details saved to the ledger." });
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields || {});
      } else setError("Could not update the connection.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Edit connection" subtitle="STB, VC and billing details." wide>
      <form className="form" onSubmit={submit}>
        <FormError>{error}</FormError>
        <div className="grid-2">
          <Field label="Name" htmlFor="e-name" error={fields.name} required>
            <input id="e-name" className="input" value={form.name} onChange={set("name")} required />
          </Field>
          <Field label="Mobile" htmlFor="e-mobile" error={fields.mobile}>
            <input id="e-mobile" className="input" value={form.mobile} onChange={set("mobile")} />
          </Field>
          <Field label="VC number" htmlFor="e-vc" error={fields.vcNo} required>
            <input id="e-vc" className="input mono" value={form.vcNo} onChange={set("vcNo")} required />
          </Field>
          <Field label="STB number" htmlFor="e-stb" error={fields.stbNo} required>
            <input id="e-stb" className="input mono" value={form.stbNo} onChange={set("stbNo")} required />
          </Field>
          <Field label="Activation date" htmlFor="e-activation" error={fields.activationDate}>
            <input id="e-activation" className="input" type="date" value={form.activationDate} onChange={set("activationDate")} />
          </Field>
          <Field label="Next renewal" htmlFor="e-renewal" error={fields.nextRenewalDate}>
            <input id="e-renewal" className="input" type="date" value={form.nextRenewalDate} onChange={set("nextRenewalDate")} />
          </Field>
          <Field label="Address" htmlFor="e-address" error={fields.address} className="span-2">
            <input id="e-address" className="input" value={form.address} onChange={set("address")} />
          </Field>
          <Field label="Notes" htmlFor="e-notes" error={fields.notes} className="span-2">
            <input id="e-notes" className="input" value={form.notes} onChange={set("notes")} />
          </Field>
        </div>
        <div className="modal__inline-actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ChangePackageModal({
  open,
  onClose,
  subscriberId,
  currentPackageId,
  packages,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  subscriberId: number;
  currentPackageId: number | null;
  packages: { id: number; name: string; price: number; durationDays: number }[];
  onSaved: () => void;
}) {
  const toast = useToast();
  const [packageId, setPackageId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPackageId("");
    setNote("");
    setError("");
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!packageId) {
      setError("Choose the package the customer is moving to.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { subscriber } = await api.subscribers.changePackage(subscriberId, Number(packageId), note);
      toast({ title: "Package changed", message: `Now on ${subscriber.packageName}.` });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the package.");
    } finally {
      setBusy(false);
    }
  };

  const selected = packages.find((p) => String(p.id) === packageId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Change package"
      subtitle="The old plan is kept in the history; the renewal date is not changed."
    >
      <form className="form" onSubmit={submit}>
        <FormError>{error}</FormError>
        <Field label="New package" htmlFor="cp-package" required>
          <select id="cp-package" className="select" value={packageId} onChange={(e) => setPackageId(e.target.value)}>
            <option value="">Select a package</option>
            {packages
              .filter((pkg) => pkg.id !== currentPackageId)
              .map((pkg) => (
                <option key={pkg.id} value={pkg.id}>
                  {pkg.name} — {money(pkg.price)} / {pkg.durationDays}d
                </option>
              ))}
          </select>
        </Field>
        <Field label="Reason / note" htmlFor="cp-note" hint="Optional — helps the next person understand why.">
          <input id="cp-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. customer upgraded for cricket season" />
        </Field>
        {selected ? (
          <div className="renewal-projection">
            <span>New pack price</span>
            <strong>
              {money(selected.price)} · {selected.durationDays} days
            </strong>
          </div>
        ) : null}
        <div className="modal__inline-actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? "Saving…" : "Apply package"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { useAuth, useToast } from "../App";
import { Avatar, EmptyState, Pagination } from "../components/Bits";
import CopyButton from "../components/CopyButton";
import { Field, FormError } from "../components/Form";
import Modal from "../components/Modal";
import {
  IconAlert,
  IconCalendar,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconPlus,
  IconReceipt,
  IconSearch,
  IconTrash,
  IconWallet,
} from "../components/Icons";
import { formatDate, money, todayIso } from "../format";
import { useApi, useDebounced, useDocumentTitle } from "../hooks";
import type { Subscriber } from "../types";

const PAGE_SIZE = 15;

const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "bank", label: "Bank transfer" },
  { value: "other", label: "Other" },
];

const methodLabel = (value: string) => METHODS.find((m) => m.value === value)?.label || value;

export default function Payments() {
  useDocumentTitle("Payments");
  const toast = useToast();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();

  const packages = useApi(() => api.packages.list(), []);
  const subscriberOptions = useApi(() => api.subscribers.list({ pageSize: 200, status: "all", sort: "name" }), []);

  const [subscriberId, setSubscriberId] = useState<number | null>(null);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayIso());
  const [packageId, setPackageId] = useState("");
  const [durationDays, setDurationDays] = useState("");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [applyPackage, setApplyPackage] = useState(true);
  const [advanceRenewal, setAdvanceRenewal] = useState(true);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const debouncedSearch = useDebounced(search, 300);
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const receipts = useApi(
    () => api.payments.list({ page, pageSize: PAGE_SIZE, search: debouncedSearch, from, to }),
    [page, debouncedSearch, from, to],
  );

  const selected = subscriberOptions.data?.items.find((s) => s.id === subscriberId) || null;
  const packageList = packages.data?.items ?? [];

  // Preselect when arriving from another page: /payments?subscriberId=3
  useEffect(() => {
    const preset = Number(searchParams.get("subscriberId"));
    if (Number.isInteger(preset) && preset > 0) setSubscriberId(preset);
  }, [searchParams]);

  useEffect(() => {
    if (!selected) return;
    setPackageId(selected.packageId ? String(selected.packageId) : "");
    const pack = packageList.find((p) => p.id === selected.packageId);
    setDurationDays(String(pack?.durationDays ?? 30));
    setAmount((current) => (current === "" ? String(pack?.price ?? "") : current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, packages.data]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!subscriberId) {
      setError("Choose the subscriber this payment belongs to.");
      return;
    }
    setBusy(true);
    setError("");
    setFields({});
    try {
      const result = await api.payments.create({
        subscriberId,
        amount,
        paidOn,
        packageId: packageId ? Number(packageId) : null,
        method,
        reference,
        note,
        durationDays: Number(durationDays) || undefined,
        applyPackage,
        advanceRenewal,
      });
      toast({
        title: `${money(result.payment.amount)} from ${result.payment.subscriberName}`,
        message: result.nextRenewalDate
          ? `Renewal is now ${formatDate(result.nextRenewalDate)}${result.reactivated ? " · reactivated" : ""}.`
          : "Receipt posted.",
      });
      setSuccess(
        `${money(result.payment.amount)} posted for ${result.payment.subscriberName}` +
          (result.nextRenewalDate ? ` · renewal now ${formatDate(result.nextRenewalDate)}` : ""),
      );
      setAmount("");
      setReference("");
      setNote("");
      receipts.reload();
      subscriberOptions.reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields || {});
      } else {
        setError("Could not record the payment.");
      }
    } finally {
      setBusy(false);
    }
  };

  const removeReceipt = async () => {
    if (!deleteId) return;
    try {
      await api.payments.remove(deleteId);
      toast({ title: "Receipt deleted", message: "Renewal date recalculated.", tone: "info" });
      setDeleteId(null);
      receipts.reload();
    } catch (err) {
      toast({ title: "Could not delete receipt", message: err instanceof Error ? err.message : undefined, tone: "error" });
    }
  };

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Collections</p>
          <h1>Record a payment</h1>
          <p className="page__sub">
            Post money received and keep renewals, packages and receipts in sync.
          </p>
        </div>
        <div className="page__actions">
          <Link to="/subscribers/new" className="btn btn--ghost">
            <IconPlus size={16} /> New connection
          </Link>
        </div>
      </header>

      <div className="payment-layout">
        <form className="card glass form-card" onSubmit={submit}>
          {success ? (
            <div className="form-success" role="status">
              <span className="form-success__icon">
                <IconCheck size={15} />
              </span>
              <div>
                <strong>Receipt posted</strong>
                <p>{success}</p>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn--small"
                onClick={() => setSuccess(null)}
                aria-label="Dismiss success message"
              >
                <IconClose size={14} />
              </button>
            </div>
          ) : null}
          <FormError>{error}</FormError>

          <div className="form-section__head form-section__head--loose">
            <span className="form-section__icon">
              <IconWallet size={16} />
            </span>
            <div>
              <h2>Who is paying?</h2>
              <p>Search by name, VC or STB number.</p>
            </div>
          </div>

          <SubscriberPicker
            options={subscriberOptions.data?.items ?? []}
            value={subscriberId}
            onChange={(id) => {
              setSubscriberId(id);
              setAmount("");
            }}
          />

          {selected ? (
            <div className="selected-strip">
              <Avatar name={selected.name} size="sm" />
              <div>
                <strong>{selected.name}</strong>
                <span>
                  VC {selected.vcNo} · STB {selected.stbNo} · {selected.packageName || "no package"}
                </span>
              </div>
              <div className="selected-strip__due">
                <span>Next renewal</span>
                <strong>{formatDate(selected.nextRenewalDate)}</strong>
              </div>
            </div>
          ) : null}

          <div className="grid-2">
            <Field label="Amount received (₹)" htmlFor="pay-amount" error={fields.amount} required>
              <input
                id="pay-amount"
                className="input"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                placeholder={selected?.packagePrice ? String(selected.packagePrice) : "250"}
                required
              />
            </Field>
            <Field label="Paid on" htmlFor="pay-date" error={fields.paidOn} required>
              <div className="input-with-addon">
                <input
                  id="pay-date"
                  className="input"
                  type="date"
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                />
                <span className="input-addon">
                  <IconCalendar size={15} />
                </span>
              </div>
            </Field>
          </div>

          <div className="grid-2">
            <Field
              label="Package paid for"
              htmlFor="pay-package"
              error={fields.packageId}
              hint={applyPackage ? "The connection switches to this pack." : "Tracks the pack without switching."}
            >
              <select
                id="pay-package"
                className="select"
                value={packageId}
                onChange={(e) => {
                  setPackageId(e.target.value);
                  const pack = packageList.find((p) => String(p.id) === e.target.value);
                  if (pack) setDurationDays(String(pack.durationDays));
                }}
              >
                <option value="">Use current package</option>
                {packageList.map((pkg) => (
                  <option key={pkg.id} value={pkg.id}>
                    {pkg.name} — {money(pkg.price)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Days covered" htmlFor="pay-days" error={fields.durationDays} hint="Defaults to the package duration.">
              <input
                id="pay-days"
                className="input"
                type="number"
                min={1}
                max={3650}
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid-2">
            <Field label="Payment mode" htmlFor="pay-method">
              <select id="pay-method" className="select" value={method} onChange={(e) => setMethod(e.target.value)}>
                {METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reference" htmlFor="pay-ref" hint="UPI reference or receipt number">
              <input
                id="pay-ref"
                className="input"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Optional"
              />
            </Field>
          </div>

          <Field label="Note" htmlFor="pay-note" hint="Optional, shown in the payment history.">
            <input
              id="pay-note"
              className="input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. renewal paid at counter"
            />
          </Field>

          <div className="toggle-grid">
            <label className="switch-row switch-row--compact">
              <input type="checkbox" checked={advanceRenewal} onChange={(e) => setAdvanceRenewal(e.target.checked)} />
              <span className="switch" aria-hidden="true" />
              <span className="switch-row__text">
                <strong>Advance renewal date</strong>
                <small>Extends from the later of today or the current due date.</small>
              </span>
            </label>
            <label className="switch-row switch-row--compact">
              <input type="checkbox" checked={applyPackage} onChange={(e) => setApplyPackage(e.target.checked)} />
              <span className="switch" aria-hidden="true" />
              <span className="switch-row__text">
                <strong>Switch package</strong>
                <small>Also updates the connection's active pack.</small>
              </span>
            </label>
          </div>

          <button type="submit" className="btn btn--primary btn--block btn--lg" disabled={busy}>
            {busy ? (
              <>
                <span className="spinner spinner--sm" aria-hidden="true" /> Posting receipt…
              </>
            ) : (
              "Post payment"
            )}
          </button>
        </form>

        <aside className="card glass payment-summary">
          <header className="card__head">
            <div>
              <h2>What will happen</h2>
              <p>Checks before you post</p>
            </div>
          </header>
          <ul className="receipt-preview">
            <li>
              <span>Subscriber</span>
              <strong>{selected?.name || "Not selected"}</strong>
            </li>
            <li>
              <span>Amount</span>
              <strong>{amount ? money(Number(amount.replace(/[₹,\s]/g, "")) || 0) : "—"}</strong>
            </li>
            <li>
              <span>Package</span>
              <strong>
                {packageId
                  ? packageList.find((p) => String(p.id) === packageId)?.name
                  : selected?.packageName || "—"}
              </strong>
            </li>
            <li>
              <span>Days</span>
              <strong>{durationDays || "—"}</strong>
            </li>
            <li>
              <span>Renewal</span>
              <strong>{advanceRenewal ? "Moves forward" : "Unchanged"}</strong>
            </li>
            <li>
              <span>Status</span>
              <strong>{advanceRenewal ? "Marked activated" : selected?.status === "active" ? "Activated" : "Deactivated"}</strong>
            </li>
          </ul>
          <div className="tip">
            <span className="tip__icon">
              <IconAlert size={15} />
            </span>
            <p>
              Only post money you have actually received. Deleting a receipt recalculates the renewal date from
              the receipts that remain.
            </p>
          </div>
          {selected ? (
            <Link to={`/subscribers/${selected.id}`} className="preview-link">
              Open {selected.name}'s ledger <IconChevronRight size={14} />
            </Link>
          ) : null}
        </aside>
      </div>

      <section className="card glass table-card">
        <header className="card__head card__head--wrap">
          <div>
            <h2>Receipts</h2>
            <p>
              {receipts.data ? `${receipts.data.total} receipts · ${money(receipts.data.totalAmount)} collected` : "Loading receipts…"}
            </p>
          </div>
          <div className="table-tools">
            <label className="search-box">
              <IconSearch size={16} />
              <input
                type="search"
                placeholder="Search subscriber or reference…"
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
                aria-label="Search receipts"
              />
            </label>
            <label className="date-filter">
              <span>From</span>
              <input
                className="input input--compact"
                type="date"
                value={from}
                onChange={(e) => {
                  setPage(1);
                  setFrom(e.target.value);
                }}
                aria-label="From date"
              />
            </label>
            <label className="date-filter">
              <span>To</span>
              <input
                className="input input--compact"
                type="date"
                value={to}
                onChange={(e) => {
                  setPage(1);
                  setTo(e.target.value);
                }}
                aria-label="To date"
              />
            </label>
          </div>
        </header>

        {receipts.data?.items.length ? (
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Subscriber</th>
                  <th>Package</th>
                  <th className="th-right">Amount</th>
                  <th>Covered</th>
                  <th>Mode</th>
                  <th>Reference</th>
                  <th>Taken by</th>
                  {user?.role === "admin" ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {receipts.data.items.map((payment) => (
                  <tr key={payment.id}>
                    <td>{formatDate(payment.paidOn)}</td>
                    <td>
                      <div className="person person--tight">
                        <Avatar name={payment.subscriberName || "?"} size="sm" />
                        <div className="person__text">
                          <Link to={`/subscribers/${payment.subscriberId}`} className="person__name">
                            {payment.subscriberName}
                          </Link>
                          <span className="person__meta mono">{payment.vcNo}</span>
                        </div>
                      </div>
                    </td>
                    <td>{payment.packageName || "—"}</td>
                    <td className="td-right">
                      <strong>{money(payment.amount)}</strong>
                      {payment.note ? <span className="paid-count">{payment.note}</span> : null}
                    </td>
                    <td className="muted-cell">
                      {payment.periodStart && payment.periodEnd
                        ? `${formatDate(payment.periodStart)} → ${formatDate(payment.periodEnd)}`
                        : "—"}
                    </td>
                    <td>{methodLabel(payment.method)}</td>
                    <td className="muted-cell">
                      {payment.reference ? (
                        <span className="copy-cell">
                          <span>{payment.reference}</span>
                          <CopyButton text={payment.reference} ariaLabel={`Copy reference ${payment.reference}`} small />
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="muted-cell">{payment.recordedByName || "—"}</td>
                    {user?.role === "admin" ? (
                      <td>
                        <button
                          type="button"
                          className="icon-btn icon-btn--small icon-btn--danger"
                          onClick={() => setDeleteId(payment.id)}
                          aria-label={`Delete receipt of ${money(payment.amount)}`}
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
            title={receipts.loading ? "Loading receipts…" : "No receipts found"}
            message={
              receipts.loading
                ? "One moment."
                : search || from || to
                  ? "Try a different search or date range."
                  : "Post your first payment above and it will appear here."
            }
          />
        )}

        <footer className="table-card__foot">
          <Pagination page={page} pageSize={PAGE_SIZE} total={receipts.data?.total ?? 0} onPage={setPage} />
          {receipts.data ? (
            <span className="table-total">
              Filtered total: <strong>{money(receipts.data.totalAmount)}</strong>
            </span>
          ) : null}
        </footer>
      </section>

      <Modal
        open={deleteId !== null}
        onClose={() => setDeleteId(null)}
        title="Delete this receipt?"
        subtitle="The subscriber's renewal date will be recalculated."
        footer={
          <div className="modal__inline-actions">
            <button type="button" className="btn btn--ghost" onClick={() => setDeleteId(null)}>
              Keep it
            </button>
            <button type="button" className="btn btn--danger" onClick={removeReceipt}>
              Delete receipt
            </button>
          </div>
        }
      >
        <p className="modal-text">This cannot be undone. The money and audit entries are removed from the ledger.</p>
      </Modal>

      <Link to="/" className="back-link back-link--bottom">
        <IconChevronLeft size={14} /> Back to dashboard
      </Link>
    </div>
  );
}

function SubscriberPicker({
  options,
  value,
  onChange,
}: {
  options: Subscriber[];
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.id === value) || null;

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return options.slice(0, 40);
    return options
      .filter(
        (option) =>
          option.name.toLowerCase().includes(term) ||
          option.vcNo.toLowerCase().includes(term) ||
          option.stbNo.toLowerCase().includes(term) ||
          (option.mobile || "").includes(term),
      )
      .slice(0, 40);
  }, [options, query]);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const choose = (option: Subscriber) => {
    onChange(option.id);
    setQuery("");
    setOpen(false);
  };

  return (
    <div className="combo" ref={wrapRef}>
      <label className="field__label" htmlFor="subscriber-search">
        Subscriber <span className="field__required">*</span>
      </label>
      <div className="combo__control">
        <IconSearch size={16} />
        <input
          id="subscriber-search"
          className="combo__input"
          role="combobox"
          aria-expanded={open}
          aria-controls="subscriber-list"
          aria-autocomplete="list"
          placeholder={selected ? `${selected.name} · ${selected.vcNo}` : "Search name, VC, STB or mobile…"}
          value={open ? query : ""}
          onFocus={() => {
            setOpen(true);
            setHighlight(0);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setHighlight(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setHighlight((h) => Math.min(filtered.length - 1, h + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setHighlight((h) => Math.max(0, h - 1));
            } else if (event.key === "Enter" && open && filtered[highlight]) {
              event.preventDefault();
              choose(filtered[highlight]);
            } else if (event.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {selected ? (
          <button type="button" className="combo__clear" onClick={() => onChange(null)} aria-label="Clear selection">
            Clear
          </button>
        ) : null}
      </div>

      {open ? (
        <ul className="combo__list" role="listbox" id="subscriber-list">
          {filtered.length === 0 ? <li className="combo__empty">No subscribers match “{query}”.</li> : null}
          {filtered.map((option, index) => (
            <li key={option.id}>
              <button
                type="button"
                role="option"
                aria-selected={option.id === value}
                className={`combo__option ${index === highlight ? "is-highlight" : ""} ${
                  option.id === value ? "is-selected" : ""
                }`}
                onMouseEnter={() => setHighlight(index)}
                onClick={() => choose(option)}
              >
                <Avatar name={option.name} size="sm" />
                <span className="combo__option-text">
                  <strong>{option.name}</strong>
                  <span>
                    VC {option.vcNo} · {option.packageName || "no pack"} ·{" "}
                    {option.nextRenewalDate ? `due ${formatDate(option.nextRenewalDate)}` : "no renewal"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

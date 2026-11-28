import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api";
import type { SubscriberInput } from "../api";
import { useToast } from "../App";
import { Avatar } from "../components/Bits";
import CopyButton from "../components/CopyButton";
import { Field, FormError } from "../components/Form";
import {
  IconArrow,
  IconCalendar,
  IconCheck,
  IconChevronLeft,
  IconPackage,
  IconSparkle,
  IconTv,
  IconWallet,
} from "../components/Icons";
import { addDaysIso, formatDate, money, todayIso } from "../format";
import { useApi, useDocumentTitle } from "../hooks";
import type { Package, Subscriber } from "../types";

const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "bank", label: "Bank transfer" },
  { value: "other", label: "Other" },
];

export default function AddSubscriber() {
  useDocumentTitle("Add connection");
  const toast = useToast();
  const packages = useApi(() => api.packages.list(), []);
  const [created, setCreated] = useState<Subscriber | null>(null);

  const [name, setName] = useState("");
  const [vcNo, setVcNo] = useState("");
  const [stbNo, setStbNo] = useState("");
  const [mobile, setMobile] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [packageId, setPackageId] = useState("");
  const [activationDate, setActivationDate] = useState(todayIso());
  const [nextRenewalDate, setNextRenewalDate] = useState("");
  const [renewalTouched, setRenewalTouched] = useState(false);
  const [collectOpening, setCollectOpening] = useState(true);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const packageList = packages.data?.items ?? [];
  const selectedPackage = packageList.find((pkg) => String(pkg.id) === packageId) || null;

  const renewalPlan = useMemo(() => {
    if (!selectedPackage) return null;
    return addDaysIso(activationDate || todayIso(), selectedPackage.durationDays);
  }, [selectedPackage, activationDate]);

  useEffect(() => {
    if (!renewalTouched) setNextRenewalDate(renewalPlan || "");
  }, [renewalPlan, renewalTouched]);

  useEffect(() => {
    if (!selectedPackage) return;
    setAmount((current) => (current === "" ? String(selectedPackage.price) : current));
  }, [selectedPackage]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setFields({});
    setBusy(true);
    try {
      const payload: SubscriberInput = {
        name,
        vcNo,
        stbNo,
        mobile,
        address,
        notes,
        packageId: packageId ? Number(packageId) : null,
        activationDate,
        nextRenewalDate: nextRenewalDate || undefined,
        initialPayment:
          collectOpening && amount
            ? { amount, method, reference, paidOn: activationDate }
            : null,
      };
      const { subscriber } = await api.subscribers.create(payload);
      toast({
        title: `${subscriber.name} added`,
        message: subscriber.nextRenewalDate
          ? `Renewal set for ${formatDate(subscriber.nextRenewalDate)}.`
          : "Connection saved without a renewal date.",
      });
      setCreated(subscriber);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields || {});
      } else {
        setError("Could not save the connection.");
      }
      window.scrollTo({ top: 0 });
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <div className="page">
        <section className="card glass success-card">
          <span className="success-card__badge">
            <IconCheck size={26} />
          </span>
          <p className="eyebrow">Saved to the ledger</p>
          <h1>{created.name} is connected</h1>
          <p className="page__sub">
            The subscriber, set-top box and opening payment are now in the ledger.
            {created.nextRenewalDate ? ` Renewal is scheduled for ${formatDate(created.nextRenewalDate)}.` : ""}
          </p>
          <dl className="success-card__meta">
            <div>
              <dt>VC no</dt>
              <dd>
                <span className="mono">{created.vcNo}</span>
                <CopyButton text={created.vcNo} ariaLabel="Copy VC number" small />
              </dd>
            </div>
            <div>
              <dt>STB no</dt>
              <dd>
                <span className="mono">{created.stbNo}</span>
                <CopyButton text={created.stbNo} ariaLabel="Copy STB number" small />
              </dd>
            </div>
            <div>
              <dt>Package</dt>
              <dd>{created.packageName || "No package"}</dd>
            </div>
            <div>
              <dt>Renewal</dt>
              <dd>{formatDate(created.nextRenewalDate)}</dd>
            </div>
          </dl>
          <div className="success-card__actions">
            <Link to={`/subscribers/${created.id}`} className="btn btn--primary">
              Open {created.name.split(" ")[0]}'s ledger <IconArrow size={15} />
            </Link>
            <Link to={`/payments?subscriberId=${created.id}`} className="btn btn--ghost">
              <IconWallet size={16} /> Record another payment
            </Link>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setCreated(null);
                setName("");
                setVcNo("");
                setStbNo("");
                setMobile("");
                setAddress("");
                setNotes("");
                setPackageId("");
                setNextRenewalDate("");
                setRenewalTouched(false);
                setAmount("");
                setReference("");
                setActivationDate(todayIso());
              }}
            >
              Add another connection
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <Link to="/" className="back-link">
            <IconChevronLeft size={14} /> Dashboard
          </Link>
          <h1>Add a connection</h1>
          <p className="page__sub">
            Capture the subscriber, the set-top box and the first payment in one go.
          </p>
        </div>
        <div className="page__actions">
          <Link to="/payments" className="btn btn--ghost">
            <IconWallet size={16} /> Record a payment instead
          </Link>
        </div>
      </header>

      <div className="form-layout">
        <form className="card glass form-card" onSubmit={submit} noValidate>
          <FormError>{error}</FormError>

          <section className="form-section">
            <div className="form-section__head">
              <span className="form-section__icon">
                <IconSparkle size={16} />
              </span>
              <div>
                <h2>Subscriber details</h2>
                <p>The person on the connection.</p>
              </div>
            </div>
            <div className="grid-2">
              <Field label="Subscriber name" htmlFor="f-name" error={fields.name} required>
                <input
                  id="f-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Ramesh Kumar"
                  autoFocus
                  required
                />
              </Field>
              <Field label="Mobile number" htmlFor="f-mobile" error={fields.mobile} hint="Used for renewal reminders.">
                <input
                  id="f-mobile"
                  className="input"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="10-digit mobile"
                  inputMode="tel"
                />
              </Field>
              <Field
                label="Address"
                htmlFor="f-address"
                error={fields.address}
                className="span-2"
                hint="Optional, but useful for installation visits."
              >
                <input
                  id="f-address"
                  className="input"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House / street / area"
                />
              </Field>
            </div>
          </section>

          <section className="form-section">
            <div className="form-section__head">
              <span className="form-section__icon">
                <IconTv size={16} />
              </span>
              <div>
                <h2>Connection identifiers</h2>
                <p>VC and STB numbers must be unique in the ledger.</p>
              </div>
            </div>
            <div className="grid-2">
              <Field label="VC number" htmlFor="f-vc" error={fields.vcNo} required>
                <input
                  id="f-vc"
                  className="input mono"
                  value={vcNo}
                  onChange={(e) => setVcNo(e.target.value)}
                  placeholder="VC-10231"
                  required
                />
              </Field>
              <Field label="STB number" htmlFor="f-stb" error={fields.stbNo} required>
                <input
                  id="f-stb"
                  className="input mono"
                  value={stbNo}
                  onChange={(e) => setStbNo(e.target.value)}
                  placeholder="STB-8890123"
                  required
                />
              </Field>
              <Field label="Activation date" htmlFor="f-activation" error={fields.activationDate}>
                <input
                  id="f-activation"
                  className="input"
                  type="date"
                  value={activationDate}
                  onChange={(e) => setActivationDate(e.target.value)}
                />
              </Field>
              <Field
                label="Internal notes"
                htmlFor="f-notes"
                error={fields.notes}
                hint="Anything the next person at the counter should know."
              >
                <input
                  id="f-notes"
                  className="input"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. second connection for the same family"
                />
              </Field>
            </div>
          </section>

          <section className="form-section">
            <div className="form-section__head">
              <span className="form-section__icon">
                <IconPackage size={16} />
              </span>
              <div>
                <h2>Package &amp; renewal</h2>
                <p>Choosing a pack pre-fills the next renewal date.</p>
              </div>
            </div>

            <div className="grid-2">
              <Field label="Package" htmlFor="f-package" error={fields.packageId} hint="You can change this later from the connection page.">
                <select
                  id="f-package"
                  className="select"
                  value={packageId}
                  onChange={(e) => {
                    setPackageId(e.target.value);
                    setRenewalTouched(false);
                    setAmount("");
                  }}
                >
                  <option value="">No package yet</option>
                  {packageList.map((pkg: Package) => (
                    <option key={pkg.id} value={pkg.id}>
                      {pkg.name} — {money(pkg.price)} / {pkg.durationDays}d
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Next renewal date"
                htmlFor="f-renewal"
                error={fields.nextRenewalDate}
                hint={
                  renewalPlan && !renewalTouched
                    ? `Auto-calculated from the pack (${formatDate(renewalPlan)}).`
                    : "Leave blank to keep it unscheduled."
                }
              >
                <div className="input-with-addon">
                  <input
                    id="f-renewal"
                    className="input"
                    type="date"
                    value={nextRenewalDate}
                    onChange={(e) => {
                      setRenewalTouched(true);
                      setNextRenewalDate(e.target.value);
                    }}
                  />
                  <span className="input-addon">
                    <IconCalendar size={15} />
                  </span>
                </div>
              </Field>
            </div>

            <div className={`opening ${collectOpening ? "is-open" : ""}`}>
              <label className="switch-row">
                <input
                  type="checkbox"
                  checked={collectOpening}
                  onChange={(e) => setCollectOpening(e.target.checked)}
                />
                <span className="switch" aria-hidden="true" />
                <span className="switch-row__text">
                  <strong>Collect an opening payment</strong>
                  <small>Posted to the ledger with this connection.</small>
                </span>
              </label>

              {collectOpening ? (
                <div className="grid-3 opening__fields">
                  <Field label="Amount received (₹)" htmlFor="f-amount" error={fields["initialPayment.amount"]}>
                    <input
                      id="f-amount"
                      className="input"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      inputMode="decimal"
                      placeholder="250"
                    />
                  </Field>
                  <Field label="Payment mode" htmlFor="f-method">
                    <select id="f-method" className="select" value={method} onChange={(e) => setMethod(e.target.value)}>
                      {METHODS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Reference / receipt no." htmlFor="f-reference" hint="Optional">
                    <input
                      id="f-reference"
                      className="input"
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      placeholder="UPI ref, receipt no."
                    />
                  </Field>
                </div>
              ) : null}
            </div>
          </section>

          <div className="form-actions">
            <Link to="/" className="btn btn--ghost">
              Cancel
            </Link>
            <button type="submit" className="btn btn--primary btn--lg" disabled={busy}>
              {busy ? (
                <>
                  <span className="spinner spinner--sm" aria-hidden="true" /> Saving connection…
                </>
              ) : (
                "Save connection"
              )}
            </button>
          </div>
        </form>

        <aside className="card glass preview-card">
          <header className="card__head">
            <div>
              <h2>Live preview</h2>
              <p>How the row will look in the ledger</p>
            </div>
          </header>

          <div className="preview-person">
            <Avatar name={name || "New connection"} />
            <div>
              <strong>{name || "Subscriber name"}</strong>
              <span>{mobile || "Mobile not added"}</span>
            </div>
          </div>

          <dl className="preview-meta">
            <div>
              <dt>VC no</dt>
              <dd className="mono">{vcNo || "—"}</dd>
            </div>
            <div>
              <dt>STB no</dt>
              <dd className="mono">{stbNo || "—"}</dd>
            </div>
            <div>
              <dt>Package</dt>
              <dd>{selectedPackage ? selectedPackage.name : "—"}</dd>
            </div>
            <div>
              <dt>Renewal</dt>
              <dd>{nextRenewalDate ? formatDate(nextRenewalDate) : "Not scheduled"}</dd>
            </div>
            <div>
              <dt>Pack price</dt>
              <dd>{selectedPackage ? money(selectedPackage.price) : "—"}</dd>
            </div>
            <div>
              <dt>Opening payment</dt>
              <dd>{collectOpening && amount ? money(Number(amount) || 0) : "None"}</dd>
            </div>
          </dl>

          <div className="tip">
            <span className="tip__icon">
              <IconCheck size={15} />
            </span>
            <p>
              Payments move the renewal date forward from the <em>later</em> of today or the current due date, so
              early renewals never lose days.
            </p>
          </div>

          <Link to="/packages" className="preview-link">
            Need a new pack? Manage the catalog <IconArrow size={14} />
          </Link>
        </aside>
      </div>
    </div>
  );
}

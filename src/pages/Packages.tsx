import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api";
import { useToast } from "../App";
import { EmptyState } from "../components/Bits";
import { Field, FormError } from "../components/Form";
import Modal from "../components/Modal";
import {
  IconArrow,
  IconCheck,
  IconEdit,
  IconPackage,
  IconPlus,
  IconTrash,
  IconUsers,
} from "../components/Icons";
import { money } from "../format";
import { useApi, useDocumentTitle } from "../hooks";
import type { Package } from "../types";

type Draft = {
  name: string;
  price: string;
  durationDays: string;
  channels: string;
  description: string;
  isActive: boolean;
};

const emptyDraft: Draft = {
  name: "",
  price: "",
  durationDays: "30",
  channels: "",
  description: "",
  isActive: true,
};

export default function Packages() {
  useDocumentTitle("Packages");
  const toast = useToast();
  const packages = useApi(() => api.packages.list(), []);

  const [editing, setEditing] = useState<Package | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Package | null>(null);
  const [busy, setBusy] = useState(false);

  const items = packages.data?.items ?? [];
  const active = items.filter((pkg) => pkg.isActive).length;
  const connected = items.reduce((sum, pkg) => sum + (pkg.subscriberCount ?? 0), 0);

  const removePackage = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.packages.remove(deleteTarget.id);
      toast({ title: "Package deleted", message: `${deleteTarget.name} removed from the catalog.`, tone: "info" });
      setDeleteTarget(null);
      packages.reload();
    } catch (err) {
      toast({
        title: "Could not delete package",
        message: err instanceof Error ? err.message : undefined,
        tone: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Catalog</p>
          <h1>Packages</h1>
          <p className="page__sub">
            {items.length} packs · {active} active · {connected} connections assigned
          </p>
        </div>
        <div className="page__actions">
          <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
            <IconPlus size={16} /> New package
          </button>
        </div>
      </header>

      {packages.error ? (
        <div className="card glass">
          <p className="inline-error">{packages.error}</p>
        </div>
      ) : null}

      {items.length ? (
        <div className="package-grid">
          {items.map((pkg) => (
            <article key={pkg.id} className={`package-card glass ${pkg.isActive ? "" : "is-inactive"}`}>
              <header className="package-card__head">
                <span className="package-card__icon">
                  <IconPackage size={18} />
                </span>
                <span className={`pill ${pkg.isActive ? "pill--good" : "pill--muted"}`}>
                  {pkg.isActive ? "Active" : "Inactive"}
                </span>
              </header>
              <h2>{pkg.name}</h2>
              <p className="package-card__price">
                {money(pkg.price)}
                <span>/ {pkg.durationDays} days</span>
              </p>
              <ul className="package-card__meta">
                <li>
                  <IconUsers size={14} /> {pkg.subscriberCount ?? 0} connections
                </li>
                <li>
                  <IconCheck size={14} /> {pkg.channels ? `${pkg.channels} channels` : "Channel count not set"}
                </li>
              </ul>
              {pkg.description ? <p className="package-card__desc">{pkg.description}</p> : null}
              <footer className="package-card__foot">
                <button type="button" className="btn btn--ghost btn--small" onClick={() => setEditing(pkg)}>
                  <IconEdit size={15} /> Edit
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--small icon-btn--danger"
                  onClick={() => setDeleteTarget(pkg)}
                  aria-label={`Delete ${pkg.name}`}
                >
                  <IconTrash size={15} />
                </button>
              </footer>
            </article>
          ))}
        </div>
      ) : packages.loading ? (
        <div className="package-grid">
          {[0, 1, 2].map((i) => (
            <div className="package-card glass" key={i}>
              <span className="skeleton skeleton--lg" />
            </div>
          ))}
        </div>
      ) : (
        <div className="card glass">
          <EmptyState
            icon={<IconPackage size={22} />}
            title="No packages yet"
            message="Create a pack so connections can be assigned a price and renewal cycle."
            action={
              <button type="button" className="btn btn--primary btn--small" onClick={() => setCreating(true)}>
                <IconPlus size={16} /> New package
              </button>
            }
          />
        </div>
      )}

      <div className="tip tip--wide">
        <span className="tip__icon">
          <IconArrow size={15} />
        </span>
        <p>
          Changing a pack price here only affects future payments — it never rewrites receipts already posted.
          <Link to="/subscribers/new" className="tip__link"> Add a connection</Link> to assign a pack right away.
        </p>
      </div>

      <PackageFormModal
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={() => {
          setCreating(false);
          packages.reload();
        }}
      />

      <PackageFormModal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        initial={editing}
        onSaved={() => {
          setEditing(null);
          packages.reload();
        }}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Delete ${deleteTarget?.name ?? "package"}?`}
        subtitle="Only packages with no connections can be deleted."
        footer={
          <div className="modal__inline-actions">
            <button type="button" className="btn btn--ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn--danger" onClick={removePackage} disabled={busy}>
              Delete package
            </button>
          </div>
        }
      >
        <p className="modal-text">
          {deleteTarget?.subscriberCount
            ? `${deleteTarget.subscriberCount} connection(s) still use this pack. Move them first, or mark the pack inactive.`
            : "This removes the pack from the catalog. Past payments keep their package name only if the pack still exists."}
        </p>
      </Modal>
    </div>
  );
}

function PackageFormModal({
  open,
  onClose,
  initial,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  initial?: Package | null;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setFields({});
    setDraft(
      initial
        ? {
            name: initial.name,
            price: String(initial.price),
            durationDays: String(initial.durationDays),
            channels: initial.channels == null ? "" : String(initial.channels),
            description: initial.description || "",
            isActive: initial.isActive,
          }
        : emptyDraft,
    );
  }, [open, initial]);

  const set = (key: keyof Draft) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setDraft((prev) => ({
      ...prev,
      [key]: key === "isActive" ? (event.target as HTMLInputElement).checked : event.target.value,
    }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFields({});
    try {
      if (initial) {
        await api.packages.update(initial.id, draft);
        toast({ title: "Package updated", message: `${draft.name} saved.` });
      } else {
        await api.packages.create(draft);
        toast({ title: "Package created", message: `${draft.name} is ready to assign.` });
      }
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields || {});
      } else setError("Could not save the package.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Edit package" : "New package"}
      subtitle="Price, cycle length and what the customer gets."
    >
      <form className="form" onSubmit={submit}>
        <FormError>{error}</FormError>
        <Field label="Package name" htmlFor="pkg-name" error={fields.name} required>
          <input
            id="pkg-name"
            className="input"
            value={draft.name}
            onChange={set("name")}
            placeholder="e.g. Dish Super Family"
            required
          />
        </Field>
        <div className="grid-2">
          <Field label="Price per cycle (₹)" htmlFor="pkg-price" error={fields.price} required>
            <input
              id="pkg-price"
              className="input"
              value={draft.price}
              onChange={set("price")}
              inputMode="decimal"
              placeholder="350"
              required
            />
          </Field>
          <Field label="Duration (days)" htmlFor="pkg-days" error={fields.durationDays} required>
            <input
              id="pkg-days"
              className="input"
              type="number"
              min={1}
              max={3650}
              value={draft.durationDays}
              onChange={set("durationDays")}
              required
            />
          </Field>
          <Field label="Channels" htmlFor="pkg-channels" error={fields.channels} hint="Optional">
            <input
              id="pkg-channels"
              className="input"
              type="number"
              min={0}
              value={draft.channels}
              onChange={set("channels")}
              placeholder="180"
            />
          </Field>
          <div className="field field--center">
            <span className="field__label">Availability</span>
            <label className="switch-row switch-row--compact">
              <input type="checkbox" checked={draft.isActive} onChange={set("isActive")} />
              <span className="switch" aria-hidden="true" />
              <span className="switch-row__text">
                <strong>{draft.isActive ? "Active" : "Inactive"}</strong>
                <small>Only active packs can be picked for new payments.</small>
              </span>
            </label>
          </div>
        </div>
        <Field label="Description" htmlFor="pkg-desc" error={fields.description} hint="Optional">
          <textarea
            id="pkg-desc"
            className="input textarea"
            rows={3}
            value={draft.description}
            onChange={set("description")}
            placeholder="What is included in this pack?"
          />
        </Field>
        <div className="modal__inline-actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? "Saving…" : initial ? "Save changes" : "Create package"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

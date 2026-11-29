import { useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api";
import { useAuth, useToast } from "../App";
import { EmptyState } from "../components/Bits";
import { Field, FormError } from "../components/Form";
import Modal from "../components/Modal";
import {
  IconAlert,
  IconCheck,
  IconDownload,
  IconRefresh,
  IconShield,
  IconTrash,
  IconPlus,
  IconUsers,
} from "../components/Icons";
import { formatDateTime } from "../format";
import { useApi, useDocumentTitle } from "../hooks";
import type { TeamUser } from "../types";

const bytes = (value: number) => {
  if (!value) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
};

export default function Settings() {
  useDocumentTitle("Settings");
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Housekeeping</p>
          <h1>Settings</h1>
          <p className="page__sub">Manage the people who use this ledger and its operational settings.</p>
        </div>
      </header>

      <section className="card glass">
        <header className="card__head card__head--wrap">
          <div>
            <h2>Backups &amp; storage</h2>
            <p>Review backup history, export or restore the ledger, and check storage details.</p>
          </div>
          <Link to="/backup" className="btn btn--primary btn--small">
            <IconShield size={15} /> Open backup centre
          </Link>
        </header>
      </section>
      {isAdmin ? <TeamPanel /> : null}
    </div>
  );
}

export function BackupPanel({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const status = useApi(() => api.backup.status(), []);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [restore, setRestore] = useState<{ name: string; payload: unknown } | null>(null);

  const runBackup = async () => {
    setBusy(true);
    try {
      const result = await api.backup.run();
      toast({ title: "Backup written", message: result.backup.name, tone: "success" });
      status.reload();
    } catch (err) {
      toast({ title: "Backup failed", message: err instanceof Error ? err.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      setRestore({ name: file.name, payload });
    } catch {
      toast({ title: "That file is not valid JSON", tone: "error" });
    }
  };

  const doRestore = async () => {
    if (!restore) return;
    setBusy(true);
    try {
      const result = await api.backup.import(restore.payload);
      toast({
        title: "Ledger restored",
        message: `${result.counts.subscribers} subscribers and ${result.counts.payments} receipts loaded.`,
        tone: "success",
      });
      setRestore(null);
      status.reload();
    } catch (err) {
      toast({
        title: "Restore failed",
        message: err instanceof ApiError ? err.message : "That file could not be read.",
        tone: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const data = status.data;

  return (
    <section className="card glass">
      <header className="card__head card__head--wrap">
        <div>
          <h2>Backups</h2>
          <p>
            {data
              ? `${data.count} copy${data.count === 1 ? "" : "ies"} on disk · automatic every ${data.intervalHours}h · offsite ${
                  data.offsite.enabled ? `on (${data.offsite.bucket})` : "off"
                }`
              : "Checking backup status…"}
          </p>
        </div>
        <div className="table-tools">
          <a className="btn btn--ghost btn--small" href={api.backup.exportUrl}>
            <IconDownload size={15} /> Export JSON
          </a>
          {isAdmin ? (
            <>
              <button type="button" className="btn btn--ghost btn--small" onClick={() => fileInput.current?.click()}>
                Restore from JSON
              </button>
              <button type="button" className="btn btn--primary btn--small" onClick={runBackup} disabled={busy}>
                <IconRefresh size={15} /> {busy ? "Working…" : "Back up now"}
              </button>
            </>
          ) : null}
          <input ref={fileInput} type="file" accept="application/json" hidden onChange={pickFile} />
        </div>
      </header>

      {status.error ? <p className="inline-error">{status.error}</p> : null}

      {data?.lastError ? (
        <p className="inline-error">
          <IconAlert size={14} /> Last problem: {data.lastError}
        </p>
      ) : null}

      {data?.backups.length ? (
        <div className="table-wrap">
          <table className="data-table data-table--compact">
            <thead>
              <tr>
                <th>File</th>
                <th>Size</th>
                <th>Written</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data.backups.map((entry) => (
                <tr key={entry.name}>
                  <td className="mono">{entry.name}</td>
                  <td className="muted-cell">{bytes(entry.sizeBytes)}</td>
                  <td className="muted-cell">{formatDateTime(entry.createdAt)}</td>
                  <td>
                    <a
                      className="btn btn--ghost btn--small"
                      href={api.backup.downloadUrl(entry.name)}
                      aria-label={`Download ${entry.name}`}
                    >
                      <IconDownload size={15} /> Download
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={<IconShield size={20} />}
          title={status.loading ? "Checking backups…" : "No backup yet"}
          message="A copy is written automatically once a day. Back up now before making a big change."
        />
      )}

      <div className="tip tip--wide">
        <span className="tip__icon">
          <IconShield size={15} />
        </span>
        <p>
          Restoring replaces every subscriber, receipt and package with the file's contents. Sign-ins and the team
          list are left alone, so you stay logged in.
        </p>
      </div>

      <Modal
        open={Boolean(restore)}
        onClose={() => setRestore(null)}
        title="Restore this backup?"
        subtitle={restore?.name}
        footer={
          <div className="modal__inline-actions">
            <button type="button" className="btn btn--ghost" onClick={() => setRestore(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn--danger" onClick={doRestore} disabled={busy}>
              {busy ? "Restoring…" : "Replace the ledger"}
            </button>
          </div>
        }
      >
        <p className="modal-text">
          Everything currently in the ledger is removed first. Take a fresh backup now if you are not sure this file
          is the right one.
        </p>
      </Modal>
    </section>
  );
}

function TeamPanel() {
  const toast = useToast();
  const { user } = useAuth();
  const users = useApi(() => api.users.list(), []);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<TeamUser | null>(null);
  const [resetting, setResetting] = useState<TeamUser | null>(null);
  const [busy, setBusy] = useState(false);

  const changeRole = async (member: TeamUser, role: "admin" | "operator") => {
    try {
      await api.users.update(member.id, { role });
      toast({ title: "Role updated", message: `${member.displayName} is now ${role}.`, tone: "success" });
      users.reload();
    } catch (err) {
      toast({ title: "Could not change role", message: err instanceof Error ? err.message : undefined, tone: "error" });
    }
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await api.users.remove(removing.id);
      toast({ title: "Person removed", message: removing.displayName, tone: "info" });
      setRemoving(null);
      users.reload();
    } catch (err) {
      toast({ title: "Could not remove", message: err instanceof Error ? err.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card glass">
      <header className="card__head card__head--wrap">
        <div>
          <h2>Team</h2>
          <p>Administrators can delete records and manage backups; operators run the counter.</p>
        </div>
        <button type="button" className="btn btn--primary btn--small" onClick={() => setCreating(true)}>
          <IconPlus size={15} /> Add person
        </button>
      </header>

      {users.error ? <p className="inline-error">{users.error}</p> : null}

      <div className="table-wrap">
        <table className="data-table data-table--compact">
          <thead>
            <tr>
              <th>Name</th>
              <th>Username</th>
              <th>Role</th>
              <th>Added</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {(users.data?.items ?? []).map((member) => (
              <tr key={member.id}>
                <td>{member.displayName}</td>
                <td className="mono">{member.username}</td>
                <td>
                  <select
                    className="input input--compact"
                    value={member.role}
                    onChange={(event) => changeRole(member, event.target.value as "admin" | "operator")}
                    aria-label={`Role for ${member.displayName}`}
                  >
                    <option value="admin">Administrator</option>
                    <option value="operator">Operator</option>
                  </select>
                </td>
                <td className="muted-cell">{formatDateTime(member.createdAt)}</td>
                <td>
                  <div className="modal__inline-actions">
                    <button type="button" className="btn btn--ghost btn--small" onClick={() => setResetting(member)}>
                      Reset password
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn--small icon-btn--danger"
                      onClick={() => setRemoving(member)}
                      disabled={member.id === user?.id}
                      aria-label={`Remove ${member.displayName}`}
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <UserFormModal
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={() => {
          setCreating(false);
          users.reload();
        }}
      />

      <ResetPasswordModal
        member={resetting}
        onClose={() => setResetting(null)}
        onSaved={() => {
          setResetting(null);
          users.reload();
        }}
      />

      <Modal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.displayName ?? "this person"}?`}
        subtitle="They lose access immediately."
        footer={
          <div className="modal__inline-actions">
            <button type="button" className="btn btn--ghost" onClick={() => setRemoving(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn--danger" onClick={remove} disabled={busy}>
              Remove
            </button>
          </div>
        }
      >
        <p className="modal-text">
          Their record goes away, but payments they recorded stay in the ledger with their name attached.
        </p>
      </Modal>
    </section>
  );
}

function UserFormModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState({ username: "", displayName: "", password: "", role: "operator" });
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setFields({});
    setBusy(true);
    try {
      await api.users.create({
        username: draft.username.trim(),
        displayName: draft.displayName.trim(),
        password: draft.password,
        role: draft.role as "admin" | "operator",
      });
      toast({ title: "Person added", message: draft.displayName, tone: "success" });
      setDraft({ username: "", displayName: "", password: "", role: "operator" });
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields || {});
      } else {
        setError("Could not add that person.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add a person" subtitle="They sign in with this username and password.">
      <form className="form" onSubmit={submit}>
        <FormError>{error}</FormError>
        <Field label="Display name" htmlFor="user-name" error={fields.displayName} required>
          <input
            id="user-name"
            className="input"
            value={draft.displayName}
            onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
            required
          />
        </Field>
        <Field label="Username" htmlFor="user-username" error={fields.username} required>
          <input
            id="user-username"
            className="input"
            autoComplete="off"
            value={draft.username}
            onChange={(event) => setDraft({ ...draft, username: event.target.value })}
            required
          />
        </Field>
        <Field label="Temporary password" htmlFor="user-password" error={fields.password} required>
          <input
            id="user-password"
            className="input"
            type="password"
            autoComplete="new-password"
            value={draft.password}
            onChange={(event) => setDraft({ ...draft, password: event.target.value })}
            required
          />
        </Field>
        <Field label="Role" htmlFor="user-role">
          <select
            id="user-role"
            className="input"
            value={draft.role}
            onChange={(event) => setDraft({ ...draft, role: event.target.value })}
          >
            <option value="operator">Operator</option>
            <option value="admin">Administrator</option>
          </select>
        </Field>
        <div className="modal__inline-actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? "Adding…" : "Add person"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ResetPasswordModal({
  member,
  onClose,
  onSaved,
}: {
  member: TeamUser | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!member) return;
    setError("");
    setBusy(true);
    try {
      await api.users.update(member.id, { password });
      toast({ title: "Password reset", message: `${member.displayName} was signed out.`, tone: "success" });
      setPassword("");
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reset the password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(member)}
      onClose={onClose}
      title={`Reset password for ${member?.displayName ?? ""}`}
      subtitle="They will be signed out everywhere."
    >
      <form className="form" onSubmit={submit}>
        <FormError>{error}</FormError>
        <Field label="New password" htmlFor="reset-password" required>
          <input
            id="reset-password"
            className="input"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </Field>
        <div className="modal__inline-actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? "Saving…" : "Set password"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function SystemPanel() {
  const status = useApi(() => api.backup.status(), []);
  const data = status.data;

  return (
    <section className="card glass">
      <header className="card__head">
        <div>
          <h2>Where the data lives</h2>
          <p>A single SQLite file on the mounted disk — that is what keeps the ledger consistent.</p>
        </div>
      </header>
      <dl className="detail-grid">
        <div>
          <dt>Database file</dt>
          <dd className="mono">{data?.databasePath ?? "…"}</dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>{bytes(data?.databaseSizeBytes ?? 0)}</dd>
        </div>
        <div>
          <dt>Schema version</dt>
          <dd>{data?.schemaVersion ?? "…"}</dd>
        </div>
        <div>
          <dt>Backup folder</dt>
          <dd className="mono">{data?.directory ?? "…"}</dd>
        </div>
        <div>
          <dt>Offsite copies</dt>
          <dd>
            {data ? (
              data.offsite.enabled ? (
                <span className="pill pill--good">
                  <IconCheck size={13} /> {data.offsite.bucket}
                </span>
              ) : (
                <span className="pill pill--muted">Not configured</span>
              )
            ) : (
              "…"
            )}
          </dd>
        </div>
        <div>
          <dt>Last backup</dt>
          <dd>{data?.latest ? formatDateTime(data.latest.createdAt) : "Never"}</dd>
        </div>
      </dl>
      <div className="tip tip--wide">
        <span className="tip__icon">
          <IconUsers size={15} />
        </span>
        <p>
          To keep copies off this server, set <code>S3_BUCKET</code> and its access keys on the host — every backup
          is then uploaded as well as kept locally.
        </p>
      </div>
    </section>
  );
}

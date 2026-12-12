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
  IconDownload,
  IconRefresh,
  IconShield,
} from "../components/Icons";
import { formatDateTime } from "../format";
import { useApi, useDocumentTitle } from "../hooks";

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
  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Housekeeping</p>
          <h1>Settings</h1>
          <p className="page__sub">Operational settings for your ledger.</p>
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
    </div>
  );
}

export function BackupPanel() {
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
          <button type="button" className="btn btn--ghost btn--small" onClick={() => fileInput.current?.click()}>
            Restore from JSON
          </button>
          <button type="button" className="btn btn--primary btn--small" onClick={runBackup} disabled={busy}>
            <IconRefresh size={15} /> {busy ? "Working…" : "Back up now"}
          </button>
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
          Restoring replaces the subscribers, receipts and packages of your ledger with the file's contents. Your
          sign-in is left alone, so you stay logged in.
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
          This replaces the current ledger with the backup, including when it came from another ledger. Other
          ledgers are not affected. Take a fresh backup first if you are not sure this file is the right one.
        </p>
      </Modal>
    </section>
  );
}

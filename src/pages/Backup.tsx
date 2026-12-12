import { useDocumentTitle } from "../hooks";
import { BackupPanel, SystemPanel } from "./Settings";

export default function Backup() {
  useDocumentTitle("Backup");

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Housekeeping</p>
          <h1>Backup</h1>
          <p className="page__sub">
            Review saved copies, export or restore the ledger, and check where its data is stored.
          </p>
        </div>
      </header>
      <BackupPanel />
      <SystemPanel />
    </div>
  );
}

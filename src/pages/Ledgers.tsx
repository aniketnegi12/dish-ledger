import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth, useToast } from "../App";
import { api } from "../api";
import { EmptyState, StatCard } from "../components/Bits";
import { IconUsers, IconWallet } from "../components/Icons";
import { formatDate, money } from "../format";
import { useApi, useDocumentTitle } from "../hooks";

const LEDGER_KEY = "dl-ledger-id";

const ROLE_LABEL: Record<string, string> = {
  admin: "Platform admin",
  owner: "Owner",
  operator: "Operator",
};

/** Platform admin only: every ledger, with the numbers inside it. */
export default function Ledgers() {
  useDocumentTitle("All ledgers");
  const { user } = useAuth();
  const toast = useToast();
  const status = useApi(() => api.ledgers.list(), []);
  const [current, setCurrent] = useState(() => localStorage.getItem(LEDGER_KEY) || "");

  if (user && user.role !== "admin") return <Navigate to="/" replace />;

  const open = (id: number) => {
    if (id === user?.id) localStorage.removeItem(LEDGER_KEY);
    else localStorage.setItem(LEDGER_KEY, String(id));
    setCurrent(id === user?.id ? "" : String(id));
    toast({
      title: id === user?.id ? "Back to your ledger" : "Ledger opened",
      message: "The pages now show this ledger.",
      tone: "info",
    });
    window.location.assign("/");
  };

  const data = status.data;

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Platform admin</p>
          <h1>All ledgers</h1>
          <p className="page__sub">
            Every account and the ledger it runs. Open a ledger to work inside it; your own stays one click away.
          </p>
        </div>
      </header>

      {status.error ? <p className="inline-error">{status.error}</p> : null}

      <section className="stats-grid stats-grid--three" aria-label="All ledgers at a glance">
        <StatCard label="Ledgers" value={data?.totals.ledgers ?? "—"} hint="Accounts with a ledger" icon={<IconUsers size={18} />} />
        <StatCard
          label="Connections"
          value={data?.totals.subscribers ?? "—"}
          hint="Across every ledger"
          icon={<IconUsers size={18} />}
          tone="amber"
        />
        <StatCard
          label="Collected"
          value={data ? money(data.totals.collectedPaise) : "—"}
          hint="All receipts, all ledgers"
          icon={<IconWallet size={18} />}
          tone="green"
        />
      </section>

      <section className="card glass">
        <header className="card__head card__head--wrap">
          <div>
            <h2>Ledger list</h2>
            <p>Only the platform admin can see this page. Each owner sees only their own row.</p>
          </div>
        </header>

        {data?.items.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ledger</th>
                  <th>Role</th>
                  <th>Connections</th>
                  <th>Packages</th>
                  <th>Receipts</th>
                  <th>Collected</th>
                  <th>Last payment</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((ledger) => {
                  const isMine = ledger.id === user?.id;
                  const isOpen = current === String(ledger.id);
                  return (
                    <tr key={ledger.id}>
                      <td>
                        <strong>{ledger.displayName}</strong>
                        <div className="muted-cell">
                          @{ledger.username}
                          {ledger.email ? ` · ${ledger.email}` : ""}
                          {isOpen ? " · open now" : ""}
                        </div>
                      </td>
                      <td>
                        <span className={`pill ${ledger.role === "admin" ? "pill--good" : "pill--muted"}`}>
                          {ROLE_LABEL[ledger.role] ?? ledger.role}
                        </span>
                      </td>
                      <td className="muted-cell">
                        {ledger.subscribers} total · {ledger.activeSubscribers} active
                      </td>
                      <td className="muted-cell">{ledger.packages}</td>
                      <td className="muted-cell">{ledger.payments}</td>
                      <td>{money(ledger.collectedPaise)}</td>
                      <td className="muted-cell">{ledger.lastPaymentOn ? formatDate(ledger.lastPaymentOn) : "Never"}</td>
                      <td>
                        <button
                          type="button"
                          className={`btn btn--small ${isMine ? "btn--ghost" : "btn--primary"}`}
                          onClick={() => open(ledger.id)}
                          disabled={isMine && !isOpen}
                        >
                          {isMine ? "My ledger" : isOpen ? "Reload" : "Open"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<IconUsers size={20} />}
            title={status.loading ? "Reading the ledgers…" : "No ledgers yet"}
            message="Each account that signs up gets a ledger of its own."
          />
        )}
      </section>
    </div>
  );
}

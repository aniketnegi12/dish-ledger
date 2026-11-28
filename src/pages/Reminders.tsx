import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useToast } from "../App";
import { EmptyState, RenewalBadge, StatCard } from "../components/Bits";
import { IconChat, IconCheck, IconPhone, IconRefresh, IconWallet } from "../components/Icons";
import { formatDate, money, relativeRenewal } from "../format";
import { useApi, useDocumentTitle } from "../hooks";
import type { ReminderItem } from "../types";

const WINDOWS = [
  { days: 0, label: "Overdue only" },
  { days: 7, label: "Next 7 days" },
  { days: 15, label: "Next 15 days" },
  { days: 30, label: "Next 30 days" },
];

function waNumber(mobile: string | null): string | null {
  if (!mobile) return null;
  const digits = mobile.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11) return digits;
  return null;
}

function reminderText(item: ReminderItem): string {
  const amount = item.packagePrice ? ` of ${money(item.packagePrice)}` : "";
  return `Namaste ${item.name}, this is a reminder that your Dish connection ${item.vcNo} renewal${amount} is due on ${formatDate(
    item.nextRenewalDate,
  )}. Please pay at the counter to keep the connection active.`;
}

export default function Reminders() {
  useDocumentTitle("Reminders");
  const toast = useToast();
  const [days, setDays] = useState(7);
  const [busyId, setBusyId] = useState<number | null>(null);
  const reminders = useApi(() => api.reminders.list({ days }), [days]);

  const mark = async (item: ReminderItem) => {
    setBusyId(item.id);
    try {
      await api.reminders.mark(item.id, { channel: "whatsapp" });
      toast({ title: "Reminder recorded", message: `${item.name} marked as contacted today.`, tone: "success" });
      reminders.reload();
    } catch (err) {
      toast({
        title: "Could not record the reminder",
        message: err instanceof Error ? err.message : undefined,
        tone: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const totals = reminders.data?.totals;
  const items = reminders.data?.items ?? [];

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Renewals</p>
          <h1>Reminders</h1>
          <p className="page__sub">
            {totals ? `${totals.due} due · ${totals.overdue} overdue · ${totals.remindedToday} contacted today` : "Loading renewals…"}
          </p>
        </div>
        <div className="page__actions">
          <div className="segmented" role="group" aria-label="Reminder window">
            {WINDOWS.map((option) => (
              <button
                key={option.days}
                type="button"
                className={`btn btn--ghost btn--small ${days === option.days ? "is-selected" : ""}`}
                onClick={() => setDays(option.days)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn--ghost btn--small" onClick={reminders.reload}>
            <IconRefresh size={15} /> Refresh
          </button>
        </div>
      </header>

      <div className="stats-grid stats-grid--four">
        <StatCard
          label="Due now"
          value={totals?.due ?? 0}
          hint={reminders.data ? `up to ${formatDate(reminders.data.horizon)}` : undefined}
          icon={<IconWallet size={18} />}
          tone="amber"
        />
        <StatCard
          label="Overdue"
          value={totals?.overdue ?? 0}
          hint="connection may lapse"
          icon={<IconPhone size={18} />}
          tone="rose"
        />
        <StatCard
          label="Contacted today"
          value={totals?.remindedToday ?? 0}
          hint="recorded on the ledger"
          icon={<IconCheck size={18} />}
          tone="green"
        />
        <StatCard
          label="Window"
          value={`${days} days`}
          hint="adjust with the buttons above"
          icon={<IconChat size={18} />}
          tone="violet"
        />
      </div>

      <section className="card glass table-card">
        <header className="card__head">
          <div>
            <h2>Who to call</h2>
            <p>Open WhatsApp with a ready message, or record a call made at the counter.</p>
          </div>
        </header>

        {reminders.error ? <p className="inline-error">{reminders.error}</p> : null}

        {items.length ? (
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>Subscriber</th>
                  <th>Renewal</th>
                  <th>Package</th>
                  <th>Last reminded</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const number = waNumber(item.mobile);
                  return (
                    <tr key={item.id}>
                      <td>
                        <Link to={`/subscribers/${item.id}`} className="person__name">
                          {item.name}
                        </Link>
                        <span className="paid-count mono">{item.mobile || "No mobile saved"}</span>
                      </td>
                      <td>
                        <RenewalBadge date={item.nextRenewalDate} />
                        <span className="paid-count">{relativeRenewal(item.nextRenewalDate)}</span>
                      </td>
                      <td>{item.packageName || "—"}</td>
                      <td className="muted-cell">
                        {item.lastRemindedOn ? formatDate(item.lastRemindedOn) : "Never"}
                      </td>
                      <td>
                        <div className="modal__inline-actions">
                          {number ? (
                            <a
                              className="btn btn--primary btn--small"
                              href={`https://wa.me/${number}?text=${encodeURIComponent(reminderText(item))}`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => mark(item)}
                            >
                              WhatsApp
                            </a>
                          ) : (
                            <button type="button" className="btn btn--ghost btn--small" disabled>
                              No mobile
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn--ghost btn--small"
                            onClick={() => mark(item)}
                            disabled={busyId === item.id}
                          >
                            {busyId === item.id ? "Saving…" : "Mark contacted"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<IconCheck size={20} />}
            title={reminders.loading ? "Loading renewals…" : "Nobody is due right now"}
            message={
              reminders.loading
                ? "One moment."
                : "Widen the window, or record payments and the renewal dates will move on their own."
            }
          />
        )}
      </section>

      <section className="card glass table-card">
        <header className="card__head">
          <div>
            <h2>Recently contacted</h2>
            <p>The last twelve reminders recorded on this ledger.</p>
          </div>
        </header>
        {reminders.data?.history.length ? (
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Subscriber</th>
                  <th>Channel</th>
                  <th>Recorded by</th>
                </tr>
              </thead>
              <tbody>
                {reminders.data.history.map((entry) => (
                  <tr key={entry.id}>
                    <td>{formatDate(entry.sentOn)}</td>
                    <td>{entry.subscriberName}</td>
                    <td className="muted-cell">{entry.channel.replaceAll("_", " ")}</td>
                    <td className="muted-cell">{entry.sentByName || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<IconChat size={20} />}
            title="No reminders recorded"
            message="Contact someone from the list above and they will appear here."
          />
        )}
      </section>
    </div>
  );
}

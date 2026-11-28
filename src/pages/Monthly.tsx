import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Avatar, EmptyState, StatCard } from "../components/Bits";
import {
  IconAlert,
  IconArrow,
  IconCalendar,
  IconChevronLeft,
  IconChevronRight,
  IconReceipt,
  IconSearch,
  IconWallet,
} from "../components/Icons";
import {
  formatDate,
  money,
  moneyShort,
  monthLabel,
  monthTitle,
  shiftMonthIso,
  todayIso,
} from "../format";
import { useApi, useDebounced, useDocumentTitle } from "../hooks";
import type { MonthlyReport } from "../types";

const STATE_LABEL: Record<string, string> = {
  paid: "Paid",
  partial: "Partly paid",
  unpaid: "Not paid",
};

export default function Monthly() {
  useDocumentTitle("Monthly ledger");
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const debouncedSearch = useDebounced(search, 300);

  const report = useApi<MonthlyReport>(
    () => api.monthly({ month, search: debouncedSearch, filter }),
    [month, debouncedSearch, filter],
  );

  const data = report.data;
  const stripMax = Math.max(1, ...(data?.months.map((m) => m.collected) ?? [0]));
  const collectionRate =
    data && data.totals.expected > 0
      ? Math.min(100, Math.round((data.totals.collected / data.totals.expected) * 100))
      : 0;

  const step = (delta: number) => setMonth((current) => shiftMonthIso(current, delta));
  const currentMonthKey = todayIso().slice(0, 7);

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Month-wise collections</p>
          <h1>{monthTitle(month)}</h1>
          <p className="page__sub">
            Who has paid this month and who has not — {data ? data.totals.subscribers : "…"} connections in view.
          </p>
        </div>
        <div className="page__actions">
          <div className="month-nav">
            <button type="button" className="icon-btn" onClick={() => step(-1)} aria-label="Previous month">
              <IconChevronLeft />
            </button>
            <input
              type="month"
              className="input month-input"
              value={month}
              max={currentMonthKey}
              onChange={(event) => setMonth(event.target.value || currentMonthKey)}
              aria-label="Selected month"
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => step(1)}
              disabled={month >= currentMonthKey}
              aria-label="Next month"
            >
              <IconChevronRight />
            </button>
          </div>
          <Link to="/payments" className="btn btn--primary">
            <IconReceipt size={16} /> Record payment
          </Link>
        </div>
      </header>

      <section className="stats-grid" aria-label="Month totals">
        <StatCard
          label="Expected this month"
          value={data ? money(data.totals.expected) : "—"}
          hint="Current pack price × connections"
          icon={<IconCalendar size={20} />}
          tone="violet"
        />
        <StatCard
          label="Collected"
          value={data ? money(data.totals.collected) : "—"}
          hint={data ? `${data.overall.receipts} receipts · ${collectionRate}% of expected` : undefined}
          icon={<IconWallet size={20} />}
          tone="cyan"
        />
        <StatCard
          label="Fully paid"
          value={data ? `${data.totals.fullyPaid}` : "—"}
          hint={data ? `of ${data.totals.subscribers} connections` : undefined}
          icon={<IconReceipt size={20} />}
          tone="green"
        />
        <StatCard
          label="Not paid"
          value={data ? `${data.totals.unpaid}` : "—"}
          hint={data && data.totals.unpaid > 0 ? "Follow up at the counter" : "Everyone has paid 🎉"}
          icon={<IconAlert size={20} />}
          tone={data && data.totals.unpaid > 0 ? "rose" : "green"}
        />
      </section>

      <section className="card glass">
        <header className="card__head">
          <div>
            <h2>Twelve-month view</h2>
            <p>Money received per month · pick a month to open its ledger</p>
          </div>
          <span className="pill pill--soft">{money(data?.totals.collected ?? 0)} selected</span>
        </header>

        <div className="month-strip" role="tablist" aria-label="Choose a month">
          {(data?.months ?? []).map((entry) => {
            const selected = entry.month === month;
            return (
              <button
                type="button"
                key={entry.month}
                role="tab"
                aria-selected={selected}
                className={`month-strip__item ${selected ? "is-selected" : ""} ${
                  entry.month === currentMonthKey ? "is-current" : ""
                }`}
                onClick={() => setMonth(entry.month)}
                title={`${monthTitle(entry.month)}: ${money(entry.collected)} from ${entry.receipts} receipts`}
              >
                <span className="month-strip__bar-area">
                  <span
                    className={`month-strip__bar ${entry.collected === 0 ? "is-empty" : ""}`}
                    style={{
                      height: entry.collected === 0 ? "3px" : `${Math.max(8, (entry.collected / stripMax) * 100)}%`,
                    }}
                  />
                </span>
                <span className="month-strip__value">{entry.collected > 0 ? moneyShort(entry.collected) : "—"}</span>
                <span className="month-strip__label">{monthLabel(entry.month)}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card glass table-card">
        <header className="card__head card__head--wrap">
          <div>
            <h2>Paid &amp; not paid</h2>
            <p>
              {data
                ? `${data.totals.fullyPaid} fully paid · ${data.totals.unpaid} not paid of ${data.totals.subscribers}`
                : "Loading month…"}
            </p>
          </div>
          <div className="table-tools">
            <label className="search-box">
              <IconSearch size={16} />
              <input
                type="search"
                placeholder="Search name, VC, STB, mobile…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search subscribers"
              />
            </label>
            <select
              className="select select--compact"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              aria-label="Filter by payment state"
            >
              <option value="all">Everyone</option>
              <option value="paid">Paid or partly paid</option>
              <option value="unpaid">Not paid</option>
            </select>
          </div>
        </header>

        {report.error ? (
          <div className="table-error">
            <p className="inline-error">{report.error}</p>
            <button type="button" className="btn btn--ghost btn--small" onClick={report.reload}>
              Try again
            </button>
          </div>
        ) : data?.items.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="th-sr">Sr</th>
                  <th>Name</th>
                  <th>VC no</th>
                  <th>Package</th>
                  <th className="th-right">Expected</th>
                  <th className="th-right">Paid</th>
                  <th className="th-right">Balance</th>
                  <th>Status</th>
                  <th>Last payment</th>
                  <th aria-label="Collect" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((row, index) => (
                  <tr key={row.id} className={row.paymentState === "unpaid" ? "row-unpaid" : undefined}>
                    <td className="td-sr">{index + 1}</td>
                    <td>
                      <div className="person">
                        <Avatar name={row.name} />
                        <div className="person__text">
                          <Link to={`/subscribers/${row.id}`} className="person__name">
                            {row.name}
                          </Link>
                          <span className="person__meta mono">{row.stbNo}</span>
                        </div>
                      </div>
                    </td>
                    <td className="mono">{row.vcNo}</td>
                    <td>
                      <span className="package-name">{row.packageName || "No package"}</span>
                      <span className="package-price">{row.status === "deactivated" ? "Deactivated" : "Activated"}</span>
                    </td>
                    <td className="td-right">{money(row.expected)}</td>
                    <td className="td-right">
                      <strong>{money(row.paid)}</strong>
                      {row.receipts > 1 ? <span className="paid-count">{row.receipts} receipts</span> : null}
                    </td>
                    <td className="td-right">
                      {row.paymentState === "paid" ? "—" : <span className="text-bad">{money(row.balance)}</span>}
                    </td>
                    <td>
                      <span className={`state-pill state-pill--${row.paymentState}`}>
                        {STATE_LABEL[row.paymentState]}
                      </span>
                    </td>
                    <td className="muted-cell">{row.lastPaidOn ? formatDate(row.lastPaidOn) : "—"}</td>
                    <td>
                      {row.paymentState === "paid" ? (
                        <Link to={`/subscribers/${row.id}`} className="row-link" aria-label={`Open ${row.name}`}>
                          <IconArrow size={16} />
                        </Link>
                      ) : (
                        <Link
                          to={`/payments?subscriberId=${row.id}`}
                          className="btn btn--ghost btn--small collect-btn"
                        >
                          Collect
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<IconReceipt size={20} />}
            title={report.loading ? "Loading month…" : "Nothing to show"}
            message={
              report.loading
                ? "One moment."
                : debouncedSearch || filter !== "all"
                  ? "No connections match this filter for the selected month."
                  : "Add connections to see who has paid this month."
            }
          />
        )}

        <footer className="table-card__foot">
          <span className="pagination__info">
            {data
              ? `Showing ${data.items.length} of ${data.totals.subscribers} connections · ${data.totals.active} active`
              : "—"}
          </span>
          <span className="table-total">
            Month total: <strong>{money(data?.totals.collected ?? 0)}</strong>
          </span>
        </footer>
      </section>

      <div className="tip tip--wide">
        <span className="tip__icon">
          <IconAlert size={15} />
        </span>
        <p>
          “Expected” uses each connection's current package price. A payment counts towards the month it was
          received on, so a customer paying two months at once shows up under both months only if separate
          receipts were posted.
        </p>
      </div>
    </div>
  );
}

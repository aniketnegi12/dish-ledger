import { Link } from "react-router-dom";
import { api } from "../api";
import { Avatar, EmptyState, StatCard } from "../components/Bits";
import {
  IconAlert,
  IconArrow,
  IconCalendar,
  IconCheck,
  IconPackage,
  IconReceipt,
  IconTrend,
  IconUsers,
  IconWallet,
} from "../components/Icons";
import { formatDate, money, moneyShort, monthLabel } from "../format";
import { useApi, useDocumentTitle } from "../hooks";
import type { AnalyticsReport } from "../types";

const AGING_LABELS: Record<AnalyticsReport["aging"][number]["bucket"], string> = {
  "0-30": "Up to 30 days late",
  "31-60": "31–60 days late",
  "61-90": "61–90 days late",
  "90+": "Over 90 days late",
};

export default function Analytics() {
  useDocumentTitle("Analytics");
  const report = useApi<AnalyticsReport>(() => api.analytics(), []);
  const data = report.data;
  const chartMax = Math.max(1, ...(data?.months.map((month) => month.collected) ?? [0]));
  const arrears = data?.aging.reduce((total, bucket) => total + bucket.value, 0) ?? 0;
  const packageMax = Math.max(1, ...(data?.packages.map((item) => item.connections) ?? [1]));

  return (
    <div className="page">
      <header className="page__head page__head--split">
        <div>
          <p className="eyebrow">Reports</p>
          <h1>Analytics</h1>
          <p className="page__sub">Collections, arrears and package mix for your Dish Ledger.</p>
        </div>
        <div className="page__actions">
          <button type="button" className="btn btn--ghost btn--small" onClick={report.reload} disabled={report.loading}>
            Refresh
          </button>
        </div>
      </header>

      {report.error ? (
        <div className="table-error">
          <p className="inline-error">{report.error}</p>
          <button type="button" className="btn btn--ghost btn--small" onClick={report.reload}>
            Try again
          </button>
        </div>
      ) : null}

      <section className="stats-grid" aria-label="Headline analytics">
        <StatCard
          label="Collected this month"
          value={data ? money(data.stats.collectedThisMonth) : "—"}
          hint={data ? `${data.stats.receiptsThisMonth} receipts` : "Loading…"}
          icon={<IconWallet size={20} />}
          tone="violet"
        />
        <StatCard
          label="Collection rate"
          value={data ? `${data.stats.collectionRate}%` : "—"}
          hint={data ? `of ${money(data.stats.expectedThisMonth)} expected` : "Loading…"}
          icon={<IconTrend size={20} />}
          tone="green"
        />
        <StatCard
          label="Money in arrears"
          value={money(arrears)}
          hint={
            data
              ? `${data.stats.overdue} overdue connection${data.stats.overdue === 1 ? "" : "s"}`
              : "Loading…"
          }
          icon={<IconAlert size={20} />}
          tone="rose"
        />
        <StatCard
          label="Active connections"
          value={data ? data.stats.active : "—"}
          hint={data ? `${data.stats.total} total on the ledger` : undefined}
          icon={<IconUsers size={20} />}
          tone="cyan"
        />
      </section>

      <section className="card glass">
        <header className="card__head">
          <div>
            <h2>Last 12 months</h2>
            <p>
              {money(data?.months.reduce((total, month) => total + month.collected, 0) ?? 0)} collected across{" "}
              {data?.months.reduce((total, month) => total + month.receipts, 0) ?? 0} receipts
            </p>
          </div>
          <span className="pill pill--soft">
            <IconTrend size={14} /> {money(data?.stats.lifetimeCollected ?? 0)} lifetime
          </span>
        </header>
        {report.error ? (
          <p className="muted-note">The collection chart is unavailable until analytics can be loaded.</p>
        ) : (
          <div className={`chart ${report.loading ? "is-loading" : ""}`}>
            {(data?.months ?? []).map((month) => (
              <div className="chart__col" key={month.month}>
                <div className="chart__bar-area">
                  <div
                    className={`chart__bar ${month.collected === 0 ? "chart__bar--empty" : ""}`}
                    style={{
                      height: `${month.collected === 0 ? 4 : Math.max(10, (month.collected / chartMax) * 100)}%`,
                    }}
                    title={`${monthLabel(month.month)}: ${money(month.collected)} from ${month.receipts} receipts`}
                  >
                    <span className="chart__value">{month.collected > 0 ? moneyShort(month.collected) : ""}</span>
                  </div>
                </div>
                <span className="chart__label">{monthLabel(month.month)}</span>
              </div>
            ))}
          </div>
        )}
        <div className="chart__legend">
          <span>
            <span className="chart__swatch" /> Money received
          </span>
          <span>
            This month: <strong>{money(data?.stats.collectedThisMonth ?? 0)}</strong>
          </span>
        </div>
      </section>

      <div className="dash-grid">
        <section className="card glass">
          <header className="card__head">
            <div>
              <h2>Arrears ageing</h2>
              <p>How late overdue connections are</p>
            </div>
            <IconCalendar size={18} />
          </header>
          <div className="table-wrap">
            <table className="data-table data-table--compact data-table--fit">
              <thead>
                <tr>
                  <th>Overdue by</th>
                  <th>Connections</th>
                  <th className="th-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {(data?.aging ?? []).map((bucket) => (
                  <tr key={bucket.bucket}>
                    <td>{AGING_LABELS[bucket.bucket]}</td>
                    <td>
                      {bucket.connections > 0 ? (
                        <span className="pill pill--bad">{bucket.connections}</span>
                      ) : (
                        <span className="muted-cell">0</span>
                      )}
                    </td>
                    <td className="td-right mono">{money(bucket.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card glass">
          <header className="card__head">
            <div>
              <h2>Package mix</h2>
              <p>Connections and lifetime collections per package</p>
            </div>
            <Link to="/packages" className="link-more">
              Manage <IconArrow size={14} />
            </Link>
          </header>
          {data?.packages.length ? (
            <ul className="mix">
              {data.packages.map((item) => (
                <li key={item.id}>
                  <div className="mix__row">
                    <strong>{item.name}</strong>
                    <span>
                      {item.connections} {item.connections === 1 ? "STB" : "STBs"} · {money(item.collected)}
                    </span>
                  </div>
                  <div className="mix__track">
                    <span
                      style={{
                        width: `${Math.max(item.connections ? 4 : 0, (item.connections / packageMax) * 100)}%`,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<IconPackage size={20} />}
              title={report.loading ? "Loading package mix…" : "No packages yet"}
              message="Create a package and assign it to connections to see the mix."
            />
          )}
        </section>
      </div>

      <section className="card glass">
        <header className="card__head">
          <div>
            <h2>Oldest arrears</h2>
            <p>Overdue connections to follow up first</p>
          </div>
          <IconReceipt size={18} />
        </header>
        {data?.worst.length ? (
          <ul className="watchlist">
            {data.worst.map((item) => (
              <li key={item.id}>
                <Avatar name={item.name} size="sm" />
                <div className="watchlist__text">
                  <Link to={`/subscribers/${item.id}`}>{item.name}</Link>
                  <span>
                    {item.vcNo} · due {formatDate(item.nextRenewalDate)}
                  </span>
                </div>
                <strong className="mono">{money(item.due)}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<IconCheck size={20} />}
            title={report.loading ? "Loading overdue connections…" : "Nobody is overdue"}
            message="All active connections are up to date in this report."
          />
        )}
      </section>

      <div className="tip tip--wide">
        <span className="tip__icon">
          <IconAlert size={15} />
        </span>
        <p>
          Collection rate compares this month’s receipts with the current package price of every active connection.
          Arrears value uses each overdue connection’s current package price.
        </p>
      </div>
    </div>
  );
}

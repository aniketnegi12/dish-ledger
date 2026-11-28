import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, exportCsvUrl } from "../api";
import { useAuth } from "../App";
import { Avatar, EmptyState, Pagination, RenewalBadge, StatCard, StatusPill } from "../components/Bits";
import type { SortValue } from "../components/SortControl";
import SortControl from "../components/SortControl";
import {
  IconAlert,
  IconArrow,
  IconCalendar,
  IconDownload,
  IconPackage,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTrend,
  IconUsers,
  IconWallet,
} from "../components/Icons";
import { formatDate, formatDateTime, greeting, money, moneyShort, monthLabel, todayIso } from "../format";
import { useApi, useDebounced, useDocumentTitle, usePullToRefresh } from "../hooks";
import type { DashboardSummary } from "../types";

const PAGE_SIZE = 10;

export default function Dashboard() {
  useDocumentTitle("Dashboard");
  const { user } = useAuth();

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("active");
  const [due, setDue] = useState("");
  const [sortValue, setSortValue] = useState<SortValue>("renewal-asc");

  const debouncedSearch = useDebounced(search, 300);
  const { sort, dir } = useMemo(() => {
    const [key, direction] = sortValue.split("-") as [string, string];
    return { sort: key, dir: direction };
  }, [sortValue]);

  const summary = useApi<DashboardSummary>(() => api.dashboard(), []);
  const ledger = useApi(
    () =>
      api.subscribers.list({
        page,
        pageSize: PAGE_SIZE,
        search: debouncedSearch,
        status,
        due,
        sort,
        dir,
      }),
    [page, debouncedSearch, status, due, sort, dir],
  );

  const resetPage = <T,>(setter: (value: T) => void) => (value: T) => {
    setPage(1);
    setter(value);
  };

  const refresh = () => {
    summary.reload();
    ledger.reload();
  };
  const { pull, refreshing, armed } = usePullToRefresh(refresh);

  const stats = summary.data?.stats;
  const moneyData = summary.data?.money;
  const chartMax = Math.max(1, ...(summary.data?.monthly.map((m) => m.total) ?? [0]));
  const dateLabel = formatDate(todayIso());
  const firstName = user?.displayName?.split(" ")[0] || "there";
  const who = firstName.toLowerCase() === "shop" ? user?.displayName || firstName : firstName;

  return (
    <div className="page">
      <div
        className={`pull-indicator ${pull > 0 || refreshing ? "is-active" : ""} ${armed ? "is-armed" : ""}`}
        style={{ transform: `translateY(${Math.min(pull, 108)}px)` }}
        aria-live="polite"
      >
        <IconRefresh size={16} />
        <span>{refreshing ? "Refreshing…" : armed ? "Release to refresh" : "Pull to refresh"}</span>
      </div>

      <header className="page__head">
        <div>
          <p className="eyebrow">Overview · {dateLabel}</p>
          <h1>
            {greeting()}, {who}
          </h1>
          <p className="page__sub">
            {stats ? (
              <>
                <strong>{stats.active}</strong> active connections, <strong>{stats.dueSoon}</strong> renewals
                in the next 7 days{stats.overdue > 0 ? <> and <strong className="text-bad">{stats.overdue} overdue</strong></> : null}.
              </>
            ) : (
              "Loading today's picture…"
            )}
          </p>
        </div>
        <div className="page__actions">
          <button type="button" className="btn btn--ghost" onClick={refresh} disabled={summary.loading || ledger.loading}>
            {summary.loading || ledger.loading ? (
              <span className="spinner spinner--sm" aria-hidden="true" />
            ) : (
              <IconRefresh size={16} />
            )}
            Refresh
          </button>
          <a className="btn btn--ghost" href={exportCsvUrl}>
            <IconDownload size={16} /> Export CSV
          </a>
          <Link to="/subscribers/new" className="btn btn--primary">
            <IconPlus size={16} /> Add connection
          </Link>
        </div>
      </header>

      <section className="stats-grid" aria-label="Key numbers">
        <StatCard
          label="Total connections"
          value={stats ? stats.total : "—"}
          hint={`${stats?.deactivated ?? 0} deactivated`}
          icon={<IconUsers size={20} />}
          tone="violet"
        />
        <StatCard
          label="Active STBs"
          value={stats ? stats.active : "—"}
          hint="Currently billing"
          icon={<IconTrend size={20} />}
          tone="green"
        />
        <StatCard
          label="Due in 7 days"
          value={stats ? stats.dueSoon : "—"}
          hint={stats && stats.overdue > 0 ? `${stats.overdue} already overdue` : "All renewals on track"}
          icon={<IconCalendar size={20} />}
          tone="amber"
        />
        <StatCard
          label="Collected this month"
          value={moneyData ? money(moneyData.thisMonth) : "—"}
          hint={moneyData ? `${moneyData.receiptsThisMonth} receipts · ${money(moneyData.today)} today` : undefined}
          icon={<IconWallet size={20} />}
          tone="cyan"
        />
      </section>

      <div className="dash-grid">
        <section className="card glass">
          <header className="card__head">
            <div>
              <h2>Collection trend</h2>
              <p>Money received across the last six months</p>
            </div>
            <span className="pill pill--soft">
              <IconTrend size={14} /> {money(summary.data?.stats.collected ?? 0)} lifetime
            </span>
          </header>

          {summary.error ? (
            <p className="inline-error">{summary.error}</p>
          ) : (
            <div className={`chart ${summary.loading ? "is-loading" : ""}`}>
              {(summary.data?.monthly ?? []).map((point) => (
                <div className="chart__col" key={point.month}>
                  <div className="chart__bar-area">
                    <div
                      className={`chart__bar ${point.total === 0 ? "chart__bar--empty" : ""}`}
                      style={{ height: `${point.total === 0 ? 4 : Math.max(10, (point.total / chartMax) * 100)}%` }}
                      title={`${monthLabel(point.month)}: ${money(point.total)} from ${point.receipts} receipts`}
                    >
                      <span className="chart__value">{point.total > 0 ? moneyShort(point.total) : ""}</span>
                    </div>
                  </div>
                  <span className="chart__label">{monthLabel(point.month)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="chart__legend">
            <span>
              <span className="chart__swatch" /> Receipts posted
            </span>
            <span>
              This month: <strong>{money(moneyData?.thisMonth ?? 0)}</strong>
            </span>
          </div>
        </section>

        <section className="card glass">
          <header className="card__head">
            <div>
              <h2>Renewal watchlist</h2>
              <p>Sorted by the next date due</p>
            </div>
            <IconCalendar size={18} />
          </header>

          {summary.data?.upcoming.length ? (
            <ul className="watchlist">
              {summary.data.upcoming.map((row) => (
                <li key={row.id}>
                  <Avatar name={row.name} size="sm" />
                  <div className="watchlist__text">
                    <Link to={`/subscribers/${row.id}`}>{row.name}</Link>
                    <span>
                      {row.vcNo} · {row.packageName || "No package"}
                    </span>
                  </div>
                  <div className="watchlist__right">
                    <span className="watchlist__date">{formatDate(row.nextRenewalDate)}</span>
                    <RenewalBadge date={row.nextRenewalDate} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<IconCalendar size={20} />}
              title="No renewals scheduled"
              message="Add a connection with a package to start tracking renewal dates."
              action={
                <Link to="/subscribers/new" className="btn btn--ghost btn--small">
                  Add a connection
                </Link>
              }
            />
          )}
        </section>
      </div>

      <section className="card glass table-card">
        <header className="card__head card__head--wrap">
          <div>
            <h2>Subscriber ledger</h2>
            <p>Sr no, connection details, package and money collected</p>
          </div>
          <div className="table-tools">
            <label className="search-box">
              <IconSearch size={16} />
              <input
                type="search"
                placeholder="Search name, VC, STB, mobile…"
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
                aria-label="Search subscribers"
              />
            </label>
            <select
              className="select select--compact"
              value={status}
              onChange={(e) => resetPage(setStatus)(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All statuses</option>
              <option value="active">Activated</option>
              <option value="deactivated">Deactivated</option>
            </select>
            <select
              className="select select--compact"
              value={due}
              onChange={(e) => resetPage(setDue)(e.target.value)}
              aria-label="Filter by renewal"
            >
              <option value="">Any renewal</option>
              <option value="overdue">Overdue</option>
              <option value="week">Due in 7 days</option>
            </select>
            <SortControl value={sortValue} onChange={(value) => resetPage(setSortValue)(value)} />
          </div>
        </header>

        {ledger.error ? (
          <div className="table-error">
            <p className="inline-error">{ledger.error}</p>
            <button type="button" className="btn btn--ghost btn--small" onClick={ledger.reload}>
              Try again
            </button>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="th-sr">Sr</th>
                  <th>Name</th>
                  <th>VC no</th>
                  <th>STB no</th>
                  <th>Status</th>
                  <th>Next renewal</th>
                  <th>Package</th>
                  <th className="th-right">Money paid</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {ledger.loading && !ledger.data
                  ? Array.from({ length: 5 }).map((_, i) => (
                      <tr key={`sk-${i}`} className="skeleton-row">
                        <td colSpan={9}>
                          <span className="skeleton" />
                        </td>
                      </tr>
                    ))
                  : ledger.data?.items.map((row, index) => (
                      <tr key={row.id}>
                        <td className="td-sr">{(page - 1) * PAGE_SIZE + index + 1}</td>
                        <td>
                          <div className="person">
                            <Avatar name={row.name} />
                            <div className="person__text">
                              <Link to={`/subscribers/${row.id}`} className="person__name">
                                {row.name}
                              </Link>
                              <span className="person__meta">{row.mobile || "No mobile"}</span>
                            </div>
                          </div>
                        </td>
                        <td className="mono">{row.vcNo}</td>
                        <td className="mono">{row.stbNo}</td>
                        <td>
                          <StatusPill status={row.status} />
                        </td>
                        <td>
                          <div className="renewal-cell">
                            <span>{formatDate(row.nextRenewalDate)}</span>
                            <RenewalBadge date={row.nextRenewalDate} state={row.renewalState} />
                          </div>
                        </td>
                        <td>
                          <span className="package-name">{row.packageName || "—"}</span>
                          {row.packagePrice != null ? (
                            <span className="package-price">{money(row.packagePrice)}/mo</span>
                          ) : null}
                        </td>
                        <td className="td-right">
                          <strong>{money(row.totalPaid)}</strong>
                          <span className="paid-count">
                            {row.paymentCount} {row.paymentCount === 1 ? "receipt" : "receipts"}
                          </span>
                        </td>
                        <td>
                          <Link to={`/subscribers/${row.id}`} className="row-link" aria-label={`Open ${row.name}`}>
                            <IconArrow size={16} />
                          </Link>
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>

            {!ledger.loading && ledger.data && ledger.data.items.length === 0 ? (
              <EmptyState
                icon={<IconPackage size={20} />}
                title="No connections found"
                message={
                  debouncedSearch || due || status !== "active"
                    ? "Try a different search or clear the filters."
                    : "Add your first STB connection to get started."
                }
                action={
                  <Link to="/subscribers/new" className="btn btn--primary btn--small">
                    <IconPlus size={16} /> Add connection
                  </Link>
                }
              />
            ) : null}
          </div>
        )}

        <footer className="table-card__foot">
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={ledger.data?.total ?? 0}
            onPage={setPage}
          />
          {ledger.data ? (
            <span className="table-total">
              Filtered collections: <strong>{money(ledger.data.totalPaid)}</strong>
            </span>
          ) : null}
        </footer>
      </section>

      <div className="dash-grid dash-grid--even">
        <section className="card glass">
          <header className="card__head">
            <div>
              <h2>Recent activity</h2>
              <p>Every write is recorded in the audit log</p>
            </div>
            <IconAlert size={18} />
          </header>
          {summary.data?.activity.length ? (
            <ul className="activity">
              {summary.data.activity.map((item) => (
                <li key={item.id}>
                  <span className={`activity__dot activity__dot--${item.entity}`} />
                  <div>
                    <p>{item.summary}</p>
                    <span>
                      {formatDateTime(item.createdAt)}
                      {item.actorName ? ` · ${item.actorName}` : ""}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No activity yet" message="Actions you take will appear here." />
          )}
        </section>

        <section className="card glass">
          <header className="card__head">
            <div>
              <h2>Package mix</h2>
              <p>Connections and revenue by pack</p>
            </div>
            <Link to="/packages" className="link-more">
              Manage <IconArrow size={14} />
            </Link>
          </header>
          <ul className="mix">
            {(summary.data?.packages ?? []).map((pkg) => {
              const max = Math.max(1, ...(summary.data?.packages.map((p) => p.connections) ?? [1]));
              return (
                <li key={pkg.id}>
                  <div className="mix__row">
                    <strong>{pkg.name}</strong>
                    <span>
                      {pkg.connections} {pkg.connections === 1 ? "STB" : "STBs"} · {money(pkg.revenue)}
                    </span>
                  </div>
                  <div className="mix__track">
                    <span style={{ width: `${Math.max(pkg.connections ? 4 : 0, (pkg.connections / max) * 100)}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

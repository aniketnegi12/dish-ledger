import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { FormEvent } from "react";
import { api } from "../api";
import { Avatar, EmptyState, RenewalBadge, StatusPill } from "../components/Bits";
import CopyButton from "../components/CopyButton";
import SortControl from "../components/SortControl";
import type { SortValue } from "../components/SortControl";
import { IconArrow, IconPlus, IconRefresh, IconSearch, IconUsers } from "../components/Icons";
import { formatDate, money } from "../format";
import { useDebounced, useDocumentTitle, useInfiniteScroll, usePullToRefresh } from "../hooks";
import type { Subscriber } from "../types";

const PAGE_SIZE = 20;

export default function Browse() {
  useDocumentTitle("All connections");
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get("search") || "");
  const [status, setStatus] = useState("all");
  const [sortValue, setSortValue] = useState<SortValue>("renewal-asc");
  const debouncedSearch = useDebounced(search, 300);

  const [items, setItems] = useState<Subscriber[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pageRef = useRef(1);
  const loadedRef = useRef(0);
  const requestRef = useRef(0);

  const { sort, dir } = useMemo(() => {
    const [key, direction] = sortValue.split("-") as [string, string];
    return { sort: key, dir: direction };
  }, [sortValue]);

  const load = useCallback(
    async (page: number, replace: boolean) => {
      const requestId = ++requestRef.current;
      if (replace) {
        setLoading(true);
        setError(null);
      } else {
        setLoadingMore(true);
      }
      try {
        const data = await api.subscribers.list({
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch,
          status,
          sort,
          dir,
        });
        if (requestId !== requestRef.current) return;
        setItems((previous) =>
          replace ? data.items : [...previous, ...data.items.filter((row) => !previous.some((item) => item.id === row.id))],
        );
        loadedRef.current = (replace ? 0 : loadedRef.current) + data.items.length;
        setTotal(data.total);
        setHasMore(loadedRef.current < data.total);
        pageRef.current = page;
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setError(err instanceof Error ? err.message : "Could not load connections.");
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [debouncedSearch, status, sort, dir],
  );

  // A new filter set starts from page one again.
  useEffect(() => {
    loadedRef.current = 0;
    pageRef.current = 1;
    setHasMore(false);
    void load(1, true);
  }, [load]);

  useEffect(() => {
    if (searchParams.get("search") !== search) {
      setSearchParams(search ? { search } : {}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore || error) return;
    void load(pageRef.current + 1, false);
  }, [loading, loadingMore, hasMore, error, load]);

  const sentinelRef = useInfiniteScroll(loadMore, hasMore && !error);
  const { pull, refreshing, armed } = usePullToRefresh(() => load(1, true));

  const onSearch = (event: FormEvent<HTMLInputElement>) => setSearch(event.currentTarget.value);

  return (
    <div className="page browse">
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
          <p className="eyebrow">All connections</p>
          <h1>Subscriber directory</h1>
          <p className="page__sub">
            {loading ? "Loading every connection…" : `${total} connection${total === 1 ? "" : "s"} · loads more as you scroll`}
          </p>
        </div>
        <div className="page__actions">
          <Link to="/subscribers/new" className="btn btn--primary">
            <IconPlus size={16} /> Add connection
          </Link>
        </div>
      </header>

      <section className="card glass table-card">
        <header className="card__head card__head--wrap">
          <div>
            <h2>Directory</h2>
            <p>Search across name, VC, STB and mobile</p>
          </div>
          <div className="table-tools">
            <label className="search-box">
              <IconSearch size={16} />
              <input
                type="search"
                placeholder="Search connections…"
                value={search}
                onChange={onSearch}
                aria-label="Search connections"
              />
            </label>
            <select
              className="select select--compact"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All statuses</option>
              <option value="active">Activated</option>
              <option value="deactivated">Deactivated</option>
            </select>
            <SortControl value={sortValue} onChange={setSortValue} />
          </div>
        </header>

        {error ? (
          <div className="table-error">
            <p className="inline-error">{error}</p>
            <button type="button" className="btn btn--ghost btn--small" onClick={() => load(1, true)}>
              Try again
            </button>
          </div>
        ) : null}

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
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
              {loading
                ? Array.from({ length: 8 }).map((_, index) => (
                    <tr className="skeleton-row" key={`load-${index}`}>
                      <td colSpan={8}>
                        <span className="skeleton" />
                      </td>
                    </tr>
                  ))
                : items.map((row) => (
                    <tr key={row.id}>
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
                      <td>
                        <span className="copy-cell">
                          <span className="mono">{row.vcNo}</span>
                          <CopyButton text={row.vcNo} ariaLabel={`Copy VC number for ${row.name}`} small />
                        </span>
                      </td>
                      <td>
                        <span className="copy-cell">
                          <span className="mono">{row.stbNo}</span>
                          <CopyButton text={row.stbNo} ariaLabel={`Copy STB number for ${row.name}`} small />
                        </span>
                      </td>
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
                        {row.packagePrice != null ? <span className="package-price">{money(row.packagePrice)}/mo</span> : null}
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

          {!loading && items.length === 0 && !error ? (
            <EmptyState
              icon={<IconUsers size={20} />}
              title="No connections found"
              message={
                debouncedSearch || status !== "all"
                  ? "Try a different search or clear the status filter."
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

        <footer className="table-card__foot">
          <span className="table-total">
            {loadingMore ? (
              <span className="spinner-wrap">
                <span className="spinner" aria-hidden="true" />
                <span className="spinner-label">Loading more…</span>
              </span>
            ) : hasMore ? (
              "Scroll for more"
            ) : items.length ? (
              "That's every connection in this filter."
            ) : null}
          </span>
          <span className="pagination__info">
            Showing <strong>{items.length}</strong> of <strong>{total}</strong>
          </span>
        </footer>

        <div ref={sentinelRef} className="scroll-sentinel" aria-hidden="true">
          {hasMore ? <span className="pulse-dots"><span /><span /><span /></span> : null}
        </div>
      </section>
    </div>
  );
}

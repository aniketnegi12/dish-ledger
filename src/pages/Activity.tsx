import { useState } from "react";
import { Pagination } from "../components/Bits";
import { EmptyState } from "../components/Bits";
import { IconSearch, IconShield } from "../components/Icons";
import { api } from "../api";
import { formatDateTime } from "../format";
import { useApi, useDebounced, useDocumentTitle } from "../hooks";

const PAGE_SIZE = 40;

export default function Activity() {
  useDocumentTitle("Activity");
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState("");
  const [action, setAction] = useState("");
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search);

  const activity = useApi(
    () => api.activity({ page, pageSize: PAGE_SIZE, entity, action, search: debounced }),
    [page, entity, action, debounced],
  );

  const rows = activity.data?.items ?? [];

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Audit trail</p>
          <h1>Activity</h1>
          <p className="page__sub">
            {activity.data ? `${activity.data.total} recorded changes, newest first` : "Loading the audit trail…"}
          </p>
        </div>
      </header>

      <section className="card glass table-card">
        <header className="card__head card__head--wrap">
          <div>
            <h2>Every change to the ledger</h2>
            <p>Payments, package changes, reminders and sign-ins, with who did them and when.</p>
          </div>
          <div className="table-tools">
            <label className="search-box">
              <IconSearch size={16} />
              <input
                type="search"
                placeholder="Search the trail…"
                value={search}
                onChange={(event) => {
                  setPage(1);
                  setSearch(event.target.value);
                }}
                aria-label="Search activity"
              />
            </label>
            <label className="date-filter">
              <span>Area</span>
              <select
                className="input input--compact"
                value={entity}
                onChange={(event) => {
                  setPage(1);
                  setEntity(event.target.value);
                }}
                aria-label="Filter by area"
              >
                <option value="">All</option>
                {(activity.data?.entities ?? []).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="date-filter">
              <span>Action</span>
              <select
                className="input input--compact"
                value={action}
                onChange={(event) => {
                  setPage(1);
                  setAction(event.target.value);
                }}
                aria-label="Filter by action"
              >
                <option value="">All</option>
                {(activity.data?.actions ?? []).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </header>

        {activity.error ? <p className="inline-error">{activity.error}</p> : null}

        {rows.length ? (
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Area</th>
                  <th>Action</th>
                  <th>What happened</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((entry) => (
                  <tr key={entry.id}>
                    <td className="muted-cell">{formatDateTime(entry.createdAt)}</td>
                    <td>
                      <span className="pill pill--soft">{entry.entity}</span>
                    </td>
                    <td className="muted-cell">{entry.action.replaceAll("_", " ")}</td>
                    <td>{entry.summary}</td>
                    <td className="muted-cell">{entry.actorName || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<IconShield size={20} />}
            title={activity.loading ? "Loading the trail…" : "Nothing recorded yet"}
            message={
              activity.loading
                ? "One moment."
                : search || entity || action
                  ? "No entries match those filters."
                  : "Payments, package changes and sign-ins will show up here."
            }
          />
        )}

        <footer className="table-card__foot">
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={activity.data?.total ?? 0}
            onPage={setPage}
          />
        </footer>
      </section>
    </div>
  );
}

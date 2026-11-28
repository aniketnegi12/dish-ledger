import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { daysUntil, initials, relativeRenewal } from "../format";
import type { RenewalState, Subscriber } from "../types";
import { IconChevronLeft, IconChevronRight, IconSparkle } from "./Icons";

export function StatusPill({ status }: { status: "active" | "deactivated" }) {
  return (
    <span className={`pill ${status === "active" ? "pill--good" : "pill--muted"}`}>
      <span className={`dot ${status === "active" ? "dot--pulse" : ""}`} />
      {status === "active" ? "Activated" : "Deactivated"}
    </span>
  );
}

export function RenewalBadge({ date, state }: { date: string | null; state?: RenewalState }) {
  const days = daysUntil(date);
  let tone: "good" | "warn" | "bad" | "muted" = "good";
  if (!date) tone = "muted";
  else if (state === "inactive") tone = "muted";
  else if (days !== null && days < 0) tone = "bad";
  else if (days !== null && days <= 7) tone = "warn";
  return <span className={`renewal renewal--${tone}`}>{relativeRenewal(date)}</span>;
}

export function Avatar({ name, size }: { name: string; size?: "sm" }) {
  const hue = [...name].reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 360;
  return (
    <span
      className={`avatar ${size === "sm" ? "avatar--sm" : ""}`}
      style={{ background: `linear-gradient(140deg, hsl(${hue} 70% 62% / .9), hsl(${(hue + 70) % 360} 80% 55% / .75))` }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

type StatProps = {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: ReactNode;
  tone?: "violet" | "cyan" | "green" | "amber" | "rose";
  to?: string;
};

export function StatCard({ label, value, hint, icon, tone = "violet", to }: StatProps) {
  const body = (
    <>
      <span className={`stat__icon stat__icon--${tone}`}>{icon}</span>
      <div className="stat__body">
        <span className="stat__label">{label}</span>
        <strong className="stat__value">{value}</strong>
        {hint ? <span className="stat__hint">{hint}</span> : null}
      </div>
    </>
  );
  return to ? (
    <Link to={to} className="stat glass glass--hover">
      {body}
    </Link>
  ) : (
    <div className="stat glass">{body}</div>
  );
}

export function EmptyState({
  title,
  message,
  action,
  icon,
}: {
  title: string;
  message: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty__icon">{icon ?? <IconSparkle size={22} />}</span>
      <h3>{title}</h3>
      <p>{message}</p>
      {action}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="pagination">
      <span className="pagination__info">
        Showing <strong>{from}</strong>–<strong>{to}</strong> of <strong>{total}</strong>
      </span>
      <div className="pagination__controls">
        <button type="button" className="icon-btn" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <IconChevronLeft />
        </button>
        <span className="pagination__page">
          {page} / {pages}
        </span>
        <button type="button" className="icon-btn" onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page">
          <IconChevronRight />
        </button>
      </div>
    </div>
  );
}

export function SubscriberCell({ subscriber }: { subscriber: Subscriber }) {
  return (
    <div className="person">
      <Avatar name={subscriber.name} />
      <div className="person__text">
        <Link to={`/subscribers/${subscriber.id}`} className="person__name">
          {subscriber.name}
        </Link>
        <span className="person__meta">{subscriber.mobile || "No mobile saved"}</span>
      </div>
    </div>
  );
}

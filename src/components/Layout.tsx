import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { api, ApiError } from "../api";
import type { LedgerOption } from "../types";
import { useAuth, useToast } from "../App";
import { Avatar } from "./Bits";
import { formatDate, todayIso } from "../format";
import { Field, FormError } from "./Form";
import Modal from "./Modal";
import SearchPalette from "./SearchPalette";
import { AppFooter, ThemeToggle } from "./Chrome";
import {
  IconCalendar,
  IconChat,
  IconClose,
  IconDashboard,
  IconKey,
  IconLogo,
  IconLogout,
  IconMenu,
  IconPackage,
  IconPlus,
  IconReceipt,
  IconRocket,
  IconSearch,
  IconShield,
  IconTrend,
  IconUsers,
} from "./Icons";

const NAV = [
  { to: "/", label: "Dashboard", icon: IconDashboard, end: true },
  { to: "/subscribers/new", label: "Add connection", icon: IconPlus, end: false },
  { to: "/payments", label: "Payments", icon: IconReceipt, end: false },
  { to: "/monthly", label: "Monthly ledger", icon: IconCalendar, end: false },
  { to: "/reminders", label: "Reminders", icon: IconChat, end: false },
  { to: "/packages", label: "Packages", icon: IconPackage, end: false },
];

const NAV_MORE = [
  { to: "/subscribers", label: "All connections", icon: IconUsers, end: true },
  { to: "/analytics", label: "Analytics", icon: IconTrend, end: false },
  { to: "/activity", label: "Activity", icon: IconTrend, end: false },
  { to: "/backup", label: "Backup", icon: IconShield, end: false },
  { to: "/settings", label: "Settings", icon: IconShield, end: false },
  { to: "/readiness", label: "Launch check", icon: IconRocket, end: false },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Only the platform admin gets the list of every ledger.
  const moreLinks =
    user?.role === "admin"
      ? [{ to: "/ledgers", label: "All ledgers", icon: IconUsers, end: true }, ...NAV_MORE]
      : NAV_MORE;

  useEffect(() => {
    setDrawer(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Owner accounts use their own colour set; see styles.css.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.role = user?.role === "owner" ? "owner" : "admin";
    return () => {
      delete root.dataset.role;
    };
  }, [user?.role]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      toast({ title: "Signed out", message: "See you at the next renewal.", tone: "info" });
    } catch {
      toast({ title: "Could not sign out", message: "The server did not respond.", tone: "error" });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="shell">
      <aside className={`sidebar glass ${drawer ? "is-open" : ""}`}>
        <div className="brand">
          <span className="brand__mark">
            <IconLogo size={38} />
          </span>
          <span className="brand__text">
            <strong>Dish Ledger</strong>
            <small>Subscriber desk</small>
          </span>
          <button type="button" className="icon-btn drawer-close" onClick={() => setDrawer(false)} aria-label="Close menu">
            <IconClose />
          </button>
        </div>

        <nav className="nav" aria-label="Main navigation">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `nav__link ${isActive ? "is-active" : ""}`}
            >
              <span className="nav__icon">
                <Icon size={19} />
              </span>
              {label}
            </NavLink>
          ))}
          <span className="nav__divider" aria-hidden="true" />
          {moreLinks.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `nav__link nav__link--muted ${isActive ? "is-active" : ""}`}
            >
              <span className="nav__icon">
                <Icon size={18} />
              </span>
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar__foot">
          <div className="user-chip">
            <Avatar name={user?.displayName || "Admin"} size="sm" />
            <span className="user-chip__text">
              <strong>{user?.displayName}</strong>
              <small>{user?.username ? `@${user.username}` : "Account"}</small>
            </span>
          </div>
          <div className="user-chip__actions">
            <button type="button" className="icon-btn" onClick={() => setPasswordOpen(true)} title="Change password" aria-label="Change password">
              <IconKey />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onLogout}
              disabled={signingOut}
              title="Sign out"
              aria-label="Sign out"
            >
              <IconLogout />
            </button>
          </div>
        </div>
      </aside>

      {drawer ? <div className="drawer-scrim" onClick={() => setDrawer(false)} aria-hidden="true" /> : null}

      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn topbar__menu" onClick={() => setDrawer(true)} aria-label="Open menu">
            <IconMenu />
          </button>
          <div className="topbar__title">
            <span className="topbar__eyebrow">Dish Ledger</span>
            <span className="topbar__date">{formatDate(todayIso())}</span>
          </div>
          <div className="topbar__actions">
            {user?.role === "admin" ? <LedgerPicker /> : null}
            <button
              type="button"
              className="search-trigger"
              onClick={() => setSearchOpen(true)}
              aria-label="Search the ledger"
              title="Search the ledger (⌘K)"
            >
              <IconSearch size={16} />
              <span className="search-trigger__text">Search</span>
              <kbd className="search-trigger__kbd">⌘K</kbd>
            </button>
            <ThemeToggle />
            <NavLink to="/subscribers/new" className="btn btn--primary btn--small topbar__new">
              <IconPlus size={16} /> <span className="topbar__new-text">New connection</span>
            </NavLink>
            <span title={user?.displayName}>
              <Avatar name={user?.displayName || "Admin"} />
            </span>
          </div>
        </header>

        <main className="content" id="main-content" tabIndex={-1}>
          <Outlet />
        </main>

        <AppFooter />
      </div>

      <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}

function LedgerPicker() {
  const [items, setItems] = useState<LedgerOption[]>([]);
  const [current, setCurrent] = useState(() => localStorage.getItem("dl-ledger-id") || "");

  useEffect(() => {
    api.ledgers
      .list()
      .then((result) => setItems(result.items))
      .catch(() => setItems([]));
  }, []);

  const change = (value: string) => {
    if (value) localStorage.setItem("dl-ledger-id", value);
    else localStorage.removeItem("dl-ledger-id");
    setCurrent(value);
    window.location.reload();
  };

  return (
    <select
      className="input input--compact ledger-picker"
      value={current}
      onChange={(event) => change(event.target.value)}
      aria-label="Open a ledger"
      title="Open any ledger"
    >
      <option value="">My own ledger</option>
      {items
        .filter((ledger) => ledger.role !== "admin")
        .map((ledger) => (
          <option key={ledger.id} value={ledger.id}>
            {ledger.displayName} (@{ledger.username}) · {ledger.subscribers}
          </option>
        ))}
    </select>
  );
}

function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="input-with-toggle">
      <input
        id={id}
        className="input"
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
      />
      <button
        type="button"
        className="input-toggle"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
      >
        {visible ? "Hide" : "Show"}
      </button>
    </div>
  );
}

function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setCurrent("");
      setNext("");
      setConfirm("");
      setError("");
      setFields({});
    }
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setFields({});
    if (next.length < 8) {
      setFields({ newPassword: "Use at least 8 characters" });
      return;
    }
    if (next !== confirm) {
      setFields({ confirm: "Passwords do not match" });
      return;
    }
    setBusy(true);
    try {
      await api.auth.changePassword(current, next);
      toast({ title: "Password updated", message: "Other sessions were signed out.", tone: "success" });
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields || {});
      } else {
        setError("Could not update the password.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Change password" subtitle="Use at least 8 characters.">
      <form className="form" onSubmit={submit} id="password-form">
        <FormError>{error}</FormError>
        <Field label="Current password" htmlFor="pw-current" error={fields.currentPassword} required>
          <PasswordInput id="pw-current" value={current} onChange={setCurrent} autoComplete="current-password" />
        </Field>
        <Field label="New password" htmlFor="pw-next" error={fields.newPassword} required>
          <PasswordInput id="pw-next" value={next} onChange={setNext} autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password" htmlFor="pw-confirm" error={fields.confirm} required>
          <PasswordInput id="pw-confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        </Field>
        <div className="modal__inline-actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? "Saving…" : "Update password"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

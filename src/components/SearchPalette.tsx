import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useDebounced } from "../hooks";
import { Avatar } from "./Bits";
import {
  IconAlert,
  IconArrow,
  IconCalendar,
  IconDashboard,
  IconHelp,
  IconPackage,
  IconPlus,
  IconReceipt,
  IconRocket,
  IconSearch,
  IconUsers,
} from "./Icons";
import type { Subscriber } from "../types";

type Props = { open: boolean; onClose: () => void };

type PaletteItem = {
  key: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  run: () => void;
};

const QUICK_LINKS = [
  { to: "/", label: "Dashboard", hint: "Overview & subscriber ledger", icon: <IconDashboard size={17} /> },
  { to: "/subscribers", label: "All connections", hint: "Browse every subscriber", icon: <IconUsers size={17} /> },
  { to: "/subscribers/new", label: "Add connection", hint: "New subscriber and STB", icon: <IconPlus size={17} /> },
  { to: "/payments", label: "Record a payment", hint: "Receipts & collections", icon: <IconReceipt size={17} /> },
  { to: "/monthly", label: "Monthly ledger", hint: "Month-wise collections", icon: <IconCalendar size={17} /> },
  { to: "/packages", label: "Packages", hint: "Plans and pricing", icon: <IconPackage size={17} /> },
  { to: "/help", label: "Help & FAQ", hint: "How the ledger works", icon: <IconHelp size={17} /> },
  { to: "/readiness", label: "Launch check", hint: "Go / no-go systems check", icon: <IconRocket size={17} /> },
];

export default function SearchPalette({ open, onClose }: Props) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const debounced = useDebounced(query, 220);
  const [results, setResults] = useState<Subscriber[]>([]);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      setError(null);
      setSearching(false);
      setActive(0);
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const term = debounced.trim();
    if (term.length < 2) {
      setResults([]);
      setTotal(0);
      setSearching(false);
      setError(null);
      return;
    }
    let alive = true;
    setSearching(true);
    setError(null);
    api.subscribers
      .list({ search: term, pageSize: 6, status: "all", sort: "name" })
      .then((page) => {
        if (!alive) return;
        setResults(page.items);
        setTotal(page.total);
        setActive(0);
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : "Search failed.");
      })
      .finally(() => {
        if (alive) setSearching(false);
      });
    return () => {
      alive = false;
    };
  }, [open, debounced]);

  const term = query.trim().toLowerCase();

  const items = useMemo<PaletteItem[]>(() => {
    const links: PaletteItem[] = QUICK_LINKS.filter(
      (link) => !term || link.label.toLowerCase().includes(term) || link.hint.toLowerCase().includes(term),
    ).map((link) => ({
      key: `link-${link.to}`,
      label: link.label,
      hint: link.hint,
      icon: link.icon,
      run: () => navigate(link.to),
    }));

    const people: PaletteItem[] = results.map((subscriber) => ({
      key: `person-${subscriber.id}`,
      label: subscriber.name,
      hint: `${subscriber.vcNo} · ${subscriber.packageName || "No package"} · ${subscriber.status}`,
      icon: <Avatar name={subscriber.name} size="sm" />,
      run: () => navigate(`/subscribers/${subscriber.id}`),
    }));

    if (results.length && total > results.length) {
      people.push({
        key: "see-all",
        label: `See all ${total} matches`,
        hint: `Open every connection matching “${query.trim()}”`,
        icon: <IconArrow size={17} />,
        run: () => navigate(`/subscribers?search=${encodeURIComponent(query.trim())}`),
      });
    }

    return [...links, ...people];
  }, [term, results, total, query, navigate]);

  const groups = useMemo(() => {
    const linkCount = items.filter((item) => item.key.startsWith("link-")).length;
    return [
      { title: "Go to", items: items.slice(0, linkCount) },
      { title: "Connections", items: items.slice(linkCount) },
    ].filter((group) => group.items.length > 0);
  }, [items]);

  useEffect(() => {
    if (active >= items.length) setActive(Math.max(0, items.length - 1));
  }, [items.length, active]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setActive((current) => Math.min(items.length - 1, current + 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActive((current) => Math.max(0, current - 1));
      } else if (event.key === "Enter") {
        event.preventDefault();
        items[active]?.run();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, items, active, onClose]);

  const activeKey = items[active]?.key ?? "";

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(activeKey)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeKey, open]);

  if (!open) return null;

  let index = -1;

  return createPortal(
    <div
      className="palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="palette glass" role="dialog" aria-modal="true" aria-label="Search the ledger">
        <label className="palette__search">
          <IconSearch size={18} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search subscribers, VC / STB numbers, pages…"
            aria-label="Search the ledger"
            autoComplete="off"
          />
          <kbd>Esc</kbd>
        </label>

        <div className="palette__body" ref={listRef}>
          {error ? (
            <p className="palette__error">
              <IconAlert size={15} /> {error}
            </p>
          ) : null}

          {searching && results.length === 0 ? (
            <div className="palette__loading">
              {[0, 1, 2].map((row) => (
                <div className="palette__skeleton" key={row}>
                  <span className="skeleton skeleton--avatar" />
                  <span className="skeleton" />
                </div>
              ))}
            </div>
          ) : null}

          {groups.map((group) => (
            <div className="palette__group" key={group.title}>
              <span className="palette__group-title">{group.title}</span>
              {group.items.map((item) => {
                index += 1;
                const isActive = index === active;
                return (
                  <button
                    type="button"
                    key={item.key}
                    data-key={item.key}
                    className={`palette__row ${isActive ? "is-active" : ""}`}
                    onMouseEnter={() => setActive(items.findIndex((entry) => entry.key === item.key))}
                    onClick={() => {
                      item.run();
                      onClose();
                    }}
                  >
                    <span className="palette__icon">{item.icon}</span>
                    <span className="palette__text">
                      <strong>{item.label}</strong>
                      {item.hint ? <span>{item.hint}</span> : null}
                    </span>
                    <IconArrow size={15} />
                  </button>
                );
              })}
            </div>
          ))}

          {!searching && !error && items.length === 0 ? (
            <div className="palette__empty">
              <IconSearch size={20} />
              <strong>Nothing matched “{query.trim()}”</strong>
              <p>Try a name, VC number, STB number or mobile.</p>
            </div>
          ) : null}
        </div>

        <footer className="palette__foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> to move
          </span>
          <span>
            <kbd>↵</kbd> to open
          </span>
          <span>
            <kbd>⌘</kbd> <kbd>K</kbd> anywhere
          </span>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

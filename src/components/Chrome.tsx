import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useToast } from "../App";
import { copyText } from "../lib/clipboard";
import {
  APP_VERSION,
  BUILD_TIME,
  applyTheme,
  describeAttribution,
  readAttribution,
  readConsent,
  readTheme,
  saveConsent,
  storeTheme,
} from "../lib/prefs";
import type { Consent, Theme } from "../lib/prefs";
import {
  IconArrowUp,
  IconChat,
  IconCheck,
  IconClose,
  IconCopy,
  IconHelp,
  IconMoon,
  IconRocket,
  IconShield,
  IconSun,
} from "./Icons";

/* ------------------------------- skip link ------------------------------- */

export function SkipLink() {
  return (
    <a className="skip-link" href="#main-content">
      Skip to content
    </a>
  );
}

/* ----------------------------- scroll progress --------------------------- */

export function ScrollProgress({ value }: { value: number }) {
  return (
    <div className="scroll-progress" aria-hidden="true">
      <span style={{ transform: `scaleX(${Math.max(0, Math.min(1, value))})` }} />
    </div>
  );
}

/* ------------------------------- back to top ------------------------------ */

export function BackToTop({ visible }: { visible: boolean }) {
  return (
    <button
      type="button"
      className={`back-to-top ${visible ? "is-visible" : ""}`}
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Back to top"
      tabIndex={visible ? 0 : -1}
    >
      <IconArrowUp size={18} />
    </button>
  );
}

/* ------------------------------ theme toggle ------------------------------ */

export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(() => readTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const next: Theme = theme === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      className={`icon-btn theme-toggle ${className || ""}`}
      onClick={() => {
        storeTheme(next);
        setTheme(next);
      }}
      aria-label={`Switch to ${next} mode`}
      aria-pressed={theme === "light"}
      title={`Switch to ${next} mode`}
    >
      {theme === "dark" ? <IconSun size={17} /> : <IconMoon size={17} />}
    </button>
  );
}

/* ----------------------------- cookie banner ------------------------------ */

export function CookieBanner() {
  const toast = useToast();
  const [consent, setConsent] = useState<Consent | null>(() => readConsent());

  if (consent) return null;

  const choose = (next: Consent) => {
    saveConsent(next);
    setConsent(next);
    toast({
      title: next === "all" ? "Thanks — preferences saved" : "Essential cookies only",
      message: "You can change this any time from Help.",
      tone: "info",
    });
  };

  return (
    <aside className="cookie-banner glass" aria-label="Cookie notice">
      <span className="cookie-banner__icon">
        <IconShield size={20} />
      </span>
      <div className="cookie-banner__body">
        <strong>Cookies, kept boring</strong>
        <p>
          One essential session cookie keeps you signed in. If you allow analytics, Google Analytics 4 receives
          page views only — never subscriber or payment details.
        </p>
        <details className="cookie-banner__details">
          <summary>What is stored?</summary>
          <ul>
            <li>A signed session cookie for the server.</li>
            <li>Theme, consent and campaign source saved in this browser only.</li>
            <li>Google Analytics 4 loads only after you allow analytics; advertising storage stays off.</li>
          </ul>
        </details>
      </div>
      <div className="cookie-banner__actions">
        <button type="button" className="btn btn--ghost btn--small" onClick={() => choose("essential")}>
          Essential only
        </button>
        <button type="button" className="btn btn--primary btn--small" onClick={() => choose("all")}>
          Allow analytics
        </button>
      </div>
    </aside>
  );
}

/* --------------------------- floating contact ---------------------------- */

export function FloatingContact() {
  const location = useLocation();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const message = [
    "Hi — I need a hand with Dish Ledger.",
    `Page: ${location.pathname}`,
    `Version: ${APP_VERSION} (built ${new Date(BUILD_TIME).toLocaleString("en-IN")})`,
    `Source: ${describeAttribution(readAttribution())}`,
    `Browser: ${navigator.userAgent}`,
    `Viewport: ${window.innerWidth}×${window.innerHeight}`,
    "",
    "What happened:",
  ].join("\n");

  const onCopy = async () => {
    const ok = await copyText(message);
    toast({
      title: ok ? "Message copied" : "Could not copy",
      message: ok ? "Paste it wherever you talk to your support contact." : "Copy the details manually.",
      tone: ok ? "success" : "error",
    });
  };

  return (
    <div className="contact-fab" ref={panelRef}>
      {open ? (
        <div className="contact-panel glass" role="dialog" aria-label="Contact and support">
          <header className="contact-panel__head">
            <div>
              <h2>Need a hand?</h2>
              <p>A ready-to-send note with the context support needs.</p>
            </div>
            <button type="button" className="icon-btn icon-btn--small" onClick={() => setOpen(false)} aria-label="Close contact panel">
              <IconClose size={16} />
            </button>
          </header>
          <pre className="contact-panel__preview">{message}</pre>
          <div className="contact-panel__actions">
            <button type="button" className="btn btn--ghost btn--small" onClick={onCopy}>
              <IconCopy size={15} /> Copy message
            </button>
            <a
              className="btn btn--ghost btn--small"
              href={`https://wa.me/?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noreferrer noopener"
            >
              <IconChat size={15} /> WhatsApp
            </a>
            <a
              className="btn btn--primary btn--small"
              href={`mailto:?subject=${encodeURIComponent("Dish Ledger support")}&body=${encodeURIComponent(message)}`}
            >
              Email it
            </a>
          </div>
          <Link to="/help" className="contact-panel__link" onClick={() => setOpen(false)}>
            <IconHelp size={14} /> Browse the help centre
          </Link>
        </div>
      ) : null}
      <button
        type="button"
        className={`contact-fab__button ${open ? "is-open" : ""}`}
        onClick={() => setOpen((current) => !current)}
        aria-label={open ? "Close contact panel" : "Contact support"}
        aria-expanded={open}
      >
        {open ? <IconClose size={20} /> : <IconChat size={21} />}
        <span className="contact-fab__label">Contact</span>
      </button>
    </div>
  );
}

/* -------------------------------- footer -------------------------------- */

export function AppFooter() {
  const [now] = useState(() => new Date());
  const updated = new Date(BUILD_TIME);
  const updatedLabel = Number.isNaN(updated.getTime())
    ? "today"
    : updated.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

  return (
    <footer className="app-footer">
      <div className="app-footer__meta">
        <span className="app-footer__dot" aria-hidden="true">
          <IconCheck size={12} />
        </span>
        <span>
          Last updated <strong>{updatedLabel}</strong> · v{APP_VERSION} · checked {now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
      <nav className="app-footer__links" aria-label="Footer">
        <Link to="/help">Help &amp; FAQ</Link>
        <Link to="/readiness">
          <IconRocket size={13} /> Launch check
        </Link>
        <span className="app-footer__local">Local-first · SQLite</span>
      </nav>
    </footer>
  );
}

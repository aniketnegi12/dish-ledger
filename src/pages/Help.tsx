import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useToast } from "../App";
import CopyButton from "../components/CopyButton";
import {
  IconArrow,
  IconCalendar,
  IconCheck,
  IconChevronRight,
  IconHelp,
  IconPackage,
  IconPrinter,
  IconRocket,
  IconSearch,
  IconShield,
  IconWallet,
} from "../components/Icons";
import { useDocumentTitle } from "../hooks";
import { describeAttribution, readAttribution, readConsent, saveConsent } from "../lib/prefs";
import type { Consent } from "../lib/prefs";
import { formatDateTime } from "../format";

type Faq = { id: string; question: string; answer: string };

const FAQS: Faq[] = [
  {
    id: "renewal",
    question: "How does a payment move the renewal date?",
    answer:
      "A receipt extends the due date from the later of today or the current due date, using the days covered by the pack. Paying early never loses days, and paying late still starts the new cycle from today.",
  },
  {
    id: "undo",
    question: "Can I undo a payment?",
    answer:
      "Administrators can delete a receipt from the payments table or from a connection's history. The renewal date is recalculated from the receipts that remain, so a mistaken entry never leaves the ledger out of sync.",
  },
  {
    id: "deactivate",
    question: "What happens when I deactivate a connection?",
    answer:
      "The subscriber and receipts stay in the ledger, but the connection stops appearing as active and is left out of active renewal tracking. Recording a new payment with “advance renewal” switched on reactivates it automatically.",
  },
  {
    id: "packages",
    question: "Do package changes rewrite old receipts?",
    answer:
      "No. Each receipt keeps the pack it was collected against. Changing a package only affects the connection from that moment and future payments, and every change is kept in the package history timeline.",
  },
  {
    id: "storage",
    question: "Where is my data stored?",
    answer:
      "The whole ledger lives in a local SQLite database on the machine running the app. There is no cloud account, no external database and no third-party analytics unless you explicitly accept them.",
  },
  {
    id: "backup",
    question: "How do I back up or export the ledger?",
    answer:
      "Use “Export CSV” on the dashboard to download every subscriber with their package, renewal and money paid. For a full backup, copy the data folder next to the server — it contains the SQLite file.",
  },
  {
    id: "mobile",
    question: "Does it work on a phone at the counter?",
    answer:
      "Yes. The layout switches to a single column, the navigation becomes a drawer, tables scroll horizontally and lists support pull-to-refresh. Recording payments takes the same number of taps as on a desktop.",
  },
  {
    id: "cookies",
    question: "What do the cookie choices actually change?",
    answer:
      "Essential-only keeps the signed session cookie needed to stay logged in. Allow analytics loads Google Analytics 4 and sends page views only; subscriber names, payment details and other ledger records are never sent. You can change your choice below at any time.",
  },
  {
    id: "password",
    question: "How do I change my password?",
    answer:
      "Open the key icon in the sidebar, enter the current password and pick a new one of at least eight characters. Other sessions are signed out once the password changes.",
  },
  {
    id: "launch",
    question: "What is the launch check page?",
    answer:
      "It runs a live, in-browser audit of the app — title, meta description, favicon, accessible names, print styles, HTTPS, search, export and more — and shows a GO / NO-GO tile for each check so you know what is left before shipping.",
  },
];

const QUICK_LINKS = [
  { to: "/subscribers/new", label: "Add a connection", icon: <IconPackage size={17} /> },
  { to: "/payments", label: "Record a payment", icon: <IconWallet size={17} /> },
  { to: "/monthly", label: "Monthly ledger", icon: <IconCalendar size={17} /> },
  { to: "/readiness", label: "Launch check", icon: <IconRocket size={17} /> },
];

export default function Help() {
  useDocumentTitle("Help & FAQ");
  const location = useLocation();
  const toast = useToast();
  const [openId, setOpenId] = useState<string | null>("renewal");
  const [consent, setConsent] = useState<Consent | null>(() => readConsent());
  const attribution = readAttribution();

  useEffect(() => {
    if (!location.hash) return;
    const target = document.querySelector(location.hash);
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [location.hash]);

  const chooseConsent = (next: Consent) => {
    saveConsent(next);
    setConsent(next);
    toast({
      title: "Cookie preference updated",
      message: next === "all" ? "Google Analytics page views are enabled." : "Only the essential session cookie will be used.",
      tone: "info",
    });
  };

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Help centre</p>
          <h1>How the ledger works</h1>
          <p className="page__sub">
            Short answers to the questions that come up at the counter, plus what this app stores in your browser.
          </p>
        </div>
        <div className="page__actions">
          <button type="button" className="btn btn--ghost" onClick={() => window.print()}>
            <IconPrinter size={16} /> Print this page
          </button>
        </div>
      </header>

      <section className="quick-grid" aria-label="Shortcuts">
        {QUICK_LINKS.map((link) => (
          <Link to={link.to} className="quick-card glass glass--hover" key={link.to}>
            <span className="quick-card__icon">{link.icon}</span>
            <span className="quick-card__text">
              <strong>{link.label}</strong>
              <small>Open</small>
            </span>
            <IconChevronRight size={15} />
          </Link>
        ))}
      </section>

      <div className="help-layout">
        <section className="card glass faq-card">
          <header className="card__head">
            <div>
              <h2>Frequently asked</h2>
              <p>{FAQS.length} answers · tap a question to expand</p>
            </div>
            <IconHelp size={18} />
          </header>

          <div className="faq-list">
            {FAQS.map((faq, index) => {
              const open = openId === faq.id;
              return (
                <article className={`faq ${open ? "is-open" : ""}`} key={faq.id} id={faq.id}>
                  <h3>
                    <button
                      type="button"
                      className="faq__question"
                      aria-expanded={open}
                      aria-controls={`faq-panel-${faq.id}`}
                      onClick={() => setOpenId(open ? null : faq.id)}
                    >
                      <span className="faq__index">{String(index + 1).padStart(2, "0")}</span>
                      <span className="faq__label">{faq.question}</span>
                      <span className="faq__chevron" aria-hidden="true">
                        <IconChevronRight size={16} />
                      </span>
                    </button>
                  </h3>
                  <div className="faq__panel" id={`faq-panel-${faq.id}`} role="region" hidden={!open}>
                    <p>{faq.answer}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <aside className="help-side">
          <section className="card glass" id="privacy">
            <header className="card__head">
              <div>
                <h2>Privacy &amp; cookies</h2>
                <p>Stored on this device</p>
              </div>
              <IconShield size={18} />
            </header>
            <div className="consent-row">
              <span className={`pill ${consent ? "pill--good" : "pill--muted"}`}>
                <IconCheck size={13} /> {consent ? (consent === "all" ? "Analytics enabled" : "Essential only") : "Not chosen"}
              </span>
              <div className="consent-actions">
                <button
                  type="button"
                  className={`btn btn--ghost btn--small ${consent === "essential" ? "is-selected" : ""}`}
                  onClick={() => chooseConsent("essential")}
                >
                  Essential
                </button>
                <button
                  type="button"
                  className={`btn btn--ghost btn--small ${consent === "all" ? "is-selected" : ""}`}
                  onClick={() => chooseConsent("all")}
                >
                  Allow analytics
                </button>
              </div>
            </div>
            <ul className="privacy-list">
              <li>
                <strong>Session cookie</strong>
                <span>Keeps you signed in. Always on.</span>
              </li>
              <li>
                <strong>Theme &amp; consent</strong>
                <span>Saved in localStorage on this browser.</span>
              </li>
              <li>
                <strong>Product analytics</strong>
                <span>{consent === "all" ? "GA4 page views only; no ledger details." : "Off unless you allow analytics."}</span>
              </li>
              <li>
                <strong>Campaign source</strong>
                <span>{describeAttribution(attribution)}</span>
              </li>
              {attribution?.landedAt ? (
                <li>
                  <strong>First visit</strong>
                  <span>{formatDateTime(attribution.landedAt)}</span>
                </li>
              ) : null}
            </ul>
            <div className="consent-copy">
              <CopyButton
                text={JSON.stringify({ consent, attribution }, null, 2)}
                label="Copy privacy details"
                tone="chip"
              />
            </div>
          </section>

          <section className="card glass">
            <header className="card__head">
              <div>
                <h2>Still stuck?</h2>
                <p>Send the context with one tap</p>
              </div>
              <IconSearch size={18} />
            </header>
            <p className="muted-note">
              Use the floating contact button in the corner. It copies a ready-to-send note with your page, version
              and campaign source attached, so nobody has to guess.
            </p>
            <Link to="/readiness" className="preview-link">
              Run the launch check <IconArrow size={14} />
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

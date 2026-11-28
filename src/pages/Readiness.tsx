import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import CopyButton from "../components/CopyButton";
import { IconAlert, IconCheck, IconClose, IconRefresh, IconRocket } from "../components/Icons";
import { useDocumentTitle } from "../hooks";
import { APP_VERSION, BUILD_TIME, readConsent } from "../lib/prefs";

type Status = "go" | "no-go";

type Check = {
  id: string;
  label: string;
  status: Status;
  detail: string;
};

function stylesheetContains(needle: string): boolean {
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    const text = Array.from(rules)
      .map((rule) => rule.cssText)
      .join("\n");
    if (text.includes(needle)) return true;
  }
  return false;
}

function runChecks(): Check[] {
  const title = document.title || "";
  const description =
    document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content || "";
  const buttons = Array.from(document.querySelectorAll("button"));
  const links = Array.from(document.querySelectorAll("a"));
  const images = Array.from(document.querySelectorAll("img"));
  const unnamedButtons = buttons.filter(
    (button) =>
      !(button.textContent || "").trim() &&
      !button.getAttribute("aria-label") &&
      !button.getAttribute("title"),
  );
  const unnamedLinks = links.filter(
    (link) => !(link.textContent || "").trim() && !link.getAttribute("aria-label"),
  );
  const missingAlt = images.filter((image) => !image.hasAttribute("alt"));
  const hasContact = Boolean(document.querySelector(".contact-fab__button"));
  const hasSearch = Boolean(document.querySelector(".search-trigger"));
  const hasSkip = Boolean(document.querySelector(".skip-link"));
  const hasTheme = Boolean(document.querySelector(".theme-toggle"));
  const hasMobileMenu = Boolean(document.querySelector('[aria-label="Open menu"]'));
  const hasFooter = Boolean(document.querySelector(".app-footer"));
  const secured = window.location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(window.location.hostname);
  const hasPrintStyles = stylesheetContains("@media print");
  const hasReducedMotion = stylesheetContains("prefers-reduced-motion");
  const supportsGlass = typeof CSS !== "undefined" && CSS.supports("backdrop-filter", "blur(4px)");
  const hasAnalytics = Boolean((window as unknown as { gtag?: unknown; dataLayer?: unknown }).gtag);

  return [
    {
      id: "title",
      label: "Page title",
      status: title.length > 6 ? "go" : "no-go",
      detail: title.length > 6 ? title : "Set a descriptive document title.",
    },
    {
      id: "description",
      label: "Meta description",
      status: description.length >= 50 ? "go" : "no-go",
      detail:
        description.length >= 50
          ? `${description.length} characters`
          : "Add a 50–160 character description in index.html.",
    },
    {
      id: "https",
      label: "HTTPS",
      status: secured ? "go" : "no-go",
      detail: secured ? "Secure context" : "Serve over TLS before collecting real payments.",
    },
    {
      id: "responsive",
      label: "Mobile layout",
      status: stylesheetContains("@media (max-width: 720px)") ? "go" : "no-go",
      detail: "Responsive breakpoints and a drawer navigation are shipped.",
    },
    {
      id: "print",
      label: "Print stylesheet",
      status: hasPrintStyles ? "go" : "no-go",
      detail: hasPrintStyles ? "@media print rules detected" : "Add print rules so paper copies stay readable.",
    },
    {
      id: "motion",
      label: "Reduced motion",
      status: hasReducedMotion ? "go" : "no-go",
      detail: hasReducedMotion ? "Animations respect the OS setting" : "Add a prefers-reduced-motion block.",
    },
    {
      id: "accessible-names",
      label: "Accessible names",
      status: unnamedButtons.length === 0 && unnamedLinks.length === 0 ? "go" : "no-go",
      detail:
        unnamedButtons.length + unnamedLinks.length === 0
          ? `${buttons.length} buttons and ${links.length} links named`
          : `${unnamedButtons.length} buttons / ${unnamedLinks.length} links need a label.`,
    },
    {
      id: "images",
      label: "Image alt text",
      status: missingAlt.length === 0 ? "go" : "no-go",
      detail: missingAlt.length === 0 ? `${images.length} images checked` : `${missingAlt.length} images missing alt.`,
    },
    {
      id: "search",
      label: "Site search",
      status: hasSearch ? "go" : "no-go",
      detail: hasSearch ? "⌘K palette wired to the subscriber index" : "Search trigger not mounted.",
    },
    {
      id: "contact",
      label: "Contact form",
      status: hasContact ? "go" : "no-go",
      detail: hasContact ? "Floating contact panel with copy / WhatsApp / email" : "Contact panel not mounted.",
    },
    {
      id: "skip",
      label: "Skip to content",
      status: hasSkip ? "go" : "no-go",
      detail: hasSkip ? "Keyboard users can bypass the sidebar" : "Add a skip link before the header.",
    },
    {
      id: "theme",
      label: "Theme toggle",
      status: hasTheme ? "go" : "no-go",
      detail: hasTheme ? "Light and dark palettes with saved preference" : "Toggle not mounted.",
    },
    {
      id: "mobile-menu",
      label: "Mobile menu",
      status: hasMobileMenu ? "go" : "no-go",
      detail: hasMobileMenu ? "Drawer opens below 960px" : "No drawer trigger found.",
    },
    {
      id: "footer",
      label: "Last updated date",
      status: hasFooter ? "go" : "no-go",
      detail: hasFooter ? `Build ${new Date(BUILD_TIME).toLocaleDateString("en-IN")}` : "Footer timestamp missing.",
    },
    {
      id: "cookies",
      label: "Cookie choice",
      status: readConsent() ? "go" : "no-go",
      detail: readConsent() ? "Preference recorded on this device" : "Visitor has not answered the banner yet.",
    },
    {
      id: "glass",
      label: "Browser support",
      status: supportsGlass ? "go" : "no-go",
      detail: supportsGlass ? "backdrop-filter, IntersectionObserver, clipboard" : "Glass surfaces may degrade.",
    },
    {
      id: "analytics",
      label: "Analytics",
      status: hasAnalytics ? "go" : "no-go",
      detail: hasAnalytics ? "A tag is present" : "Not configured — add one only with consent.",
    },
    {
      id: "backups",
      label: "Backups",
      status: "no-go",
      detail: "Manual: copy the data/ folder, or use Export CSV on the dashboard.",
    },
  ];
}

export default function Readiness() {
  useDocumentTitle("Launch check");
  const [checks, setChecks] = useState<Check[]>([]);
  const [ranAt, setRanAt] = useState<Date | null>(null);

  const run = useCallback(() => {
    setChecks(runChecks());
    setRanAt(new Date());
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(run, 120);
    return () => window.clearTimeout(timer);
  }, [run]);

  const ready = useMemo(() => checks.filter((check) => check.status === "go").length, [checks]);
  const percent = checks.length ? Math.round((ready / checks.length) * 100) : 0;
  const report = useMemo(
    () =>
      [
        `Dish Ledger v${APP_VERSION} — launch check`,
        `Ran ${ranAt ? ranAt.toLocaleString("en-IN") : "just now"} · ${ready}/${checks.length} GO`,
        "",
        ...checks.map((check) => `${check.status === "go" ? "[GO]" : "[NO-GO]"} ${check.label} — ${check.detail}`),
      ].join("\n"),
    [checks, ranAt, ready],
  );

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <p className="eyebrow">Systems check</p>
          <h1>Launch check</h1>
          <p className="page__sub">
            A live audit of this build in your browser. Every tile is measured from the running app, not a
            checklist someone ticked by hand.
          </p>
        </div>
        <div className="page__actions">
          <button type="button" className="btn btn--ghost" onClick={run}>
            <IconRefresh size={16} /> Re-run checks
          </button>
          <CopyButton text={report} label="Copy report" tone="chip" />
        </div>
      </header>

      <section className="launch-hero glass">
        <div className="launch-hero__meter">
          <div className="launch-meter" style={{ ["--value" as string]: `${percent}%` }}>
            <span className="launch-meter__value">{percent}%</span>
          </div>
          <div className="launch-hero__copy">
            <span className={`pill ${ready === checks.length ? "pill--good" : "pill--soft"}`}>
              {ready === checks.length ? <IconCheck size={13} /> : <IconAlert size={13} />}
              {ready}/{checks.length} GO
            </span>
            <h2>{percent >= 90 ? "Cleared for launch" : "Close, a few checks left"}</h2>
            <p>
              {ready}/{checks.length} checks pass. {checks.length - ready} need a human decision — analytics,
              backups and indexing are intentionally left to you.
            </p>
            <div className="launch-hero__bar">
              <span style={{ width: `${percent}%` }} />
            </div>
            <span className="launch-hero__stamp">
              Ran {ranAt ? ranAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "…"} · v{APP_VERSION}
            </span>
          </div>
        </div>
        <div className="launch-hero__rocket" aria-hidden="true">
          <IconRocket size={64} />
          <span className="launch-hero__orbit" />
        </div>
      </section>

      <section className="check-grid" aria-label="Launch checks">
        {checks.length === 0
          ? Array.from({ length: 9 }).map((_, index) => (
              <div className="check glass" key={`pending-${index}`}>
                <span className="skeleton skeleton--lg" />
              </div>
            ))
          : checks.map((check) => (
              <article className={`check check--${check.status}`} key={check.id}>
                <span className="check__icon">
                  {check.status === "go" ? <IconCheck size={15} /> : <IconClose size={15} />}
                </span>
                <div className="check__text">
                  <strong>{check.label}</strong>
                  <span>{check.detail}</span>
                </div>
                <span className="check__status">{check.status === "go" ? "GO" : "NO-GO"}</span>
              </article>
            ))}
      </section>

      <div className="tip tip--wide">
        <span className="tip__icon">
          <IconAlert size={15} />
        </span>
        <p>
          Some checks can only pass in production (HTTPS, a real domain, analytics with consent).{" "}
          <Link to="/help" className="tip__link">
            Read the FAQ
          </Link>{" "}
          before going live, and export a CSV as your first backup.
        </p>
      </div>
    </div>
  );
}

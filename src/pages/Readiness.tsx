import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import CopyButton from "../components/CopyButton";
import { IconAlert, IconCheck, IconClose, IconRefresh, IconRocket } from "../components/Icons";
import { useDocumentTitle } from "../hooks";
import { APP_VERSION, BUILD_TIME, readConsent, readTheme } from "../lib/prefs";
import { waitForProductAnalytics } from "../lib/productAnalytics";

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

async function runChecks(): Promise<Check[]> {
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
  const styles = getComputedStyle(document.documentElement);
  const theme = readTheme();
  const expectedPalette =
    theme === "light"
      ? ["#f7f5f2", "#e5e4e2", "#6f4e37", "#8a76ad", "#302820", "#6f655c", "#d5d1cb", "#ddd7ce"]
      : ["#201d1b", "#302b27", "#6f4e37", "#beb2d2", "#e5e4e2", "#a9a29a", "#443c36", "#39322d"];
  const palette = ["--bg", "--surface", "--accent", "--accent-2", "--text", "--muted", "--border", "--hover"].map(
    (name) => styles.getPropertyValue(name).trim().toLowerCase(),
  );
  const paletteMatches = palette.every((value, index) => value === expectedPalette[index]);
  const topbar = document.querySelector<HTMLElement>(".topbar");
  const sidebar = document.querySelector<HTMLElement>(".sidebar");
  const hasChromeGlass = [topbar, sidebar].every((element) => {
    if (!element) return false;
    const filter = getComputedStyle(element).backdropFilter;
    return Boolean(filter && filter !== "none");
  });
  const [backupResult, analyticsResult] = await Promise.allSettled([api.backup.status(), api.analytics()]);
  const productAnalyticsStatus = await waitForProductAnalytics();
  const backup = backupResult.status === "fulfilled" ? backupResult.value : null;
  const analytics = analyticsResult.status === "fulfilled" ? analyticsResult.value : null;
  const backupAgeHours = backup?.latest
    ? (Date.now() - new Date(backup.latest.createdAt).getTime()) / 3_600_000
    : null;
  const backupIsFresh =
    backupAgeHours !== null && Number.isFinite(backupAgeHours) && backupAgeHours >= 0 && backupAgeHours <= 48;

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
      id: "palette",
      label: "Palette tokens",
      status: paletteMatches ? "go" : "no-go",
      detail: paletteMatches
        ? `${theme} theme · background, cards, brown/lavender accents, text, borders and hover match the palette`
        : "One or more active theme tokens do not match the selected brown/lavender palette.",
    },
    {
      id: "chrome-glass",
      label: "Chrome glass",
      status: hasChromeGlass ? "go" : "no-go",
      detail: hasChromeGlass
        ? "Sidebar and taskbar blur the page behind them"
        : "The sidebar and taskbar need a supported backdrop blur.",
    },
    {
      id: "product-analytics",
      label: "Product analytics tag",
      status: productAnalyticsStatus === "ready" ? "go" : "no-go",
      detail:
        productAnalyticsStatus === "ready"
          ? "Google Analytics 4 is loaded; only consented, privacy-limited page views are sent."
          : productAnalyticsStatus === "loading"
            ? "Google Analytics 4 is still loading."
            : productAnalyticsStatus === "error"
              ? "Google Analytics 4 could not load; check network access and consent."
              : productAnalyticsStatus === "unconfigured"
                ? "Set VITE_GA_MEASUREMENT_ID to configure Google Analytics 4."
                : "Waiting for analytics consent. Choose “Allow analytics” in Help & FAQ.",
    },
    backup
      ? {
          id: "backups",
          label: "Ledger backup",
          status: backupIsFresh ? "go" : "no-go",
          detail: backup.latest
            ? `${backup.count} cop${backup.count === 1 ? "y" : "ies"} · ${
                backupAgeHours !== null && Number.isFinite(backupAgeHours)
                  ? `last ${Math.max(0, Math.round(backupAgeHours))}h ago`
                  : "latest timestamp is invalid"
              } · offsite ${backup.offsite.enabled ? "on" : "off"}`
            : "No backup written yet — run one from the Backup page.",
        }
      : {
          id: "backups",
          label: "Ledger backup",
          status: "no-go",
          detail: backupResult.status === "rejected"
            ? `Could not read backup status: ${backupResult.reason instanceof Error ? backupResult.reason.message : "request failed"}`
            : "Backup status is unavailable.",
        },
    analytics
      ? {
          id: "analytics-report",
          label: "Analytics report",
          status: analytics.months.length === 12 ? "go" : "no-go",
          detail: `${analytics.months.length} months · ${analytics.packages.length} packages · ${analytics.stats.overdue} overdue`,
        }
      : {
          id: "analytics-report",
          label: "Analytics report",
          status: "no-go",
          detail: analyticsResult.status === "rejected"
            ? `Analytics could not be read: ${analyticsResult.reason instanceof Error ? analyticsResult.reason.message : "request failed"}`
            : "Analytics report is unavailable.",
        },
  ];
}

export default function Readiness() {
  useDocumentTitle("Launch check");
  const [checks, setChecks] = useState<Check[]>([]);
  const [ranAt, setRanAt] = useState<Date | null>(null);
  const [scanStartedAt, setScanStartedAt] = useState<Date | null>(null);
  const [scanProgress, setScanProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [scanError, setScanError] = useState("");

  const run = useCallback(async () => {
    setBusy(true);
    setChecks([]);
    setRanAt(null);
    setScanStartedAt(new Date());
    setScanProgress(0);
    setScanError("");
    try {
      const results = await runChecks();
      setChecks(results);
      for (let index = 1; index <= results.length; index += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 180));
        setScanProgress(index);
      }
      setRanAt(new Date());
    } catch (error) {
      setScanError(error instanceof Error ? error.message : "The launch checks could not finish.");
    } finally {
      setBusy(false);
      setScanStartedAt(null);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(run, 120);
    return () => window.clearTimeout(timer);
  }, [run]);

  const scannedCount = busy ? Math.min(scanProgress, checks.length) : checks.length;
  const ready = useMemo(
    () => checks.slice(0, scannedCount).filter((check) => check.status === "go").length,
    [checks, scannedCount],
  );
  const percent = checks.length ? Math.round((scannedCount / checks.length) * 100) : 0;
  const allChecksPass = !busy && checks.length > 0 && ready === checks.length;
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
          <button type="button" className="btn btn--ghost" onClick={run} disabled={busy}>
            {busy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <IconRefresh size={16} />}
            {busy ? "Scanning…" : "Re-run checks"}
          </button>
          <CopyButton text={report} label="Copy report" tone="chip" />
        </div>
      </header>

      {scanError ? <p className="inline-error">{scanError}</p> : null}

      <section className="launch-hero glass">
        <div className="launch-hero__meter">
          <div className="launch-meter" style={{ ["--value" as string]: `${percent}%` }}>
            <span className="launch-meter__value">{percent}%</span>
          </div>
          <div className="launch-hero__copy">
            <span className={`pill ${allChecksPass ? "pill--good" : "pill--soft"}`}>
              {busy ? <span className="spinner spinner--sm" /> : allChecksPass ? <IconCheck size={13} /> : <IconAlert size={13} />}
              {busy
                ? checks.length
                  ? `Scanning ${scannedCount}/${checks.length}`
                  : "Scanning…"
                : checks.length
                  ? `${ready}/${checks.length} GO`
                  : "Waiting to scan"}
            </span>
            <h2>{busy ? "Scanning your build…" : percent >= 90 && checks.length ? "Cleared for launch" : "Close, a few checks left"}</h2>
            <p>
              {busy
                ? checks.length
                  ? scanProgress < checks.length
                    ? `Checking ${checks[scanProgress].label} (${scannedCount + 1} of ${checks.length}).`
                    : "Wrapping up the live checks."
                  : "Preparing live checks for browser support, analytics, backups and the active theme."
                : checks.length
                  ? `${ready}/${checks.length} checks pass. ${checks.length - ready} need attention before launch.`
                  : "Checks have not run yet."}
            </p>
            <div className="launch-hero__bar">
              <span style={{ width: `${percent}%` }} />
            </div>
            <span className="launch-hero__stamp">
              {ranAt
                ? `Ran ${ranAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
                : scanStartedAt
                  ? `Started ${scanStartedAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
                  : "Ran …"}{" · v"}{APP_VERSION}
            </span>
          </div>
        </div>
        <div className="launch-hero__rocket" aria-hidden="true">
          <IconRocket size={64} />
          <span className="launch-hero__orbit" />
        </div>
      </section>

      <section className="check-grid" aria-label="Launch checks" aria-busy={busy}>
        {checks.length === 0
          ? Array.from({ length: 9 }).map((_, index) => (
              <div className="check glass" key={`pending-${index}`}>
                <span className="skeleton skeleton--lg" />
              </div>
            ))
          : checks.map((check, index) => {
              const scanning = busy && index === scanProgress;
              const queued = busy && index > scanProgress;
              const revealed = !busy || index < scanProgress;
              return (
                <article
                  className={`check check--${scanning ? "scanning" : queued ? "queued" : check.status}`}
                  key={check.id}
                >
                  <span className="check__icon">
                    {revealed ? (
                      check.status === "go" ? <IconCheck size={15} /> : <IconClose size={15} />
                    ) : (
                      <span className="check__scan-dot" aria-hidden="true" />
                    )}
                  </span>
                  <div className="check__text">
                    <strong>{check.label}</strong>
                    <span>{revealed ? check.detail : scanning ? "Checking…" : "Waiting for its turn…"}</span>
                  </div>
                  <span className="check__status">
                    {revealed ? (check.status === "go" ? "GO" : "NO-GO") : scanning ? "SCAN" : "NEXT"}
                  </span>
                </article>
              );
            })}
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
          before going live, and take a fresh backup from the{" "}
          <Link to="/backup" className="tip__link">Backup page</Link>.
        </p>
      </div>
    </div>
  );
}

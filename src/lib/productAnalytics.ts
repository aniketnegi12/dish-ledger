import type { Consent } from "./prefs";
import { readConsent } from "./prefs";

type ProductAnalyticsStatus = "unconfigured" | "consent-required" | "loading" | "ready" | "error";
type Gtag = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[][];
    gtag?: Gtag;
  }
}

const MEASUREMENT_ID = import.meta.env.VITE_GA_MEASUREMENT_ID?.trim() || "G-SYEG71B3YM";
const SCRIPT_ID = "dish-ledger-google-analytics";
const STATUS_EVENT = "dl:product-analytics-status";
const CONSENT_DENIED = {
  analytics_storage: "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};

let status: ProductAnalyticsStatus = MEASUREMENT_ID ? "consent-required" : "unconfigured";
let activeConsent: Consent | null = null;
let initialized = false;
let loaded = false;
let currentPath = "/";
let lastSentPath = "";
let script: HTMLScriptElement | null = null;

function setStatus(next: ProductAnalyticsStatus) {
  if (status === next) return;
  status = next;
  window.dispatchEvent(new Event(STATUS_EVENT));
}

function safePagePath(pathname: string) {
  const path = pathname.split(/[?#]/, 1)[0] || "/";
  if (path === "/subscribers/new") return path;
  return path.replace(/^\/subscribers\/[^/]+\/?$/, "/subscribers/:id");
}

function getGtag(): Gtag {
  window.dataLayer ??= [];
  window.gtag ??= (...args: unknown[]) => {
    window.dataLayer?.push(args);
  };
  return window.gtag;
}

function setTagDisabled(disabled: boolean) {
  Reflect.set(window, `ga-disable-${MEASUREMENT_ID}`, disabled);
}

function sendPageView(gtag: Gtag) {
  if (!currentPath || currentPath === lastSentPath) return;
  gtag("event", "page_view", {
    page_path: currentPath,
    page_location: `${window.location.origin}${currentPath}`,
    page_title: "Dish Ledger",
  });
  lastSentPath = currentPath;
}

function grantAnalytics(gtag: Gtag) {
  setTagDisabled(false);
  gtag("consent", "update", {
    ...CONSENT_DENIED,
    analytics_storage: "granted",
  });
  setStatus("ready");
  sendPageView(gtag);
}

export function updateProductAnalytics(consent: Consent | null, pathname: string) {
  const consentChanged = consent !== activeConsent;
  activeConsent = consent;
  currentPath = safePagePath(pathname);

  if (!MEASUREMENT_ID) {
    setStatus("unconfigured");
    return;
  }

  if (consent !== "all") {
    if (initialized) {
      setTagDisabled(true);
      window.gtag?.("consent", "update", CONSENT_DENIED);
    }
    lastSentPath = "";
    setStatus("consent-required");
    return;
  }

  if (status === "error" && consentChanged) {
    script?.remove();
    document.getElementById(SCRIPT_ID)?.remove();
    script = null;
    initialized = false;
    loaded = false;
  }

  if (loaded) {
    grantAnalytics(getGtag());
    return;
  }
  if (initialized) return;

  initialized = true;
  const gtag = getGtag();
  gtag("consent", "default", CONSENT_DENIED);
  gtag("js", new Date());
  gtag("config", MEASUREMENT_ID, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });

  script = document.createElement("script");
  script.id = SCRIPT_ID;
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(MEASUREMENT_ID)}`;
  script.onload = () => {
    loaded = true;
    if (readConsent() === "all") {
      grantAnalytics(gtag);
    } else {
      setTagDisabled(true);
      gtag("consent", "update", CONSENT_DENIED);
      setStatus("consent-required");
    }
  };
  script.onerror = () => setStatus("error");
  setStatus("loading");
  document.head.appendChild(script);
}

export function getProductAnalyticsStatus() {
  return status;
}

export function waitForProductAnalytics(timeoutMs = 3500): Promise<ProductAnalyticsStatus> {
  if (status !== "loading") return Promise.resolve(status);

  return new Promise((resolve) => {
    const finish = () => {
      if (status === "loading") return;
      window.clearTimeout(timer);
      window.removeEventListener(STATUS_EVENT, onStatusChange);
      resolve(status);
    };
    const onStatusChange = () => finish();
    const timer = window.setTimeout(() => {
      window.removeEventListener(STATUS_EVENT, onStatusChange);
      resolve(status);
    }, timeoutMs);

    window.addEventListener(STATUS_EVENT, onStatusChange);
    finish();
  });
}

/* Small, dependency-free persistence helpers for UI preferences. */

declare const __BUILD_TIME__: string;
declare const __APP_VERSION__: string;

export const BUILD_TIME = typeof __BUILD_TIME__ === "string" ? __BUILD_TIME__ : new Date().toISOString();

export const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";

/* --------------------------------- theme --------------------------------- */

export type Theme = "dark" | "light";

const THEME_KEY = "dl.theme";

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage can be disabled — preferences simply do not persist */
  }
}

export function readTheme(): Theme {
  const stored = readStorage(THEME_KEY);
  if (stored === "dark" || stored === "light") return stored;
  try {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "light" ? "#F7F5F2" : "#201D1B");
}

export function storeTheme(theme: Theme) {
  applyTheme(theme);
  writeStorage(THEME_KEY, theme);
}

/* ----------------------------- cookie consent ---------------------------- */

export type Consent = "all" | "essential";

const CONSENT_KEY = "dl.cookie-consent";
const CONSENT_POLICY_KEY = "dl.cookie-consent-policy";
const CONSENT_POLICY_VERSION = "ga4-v1";
export const CONSENT_CHANGE_EVENT = "dl:consent-change";

export function readConsent(): Consent | null {
  const stored = readStorage(CONSENT_KEY);
  if (stored === "all" && readStorage(CONSENT_POLICY_KEY) !== CONSENT_POLICY_VERSION) return null;
  return stored === "all" || stored === "essential" ? stored : null;
}

export function saveConsent(consent: Consent) {
  writeStorage(CONSENT_KEY, consent);
  writeStorage(CONSENT_POLICY_KEY, CONSENT_POLICY_VERSION);
  window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));
}

/* ------------------------------ attribution ------------------------------ */

export type Attribution = {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  term: string | null;
  content: string | null;
  referrer: string | null;
  landedAt: string;
};

const ATTRIBUTION_KEY = "dl.attribution";
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;

export function readAttribution(): Attribution | null {
  const raw = readStorage(ATTRIBUTION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Attribution;
  } catch {
    return null;
  }
}

/**
 * Capture first-touch UTM parameters and the external referrer once per browser.
 * Returning visits keep the original attribution, which is what a dealer wants
 * when a customer says "I found you through Instagram".
 */
export function captureAttribution(): Attribution | null {
  const params = new URLSearchParams(window.location.search);
  const tagged = UTM_KEYS.some((key) => params.get(key));
  const stored = readAttribution();
  if (stored && !tagged) return stored;

  const referrer =
    document.referrer && !document.referrer.startsWith(window.location.origin) ? document.referrer : null;
  if (!tagged && !referrer) return stored;

  const attribution: Attribution = {
    source: params.get("utm_source"),
    medium: params.get("utm_medium"),
    campaign: params.get("utm_campaign"),
    term: params.get("utm_term"),
    content: params.get("utm_content"),
    referrer,
    landedAt: new Date().toISOString(),
  };
  writeStorage(ATTRIBUTION_KEY, JSON.stringify(attribution));
  return attribution;
}

export function describeAttribution(attribution: Attribution | null): string {
  if (!attribution) return "Direct — no campaign or referrer recorded";
  const parts = [attribution.source, attribution.medium, attribution.campaign].filter(Boolean);
  if (parts.length) return parts.join(" · ");
  if (attribution.referrer) {
    try {
      return `Referral from ${new URL(attribution.referrer).hostname}`;
    } catch {
      return "Referral visit";
    }
  }
  return "Direct — no campaign or referrer recorded";
}

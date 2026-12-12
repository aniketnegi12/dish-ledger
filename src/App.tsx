import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api } from "./api";
import type { User } from "./types";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Analytics from "./pages/Analytics";
import Backup from "./pages/Backup";
import AddSubscriber from "./pages/AddSubscriber";
import SubscriberDetail from "./pages/SubscriberDetail";
import Payments from "./pages/Payments";
import Monthly from "./pages/Monthly";
import Packages from "./pages/Packages";
import Browse from "./pages/Browse";
import Readiness from "./pages/Readiness";
import Activity from "./pages/Activity";
import Reminders from "./pages/Reminders";
import Settings from "./pages/Settings";
import Ledgers from "./pages/Ledgers";
import { BackToTop, CookieBanner, FloatingContact, ScrollProgress, SkipLink } from "./components/Chrome";
import { useScrollProgress, useScrolledPast } from "./hooks";
import { IconAlert, IconCheck, IconClose } from "./components/Icons";
import { CONSENT_CHANGE_EVENT, readConsent } from "./lib/prefs";
import { updateProductAnalytics } from "./lib/productAnalytics";

function ProductAnalytics() {
  const { pathname } = useLocation();

  useEffect(() => {
    updateProductAnalytics(readConsent(), pathname);
  }, [pathname]);

  useEffect(() => {
    const onConsentChange = () => {
      updateProductAnalytics(readConsent(), window.location.pathname);
    };
    window.addEventListener(CONSENT_CHANGE_EVENT, onConsentChange);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, onConsentChange);
  }, []);

  return null;
}

/* ---------------------------------- auth --------------------------------- */

type AuthState = {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const { user: me } = await api.auth.me();
      setUser(me);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const onUnauthorized = () => setUser(null);
    window.addEventListener("dl:unauthorized", onUnauthorized);
    return () => window.removeEventListener("dl:unauthorized", onUnauthorized);
  }, [refresh]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      refresh,
      login: async (username, password) => {
        const { user: next } = await api.auth.login(username, password);
        setUser(next);
      },
      logout: async () => {
        try {
          await api.auth.logout();
        } finally {
          setUser(null);
        }
      },
    }),
    [user, loading, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/* --------------------------------- toasts -------------------------------- */

type Toast = { id: number; title: string; message?: string; tone: "success" | "error" | "info" };
type ToastInput = { title: string; message?: string; tone?: Toast["tone"] };
const ToastContext = createContext<((toast: ToastInput) => void) | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}

function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);
  const timers = useRef<number[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    ({ title, message, tone = "success" }: ToastInput) => {
      const id = ++counter.current;
      setToasts((list) => [...list, { id, title, message, tone }]);
      const timer = window.setTimeout(() => dismiss(id), 4600);
      timers.current.push(timer);
    },
    [dismiss],
  );

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast--${toast.tone}`}>
            <span className="toast__icon">
              {toast.tone === "error" ? <IconAlert /> : <IconCheck />}
            </span>
            <div className="toast__body">
              <strong>{toast.title}</strong>
              {toast.message ? <p>{toast.message}</p> : null}
            </div>
            <button type="button" className="icon-btn icon-btn--small" onClick={() => dismiss(toast.id)} aria-label="Dismiss">
              <IconClose />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* --------------------------------- routes -------------------------------- */

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="boot">
        <div className="boot__orb" />
        <div className="boot__text">Opening the ledger…</div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="boot"><div className="boot__text">Opening the ledger…</div></div>;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  const progress = useScrollProgress();
  const scrolled = useScrolledPast(520);

  return (
    <AuthProvider>
      <ToastProvider>
        <div className="aurora" aria-hidden="true">
          <span className="aurora__blob aurora__blob--one" />
          <span className="aurora__blob aurora__blob--two" />
          <span className="aurora__blob aurora__blob--three" />
          <span className="aurora__grid" />
        </div>
        <SkipLink />
        <ScrollProgress value={progress} />
        <ProductAnalytics />
        <Routes>
          <Route
            path="/login"
            element={
              <PublicOnly>
                <Login />
              </PublicOnly>
            }
          />
          <Route
            element={
              <Protected>
                <Layout />
              </Protected>
            }
          >
            <Route path="/" element={<Dashboard />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/backup" element={<Backup />} />
            <Route path="/subscribers" element={<Browse />} />
            <Route path="/subscribers/new" element={<AddSubscriber />} />
            <Route path="/subscribers/:id" element={<SubscriberDetail />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/monthly" element={<Monthly />} />
            <Route path="/packages" element={<Packages />} />
            <Route path="/reminders" element={<Reminders />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/ledgers" element={<Ledgers />} />
            <Route path="/readiness" element={<Readiness />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <BackToTop visible={scrolled} />
        <CookieBanner />
        <FloatingContact />
      </ToastProvider>
    </AuthProvider>
  );
}

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api";
import { useAuth } from "../App";
import { ThemeToggle } from "../components/Chrome";
import { Field, FormError } from "../components/Form";
import {
  IconCalendar,
  IconLock,
  IconLogo,
  IconTv,
  IconUser,
  IconWallet,
} from "../components/Icons";

const HIGHLIGHTS = [
  { icon: IconTv, text: "STB & VC numbers, subscriber details, activation status" },
  { icon: IconCalendar, text: "Renewal dates that move forward with every payment" },
  { icon: IconWallet, text: "Package changes and collections kept in one ledger" },
];

export default function Login() {
  const { login, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || "/";

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    document.title = mode === "signup" ? "Create account · Dish Ledger" : "Sign in · Dish Ledger";
  }, [mode]);

  const swap = (next: "signin" | "signup") => {
    setMode(next);
    setError("");
    setFields({});
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setFields({});
    setBusy(true);
    try {
      if (mode === "signup") {
        await api.auth.signup({ username, displayName, password, email: email || undefined });
        await refresh();
      } else {
        await login(username, password);
      }
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields || {});
      } else {
        setError("Something went wrong. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  const signingUp = mode === "signup";

  return (
    <div className="login">
      <div className="login__card glass">
        <section className="login__pitch">
          <div className="login__brand">
            <IconLogo size={44} />
            <div>
              <strong>Dish Ledger</strong>
              <small>Subscriber &amp; STB desk</small>
            </div>
          </div>
          <h1>
            Every connection.
            <br />
            Every renewal.
            <br />
            <span>One calm ledger.</span>
          </h1>
          <p className="login__lede">
            Track Dish TV subscribers, STB numbers, packages and payments without a single spreadsheet.
          </p>
          <ul className="login__list">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text}>
                <span className="login__list-icon">
                  <Icon size={16} />
                </span>
                {text}
              </li>
            ))}
          </ul>
          <div className="login__stat-strip">
            <div>
              <strong>30 days</strong>
              <span>auto renewal cycle</span>
            </div>
            <div>
              <strong>1 ledger</strong>
              <span>per account</span>
            </div>
            <div>
              <strong>Private</strong>
              <span>only you see your data</span>
            </div>
          </div>
        </section>

        <section className="login__form-wrap">
          <div className="login__form-head">
            <span className="pill pill--soft">
              <IconLock size={14} /> {signingUp ? "New account" : "Secure sign-in"}
            </span>
            <h2>{signingUp ? "Create your ledger" : "Welcome back"}</h2>
            <p>
              {signingUp
                ? "Your subscribers, packages and receipts stay in your own ledger."
                : "Sign in to open your subscriber desk."}
            </p>
          </div>

          <form className="form" onSubmit={submit} noValidate>
            <FormError>{error}</FormError>

            {signingUp ? (
              <Field label="Your name" htmlFor="signup-name" error={fields.displayName}>
                <div className="input-group">
                  <span className="input-group__icon">
                    <IconUser size={17} />
                  </span>
                  <input
                    id="signup-name"
                    className="input input--with-icon"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Shop Admin"
                    required
                  />
                </div>
              </Field>
            ) : null}

            <Field label="Username" htmlFor="login-user" error={fields.username}>
              <div className="input-group">
                <span className="input-group__icon">
                  <IconUser size={17} />
                </span>
                <input
                  id="login-user"
                  className="input input--with-icon"
                  autoComplete="username"
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={signingUp ? "your shop name" : "admin"}
                  required
                />
              </div>
            </Field>

            {signingUp ? (
              <Field label="Email (optional)" htmlFor="signup-email" error={fields.email}>
                <input
                  id="signup-email"
                  className="input"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </Field>
            ) : null}

            <Field label="Password" htmlFor="login-pass" error={fields.password}>
              <div className="input-group">
                <span className="input-group__icon">
                  <IconLock size={17} />
                </span>
                <input
                  id="login-pass"
                  className="input input--with-icon input--with-affix"
                  type={showPassword ? "text" : "password"}
                  autoComplete={signingUp ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={signingUp ? "at least 8 characters" : "••••••••"}
                  required
                />
                <button
                  type="button"
                  className="input-affix"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </Field>

            <button type="submit" className="btn btn--primary btn--block btn--lg" disabled={busy}>
              {busy
                ? signingUp
                  ? "Creating…"
                  : "Signing in…"
                : signingUp
                  ? "Create my ledger"
                  : "Open the ledger"}
            </button>
          </form>

          <div className="login__hint">
            <p>
              {signingUp ? "Already have an account?" : "New here?"}{" "}
              <button
                type="button"
                className="btn-link"
                onClick={() => swap(signingUp ? "signin" : "signup")}
              >
                {signingUp ? "Sign in instead" : "Create your own ledger"}
              </button>
            </p>
          </div>
        </section>
      </div>
      <footer className="login__footer">
        <span>Dish Ledger · one private ledger per account</span>
        <ThemeToggle />
      </footer>
    </div>
  );
}

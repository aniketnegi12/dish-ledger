import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../api";
import { useAuth } from "../App";
import { ThemeToggle } from "../components/Chrome";
import { Field, FormError } from "../components/Form";
import {
  IconCalendar,
  IconCheck,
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
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || "/";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    document.title = "Sign in · Dish Ledger";
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setFields({});
    setBusy(true);
    try {
      await login(username, password);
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
              <span>money &amp; packages</span>
            </div>
            <div>
              <strong>0 floats</strong>
              <span>amounts stored in paise</span>
            </div>
          </div>
        </section>

        <section className="login__form-wrap">
          <div className="login__form-head">
            <span className="pill pill--soft">
              <IconLock size={14} /> Secure sign-in
            </span>
            <h2>Welcome back</h2>
            <p>Sign in to open your subscriber desk.</p>
          </div>

          <form className="form" onSubmit={submit} noValidate>
            <FormError>{error}</FormError>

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
                  placeholder="admin"
                  required
                />
              </div>
            </Field>

            <Field label="Password" htmlFor="login-pass" error={fields.password}>
              <div className="input-group">
                <span className="input-group__icon">
                  <IconLock size={17} />
                </span>
                <input
                  id="login-pass"
                  className="input input--with-icon input--with-affix"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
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
              {busy ? "Signing in…" : "Open the ledger"}
            </button>
          </form>

          <div className="login__hint">
            <span className="login__hint-icon">
              <IconCheck size={14} />
            </span>
            <p>
              First time here? Use <code>admin</code> / <code>admin123</code>, then change the password from the
              key icon in the sidebar.
            </p>
          </div>
        </section>
      </div>
      <footer className="login__footer">
        <span>Local-first · SQLite ledger · No cloud dependency</span>
        <ThemeToggle />
      </footer>
    </div>
  );
}

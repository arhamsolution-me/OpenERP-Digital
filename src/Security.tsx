import { useState, useEffect, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { KeyRound, ShieldCheck } from "lucide-react";
import { sb, message, desktop, type User } from "./api";
import { Brand } from "./public/Brand";
import "./security.css";

type Factor = { id: string; friendly_name?: string };
type Enrollment = { id: string; totp: { secret: string; qr_code: string } };
let recoveryUser: string | undefined;
const recoveryListeners = new Set<() => void>();
// Subscribe before the router renders. Supabase consumes the URL fragment itself.
const events = sb?.auth.onAuthStateChange((event, session) => {
  if (event === "PASSWORD_RECOVERY" && location.pathname === "/reset") {
    recoveryUser = session?.user.id;
    recoveryListeners.forEach((fn) => fn());
  }
  if (event === "SIGNED_OUT") recoveryUser = undefined;
});
if (import.meta.hot)
  import.meta.hot.dispose(() => events?.data.subscription.unsubscribe());

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="nx sec-frame">
      <section>
        <Link to="/">
          <Brand />
        </Link>

        <h1>{title}</h1>
        {children}
      </section>
    </div>
  );
}

export function GoogleLogin({
  disabled,
  search,
}: {
  disabled: boolean;
  search: string;
}) {
  const [enabled, set] = useState(false),
    [busy, lock] = useState(false),
    [error, report] = useState("");
  useEffect(() => {
    if (!sb) return;
    const c = new AbortController();
    fetch(import.meta.env.VITE_SUPABASE_URL + "/auth/v1/settings", {
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
      signal: c.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => set(d?.external?.google === true))
      .catch(() => {});
    return () => c.abort();
  }, []);
  if (!enabled) return null;
  async function login() {
    lock(true);
    report("");
    try {
      sessionStorage.setItem("nx-query", search);
      const { error } = await sb!.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: location.origin + "/app" },
      });
      if (error) throw error;
    } catch (e) {
      lock(false);
      report(message(e));
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        className="sec-google"
        disabled={busy || disabled}
        onClick={login}
      >
        {busy ? "Connecting…" : "Continue with Google"}
      </button>
    </>
  );
}

export function PasswordHelp({
  reset = false,
  user,
}: {
  reset?: boolean;
  user?: User | null;
}) {
  const [busy, lock] = useState(false),
    [error, report] = useState(""),
    [done, finish] = useState(false);
  const [valid, set] = useState(!!user && recoveryUser === user.id);
  useEffect(() => {
    const listener = () => set(!!user && recoveryUser === user.id);
    recoveryListeners.add(listener);
    listener();
    return () => {
      recoveryListeners.delete(listener);
    };
  }, [user?.id]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !sb) return;
    const form = event.currentTarget,
      fields = new FormData(form);
    report("");
    lock(true);
    try {
      if (reset) {
        if (!user || recoveryUser !== user.id)
          throw Error("Open a new reset link to continue.");
        const password = String(fields.get("password"));
        if (password !== fields.get("confirm"))
          throw Error("Passwords must match.");
        const { error } = await sb.auth.updateUser({ password });
        if (error) throw error;
        recoveryUser = undefined;
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(
          String(fields.get("email")).trim(),
          { redirectTo: location.origin + "/reset" },
        );
        if (error) throw error;
      }
      form.reset();
      finish(true);
    } catch (e) {
      report(message(e));
    } finally {
      lock(false);
    }
  }
  return (
    <Frame
      title={
        done
          ? reset
            ? "Password updated"
            : "Check your email"
          : reset
            ? "Choose a new password"
            : "Reset your password"
      }
    >
      {!sb ? (
        <p>Password recovery is available when connected to Supabase.</p>
      ) : done ? (
        <>
          <p role="status">
            {reset
              ? "You can now sign in with your new password."
              : "If a matching account exists, you’ll receive a link to choose a new password."}
          </p>
          {reset && <Link to="/app">Go to workspace</Link>}
        </>
      ) : reset && !valid ? (
        <>
          <p>This reset link is missing or has expired.</p>
          <Link to="/forgot-password">Request a new link</Link>
        </>
      ) : (
        <form onSubmit={submit}>
          {reset ? (
            <>
              <label>
                New password
                <input
                  type="password"
                  name="password"
                  minLength={10}
                  autoComplete="new-password"
                  required
                  placeholder="At least 10 characters"
                />
              </label>
              <label>
                Confirm password
                <input
                  type="password"
                  name="confirm"
                  minLength={10}
                  required
                  autoComplete="new-password"
                />
              </label>
            </>
          ) : (
            <>
              <p>Enter your sign-in email to request a recovery link.</p>
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                />
              </label>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy}>
            {busy
              ? "Please wait…"
              : reset
                ? "Update password"
                : "Send reset link"}
          </button>
        </form>
      )}
      {!(done && reset) && (
        <Link to={user ? "/app" : "/login"}>
          {user ? "Back to workspace" : "Back to login"}
        </Link>
      )}
    </Frame>
  );
}

async function checkFactor(factorId: string, code: string) {
  const { error } = await sb!.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw error;
}
function Code() {
  return (
    <label>
      Authenticator code
      <input
        type="text"
        name="code"
        required
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        inputMode="numeric"
        maxLength={6}
        placeholder="6-digit code"
      />
    </label>
  );
}

export function SessionGate({
  user,
  logout,
  children,
}: {
  user: User;
  logout: () => void;
  children: ReactNode;
}) {
  const [ready, allow] = useState(!sb),
    [factors, set] = useState<Factor[]>([]),
    [error, report] = useState(""),
    [busy, lock] = useState(false);
  const [changeRequired,requireChange]=useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!sb) return;
    const client = sb;
    let active = true;
    async function check() {
      const { data, error } = await client.auth.getUser();
      if (error) throw error;
      if (!data.user || data.user.id !== user.id)
        throw Error("Account changed. Reload the page to continue.");
      if(data.user.app_metadata?.chef_workspace){
        const result=await client.rpc("chef_password_required");
        if(result.error)throw result.error;
        if(active)requireChange(result.data===true);
      }
      const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assurance.error) throw assurance.error;
      const verified =
        data.user.factors?.filter((f) => f.status === "verified") || [];
      const totp = verified.filter((f) => f.factor_type === "totp");
      if (!active) return;
      if (
        assurance.data.currentLevel === "aal2" ||
        (!verified.length && assurance.data.nextLevel !== "aal2")
      ) {
        allow(true);
        return;
      }
      if (!totp.length)
        throw Error(
          "This account requires a different sign-in method. Contact your administrator.",
        );
      set(totp);
    }
    check().catch((e) => {
      if (active) report(message(e));
    });
    return () => {
      active = false;
    };
  }, [attempt, user.id]);
  async function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      fields = new FormData(form);
    lock(true);
    report("");
    try {
      await checkFactor(
        String(fields.get("factor") || factors[0].id),
        String(fields.get("code")),
      );
      form.reset();
      allow(true);
    } catch (e) {
      report(message(e));
    } finally {
      lock(false);
    }
  }
  if(ready&&changeRequired)return <Frame title="Change your password">
    <form onSubmit={async e=>{
      e.preventDefault();
      if(!sb||busy)return;
      const fields=new FormData(e.currentTarget);
      lock(true);report("");
      try{
        const password=String(fields.get("password"));
        if(password!==fields.get("confirm"))throw Error("Passwords must match.");
        const result=await sb.auth.updateUser({password});
        if(result.error)throw result.error;
        const check=await sb.rpc("chef_password_required");
        if(check.error||check.data!==false)throw Error("Could not verify the change. Sign in again.");
        if(desktop)requireChange(false);
        else await logout();
      }catch(e){report(message(e));lock(false)}
    }}>
      <p>Choose a new password to open Kitchen.</p>
      <label>New password<input type="password" required minLength={10} name="password" autoComplete="new-password"/></label>
      <label>Confirm password<input type="password" required minLength={10} name="confirm" autoComplete="new-password"/></label>
      {error&&<p role="alert">{error}</p>}
      <button disabled={busy}>{busy?"Saving…":"Change password"}</button>
      <button type="button" className="plain" disabled={busy} onClick={logout}>Sign out</button>
    </form>
  </Frame>;
  if (ready) return <>{children}</>;
  return (
    <Frame title="Verify your sign-in">
      {factors.length ? (
        <form onSubmit={verify}>
          <p>
            Open your authenticator app and enter the current code for{" "}
            {user.email}.
          </p>
          {factors.length > 1 && (
            <label>
              Device
              <select name="factor">
                {factors.map((f, i) => (
                  <option value={f.id} key={f.id}>
                    {f.friendly_name || "Device " + (i + 1)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Code />
          {error && <p role="alert">{error}</p>}
          <button disabled={busy}>{busy ? "Checking…" : "Verify"}</button>
        </form>
      ) : error ? (
        <>
          <p role="alert">{error}</p>
          <button
            onClick={() => {
              report("");
              retry((n) => n + 1);
            }}
          >
            Retry
          </button>
        </>
      ) : (
        <p>Checking account security…</p>
      )}
      <button className="plain" onClick={logout} disabled={busy}>
        Log out
      </button>
    </Frame>
  );
}

export function Security({onVerified}: {onVerified?: () => void} = {}) {
  const [factors, set] = useState<Factor[]>(),
    [pending, enroll] = useState<Enrollment>(),
    [remove, choose] = useState<Factor>();
  const [error, report] = useState(""),
    [status, notify] = useState(""),
    [busy, lock] = useState(false);
  async function run(action: () => Promise<void>) {
    lock(true);
    report("");
    notify("");
    try {
      await action();
    } catch (e) {
      report(message(e));
    } finally {
      lock(false);
    }
  }
  async function load() {
    const { data, error } = await sb!.auth.mfa.listFactors();
    if (error) throw error;
    set(data.totp);
  }
  useEffect(() => {
    if (sb) void run(load);
  }, []);
  if (!sb) return null;
  async function add() {
    const { data, error } = await sb!.auth.mfa.enroll({
      factorType: "totp",
      issuer: "OpenERP Digital",
    });
    if (error) throw error;
    enroll(data);
  }
  async function drop(id: string) {
    const { error } = await sb!.auth.mfa.unenroll({ factorId: id });
    if (error) throw error;
  }
  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      code = String(new FormData(form).get("code"));
    void run(async () => {
      const id = (pending || remove)!.id;
      await checkFactor(id, code);
      form.reset();
      if (remove) {
        await drop(id);
        choose(undefined);
        const { error } = await sb!.auth.refreshSession();
        if (error) throw error;
        notify("Authenticator removed.");
      } else {
        enroll(undefined);
        notify("Authenticator enabled.");
        onVerified?.();
      }
      await load();
    });
  }
  async function signOutOthers() {
    const { error } = await sb!.auth.signOut({ scope: "others" });
    if (error) throw error;
    notify(
      "Other sessions can no longer refresh. Existing access expires with their current tokens.",
    );
  }
  return (
    <section className="na-surface na-security">
      <h2>Account security</h2>
      <div className="na-group">
        <div>
          <h3>Two-step verification</h3>
          <p>
            Use an authenticator app to verify sign-ins after your password.
          </p>
        </div>
        <div className="sec-tools">
          {!factors ? (
            busy ? (
              <p>Checking devices…</p>
            ) : (
              <button onClick={() => run(load)}>Retry</button>
            )
          ) : pending || remove ? (
            <form onSubmit={verify}>
              {pending ? (
                <>
                  <p>
                    Scan this code in your authenticator app. Keep your setup
                    key private.
                  </p>
                  <img
                    src={pending.totp.qr_code}
                    alt="Scan to add this account"
                    width={184}
                    height={184}
                  />
                  <details>
                    <summary>Enter a setup key instead</summary>
                    <code>{pending.totp.secret}</code>
                  </details>
                </>
              ) : (
                <p>
                  Enter a fresh code to remove{" "}
                  {remove?.friendly_name || "this authenticator"}. Removing the
                  last device turns off two-step verification.
                </p>
              )}
              <Code />
              <div className="sec-line">
                <button type="submit" disabled={busy}>
                  {pending ? "Verify and enable" : "Verify and remove"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="plain"
                  onClick={() =>
                    run(async () => {
                      if (pending) await drop(pending.id);
                      enroll(undefined);
                      choose(undefined);
                    })
                  }
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : factors.length ? (
            factors.map((f, i) => (
              <div className="sec-line" key={f.id}>
                <ShieldCheck size={18} />
                <strong>{f.friendly_name || "Authenticator " + (i + 1)}</strong>
                <button
                  disabled={busy}
                  className="plain"
                  onClick={() => {
                    choose(f);
                    notify("");
                    report("");
                  }}
                >
                  Remove
                </button>
              </div>
            ))
          ) : (
            <button disabled={busy} onClick={() => run(add)}>
              <ShieldCheck size={17} /> Set up authenticator
            </button>
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {status && (
        <p role="status" className="na-note">
          {status}
        </p>
      )}
      <div className="na-group">
        <div>
          <h3>Password and sessions</h3>
          <p>
            Reset your password by email or close sessions on other devices.
          </p>
        </div>
        <div className="sec-tools">
          <Link to="/forgot-password">
            <KeyRound size={17} /> Reset password
          </Link>
          <button
            className="plain"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Sign out other devices? You will stay signed in here.",
                )
              )
                void run(signOutOthers);
            }}
          >
            Sign out other sessions
          </button>
        </div>
      </div>
    </section>
  );
}

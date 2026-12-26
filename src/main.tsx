import { pages,updateSeo } from "./seo";
import { Welcome, CookieNotice } from "./public/Experience";
import { GoogleLogin, PasswordHelp, SessionGate } from "./Security";
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  useLocation,
  useNavigate,
  Navigate,
} from "react-router-dom";
import "@fontsource-variable/manrope";
import "./style.css";
import { Brand } from "./public/Brand";
import { PublicPage } from "./public/PublicPage";
import { api, sb, message, desktop, openWeb, type User } from "./api";
import { catalog } from "./catalog";
import Builder from "./Builder";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Layers,
  ShieldCheck,
  Workflow,
} from "lucide-react";
const Workspace = lazy(() => import("./Workspace"));
class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="nx center">
        <h1>This view could not load.</h1>
        <button onClick={() => location.reload()}>Reload</button>
      </main>
    ) : (
      this.props.children
    );
  }
}
function Auth({
  register,
  onAuth,
}: {
  register: boolean;
  onAuth: (user: User) => void;
}) {
  const [busy, setBusy] = useState(false),
    [remember,setRemember] = useState(true),
    [error, setError] = useState(""),
    [show, setShow] = useState(false),
    [sent, setSent] = useState(false);
  const { search } = useLocation();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const user = await api(
        register ? "register" : "login",
        {...Object.fromEntries(new FormData(e.currentTarget)),...(desktop?{remember}:{})},
      );
      if (user) {
        sessionStorage.setItem("nx-query", search);
        if (register) sessionStorage.setItem("nx-new", "1");
        onAuth(user);
      } else setSent(true);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="nx auth">
      <aside>
        <Link to="/">
          <Brand />
        </Link>

        <div className="auth-intro">
          <h2>
            One workspace.
            <br />
            <i>Your way.</i>
          </h2>
          <p>
            <Layers size={21} />
            Choose your business modules
          </p>
          <p>
            <Workflow size={21} />
            Connect sales, stock and finance
          </p>
          <p>
            <ShieldCheck size={21} />
            Manage access for your team
          </p>
        </div>
        <small>Powered by Devnexes Digital Solutions</small>
      </aside>
      <section>
        <Link to="/" className="nx-mobile">
          <Brand />
        </Link>
        <form onSubmit={submit}>
          <h1>
            {sent
              ? "Check your inbox"
              : register
                ? "Create your account"
                : "Welcome back"}
          </h1>
          {sent ? (
            <p>Open the confirmation link in your email to continue.</p>
          ) : (
            <>
              <p>
                {register
                  ? "Choose your modules after you sign up."
                  : desktop?"Sign in online to open your modules and records on this PC.":"Sign in to manage your workspace."}
              </p>
              {register && (
                <label>
                  Full name
                  <input
                    autoComplete="name"
                    name="full_name"
                    maxLength={100}
                    required
                    placeholder="Your full name"
                  />
                </label>
              )}
              <label>
                Email address
                <input
                  type="email"
                  name="email"
                  placeholder="you@company.com"
                  autoComplete="email"
                  required
                />
              </label>
              <label>
                Password
                <div className="nx-pass">
                  <input
                    type={show ? "text" : "password"}
                    name="password"
                    placeholder={
                      register ? "At least 10 characters" : "Your password"
                    }
                    minLength={register ? 10 : 1}
                    required
                    autoComplete={
                      register ? "new-password" : "current-password"
                    }
                  />
                  <button
                    type="button"
                    className="plain"
                    aria-label={show ? "Hide password" : "Show password"}
                    onClick={() => setShow(!show)}
                  >
                    {show ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </label>
              {desktop&&!register&&<label style={{display:"flex",alignItems:"center",gap:".55rem",fontSize:".88rem"}}>
                <input type="checkbox" name="remember" checked={remember} onChange={e=>setRemember(e.target.checked)} style={{width:"1rem",height:"1rem",minHeight:0,accentColor:"#066653"}}/>
                Stay signed in on this computer
              </label>}
              {!register && sb && (
                desktop?<button type="button" className="plain" onClick={()=>openWeb("/forgot-password")}>Forgot password?</button>:<Link to="/forgot-password" className="sec-forgot">
                  Forgot password?
                </Link>
              )}
              {error && <p role="alert">{error}</p>}
              <button disabled={busy}>
                {busy ? "Please wait…" : register ? "Create account" : "Log in"}
                <ArrowRight size={18} />
              </button>
              {!desktop&&<GoogleLogin disabled={busy} search={search} />}
            </>
          )}
          <p>
            {register ? "Already registered?" : "New to OpenERP Digital?"}{" "}
            {desktop?<button className="plain" type="button" onClick={()=>openWeb("/register")}>Create an account on the web</button>:<Link to={(register ? "/login" : "/register") + search}>
              {register ? "Log in" : "Create an account"}
            </Link>}
          </p>
        </form>
      </section>
    </div>
  );
}
function App() {
  const { pathname, search } = useLocation(),
    nav = useNavigate();
  const [user, setUser] = useState<User | null | undefined>(),
    [error, setError] = useState(""),
    [version, setVersion] = useState(0);
  useEffect(() => {
    window.scrollTo(0, 0);
    updateSeo(pathname);
  }, [pathname]);
  useEffect(() => {
    const listener = sb?.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") setUser(null);
      else if (event === "PASSWORD_RECOVERY" && session?.user.email)
        setUser({ id: session.user.id, email: session.user.email });
    });
    Promise.all([api("session"), api("catalog")])
      .then(([u, list]) => {
        catalog.splice(0, catalog.length, ...list);
        setVersion((v) => v + 1);
        setUser(u || null);
      })
      .catch((e) => setError(message(e)));
    return () => listener?.data.subscription.unsubscribe();
  }, []);
  async function logout() {
    try {
      await api("logout");
      Object.keys(sessionStorage)
        .filter((k) => k.startsWith("nx-"))
        .forEach((k) => sessionStorage.removeItem(k));
      setUser(null);
      nav("/login");
    } catch (e) {
      setError(message(e));
    }
  }
  if (error)
    return (
      <div className="nx center">
        {error}
        <button onClick={() => location.reload()}>Retry</button>
      </div>
    );
  if ((user === undefined || version === 0) && pathname !== "/")
    return (
      <div className="op-welcome" role="status">
        <Brand />
      </div>
    );
  if(desktop && !["/login","/app"].includes(pathname))return <Navigate replace to={user?"/app":"/login"} />
  const auth = (reg: boolean) =>
    user ? (
      <Navigate replace to={(search ? "/onboarding" : "/app") + search} />
    ) : (
      <Auth key={pathname} register={reg} onAuth={setUser} />
    );
  return (
    <Suspense fallback={<div className="nx center">Opening workspace…</div>}>
      <Welcome key={user?.id || "visitor"} identity={user?.id || "visitor"} />
      <Routes>
        {Object.keys(pages).map(path=>path.slice(1)||"home").map(
          (page) => (
            <Route
              key={page}
              path={page === "home" ? "/" : "/" + page}
              element={
                <PublicPage key={page} page={page} ready={version > 0} />
              }
            />
          ),
        )}
        <Route
          path="/forgot-password"
          element={<PasswordHelp user={user ?? null} />}
        />
        <Route
          path="/reset"
          element={
            user ? (
              <SessionGate key={user.id} user={user} logout={logout}>
                <PasswordHelp user={user} reset />
              </SessionGate>
            ) : (
              <PasswordHelp reset />
            )
          }
        />
        <Route path="/login" element={auth(false)} />
        <Route path="/register" element={auth(true)} />
        <Route
          path="/onboarding"
          element={
            user ? (
              <SessionGate key={user.id} user={user} logout={logout}>
                <Builder user={user} logout={logout} />
              </SessionGate>
            ) : (
              <Navigate to={"/register" + search} />
            )
          }
        />
        <Route
          path="/app"
          element={
            user ? (
              <SessionGate key={user.id} user={user} logout={logout}>
                <Workspace user={user} logout={logout} />
              </SessionGate>
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
const Guest = lazy(()=>import("./restaurant/Guest"));
const guestRoute = !desktop && /^\/[^/]+\/menu\/?$/.test(location.pathname);
createRoot(document.getElementById("root")!).render(
  <Boundary>
    <BrowserRouter>
      {guestRoute ? <Suspense fallback={<p>Opening menu…</p>}><Routes><Route path="/:company/menu" element={<Guest/>}/></Routes></Suspense> : <App />}
      {!desktop&&!guestRoute&&<CookieNotice />}
    </BrowserRouter>
  </Boundary>,
);

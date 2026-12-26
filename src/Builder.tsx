import {available,planTitle,selection,paymentLink,quote} from "./plans";
import { BillingOptions } from "./BillingOptions";
import { charge, parseTerm, period, type Term } from "./term";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ArrowLeft,
  Check,
  Plus,
  Utensils,
  Store,
  GraduationCap,
  Briefcase,
  CalendarDays,
  Blocks,
  UsersRound,
  LockKeyhole,
  LogOut,
  ChevronDown,
  Search,
} from "lucide-react";
import {

  templates,
  resolve,
  sum,
  label,
  money,
  issue,
} from "./catalog";
import { api, local, message, type User, type Business } from "./api";
import { Brand } from "./public/Brand";
import "./builder.css";
const icons = [Utensils, Store, UsersRound, Blocks];
export default function Builder({
  user,
  logout,
}: {
  user: User;
  logout: () => void;
}) {

  const [eligible, setTrial] = useState<boolean>();
  const [hasWorkspace, setHasWorkspace] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoadError("");
    api("home")
      .then(({ businesses, admin }) => {
        if (!active) return;
        setTrial(
          !businesses.some(
            (b: Business) => b.role === "owner" && b.trial_started_at,
          ),
        );
        setHasWorkspace(admin || businesses.length > 0);
      })
      .catch((e) => {
        if (active) setLoadError(message(e));
      });
    return () => {
      active = false;
    };
  }, [user.id, attempt]);
  const { search } = useLocation(),
    nav = useNavigate();
  const params = new URLSearchParams(search),
    cache = "nx-builder-" + user.id;
  const draft = params.has("checkout")
    ? JSON.parse(sessionStorage.getItem(cache) || "null")
    : null;
  const catalog=available();
  const initial =
    templates.find((t) => t.name === params.get("industry")) ||
    templates.find((t) => t.name === "Custom")!;
  const [name, setName] = useState<string>(draft?.name || ""),
    [industry, setIndustry] = useState<string>(templates.find(t=>t.name===draft?.industry)?.name || initial.name);
  const detailsForm = useRef<HTMLFormElement>(null);
  const [query, setQuery] = useState("");
  const [ids, setIds] = useState<string[]>(
    selection(draft?.modules || params.get("modules")?.split(",") || initial.modules),
  );
  const [expandedStep,setExpandedStep] = useState<number|null>(null);
  const [step, setStep] = useState(draft ? 2 : 0),
    [category, setCategory] = useState("All"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [term, setTerm] = useState<Term>(
    () => draft?.term || parseTerm(params),
  );
  const trial=eligible===undefined?undefined:eligible&&term.unit!=="once";
  const total = quote(ids,term),
    steps = ["Company", "Modules", "Plan"];
  const visible = catalog.filter(
    (m) =>
      (category === "All" || category === m.category) &&
      [m.name, m.description, m.category]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const workspaceName = name.trim() || "My workspace";
  const requiredBy = (id: string) =>
    catalog
      .filter((m) => ids.includes(m.id) && m.requires.includes(id))
      .map((m) => m.name);
  function change(id: string) {
    if (ids.includes(id)) {
      if (requiredBy(id).length) return;
      setIds(ids.filter((i) => i !== id));
    } else setIds(resolve([...ids, id]));
  }
  function go(n: number) {
    setStep(n);
    setError("");
    window.scrollTo(0, 0);
  }
  function skip() {

    setName("");
    go(1);
  }
  async function next() {
    if (busy || trial === undefined) return;
    if (step === 0 && !detailsForm.current?.reportValidity()) return;
    if (step > 0 && (!ids.length || issue(ids))) return;
    if (step < 2) {
      go(step + 1);
      return;
    }
    const settings = { name:workspaceName };
    const body = {
      name: workspaceName,
      industry,
      modules: ids,
      total,
      term,
      trial,
      details: settings,
    };
    setBusy(true);
    setError("");
    try {
      if(!trial){window.open(paymentLink(industry,ids,term,total,workspaceName),"_blank","noopener,noreferrer");setBusy(false);return}
      const result = await api("checkout", body);
      {
        const id = result.business_id || result.id;
        if (!id)
          throw Error(
            "We couldn't confirm your workspace. Check My workspaces before retrying.",
          );
        localStorage.setItem("nx-active-" + user.id, id);
        sessionStorage.removeItem(cache);
        if (local) {
          try {
            await api("save_settings", { ...settings, business_id: id });
          } catch {
            nav("/app?view=settings", { replace: true });
            return;
          }
        }
        nav("/app?view=overview", { replace: true });
      
      }
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  return (
    <div className="nx builder">
      <header>
        <Link to="/">
          <Brand />
        </Link>
        <span>{user.email}</span>
        <button className="plain" onClick={logout} aria-label="Log out">
          <LogOut size={19} />
        </button>
      </header>
      {trial === undefined ? (
        <main>
          {loadError ? (
            <>
              <p role="alert">{loadError}</p>
              <button onClick={() => retry((n) => n + 1)}>Try again</button>
            </>
          ) : (
            <p role="status">Checking your workspace…</p>
          )}
        </main>
      ) : (
        <main>
          <nav className="steps" aria-label="Workspace setup">
            {steps.map((s, i) => (
              <button
                key={s}
                disabled={i > step || busy}
                aria-current={i === step ? "step" : undefined}
                onClick={() => go(i)}
              >
                <b>{i < step ? <Check size={15} /> : i + 1}</b>
                {s}
              </button>
            ))}
          </nav>
          <h1>
            {
              [
                "Company details",
                "Choose your modules",
                "Review your plan",
              ][step]
            }
          </h1>
          <p>
            {
              [
                "Pick a business type to get started.",
                "Required modules are added automatically.",
                trial
                  ? "7 days free. No card needed."
                  : term.unit==="once"?"Pay once. No renewal.":"Check your billing cycle and total.",
              ][step]
            }
          </p>
          <div className="builder-grid" key={step}>
            <section>
              {step === 0 ? (
                <>
                  <form
                    ref={detailsForm}
                    onSubmit={(e) => {
                      e.preventDefault();
                      next();
                    }}
                    className="setup-fields"
                  >
                    <label>
                      Business name
                      <input
                        maxLength={80}
                        autoComplete="organization"
                        value={name}
                        placeholder="e.g. Lahore Coffee Co."
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    
                  </form>
                  <h3>Business type</h3>
                  <div className="templates">
                    {templates.map(({ name: n, modules }, i) => {
                      const Icon = icons[i] || Blocks;
                      return (
                        <button
                          key={n}
                          aria-pressed={industry === n}
                          onClick={() => {
                            setIndustry(n);
                            setIds(resolve(modules));
                          }}
                        >
                          <Icon />
                          <strong>{planTitle(n)}</strong>
                          <small>
                            {modules.length
                              ? modules.length + " modules"
                              : "Pick modules"}
                          </small>
                          {industry === n && <Check size={17} />}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : step === 1 ? (
                <>
                  <label className="setup-search">
                    <Search size={18} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Search modules"
                      placeholder="Search by module or task"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                  <div className="filters">
                    {["All", ...new Set(catalog.map((m) => m.category))].map(
                      (c) => (
                        <button
                          key={c}
                          aria-pressed={category === c}
                          onClick={() => setCategory(c)}
                        >
                          {c}
                        </button>
                      ),
                    )}
                  </div>
                  {!visible.length && (
                    <p>
                      No matches.{" "}
                      <button
                        className="plain"
                        onClick={() => {
                          setQuery("");
                          setCategory("All");
                        }}
                      >
                        Show all modules
                      </button>
                    </p>
                  )}
                  {visible.map((m) => {
                    const on = ids.includes(m.id),
                      deps = requiredBy(m.id);
                    return (
                      <button
                        className="module-row"
                        key={m.id}
                        aria-pressed={on}
                        disabled={!!deps.length}
                        onClick={() => change(m.id)}
                      >
                        <b>
                          {deps.length ? (
                            <LockKeyhole size={14} />
                          ) : on ? (
                            <Check size={16} />
                          ) : (
                            <Plus size={16} />
                          )}
                        </b>
                        <span>
                          <strong>{m.name}</strong>
                          <small>{m.description}</small>
                          {deps.length ? (
                            <em>Required by {deps.join(", ")}</em>
                          ) : (
                            m.requires.length > 0 && (
                              <em>
                                Requires {m.requires.map(label).join(", ")}
                              </em>
                            )
                          )}
                        </span>
                        <strong>{money(charge(m.price, term))}</strong>
                      </button>
                    );
                  })}
                </>
              ) : (
                <>
                  <fieldset disabled={busy} className="setup-billing">
                    <BillingOptions mega term={term} onChange={setTerm} />
                  </fieldset>
                  <div className="review">
                    <h2>{workspaceName}</h2>
                    <p>
                      {planTitle(industry)} · {user.email}
                    </p>
                    <h3>
                      {trial
                        ? "Windows access"
                        : "WhatsApp payment"}
                    </h3>
                    <p>
                      {trial
                        ? "Sign in on Windows. Subscribe to continue after day 7."
                        : "Access starts after payment verification."}
                    </p>
                    <button
                      className="plain"
                      onClick={() => go(0)}
                      disabled={busy}
                    >
                      Edit company
                    </button>
                    <button
                      className="plain"
                      onClick={() => go(1)}
                      disabled={busy}
                    >
                      Edit modules
                    </button>

                  </div>
                </>
              )}
            </section>
            <aside>
              <h3>
                {step === 0 ? "Suggested modules" : "Selected modules"}{" "}
                <small>({ids.length})</small>
              </h3>
              <p>
                {term.plan === "personal"
                  ? "Personal · owner only"
                  : "Business · team access"}
              </p>
              {step < 2 && ids.length > 0 && <button type="button" className="plain setup-toggle" aria-controls="setup-cart" aria-expanded={expandedStep===step} onClick={()=>setExpandedStep(expandedStep===step?null:step)}>{expandedStep===step?"Hide details":"View details"}</button>}
              <div id="setup-cart" className="cart">
                {catalog
                  .filter((m) => ids.includes(m.id))
                  .map((m) => (
                    <div key={m.id}>
                      <span>{m.name}</span>
                      <span>{money(charge(m.price, term))}</span>
                    </div>
                  ))}
                {!ids.length && (
                  <p>
                    {step === 0
                      ? "Pick modules or pick a business type."
                      : "Choose at least one module to continue."}
                  </p>
                )}
              </div>
              <div className="total">
                <span>
                  {term.unit==="once"?"Mega · Pay once":"Every "+period(term)}
                  {trial && <small>After the trial</small>}
                </span>
                <strong>{money(total)}</strong>
              </div>
              {trial && (
                <div className="setup-due">
                  <span>{step === 2 ? "Due today" : "7-day free trial"}</span>
                  <strong>{step === 2 ? money(0) : "No card needed"}</strong>
                </div>
              )}
              {issue(ids) && <p role="alert">{issue(ids)}</p>}
              {error && <p role="alert">{error}</p>}
              <button
                disabled={busy || (step > 0 && (!ids.length || !!issue(ids)))}
                onClick={next}
              >
                {busy
                  ? "Processing…"
                  : step === 0
                    ? "Choose modules"
                    : step === 1
                      ? "Review plan"
                      : trial
                        ? "Start free trial"
                        : "Pay via WhatsApp"}{" "}
                <ArrowRight size={17} />
              </button>
              {step > 0 ? (
                <button
                  className="plain"
                  disabled={busy}
                  onClick={() => go(step - 1)}
                >
                  <ArrowLeft size={16} /> Back
                </button>
              ) : (
                <>
                  <button className="plain" onClick={skip}>
                    Skip for now
                  </button>
                  {hasWorkspace && <Link to="/app">My workspaces</Link>}
                </>
              )}
            </aside>
          </div>
        </main>
      )}
    </div>
  );
}


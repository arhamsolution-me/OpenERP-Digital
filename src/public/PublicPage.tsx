import { solutions } from "../seo";
import { GlassCube } from "./GlassCube";
import {available,planTitle,selection,quote} from "../plans";
import { Footer } from "./Footer";
import { BillingOptions } from "../BillingOptions";
import { charge, parseTerm, period,months,standard } from "../term";
import { Offers } from "./Offers";
import { HomeStories } from "./Experience";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  Check,
  UsersRound,
  Menu,
  PanelTopOpen,
  Store,
  Utensils,
  X,
  Search,
} from "lucide-react";
import {

  issue,
  label as lookup,
  money,
  resolve,
  sum as amount,
  templates,
} from "../catalog";
import { Brand } from "./Brand";
import { Industries, Library, Help } from "./Explore";
import { AccessGuide, PricingGuide } from "./Guide";
import "./public.css";
import "./landing.css";

const navigation = [
  ["/", "Home"],
  ["/modules", "Modules"],
  ["/industries", "Industries"],

  ["/pricing", "Pricing"],
  ["/offers", "Offers"],
  ["/about", "About"],
  ["/help", "Help"],
];
const icons: Record<string, typeof Store> = {
  Restaurant: Utensils,
  Retail: Store,
  HR: UsersRound,
};

function Header() {
  const [open, setOpen] = useState(false);
  const { pathname, hash } = useLocation();
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <header
      className="np-header"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <div className="np-bound np-bar">
        <Link to="/" aria-label="OpenERP Digital home" className="np-word">
          <Brand />
        </Link>
        <button
          ref={trigger}
          className="np-menu"
          aria-expanded={open}
          aria-controls="np-nav"
          aria-label={open ? "Close navigation" : "Open navigation"}
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav
          aria-label="Main"
          className={open ? "np-nav np-open" : "np-nav"}
          id="np-nav"
        >
          {navigation.map(([url, label]) => (
            <Link
              key={url}
              onClick={() => setOpen(false)}
              to={url}
              aria-current={pathname + hash === url ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
          <Link to="/login" className="np-mobile-link">
            Log in
          </Link>
        </nav>
        <div className="np-actions">
          <Link to="/login" className="np-login">
            Log in
          </Link>
          <Link className="np-button" to="/register">
            Create account
          </Link>
        </div>
      </div>
    </header>
  );
}

function Modules() {
  const [selected, setSelected] = useState(templates[0]);
  const ids = resolve(selected.modules);
  return (
    <section className="np-modules" id="modules">
      <div className="np-bound">
        <div className="np-intro">
          <h2>Start with your industry.</h2>
          <p>
            Choose a starting set of modules. You can add or remove them before
            starting your trial.
          </p>
        </div>
        <div className="np-industries" role="group" aria-label="Business type">
          {templates.map((template) => {
            const Icon = icons[template.name] ?? PanelTopOpen;
            return (
              <button
                key={planTitle(template.name)}
                onClick={() => setSelected(template)}
                aria-pressed={template === selected}
              >
                <Icon size={21} />
                {planTitle(template.name)}
              </button>
            );
          })}
        </div>
        <div key={selected.name} className="np-example" aria-live="polite">
          <div>
            <h3>
              {ids.length
                ? planTitle(selected.name) + " modules"
                : "Build your own workspace"}
            </h3>
            {ids.length ? (
              <ul>
                {ids.map((id) => (
                  <li key={id}>
                    <Check size={17} />
                    {lookup(id)}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Choose individual modules from the full catalog.</p>
            )}
          </div>
          <div>
            {!!ids.length && (
              <p>
                <strong>{money(ids.reduce((n,id)=>n+charge(amount([id]),standard),0))}</strong> / month
              </p>
            )}
            <Link
              to={"/pricing?industry=" + encodeURIComponent(selected.name)}
              className="np-button"
            >
              Customize modules
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function Home({ ready }: { ready: boolean }) {
  return (
    <>
      <section className="modular-hero">
        <GlassCube />
        <div className="np-bound">
          <div className="modular-copy">
            <h1>
              Retail, Restaurant
              <br />
              <em>and HR &amp; Payroll.</em>
            </h1>
            <p>
              Scan sales and track stock, send orders to the kitchen or prepare payslips from employee records.
            </p>
            <div className="hero-actions">
              <Link className="np-button" to="/register">
                Start free trial <ArrowRight size={19} />
              </Link>
              <Link className="np-button" to="/#modules">
                Explore industries
              </Link>
            </div>
          </div>
        </div>
      </section>
      {ready ? (
        <Modules />
      ) : (
        <section id="modules" className="np-modules">
          <div className="np-bound" role="status">
            Loading industry pricing…
          </div>
        </section>
      )}
      <section className="np-bound np-discover">
        <div>
          <h2>See how your team would work.</h2>
          <p>
            Compare industry setups or find the tools behind a particular task.
          </p>
        </div>
        <nav aria-label="Explore OpenERP">
          {[
            ["/industries", "Compare industries"],
            ["/modules", "Explore the module library"],
            ["/help", "Visit the help center"],
          ].map(([url, title]) => (
            <Link to={url} key={url}>
              {title}
              <ArrowRight />
            </Link>
          ))}
        </nav>
      </section>
      <HomeStories />
    </>
  );
}

function About() {
  return (
    <div className="np-bound np-about">
      <div className="op-intro">
        <div>
          <h1>
            About <em>OpenERP Digital</em>
          </h1>
          <p className="np-lead">
            OpenERP Digital brings retail checkout, restaurant orders and HR & payroll tools to Windows.
          </p>
        </div>
      </div>
      <div className="np-essay">
        <h2>Who builds it?</h2>
        <p>
          Devnexes Digital Solutions builds OpenERP Digital for teams that need
          shared records across daily work. One account can switch between
          businesses, each with its own team, modules and subscription.
        </p>
        <h2>Why modules?</h2>
        <p>
          A café might start with a menu and orders. A shop needs a way to track
          stock. Both may need payroll later. With OpenERP Digital, each team
          can put together a workspace that matches its daily routine.
        </p>
        <h2>How do they fit together?</h2>
        <p>
          Some modules work independently. Others share records, like payroll
          and employees. When one module requires another, the price calculator
          includes both and shows why. You pay for each module once.
        </p>
        <h2>Who can see what?</h2>
        <AccessGuide />
        <h2>Where do I start?</h2>
        <div>
          <p>
            Try a business template or put together your own selection. Review
            your recurring total, then create an account to set up your
            business.
          </p>
          <Link to="/pricing" className="np-button">
            Calculate my price
          </Link>
        </div>
      </div>
    </div>
  );
}

function Pricing() {
  const quotePanel=useRef<HTMLElement>(null);
  const catalog=available();
  const [page, jump] = useState(0);
  const { search } = useLocation();
  const initial = new URLSearchParams(search).get("industry");
  const [industry, setIndustry] = useState(
    templates.find((t) => t.name === initial)?.name ?? (new URLSearchParams(search).has("module") ? "Custom" : "Retail"),
  );
  const [picked, setPicked] = useState<string[]>(
    new URLSearchParams(search).has("module")
      ? selection([new URLSearchParams(search).get("module")!])
      : (templates.find((t) => t.name === industry)?.modules ?? []),
  );
  const [category, setCategory] = useState("");
  const [query, searchFor] = useState("");
  useEffect(() => jump(0), [category, industry, query]);
  const active = selection(picked);
  const [term, setTerm] = useState(() =>
    parseTerm(new URLSearchParams(search)),
  );
  const due = quote(active,term);
  const blocked = active.length > 0 ? issue(active) : "";
  const requiredBy = (id: string) =>
    catalog
      .filter((m) => active.includes(m.id) && m.requires.includes(id))
      .map((m) => m.name);
  const visible = catalog.filter(
    (m) =>
      (!category || category === m.category) &&
      (m.name + " " + m.description)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const signup = new URLSearchParams({
    industry,
    modules: active.join(","),
    plan: term.plan,
    unit: term.unit,
    count: String(term.count),
  });
  return (
    <div className="np-bound np-pricing">
      <div className="op-intro">
        <div>
          <h1>
            Price your <em>workspace.</em>
          </h1>
          <p className="np-lead">
            {term.unit==="once"?"Mega includes your selected modules in one payment. No trial or renewal.":"Start with a 7-day free trial. No card required."} <Link to="/offers">View offers →</Link>
          </p>
        </div>
      </div>
      <BillingOptions mega term={term} onChange={setTerm} />
      <div className="np-config">
        <div>
          <div className="np-options">
            <div className="np-plan-summary">
              <label>
                ERP plan
                <select value={industry} onChange={e=>{
                  const next=templates.find(t=>t.name===e.target.value)
                  if(!next)return
                  setIndustry(next.name)
                  setPicked(next.modules)
                  setCategory("")
                  searchFor("")
                  jump(0)
                }}>
                  {templates.map(t=><option key={t.name} value={t.name}>{planTitle(t.name)}</option>)}
                </select>
              </label>
              {!!active.length && <button type="button" onClick={()=>{quotePanel.current?.focus({preventScroll:true});quotePanel.current?.scrollIntoView({block:"start"})}}>Review {money(due)} ↓</button>}
            </div>
            <label>
              Show category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">All categories</option>
                {[...new Set(catalog.map((m) => m.category))].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="np-find">
            <Search size={18} />
            <input
              type="search"
              value={query}
              onChange={(e) => searchFor(e.target.value)}
              placeholder="Search modules"
              aria-label="Search modules"
            />
            <span aria-live="polite">
              {visible.length} of {catalog.length}
            </span>
          </div>
          {!visible.length && (
            <p className="np-empty">
              No matching modules.{" "}
              <button
                onClick={() => {
                  searchFor("");
                  setCategory("");
                }}
              >
                Clear filters
              </button>
            </p>
          )}
          {visible.slice(page * 8, page * 8 + 8).map((m) => {
            const parents = requiredBy(m.id);
            const chosen = active.includes(m.id);
            return (
              <label
                key={m.id}
                className={"np-choice" + (parents.length ? " np-locked" : "")}
              >
                <input
                  type="checkbox"
                  disabled={!!parents.length}
                  checked={chosen}
                  onChange={() =>
                    setPicked(
                      chosen
                        ? picked.filter((id) => id !== m.id)
                        : [...picked, m.id],
                    )
                  }
                />
                <span>
                  <strong>{m.name}</strong>
                  {m.description}
                  {!!parents.length ? (
                    <small>Required by {parents.join(", ")}</small>
                  ) : (
                    !!m.requires.length && (
                      <small>
                        Requires {m.requires.map(lookup).join(", ")}
                      </small>
                    )
                  )}
                </span>
                <b>{m.price&&term.unit!=="once"?<del style={{fontWeight:400,opacity:.72}}>{money(m.price*months(term))} </del>:null}{m.price ? money(charge(m.price, term)) : "Included"}</b>
              </label>
            );
          })}
          {visible.length > 8 && (
            <div className="ep-pager">
              <button disabled={!page} onClick={() => jump(page - 1)}>
                Previous
              </button>
              <span>
                {page + 1} / {Math.ceil(visible.length / 8)}
              </span>
              <button
                disabled={page * 8 + 8 >= visible.length}
                onClick={() => jump(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </div>
        <aside className="np-quote" aria-label="Your plan total" ref={quotePanel} tabIndex={-1}>
          <div aria-live="polite">
            <h2>{term.unit==="once"?"Mega · One-time payment":"Price per "+period(term)}</h2>
            {due>0&&term.unit!=="once"&&<p><del>{money(amount(active)*months(term))}</del> · Save {money(amount(active)*months(term)-due)}</p>}
            <strong key={due}>{money(due)}</strong>
            <p>
              {active.length
                ? active.length +
                  (active.length === 1
                    ? " module selected"
                    : " modules selected")
                : "Select a module to begin."}
            </p>
          </div>
          {!!active.length && (
            <>
              <ul>
                {active.map((id) => (
                  <li key={id}>
                    <span>{lookup(id)}</span>
                    <span>{money(charge(amount([id]), term))}</span>
                  </li>
                ))}
              </ul>
              {blocked ? (
                <p className="np-warning" role="alert">
                  {blocked}
                </p>
              ) : (
                <Link to={"/register?" + signup} className="np-button">
                  Continue to sign up
                </Link>
              )}
              <button
                className="np-reset"
                onClick={() => {
                  setPicked([]);
                  setIndustry("Custom");
                  setCategory("");
                }}
              >
                Clear selection
              </button>
            </>
          )}
        </aside>
      </div>
      <PricingGuide />
    </div>
  );
}

export function PublicPage({
  page,
  ready = true,
}: {
  page: string;
  ready?: boolean;
}) {
  const solution=solutions[page as keyof typeof solutions];
  const { hash, key } = useLocation();
  const prior = useRef<string | null>(null);
  useEffect(() => {
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            entry.target.classList.add("seen");
            watcher.unobserve(entry.target);
          }
      },
      { rootMargin: "0px 0px -4% 0px" },
    );
    document
      .querySelectorAll(
        ".np-site main :is(.np-intro > *, .np-discover > *, .robot-team .np-bound > *, .setup-story > *, .np-guide,.np-essay > *, .np-example,.np-config > div, .explore details,.np-industries,.industry-layout > *, .op-intro > div, .bill-options)",
      )
      .forEach((el, i) => {
        if (
          (el.classList.contains("reveal") ||
            el.getBoundingClientRect().top > window.innerHeight * 0.9) &&
          !el.classList.contains("seen")
        ) {
          el.classList.add("reveal", i % 2 ? "from-right" : "from-left");
          watcher.observe(el);
        }
      });

    if (hash === "#modules") {
      prior.current = null;
      const frame = requestAnimationFrame(() =>
        document.getElementById("modules")?.scrollIntoView(),
      );
      return () => {
        cancelAnimationFrame(frame);
        watcher.disconnect();
      };
    }
    if (prior.current !== key) window.scrollTo(0, 0);
    prior.current = key;
    return () => watcher.disconnect();
  }, [page, hash, ready, page === "pricing" ? key : null]);
  return (
    <div className="np-site">
      <div className="notice-strip">
        <Link to="/register">
          Try OpenERP Digital free for 7 days{" "}
          <span>· No credit card required</span>
          <ArrowRight size={16} />
        </Link>
      </div>
      <Header key={key} />
      <main className={"page-" + page}>
        {solution ? (
          <section className="np-bound explore solution">
            <h1>{solution[1]}</h1>
            <p className="np-lead">{solution[2]}</p>
            <div className="solution-grid">
              {solution[3].map(([title,body])=><article key={title}><h2>{title}</h2><p>{body}</p></article>)}
            </div>
            <div className="solution-actions">
              <Link className="np-button" to={"/pricing?industry="+solution[0]}>See pricing <ArrowRight size={16}/></Link>
              <Link to="/modules">Explore modules →</Link>
            </div>
          </section>
        ) : page === "modules" ? (
          <Library />
        ) : page === "industries" ? (
          <Industries />
        ) : page === "help" ? (
          <Help />
        ) : page === "about" ? (
          <About />
        ) : page === "offers" ? <Offers/> : page === "pricing" ? (
          <Pricing key={key} />
        ) : (
          <Home ready={ready} />
        )}
      </main>
      <Footer />
    </div>
  );
}

export default PublicPage;

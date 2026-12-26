import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  ChevronLeft,
  Download,
  MonitorDown,
  Search,
  Settings2,
} from "lucide-react";
import { api, message, sb, type Business } from "./api";
import { catalog, issue, label, money, resolve } from "./catalog";
import {available as planModules,paymentLink,planTitle} from "./plans";
import { BillingOptions } from "./BillingOptions";
import { Action, Popup } from "./Popup";
import { charge, parseTerm, period, type Term } from "./term";
import "./web-dashboard.css";

type WorkspaceProps = {
  b: Business & {
    pending_plan?:
      | (Plan & {
          state?: string;
          effective_at?: string | null;
          modules: string[];
        })
      | null;
  };
  refresh: () => Promise<void>;
};
type Plan = Pick<
  Business,
  "plan" | "billing_unit" | "billing_count" | "cycle_total" | "monthly"
>;
const installer = "/downloads/OpenERP-Digital-Setup.exe";
const privateModules = new Set([
  "employees",
  "attendance",
  "payroll",
  "expenses",
  "accounting",
  "ai",
  "automation",
]);

function currentTerm(p: Plan): Term {
  return parseTerm(
    new URLSearchParams({
      plan: p.plan || "business",
      unit: p.billing_unit || "month",
      count: String(p.billing_count || 1),
    }),
  );
}

function amount(p: Plan) {
  const count = p.billing_count || 1;
  const unit = p.billing_unit || "month";
  if(unit==="once")return money(Number(p.cycle_total))+" · Mega, paid once";
  return (
    money(Number(p.cycle_total ?? p.monthly ?? 0)) +
    " every " +
    (count === 1 ? unit : count + " " + unit + "s")
  );
}
function planName(p: Plan) {
  return p.plan === "personal" ? "Personal" : "Business";
}

function DesktopDownload({ name }: { name: string }) {
  return (
    <section className="web-install">
      <MonitorDown size={32} strokeWidth={1.5} aria-hidden="true" />
      <div>
        <h2>OpenERP for Windows</h2>
        <p>
          Sign in to <strong>{name}</strong> on the PC where you keep your
          records.
        </p>
      </div>
      <div className="web-actions">
        <a href={installer} download>
          <Download size={17} aria-hidden="true" />
          Download for Windows
        </a>
        <Action
          className="plain"
          title="Set up your desktop"
          trigger="Installation guide"
        >
          <ol className="web-steps">
            <li>
              Download the Windows installer on the computer where you will keep
              your business records.
            </li>
            <li>
              Run the installer, open OpenERP Digital and sign in with the
              account you use on the web.
            </li>
            <li>
              Select <strong>{name}</strong>. The app checks your plan and role
              before opening the available tools.
            </li>
          </ol>
          <p>
            Keep an internet connection for access checks. Operational records
            stay in the local database on this computer. Signing in on another
            PC does not transfer those records.
          </p>
          <p>
            Keep an up-to-date backup before changing computers or removing the
            app.
          </p>
          <a href={installer} download>
            Download the Windows installer
          </a>
        </Action>
      </div>
    </section>
  );
}

function EditPlan({
  b,
  refresh,
  close,
  updated,
}: WorkspaceProps & { close: () => void; updated: (note: string) => void }) {
  const retry = b.pending_plan?.state === "preparing" ? b.pending_plan : null;
  const [term, changeTerm] = useState(() => currentTerm(retry ?? b));
  const [ids, setIds] = useState(() => retry?.modules ?? resolve(b.modules));
  const [review, setReview] = useState(!!retry);
  const [busy, lock] = useState(false);
  const [error, report] = useState("");
  const [verify, requestVerification] = useState(false);
  const [query, search] = useState("");
  const [selectedOnly, selectOnly] = useState(false);
  const trial = !!b.trial_ends_at;
  const selected = catalog.filter((m) => ids.includes(m.id));
  const total =
    retry?.cycle_total ??
    selected.reduce((n, m) => n + charge(m.price, term), 0);
  const added = ids.filter((id) => !b.modules.includes(id));
  const removed = b.modules.filter((id) => !ids.includes(id));
  const unknown = b.modules.filter((id) => !catalog.some((m) => m.id === id));
  const changed =
    added.length > 0 ||
    removed.length > 0 ||
    term.plan !== b.plan ||
    term.unit !== b.billing_unit ||
    term.count !== b.billing_count;
  const invalid = unknown.length
    ? "Some modules are unavailable. Contact support before changing this plan."
    : !ids.length
      ? "Choose at least one module."
      : issue(ids);
  const shown = catalog.filter(m=>b.modules.includes(m.id)||planModules().some(p=>p.id===m.id)).filter(
    (m) =>
      (!selectedOnly || ids.includes(m.id)) &&
      [m.name, m.category, m.description]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );

  async function apply() {
    if (
      !changed ||
      invalid ||
      busy ||
      !review ||
      b.role !== "owner" ||
      (!!b.pending_plan && !retry)
    )
      return;
    if(!trial){
      window.open(paymentLink(b.industry,ids,term,total,b.name,"change"),"_blank","noopener,noreferrer");
      return;
    }
    lock(true);
    report("");
    requestVerification(false);
    try {
      if (sb) {
        const assurance = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assurance.error) throw assurance.error;
        if (assurance.data.currentLevel !== "aal2") {
          requestVerification(true);
          return;
        }
      }
      const result = await api("change_plan", {
        business_id: b.id,
        name: b.name,
        industry: b.industry,
        trial,
        modules: ids,
        term,
        total,
      });
      if(result?.url)throw Error("Trial update unavailable. Contact support.");
      try {
        await refresh();
      } catch {
        updated(
          "Changes submitted. Reload your workspace to verify the updated plan.",
        );
        return;
      }
      updated(
        trial
          ? "Trial plan updated. Sign in again on the desktop to load your modules."
          : "Plan changes scheduled for your next renewal.",
      );
    } catch (e) {
      report(message(e));
    } finally {
      lock(false);
    }
  }
  return (
    <Popup
      title={review ? "Review plan changes" : "Change plan"}
      close={close}
      busy={busy}
    >
      <div className="web-editor">
        {review ? (
          <div className="web-review">
            <p>
              <strong>{b.name}</strong>
            </p>
            <div>
              <small>Current plan</small>
              <strong>
                {planName(b)} · {amount(b)}
              </strong>
            </div>
            <div>
              <small>New plan</small>
              <strong>
                {planName(term)} · {money(total)} every {period(term)}
              </strong>
            </div>
            {!!added.length && (
              <div>
                <small>Added</small>
                {added.map(label).join(", ")}
              </div>
            )}
            {!!removed.length && (
              <div>
                <small>Removed</small>
                {removed.map(label).join(", ")}
                <p>
                  Back up your local records before removing access to these
                  modules.
                </p>
              </div>
            )}
            <div>
              <small>Included modules · {ids.length}</small>
              {ids.map(label).join(", ")}
            </div>
            <p>
              {trial
                ? "Changes apply immediately. Your trial end date stays the same and no payment is due today."
                : "Send your selection on WhatsApp to confirm the price and start date. Your current plan stays active until the change is confirmed."}
            </p>
            {term.plan === "personal" && b.plan !== "personal" && (
              <p>
                Remove team members and pending invitations before switching to
                Personal.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            {verify && (
              <p role="alert">
                <Link to="/app?view=profile#security">
                  Set up two-factor authentication
                </Link>{" "}
                and verify your sign-in before changing your plan.
              </p>
            )}
            {retry && invalid && <p role="alert">{invalid}</p>}
            <div className="web-actions">
              {!retry && (
                <button
                  className="plain"
                  disabled={busy}
                  onClick={(e) => {
                    e.currentTarget.closest("dialog")?.scrollTo(0, 0);
                    setReview(false);
                    report("");
                    requestVerification(false);
                  }}
                >
                  <ChevronLeft size={16} />
                  Back
                </button>
              )}
              <button disabled={busy || !!invalid || !changed} onClick={apply}>
                {busy
                  ? "Saving…"
                  : trial
                    ? "Update trial plan"
                    : "Request via WhatsApp"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <BillingOptions term={term} onChange={changeTerm} />
            <div className="web-filter">
              <input
                type="search"
                placeholder="Search modules"
                aria-label="Search plan modules"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <button
                className="plain"
                aria-pressed={selectedOnly}
                onClick={() => selectOnly(!selectedOnly)}
              >
                {selectedOnly ? "Show all" : "Selected only"}
              </button>
            </div>
            <div className="web-picker" role="group" aria-label="Plan modules">
              {!shown.length && <p>No matching modules.</p>}
              {shown.map((m) => {
                const checked = ids.includes(m.id);
                const requiredBy = selected.filter((x) =>
                  x.requires.includes(m.id),
                );
                return (
                  <label key={m.id}>
                    <input
                      type="checkbox"
                      disabled={!!requiredBy.length}
                      checked={checked}
                      onChange={() =>
                        setIds(
                          checked
                            ? ids.filter((id) => id !== m.id)
                            : resolve([...ids, m.id]),
                        )
                      }
                    />
                    <span>
                      {m.name}
                      <small>
                        {requiredBy.length
                          ? "Required by " +
                            requiredBy.map((x) => x.name).join(", ")
                          : m.requires.length
                            ? "Includes " + m.requires.map(label).join(", ")
                            : m.description}
                      </small>
                    </span>
                    <span>{money(charge(m.price, term))}</span>
                  </label>
                );
              })}
            </div>
            {invalid && <p role="alert">{invalid}</p>}
            <div className="web-total">
              <div>
                <small>{ids.length} selected · Current catalog rates</small>
                <strong>
                  {money(total)} every {period(term)}
                </strong>
              </div>
              <button
                disabled={!changed || !!invalid}
                onClick={(e) => {
                  e.currentTarget.closest("dialog")?.scrollTo(0, 0);
                  setReview(true);
                }}
              >
                Review changes
              </button>
            </div>
          </>
        )}
      </div>
    </Popup>
  );
}

// The web app has plan terms, not local transactions. Show a prospective
// budget with explicit cycle boundaries instead of inferred payment history.
function PlanBudget({ b }: Pick<WorkspaceProps, "b">) {
  const [cycles, setCycles] = useState(6);
  const [cursor, select] = useState<number | null>(null);
  const [focus, highlight] = useState<string | null>(null);
  const scheduled =
    b.pending_plan?.state === "scheduled" ? b.pending_plan : null;
  const plan = scheduled || b;
  const term = currentTerm(plan);
  const price = Number(
    plan.cycle_total ??
      (term.unit === "month" && term.count === 1 ? plan.monthly : 0),
  );
  if (!(price > 0)) return null;
  const total = price * cycles;
  const termName = period(term);
  const steps = Array.from({ length: cycles }, (_, i) => i + 1);
  const axis = (n: number) =>
    new Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(n);
  const line =
    "M0 180" +
    steps
      .map((i) => " V" + (180 - (180 * i) / cycles) + " H" + (600 * i) / cycles)
      .join("");
  const colors = [
    "#09574a",
    "#2c987d",
    "#e5b352",
    "#769b88",
    "#8ed6bd",
    "#285f6d",
  ];
  const prices = catalog
    .filter((m) => plan.modules.includes(m.id))
    .map((m) => ({ id: m.id, name: m.name, cost: charge(m.price, term) }))
    .sort((a, b) => b.cost - a.cost);
  const match =
    prices.length === plan.modules.length &&
    prices.reduce((sum, m) => sum + m.cost, 0) === price;
  const slices =
    prices.length <= colors.length
      ? prices
      : [
          ...prices.slice(0, 5),
          {
            id: "other",
            name: "Other modules",
            cost: prices.slice(5).reduce((sum, m) => sum + m.cost, 0),
          },
        ];
  const selected = slices.find((m) => m.id === focus);
  const unit = term.unit === "year" ? "year" : "month";
  const horizon = term.count * cycles;
  return (
    <section className="web-budget" aria-label="Subscription budget">
      <div>
        <div className="web-heading">
          <h2>
            {scheduled ? "Budget from next renewal" : "Subscription forecast"}
          </h2>
          <div role="group" aria-label="Forecast period" className="web-period">
            {[3, 6, 12].map((n) => (
              <button
                key={n}
                aria-pressed={n === cycles}
                onClick={() => {
                  setCycles(n);
                  select(null);
                }}
              >
                {n * term.count} {unit === "month" ? "mo" : "yr"}
              </button>
            ))}
          </div>
        </div>
        <div className="web-figure" aria-live="polite">
          <strong>{money((cursor ?? cycles) * price)}</strong>
          <span>
            {cursor
              ? "Through cycle " + cursor
              : "over " + horizon + " " + unit + "s"}
          </span>
        </div>
        <div className="web-plot">
          <div className="web-axis" aria-hidden="true">
            {[1, 0.75, 0.5, 0.25, 0].map((n) => (
              <span key={n}>{axis(n * total)}</span>
            ))}
          </div>
          <div className="web-series">
            <svg
              viewBox="0 0 600 180"
              preserveAspectRatio="none"
              role="img"
              aria-label={
                "Projected prepaid charges of " +
                money(price) +
                " per " +
                termName +
                ", totaling " +
                money(total) +
                " over " +
                cycles +
                " paid cycles."
              }
            >
              {[0, 45, 90, 135, 180].map((y) => (
                <path
                  key={y}
                  d={"M0 " + y + " H600"}
                  stroke="#dce7e2"
                  strokeDasharray={y === 180 ? undefined : "4 4"}
                />
              ))}
              <g key={cycles} className="web-draw">
                <path d={line + " V180 Z"} fill="#d5f1e6" opacity=".68" />
                <path
                  d="M0 180 L600 0"
                  fill="none"
                  stroke="#698177"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d={line}
                  fill="none"
                  stroke="#067259"
                  strokeWidth="2.4"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            </svg>
            <div className="web-points">
              {steps.map((i) => (
                <button
                  key={i}
                  className={cursor === i ? "web-at" : ""}
                  aria-label={
                    "Cycle " + i + ", cumulative amount " + money(price * i)
                  }
                  onFocus={() => select(i)}
                  onBlur={() => select(null)}
                  onClick={() => select(i)}
                  onMouseEnter={() => select(i)}
                  onMouseLeave={() => select(null)}
                >
                  <i style={{ bottom: (100 * i) / cycles + "%" }} />
                  <span>{i}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="web-key">
          <span>Prepaid by cycle</span>
          <span>Even cost over time</span>
        </div>
        <small>
          {money(price)} every {termName} at unchanged rates.
          {b.trial_ends_at ? " Projection begins only if you subscribe." : ""}
        </small>
      </div>
      {match && (
        <div className="web-share">
          <h2>Cost per billing cycle</h2>
          <div className="web-ring">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              {slices.map((m, i) => {
                const length = (100 * m.cost) / price;
                const offset =
                  (100 * slices.slice(0, i).reduce((n, m) => n + m.cost, 0)) /
                  price;
                return (
                  <circle
                    key={m.id}
                    cx="60"
                    cy="60"
                    r="51"
                    pathLength="100"
                    fill="none"
                    strokeWidth={selected === m ? 17 : 13}
                    stroke={colors[i]}
                    strokeDasharray={
                      Math.max(0, length - (slices.length > 1 ? 0.45 : 0)) +
                      " 100"
                    }
                    strokeDashoffset={-offset}
                    opacity={selected && selected !== m ? 0.4 : 1}
                  />
                );
              })}
            </svg>
            <div>
              <strong>
                {selected
                  ? ((100 * selected.cost) / price).toFixed(1) + "%"
                  : money(price)}
              </strong>
              <small>{selected ? selected.name : "per cycle"}</small>
            </div>
          </div>
          <div className="web-slices">
            {slices.map((m, i) => (
              <button
                key={m.id}
                aria-pressed={selected === m}
                onClick={() => highlight(selected === m ? null : m.id)}
              >
                <i style={{ background: colors[i] }} />
                <span>{m.name}</span>
                <b>{money(m.cost)}</b>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default function WebDashboard({ b, refresh }: WorkspaceProps) {
  const [open, toggle] = useState(false);
  const [query, search] = useState("");
  const [note, notify] = useState("");
  const owner = b.role === "owner";
  const pending = b.pending_plan;
  const trial = !!b.trial_ends_at;
  const expired = trial && Date.parse(b.trial_ends_at!) <= Date.now();
  const active =
    (!b.access_state || b.access_state === "open") &&
    b.status === "active" &&
    !expired;
  const available = b.modules.filter(
    (id) => b.role !== "staff" || !privateModules.has(id),
  );
  const filtered =
    available.length <= 6
      ? available
      : available.filter((id) =>
          label(id).toLowerCase().includes(query.trim().toLowerCase()),
        );
  return (
    <div className="web-portal">
      {note && (
        <p className="web-note" role="status">
          {note}
        </p>
      )}
      <div className="web-overview">
        <section className="web-plan">
          <div>
            <h2>{b.name}</h2>
            <p>
              {planName(b)} ·{" "}
              {expired
                ? "Trial ended"
                : !active
                  ? "Access paused"
                  : trial
                    ? "Free trial"
                    : "Active"}{" "}
              · {planTitle(b.industry)} · {b.role}
            </p>
          </div>
          {owner && (
            <strong>
              {amount(b)}
              {trial ? " after trial" : ""}
            </strong>
          )}
          {owner && !trial && active && !pending && b.billing_unit!=="once" && <button onClick={()=>window.open(paymentLink(b.industry,b.modules,currentTerm(b),Number(b.cycle_total??b.monthly),b.name,"renew"),"_blank","noopener,noreferrer")}>Renew via WhatsApp ↗</button>}
          {owner && pending ? (
            <div className="web-pending">
              <strong>
                {pending.state === "scheduled"
                  ? pending.effective_at
                    ? "Scheduled for " +
                      new Date(pending.effective_at).toLocaleDateString()
                    : "Scheduled for the next renewal"
                  : "Plan change pending"}
              </strong>
              <p>
                {planName(pending)} · {amount(pending)}
              </p>
              <small>{pending.modules.map(label).join(", ")}</small>
              {pending.state === "preparing" && active && (
                <button
                  className="plain"
                  aria-haspopup="dialog"
                  onClick={() => {
                    notify("");
                    toggle(true);
                  }}
                >
                  Review pending change
                </button>
              )}
            </div>
          ) : b.billing_unit==="once"?<small>Mega · No renewal</small>:owner && active ? (
            <button
              onClick={() => {
                notify("");
                toggle(true);
              }}
              aria-haspopup="dialog"
            >
              <Settings2 size={17} />
              Change plan
            </button>
          ) : !owner ? (
            <small>Ask the workspace owner to change the plan.</small>
          ) : null}
        </section>
      </div>
      {owner && active && b.billing_unit!=="once" && <PlanBudget b={b} />}
      <DesktopDownload name={b.name} />
      <section className="web-included">
        <div className="web-heading">
          <h2>Your modules ({available.length})</h2>
          {available.length > 6 && (
            <label>
              Filter modules
              <Search aria-hidden="true" size={16} />
              <input
                aria-label="Filter included modules"
                placeholder="Find a module"
                type="search"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          )}
        </div>
        <p>
          Desktop records stay on this PC. Internet access verifies your plan.
          Manage your account, team and email on the web.
        </p>
        <ul>
          {filtered.map((id) => (
            <li key={id}>
              <Check size={17} aria-hidden="true" />
              {id === "email" ? (
                <Link to="/app?view=email">Email · Open on web →</Link>
              ) : (
                label(id)
              )}
            </li>
          ))}
        </ul>
        {!filtered.length && (
          <small>
            {query
              ? "No matching modules."
              : "No modules available for this role."}
          </small>
        )}
      </section>
      {open &&
        owner &&
        active &&
        (!pending || pending.state === "preparing") && (
          <EditPlan
            b={b}
            refresh={refresh}
            close={() => toggle(false)}
            updated={(text) => {
              toggle(false);
              notify(text);
            }}
          />
        )}
    </div>
  );
}

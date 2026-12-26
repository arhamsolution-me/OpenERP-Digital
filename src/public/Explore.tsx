import {available,planTitle,quote} from "../plans";
import { Action } from "../Popup";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, ChevronDown } from "lucide-react";
import { label, templates, resolve, money } from "../catalog";
import {charge,standard} from "../term";
import "./explore.css";

const industries = [
  [
    "Restaurant",
    "From table to receipt",
    "Add menu items and map ingredients to recipes. Assign a table and send an order to the kitchen. Preparing the dish updates stock, and the cashier can collect payment when it’s ready.",
    "For takeaway only, remove Tables during setup.",
  ],
  [
    "Retail",
    "From delivery to checkout",
    "Receive goods against a purchase, set selling prices and link each product to its stock item. Record the sale at the counter and print a receipt.",
    "Review returns and customer balances from your retail workspace.",
  ],
  [
    "HR",
    "From hiring to payday",
    "Organize employees by department, record shifts and leave, and review monthly attendance while preparing payslips.",
    "Print a payslip after reviewing allowances and deductions.",
  ],
];
export function Industries() {
  const [params, change] = useSearchParams();
  const index = Math.max(
    0,
    industries.findIndex(([name]) => name === params.get("industry")),
  );
  const [name, title, story, tip] = industries[index];
  const ids = resolve(templates.find(t=>t.name===name)?.modules??[]);
  const choose = (i: number) =>
    change({ industry: industries[i][0] }, { replace: true });
  return (
    <section className="np-bound explore">
      <h1>
        Explore <em>industries.</em>
      </h1>
      <div className="industry-nav">
        {industries.map(([name], i) => (
          <button
            aria-pressed={i === index}
            key={name}
            onClick={() => choose(i)}
          >
            {planTitle(name)}
          </button>
        ))}
      </div>
      <div className="industry-layout">
        <div className="industry-flow" key={"flow-" + name}>
          <h3>{planTitle(name)} workspace</h3>
          {ids.map((id, i) => (
            <div key={id} style={{ animationDelay: i * 65 + "ms" }}>
              <small>{String(i + 1).padStart(2, "0")}</small>
              <strong>{label(id)}</strong>
              <span>{money(quote([id]))}</span>
            </div>
          ))}
        </div>
        <article key={name}>
          <h2>{title}</h2>
          <p>{story}</p>
          <h3>Suggested modules</h3>
          <p>{ids.map(label).join(" · ")}</p>
          <p>{tip}</p>
          <Link className="np-button" to={"/pricing?industry=" + name}>
            Customize from {money(quote(ids))}/mo <ArrowRight size={17} />
          </Link>
        </article>
      </div>
    </section>
  );
}
export function Library() {
  const [page, jump] = useState(0);
  const [term, set] = useState("");
  const matches = available().filter((m) =>
    [m.name, m.category, m.description, ...m.requires.map(label)]
      .join(" ")
      .toLowerCase()
      .includes(term.toLowerCase().trim()),
  );
  return (
    <section className="np-bound explore">
      <div className="op-intro">
        <div>
          <h1>
            Module <em>library.</em>
          </h1>
          <p className="np-lead">
            Check what each tool does, which modules it needs and the combined
            monthly Business rate. Personal workspaces save 10%.
          </p>
        </div>
      </div>
      <input
        className="explore-search"
        type="search"
        aria-label="Search modules"
        placeholder="Search by task or module"
        value={term}
        onChange={(e) => {
          jump(0);
          set(e.target.value);
        }}
      />
      {!matches.length && <p>No matches. Try “orders” or “stock”.</p>}
      {matches.slice(page * 8, page * 8 + 8).map((m) => {
        const bundle = resolve([m.id]);
        return (
          <Action
            className="module-open"
            key={m.id}
            title={m.name}
            trigger={
              <>
                <strong>{m.name}</strong>
                <span>{money(charge(m.price,standard))}/mo</span>
                <b>Details →</b>
              </>
            }
          >
            <article>
              <p>{m.description}</p>
              <p>
                {m.requires.length
                  ? "Requires " + m.requires.map(label).join(", ")
                  : "Available on its own."}
              </p>
              <Link className="explore-link" to={"/pricing?module=" + m.id}>
                Review{" "}
                {money(quote(bundle)) + "/mo including dependencies"}{" "}
                <ArrowRight size={17} />
              </Link>
            </article>
          </Action>
        );
      })}
      {matches.length > 8 && (
        <div className="ep-pager">
          <button disabled={!page} onClick={() => jump(page - 1)}>
            Previous
          </button>
          <span>
            {page + 1} / {Math.ceil(matches.length / 8)}
          </span>
          <button
            disabled={page * 8 + 8 >= matches.length}
            onClick={() => jump(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
const questions = [
  [
    "How do I start a business workspace?",
    "Create an account, confirm your email and enter your business name. Choose an industry template or Custom. Review each module and the monthly total before starting your seven-day trial. Contact us on WhatsApp to continue after the trial ends.",
    "/register",
    "Create an account",
  ],
  [
    "Why is a module locked in my selection?",
    "Another selected tool depends on it. For example, payroll needs employee records. Remove the dependent tool first to unlock its requirement. A shared module is charged once.",
    "/pricing",
    "Review pricing",
  ],
  [
    "How do I set up two-step verification?",
    "In the connected app, open My profile and find Account security. Choose Set up authenticator, scan the QR code and enter your current code. Plan payments are arranged on WhatsApp.",
    "/app?view=profile",
    "Open my profile",
  ],
  [
    "What if I forget my password?",
    "On the connected sign-in page, request a reset link using your account email. Open the latest email, enter a new password and sign in again.",
    "/forgot-password",
    "Reset password",
  ],
  [
    "How do I invite staff?",
    "An owner can add an email and role under Team access. Share the registration link with your teammate. They join when they sign in with the verified address you entered.",
    "/app?view=team",
    "Open Team access",
  ],
  [
    "How do I pay for a plan?",
    "Select Retail, Restaurant, HR & Payroll or Custom. Choose Pay via WhatsApp and send your quote to +92 303 0111550. Our team confirms payment and activation.",
    "/pricing",
    "Choose a plan",
  ],
  [
    "How do I change businesses?",
    "Open the workspace selector above the sidebar. Select the business you need. Each workspace has its own subscription, team and access rules.",
    "/app",
    "Open workspace",
  ],
  [
    "How do stock deductions work?",
    "For prepared dishes, ingredients are deducted when preparation begins. A refund records a financial change and preserves the recorded ingredient use. Printing another receipt has no effect on stock.",
    "/modules",
    "Browse modules",
  ],
];
export function Help() {
  const [term, set] = useState("");
  const results = questions.filter(([title, answer]) =>
    (title + " " + answer).toLowerCase().includes(term.trim().toLowerCase()),
  );
  return (
    <section className="np-bound explore">
      <div className="op-intro">
        <div>
          <h1>
            Help <em>center.</em>
          </h1>
        </div>
      </div>
      <input
        className="explore-search"
        type="search"
        aria-label="Search help"
        placeholder="Search setup, access, billing or stock"
        value={term}
        onChange={(e) => set(e.target.value)}
      />
      {!results.length && <p>Try “password”, “team” or “stock”.</p>}
      {results.map(([title, answer, url, link]) => (
        <details key={title}>
          <summary>
            <strong>{title}</strong>
            <ChevronDown size={18} />
          </summary>
          <article>
            <p>{answer}</p>
            <Link className="explore-link" to={url}>
              {link}
              <ArrowRight size={16} />
            </Link>
          </article>
        </details>
      ))}
    </section>
  );
}

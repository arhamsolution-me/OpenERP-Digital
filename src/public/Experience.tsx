import { Brand } from "./Brand";
import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import "./experience.css";

export function Welcome({ identity }: { identity: string }) {
  const key = "op-visit-" + identity;
  const [show, set] = useState(() => !sessionStorage.getItem(key));
  useEffect(() => {
    if (!show) return;
    sessionStorage.setItem(key, "1");
    const timer = setTimeout(
      () => set(false),
      matchMedia("(prefers-reduced-motion: reduce)").matches ? 200 : 1250,
    );
    return () => clearTimeout(timer);
  }, [key, show]);
  return show ? (
    <div className="op-welcome" aria-hidden="true">
      <Brand />
    </div>
  ) : null;
}
export function CookieNotice() {
  const [show, set] = useState(() => !localStorage.getItem("op-cookie-notice"));
  return show ? (
    <div className="op-cookie" role="region" aria-label="Cookie notice">
      <span>
        <strong>Cookies and browser storage</strong> We use essential storage
        for sign-in and workspace preferences.
      </span>
      <button
        onClick={() => {
          localStorage.setItem("op-cookie-notice", "seen");
          set(false);
        }}
      >
        Got it
      </button>
    </div>
  ) : null;
}

export function HomeStories() {
  return (
    <>
      <section className="robot-team">
        <div className="np-bound">
          <img
            src="/robot-team.png"
            width="1536"
            height="1024"
            loading="lazy"
            alt="Two service robots reviewing a tablet together"
          />
          <article>
            <h2>One workspace, different roles.</h2>
            <p>
              Give cashiers access to sales, let managers review stock and keep
              payroll private. Each person signs in with their own account.
            </p>
            <Link className="np-button" to="/about">
              Compare team roles
            </Link>
          </article>
        </div>
      </section>
      <section className="np-bound setup-story">
        <h2>Set up your workspace.</h2>
        <ol>
          {[
            [
              "Choose your modules",
              "Pick Retail, Restaurant or HR & Payroll, or build a custom plan.",
              "Browse modules",
              "/modules",
            ],
            [
              "Review your price",
              "Switch between Personal and Business, then see the total for your billing cycle.",
              "Calculate a price",
              "/pricing",
            ],
            [
              "Open your workspace",
              "Try your selected tools for seven days. Add products and record a sale before deciding whether to subscribe.",
              "Start free trial",
              "/register",
            ],
          ].map(([title, info, link, url]) => (
            <li key={url}>
              <div>
                <h3>{title}</h3>
                <p>{info}</p>
              </div>
              <Link to={url}>{link} →</Link>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

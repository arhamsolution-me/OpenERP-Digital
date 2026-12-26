import { Popup } from "./Popup";

import { useEffect, useState } from "react";
import { api, message, local, type Business, type Entry } from "./api";
import { catalog } from "./catalog";
import { getStock } from "./operations/model";
import { Send, UserPlus } from "lucide-react";
export function Team({ business }: { business: Business }) {
  const [invite, openInvite] = useState(false);
  const [query, search] = useState("");
  const [members, set] = useState<any[]>([]),
    [error, report] = useState(""),
    [busy, lock] = useState(false);
  const refresh = () =>
    api("team", { business_id: business.id })
      .then(set)
      .catch((e) => report(message(e)));
  useEffect(() => {
    refresh();
  }, []);
  async function change(email: string, role: string) {
    if (role === "remove" && !confirm("Remove access for " + email + "?"))
      return;
    lock(true);
    report("");
    try {
      await api("member", { business_id: business.id, email, role });
      await refresh();
      openInvite(false);
    } catch (e) {
      report(message(e));
    } finally {
      lock(false);
    }
  }
  return (
    <section className="panel">
      <div className="line">
        <span>
          <h2>Team members</h2>
          <small>{members.length} accounts and invitations</small>
        </span>
        <button
          onClick={() => {
            report("");
            openInvite(true);
          }}
        >
          Invite teammate
        </button>
      </div>
      <input
        type="search"
        placeholder="Search by email or role"
        aria-label="Search team"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {invite && (
        <Popup
          title="Invite a teammate"
          busy={busy}
          close={() => {
            report("");
            openInvite(false);
          }}
        >
          <p>
            Share the sign-up link with them directly. They join when they sign
            in with the invited email. No email is sent automatically.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const p = new FormData(e.currentTarget);
              change(String(p.get("email")), String(p.get("role")));
            }}
          >
            <input
              required
              name="email"
              aria-label="Email"
              type="email"
              placeholder="name@company.com"
            />
            <select name="role" aria-label="Role">
              <option value="staff">Staff</option>
              <option value="manager">Manager</option>
            </select>
            <button disabled={busy}>
              <UserPlus size={16} /> Add member
            </button>
          </form>
          {error && <p role="alert">{error}</p>}
        </Popup>
      )}
      <p>
        Managers can edit and delete operational records. Staff cannot delete
        records or open employees, attendance, expenses, payroll, accounting, AI
        or automation.
      </p>
      {error && <p role="alert">{error}</p>}
      {members
        .filter((m) =>
          (m.email + " " + m.role)
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
        .map((m) => (
          <div className="line" key={m.email}>
            <span>
              {m.email}
              <small>{m.status}</small>
            </span>
            {m.role === "owner" ? (
              "Owner"
            ) : (
              <select
                disabled={busy}
                aria-label={"Role for " + m.email}
                value={m.role}
                onChange={(e) => change(m.email, e.target.value)}
              >
                <option value="manager">Manager</option>
                <option value="staff">Staff</option>
                <option value="remove">Remove access</option>
              </select>
            )}
          </div>
        ))}
    </section>
  );
}
export { Admin } from "./PlatformAdmin";
const rules = [
  [
    "inventory",
    "Low stock",
    "Alert when quantity reaches the reorder threshold.",
  ],
  ["fees", "Overdue tuition", "Flag unpaid fees after the due date."],
  [
    "projects",
    "Late projects",
    "Flag unfinished projects after their deadline.",
  ],
];
export function alerts(rows: Entry[]) {
  const d = new Date(),
    today = new Date(+d - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
  return rows.flatMap((r) => {
    const rule = r.module,
      info = rules.find(([k]) => k === rule);
    if (!info) return [];
    const on =
      rule === "inventory"
        ? getStock(r, rows) <= Number(r.data.threshold)
        : r.data.due &&
          r.data.due < today &&
          !["Completed", "Paid"].includes(r.data.status);
    return on
      ? [{ rule, target: rule, text: info[1] + " · " + r.data.name, id: r.id }]
      : [];
  });
}
export function Automation({
  rows,
  save,
  modules,
}: {
  rows: Entry[];
  modules: string[];
  save: (m: string, d: any, id?: string) => Promise<void>;
}) {
  const [error, report] = useState(""),
    [busy, lock] = useState(false);
  const options = rules.filter(([k]) => modules.includes(k));
  return (
    <section className="panel">
      <h2>Workspace alerts</h2>
      <p>
        Active rules check your records while this workspace is open. Matching
        alerts appear on Overview.
      </p>
      {!options.length && (
        <p>Alerts require inventory, student fees or projects.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {options.map(([rule, name, help]) => {
        const row = rows.find(
          (r) => r.module === "automation" && r.data.rule === rule,
        );
        return (
          <div key={rule} className="line">
            <span>
              {name}
              <small>{help}</small>
            </span>
            <button
              disabled={busy}
              onClick={async () => {
                lock(true);
                try {
                  await save(
                    "automation",
                    { name, rule, active: !row?.data.active },
                    row?.id,
                  );
                } catch (e) {
                  report(message(e));
                } finally {
                  lock(false);
                }
              }}
            >
              {row?.data.active ? "Disable" : "Enable"}
            </button>
          </div>
        );
      })}
    </section>
  );
}
export function Assistant({
  rows,
  business,
}: {
  rows: Entry[];
  business: Business;
}) {
  const [q, set] = useState(""),
    [answer, show] = useState(""),
    [busy, lock] = useState(false);
  async function ask(text: string) {
    if (!text.trim()) return;
    set(text);
    lock(true);
    try {
      if (local) {
        const counts = catalog
          .map((m) => [m.name, rows.filter((r) => r.module === m.id).length])
          .filter(([, n]) => n)
          .map((pair) => pair.join(" · "));
        show(
          /stock|overdue|alert/i.test(text)
            ? alerts(rows)
                .map((n) => n.text)
                .join("\n") || "No stock or overdue alerts."
            : counts.join("\n") ||
                "No records yet. Add a record in a business module first.",
        );
      } else
        show(
          (await api("assistant", { business_id: business.id, question: text }))
            .answer,
        );
    } catch (e) {
      show(message(e));
    } finally {
      lock(false);
    }
  }
  return (
    <section className="panel">
      <h2>Ask about {business.name}</h2>
      <p>
        {local
          ? "Local preview uses record counts and alert rules. No AI service is connected."
          : "The AI assistant uses a summary of your workspace. Check answers before acting."}
      </p>
      <div className="filters">
        {["Summarize my records", "Check stock and overdue alerts"].map((t) => (
          <button key={t} disabled={busy} onClick={() => ask(t)}>
            {t}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
      >
        <input
          aria-label="Question"
          value={q}
          onChange={(e) => set(e.target.value)}
          maxLength={500}
          placeholder="Ask a question…"
          required
        />
        <button disabled={busy}>
          <Send size={16} /> Ask
        </button>
      </form>
      <p role="status" style={{ whiteSpace: "pre-wrap" }}>
        {busy ? "Checking records…" : answer}
      </p>
    </section>
  );
}

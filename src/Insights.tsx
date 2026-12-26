import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { label, money } from "./catalog";
import { Business, Entry } from "./api";
import { getStock } from "./operations/model";

type Props = {
  business: Business;
  rows: Entry[];
  modules: string[];
  go: (id: string) => void;
  totals: number;
};
export function Insights({ business, rows, modules, go, totals }: Props) {
  const [days, setDays] = useState(7);
  const list = (id: string) => rows.filter((r) => r.module === id);
  const count = (id: string) => list(id).length;
  const pending = (id: string) =>
    list(id).filter(
      (r) =>
        !["Completed", "Paid", "Received", "Cancelled"].includes(r.data.status),
    ).length;
  const cards: Record<string, [string, string | number]> = {
    orders: ["Open orders", pending("orders")],
    billing: ["Payments collected", money(totals)],
    kitchen: [
      "Kitchen queue",
      list("orders").filter((r) =>
        ["Queued", "Preparing"].includes(r.data.status),
      ).length,
    ],
    inventory: [
      "Low stock",
      list("inventory").filter((r) => getStock(r, rows) <= r.data.threshold)
        .length,
    ],
    purchasing: ["Incoming purchases", pending("purchasing")],
    employees: ["Employees", count("employees")],
    students: ["Students", count("students")],
    fees: [
      "Fees outstanding",
      money(
        list("fees")
          .filter((r) => r.data.status === "Pending")
          .reduce((n, r) => n + Number(r.data.amount), 0),
      ),
    ],
    payroll: ["Draft payroll", pending("payroll")],
    projects: ["Open projects", pending("projects")],
    appointments: [
      "Booked visits",
      list("appointments").filter((r) => r.data.status === "Booked").length,
    ],
    crm: ["Contacts", count("crm")],
    expenses: [
      "Expenses",
      money(list("expenses").reduce((n, r) => n + Number(r.data.amount), 0)),
    ],
    accounting: ["Journal entries", count("accounting")],
    menu: ["Catalog items", count("menu")],
    tables: ["Dining tables", count("tables")],
  };
  const rank: Record<string, string[]> = {
    Restaurant: ["orders", "kitchen", "billing", "inventory"],
    Retail: ["billing", "inventory", "orders", "purchasing"],
    Education: ["students", "fees", "employees", "attendance"],
    Company: ["employees", "projects", "payroll", "expenses"],
    Services: ["appointments", "crm", "billing", "expenses"],
  };
  const ordered = [
    ...new Set([
      ...(rank[business.industry] || []),
      ...Object.keys(cards),
      ...modules,
    ]),
  ].filter((id) => modules.includes(id));
  const active = rows.filter((r) => modules.includes(r.module));
  const buckets = Array.from({ length: days }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - days + i + 1);
    return { date: d.toDateString(), count: 0 };
  });
  const index = new Map(buckets.map((d) => [d.date, d]));
  for (const r of active) {
    const d = index.get(new Date(r.created_at).toDateString());
    if (d) d.count++;
  }
  const peak = Math.max(1, ...buckets.map((d) => d.count));
  const first = ordered[0];
  return (
    <>
      <div className="biz-cover">
        <div>
          <small>
            {business.industry} · {business.role}
          </small>
          <h2>{business.name}</h2>
          <p>{modules.length} active tools</p>
          {first && (
            <button onClick={() => go(first)}>
              Open {label(first)} <ArrowUpRight size={16} />
            </button>
          )}
        </div>

      </div>
      <div className="biz-values">
        {ordered.slice(0, 4).map((id) => {
          const [name, value] = cards[id] || [label(id), count(id)];
          return (
            <button key={id} onClick={() => go(id)}>
              <span>{name}</span>
              <strong>
                {["email", "ai", "automation"].includes(id) ? "Open" : value}
              </strong>
            </button>
          );
        })}
      </div>
      <div className="biz-data">
        <article>
          <div>
            <h3>Records created</h3>
            <select
              aria-label="Activity period"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value="7">7 days</option>
              <option value="14">14 days</option>
            </select>
          </div>
          <div className="biz-chart">
            {buckets.map((day) => (
              <div key={day.date} title={day.date + " · " + day.count}>
                <b>{day.count}</b>
                <i style={{ height: (day.count / peak) * 68 + "%" }} />
                <small>{new Date(day.date).getDate()}</small>
              </div>
            ))}
          </div>
        </article>
        <article>
          <h3>Latest records</h3>
          {active.length ? (
            active.slice(0, 4).map((r) => (
              <button key={r.id} onClick={() => go(r.module)}>
                <span>{String(r.data.name || label(r.module))}</span>
                <small>{label(r.module)}</small>
              </button>
            ))
          ) : (
            <p>New records will appear here as your team starts working.</p>
          )}
        </article>
      </div>
    </>
  );
}

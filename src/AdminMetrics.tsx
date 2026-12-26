import { Action } from "./Popup";
import { catalog, label, money } from "./catalog";
import { api, message, local } from "./api";
import { useState } from "react";

type Row = Record<string, any>;
export function subscriptionStatus(b: Row, data: Row) {
  if (b.access_state === "archived") return "Archived";
  if (b.access_state === "blocked") return "Blocked";
  if (b.status !== "active") return "Inactive";
  if (b.trial_ends_at)
    return Date.parse(b.trial_ends_at) > Date.now() ? "Trial" : "Expired";
  if (local && b.simulated) return "Simulated";
  return data.subscriptions.some((s: Row) => s.business_id === b.id)
    ? "Subscribed"
    : "Unlinked";
}
const when = (v: string | number) =>
  v
    ? new Date(v).toLocaleString("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
const sum = (a: Row[], key: string) =>
  a.reduce((n, r) => n + Number(r[key]), 0);
const total = (b: Row) => Number(b.cycle_total ?? b.monthly ?? 0);
const cycle = (b: Row) =>
  (b.billing_count > 1 ? b.billing_count + " " : "") +
  (b.billing_unit || "month") +
  (b.billing_count > 1 ? "s" : "");
const match = (q: string, ...parts: any[]) =>
  parts.join(" ").toLowerCase().includes(q.trim().toLowerCase());
function Empty() {
  return <p className="pa-empty">No matching entries.</p>;
}
function Bars({ rows }: { rows: [string, number][] }) {
  const high = Math.max(1, ...rows.map((x) => x[1]));
  return rows.length ? (
    <div className="pa-bars">
      {rows.map(([key, n]) => (
        <div key={key}>
          <span>{key}</span>
          <meter min="0" max={high} value={n} />
          <b>{n.toLocaleString()}</b>
        </div>
      ))}
    </div>
  ) : (
    <Empty />
  );
}
export function Summary({
  data: d,
  choose,
}: {
  data: any;
  choose: (s: string) => void;
}) {
  const bs: Row[] = d.businesses,
    users: Row[] = d.users;
  const active = new Set(d.usage.map((r: Row) => r.user_id).filter(Boolean));
  const statuses = bs.map((b) => subscriptionStatus(b, d));
  const subscribed = bs.filter(
    (b) =>
      (b.resume_status ?? b.status) === "active" &&
      d.subscriptions.some((s: Row) => s.business_id === b.id),
  );
  const monthly = subscribed.filter(b=>b.billing_unit!=="once").reduce(
    (n, b) =>
      n +
      (total(b) / (b.billing_count || 1)) *
        (b.billing_unit === "year"
          ? 1 / 12
          : b.billing_unit === "week"
            ? 52 / 12
            : 1),
    0,
  );
  const stats = [
    [
      "Registered users",
      users.length,
      active.size + " contributors in 30 days",
      "Users",
    ],
    [
      "Workspaces",
      bs.length,
      d.invites.length + " pending invitations",
      "Businesses",
    ],
    [
      "Open trials",
      statuses.filter((x) => x === "Trial").length,
      statuses.filter((x) => x === "Expired").length + " expired",
      "Subscriptions",
    ],
    [
      "Subscriptions",
      subscribed.length,
      money(Math.round(monthly)) + " / month · test mode",
      "Subscriptions",
    ],
  ];
  const counts = new Map<string, number>();
  for (const r of d.usage)
    counts.set(r.module, (counts.get(r.module) ?? 0) + Number(r.actions));
  const top = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const recent = users.filter(
    (u) => Date.parse(u.created_at) > Date.now() - 30 * 86400000,
  ).length;
  const missing = users.filter((u) => !u.mfa).length;
  const ending = bs.filter(
    (b) =>
      Date.parse(b.trial_ends_at) > Date.now() &&
      Date.parse(b.trial_ends_at) < Date.now() + 3 * 86400000,
  ).length;
  return (
    <>
      <div className="admin-stats pa-stats">
        {stats.map(([name, n, desc, tab]) => (
          <button key={name} onClick={() => choose(String(tab))}>
            {name}
            <strong>{n}</strong>
            <small>{desc} →</small>
          </button>
        ))}
      </div>
      <div className="pa-grid">
        <section>
          <h2>Cloud module activity</h2>
          <p>
            {sum(d.usage, "actions").toLocaleString()} record changes over 30
            days · {sum(d.records, "count").toLocaleString()} current records
          </p>
          {top.length ? (
            <Bars
              rows={top.map(([id, n]) => [
                id === "unknown" ? "Unattributed" : label(id),
                n,
              ])}
            />
          ) : (
            <p>No record changes in the past 30 days.</p>
          )}
          <button className="plain" onClick={() => choose("Usage")}>
            View all modules →
          </button>
        </section>
        <section>
          <h2>Workspace access</h2>
          <p>Current status across all businesses</p>
          <Bars
            rows={Array.from(new Set(statuses)).map((k) => [
              k,
              statuses.filter((t) => t === k).length,
            ])}
          />
          <button className="plain" onClick={() => choose("Subscriptions")}>
            {ending} trials ending within 72 hours →
          </button>
        </section>
        <section>
          <h2>Accounts & security</h2>
          <Bars
            rows={[
              ["New in 30 days", recent],
              ["2FA enabled", users.length - missing],
              ["2FA off", missing],
              ["Suspended", users.filter((u) => u.suspended).length],
            ]}
          />
          <button className="plain" onClick={() => choose("Users")}>
            Review accounts →
          </button>
        </section>
        <section>
          <h2>Recent activity</h2>
          {d.audit.slice(0, 5).map((r: Row, i: number) => (
            <div className="pa-event" key={i}>
              <b>{r.action}</b>
              <small>{when(r.at)}</small>
            </div>
          ))}
          {!d.audit.length && <Empty />}
          <button className="plain" onClick={() => choose("Audit log")}>
            View activity log →
          </button>
        </section>
      </div>
    </>
  );
}
function Extension({ b, reload }: { b: Row; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false),
    [note, setNote] = useState("");
  return (
    <Action
      title={"Extend trial · " + b.name}
      trigger="Extend trial"
      busy={busy}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = e.currentTarget,
            values = new FormData(f),
            days = Number(values.get("days"));
          setBusy(true);
          try {
            await api("extend_trial", {
              business_id: b.id,
              days,
              reason: String(values.get("reason")).trim(),
            });
            f.reset();
            setNote("Trial extended.");
            await reload();
          } catch (e) {
            setNote(message(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Extra days
          <input
            type="number"
            min={1}
            max={30}
            name="days"
            defaultValue={1}
            required
          />
        </label>
        <label>
          Reason for audit log
          <input name="reason" required maxLength={250} />
        </label>
        <button disabled={busy}>Confirm extension</button>
      </form>
      <small>
        Maximum 37 days from trial start. Expired trials resume from today.
      </small>
      {note && <p role="status">{note}</p>}
    </Action>
  );
}
export function Metrics({
  data: d,
  tab,
  reload,
}: {
  data: any;
  tab: string;
  reload: () => Promise<void>;
}) {
  const [q, search] = useState(""),
    [filter, setFilter] = useState(""),
    [limit, more] = useState(10);
  const users = new Map<string, string>(
    d.users.map((u: Row) => [u.id, u.email]),
  );
  const names = new Map<string, string>(
    d.businesses.map((b: Row) => [b.id, b.name]),
  );
  const subs = tab === "Subscriptions",
    logs = tab === "Audit log";
  const items: Row[] = subs
    ? d.businesses
    : logs
      ? d.audit
      : [
          ...catalog,
          ...(d.usage.some((r: Row) => r.module === "unknown")
            ? [{ id: "unknown", name: "Unattributed changes" }]
            : []),
        ];
  const states = (x: Row) =>
    subs ? subscriptionStatus(x, d) : logs ? x.action : x.category;
  const rows = items.filter(
    (x) =>
      (!filter || states(x) === filter) &&
      match(
        q,
        x.name,
        x.plan,
        x.industry,
        users.get(x.owner_id),
        users.get(x.actor),
        names.get(x.business_id),
        x.action,
        x.resource,
        states(x),
        x.id,
        subs
          ? d.subscriptions.find((s: Row) => s.business_id === x.id)
              ?.subscription
          : "",
      ),
  );
  return (
    <section className="pa-sheet">
      <div className="pa-search">
        <input
          type="search"
          aria-label={"Search " + tab}
          placeholder={"Search " + tab.toLowerCase()}
          value={q}
          onChange={(e) => {
            search(e.target.value);
            more(10);
          }}
        />
        <select
          aria-label="Filter by type"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            more(10);
          }}
        >
          <option value="">
            All {subs ? "statuses" : logs ? "events" : "categories"}
          </option>
          {Array.from(new Set(items.map(states)))
            .filter(Boolean)
            .map((x) => (
              <option key={x}>{x}</option>
            ))}
        </select>
        <small>{rows.length} results · {subs?"Stripe test mode · Plan prices only":logs?"Latest 100 events · Local time":"Cloud activity · Last 30 days"}</small>
      </div>
      {!rows.length && <Empty />}
      <div className="pa-scroll">
      <div className={subs?"pa-list pa-plans":logs?"pa-list pa-logs":"pa-list pa-usage"}>
      {!!rows.length&&<div className="pa-row pa-head">{(subs?["Workspace","Plan & rate","Subscription"]:logs?["Event","Time","Actor","Workspace","Resource"]:["Module","Workspaces","Records","Changes","Actions"]).map(v=><span key={v}>{v}</span>)}</div>}
      {rows.slice(0, limit).map((x, i) => {
        if (logs)
          return (
            <div className="pa-row" key={i}>
              <b>{x.action}</b>
              <span>{when(x.at)}</span>
              <span>{users.get(x.actor) || (x.actor ? "Former user" : "System")}</span>
              <span>{names.get(x.business_id) || "Platform"}</span>
              <span>{x.resource || "—"}</span>
            </div>
          );
        if (subs) {
          const s = d.subscriptions.find((r: Row) => r.business_id === x.id);
          return (
            <article key={x.id}>
              <div className="pa-row">
                <span>
                  <b>{x.name}</b>
                  <small>{users.get(x.owner_id)}</small>
                </span>
                <span>
                  {x.plan} · {money(total(x))} / {cycle(x)}
                  <small>
                    {x.modules.length} modules · Created {when(x.created_at)}
                  </small>
                </span>
                <span>
                  <b>{states(x)}</b>
                  <small>
                    {x.trial_ends_at
                      ? "Trial end " + when(x.trial_ends_at)
                      : s?.subscription || "No Stripe subscription"}
                  </small>
                  {s?.last_event && (
                    <small>
                      Last event {when(Number(s.last_event) * 1000)}
                    </small>
                  )}
                </span>
              </div>
              {x.trial_ends_at && x.status === "active" && (
                <Extension b={x} reload={reload} />
              )}
            </article>
          );
        }
        const usage = d.usage.filter((r: Row) => r.module === x.id);
        const enabled = d.businesses.filter((b: Row) =>
          b.modules.includes(x.id),
        );
        const ids = new Set<string>([
          ...enabled.map((b: Row) => b.id),
          ...usage.map((r: Row) => r.business_id),
        ]);
        const records = d.records.filter((r: Row) => r.module === x.id);
        return (
          <Action
            key={x.id}
            title={x.name + " usage"}
            className="usage-open"
            trigger={
              <>
                <strong>{x.name}</strong>
                <span>{enabled.length}</span>
                <span>{sum(records,"count")}</span>
                <span>{sum(usage,"actions")}</span>
                <b>View activity →</b>
              </>
            }
          >
            {!ids.size && <Empty />}
            {Array.from(ids).map((id) => (
              <div key={id} className="pa-row">
                <b>{names.get(id) || "Former workspace"}</b>
                <span>
                  {sum(
                    records.filter((r: Row) => r.business_id === id),
                    "count",
                  )}{" "}
                  records
                </span>
                <span>
                  {usage
                    .filter((r: Row) => r.business_id === id)
                    .map((r: Row, j: number) => (
                      <small key={j}>
                        {users.get(r.user_id) || "System"} · {r.actions} changes
                        · {when(r.last_at)}
                      </small>
                    ))}
                </span>
              </div>
            ))}
          </Action>
        );
      })}
      </div></div>
      {rows.length > limit && (
        <button className="plain" onClick={() => more(limit + 10)}>
          Show more
        </button>
      )}
    </section>
  );
}

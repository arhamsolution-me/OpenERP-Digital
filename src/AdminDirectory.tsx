import { Manage } from "./Manage";
import { Action } from "./Popup";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api, local, message, type Business } from "./api";
import { label, money } from "./catalog";
import { subscriptionStatus } from "./AdminMetrics";
import "./admin-directory.css";

type Workspace = Business & { owner_id: string; created_at: string };
type Person = {
  id: string;
  email: string;
  full_name?: string;
  is_admin: boolean;
  archived_at?: string;
  suspended: boolean;
  phone?: string;
  job_title?: string;
  department?: string;
  email_confirmed_at?: string;
  mfa: boolean;
  created_at: string;
  last_sign_in_at?: string;
};
type Link = { user_id: string; business_id: string; role: string };
type Activity = {
  business_id: string;
  user_id: string;
  module: string;
  actions: number;
  last_at: string;
};
type Props = { data: any; tab: string; reload: () => Promise<void> };
function grouped<T>(rows: T[], key: (row: T) => string) {
  const result = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const items = result.get(id);
    if (items) items.push(row);
    else result.set(id, [row]);
  }
  return result;
}
function date(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
function count(rows: Activity[]) {
  return rows.reduce((total, row) => total + Number(row.actions), 0);
}
function last(rows: Activity[]) {
  return rows.reduce(
    (latest, item) => (item.last_at > latest ? item.last_at : latest),
    "",
  );
}
function locationText(info?: { city: string; country: string }) {
  return [info?.city, info?.country].filter(Boolean).join(", ");
}
function status(u: Person) {
  return u.is_admin
    ? "Super Admin"
    : u.archived_at
      ? "Archived"
      : u.suspended
        ? "Suspended"
        : "Active";
}
function mfa(u: Person) {
  return local ? "Local preview" : u.mfa ? "2FA enabled" : "2FA off";
}
function rate(b: Workspace) {
  const n = b.billing_count || 1;
  const unit = b.billing_unit || "month";
  if(unit==="once")return money(Number(b.cycle_total))+" · Mega";
  return (
    money(Number(b.cycle_total ?? b.monthly ?? 0)) +
    " / " +
    (n === 1 ? unit : n + " " + unit + "s")
  );
}
function directory(data: any) {
  const users: Person[] = data.users;
  const businesses: Workspace[] = data.businesses;
  const members: Link[] = data.members.filter((m: Link) => m.user_id);
  const usage: Activity[] = data.usage ?? [];
  const records: { business_id: string; module: string; count: number }[] =
    data.records ?? [];
  const people = new Map(users.map((u) => [u.id, u]));
  const spaces = new Map(businesses.map((b) => [b.id, b]));
  const locations = new Map<
    string,
    { city: string; country: string; team_size: string }
  >((data.locations ?? []).map((l: any) => [l.business_id, l]));
  const byUser = grouped(members, (m) => m.user_id);
  const bySpace = grouped(members, (m) => m.business_id);
  const userUsage = grouped(usage, (row) => row.user_id);
  const spaceUsage = grouped(usage, (row) => row.business_id);
  const spaceRecords = grouped(records, (row) => row.business_id);
  const invites = grouped<{ business_id: string }>(
    (data.invites ?? []).filter(
      (i: any) => Date.parse(i.expires_at) > Date.now(),
    ),
    (i) => i.business_id,
  );
  const plans = new Map(
    businesses.map((b) => [b.id, subscriptionStatus(b, data)]),
  );
  const userName = (id: string) =>
    people.get(id)?.email ?? "Unavailable account";
  const spaceName = (id: string) => spaces.get(id)?.name ?? "Former workspace";
  return {
    users,
    businesses,
    people,
    spaces,
    locations,
    byUser,
    bySpace,
    userUsage,
    spaceUsage,
    spaceRecords,
    invites,
    plans,
    userName,
    spaceName,
  };
}
const size = 12;
export function AdminDirectory(props: Props) {
  return <Directory key={props.tab} {...props} />;
}
function Directory({ data, tab, reload }: Props) {
  const people = tab === "Users";
  const d = useMemo(() => directory(data), [data]);
  const [query, search] = useState("");
  const [filter, select] = useState("");
  const [page, jump] = useState(0);
  const [busy, lock] = useState(false);
  const [notice, notify] = useState("");
  const [error, report] = useState("");
  async function change(
    prompt: string,
    action: string,
    body: object,
    success: string,
  ) {
    if (busy || !window.confirm(prompt)) return;
    lock(true);
    report("");
    notify("");
    try {
      await api(action, body);
      notify(success);
      await reload();
    } catch (e) {
      report(message(e));
    } finally {
      lock(false);
    }
  }
  function update(u: Person, operation: "revoke" | "suspend" | "restore") {
    const verb = {
      revoke: "End all current ERP sessions for",
      suspend: "Suspend access to all workspaces for",
      restore: "Restore workspace access for",
    }[operation];
    return change(
      verb + " " + u.email + "?",
      "user_access",
      { target: u.id, operation },
      "Account access updated for " + u.email,
    );
  }
  function mail(b: Workspace, approved: boolean) {
    return change(
      (approved ? "Allow" : "Revoke") +
        " external email sending for " +
        b.name +
        "?",
      "mail_permission",
      { business_id: b.id, approved },
      "External email " +
        (approved ? "approved" : "revoked") +
        " for " +
        b.name,
    );
  }
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase().split(/\s+/);
    function match(parts: unknown[]) {
      const text = parts.join(" ").toLowerCase();
      return q.every((word) => text.includes(word));
    }
    if (people)
      return d.users
        .filter((u) => {
          const links = d.byUser.get(u.id) ?? [];
          if (
            filter &&
            ![status(u), mfa(u), ...links.map((m) => m.role)].includes(filter)
          )
            return false;
          if (!query.trim()) return true;
          return match([
            u.email,
            u.full_name,
            u.id,
            status(u),
            mfa(u),
            ...links.map((m) => {
              const b = d.spaces.get(m.business_id);
              return [
                m.role,
                b?.name,
                b?.industry,
                b?.plan,
                d.plans.get(m.business_id),
                locationText(d.locations.get(m.business_id)),
                b?.modules.map(label).join(" "),
              ].join(" ");
            }),
          ]);
        })
        .map((u) => u.id);
    return d.businesses
      .filter((b) => {
        if (filter && d.plans.get(b.id) !== filter) return false;
        if (!query.trim()) return true;
        return match([
          b.name,
          b.id,
          b.industry,
          b.plan,
          d.plans.get(b.id),
          locationText(d.locations.get(b.id)),
          ...b.modules.map(label),
          ...(d.bySpace.get(b.id) ?? []).map((m) => d.userName(m.user_id)),
        ]);
      })
      .map((b) => b.id);
  }, [people, d, query, filter]);
  const options = people
    ? [
        "Active",
        "Suspended",
        "Archived",
        "Super Admin",
        "owner",
        "manager",
        "staff",
        ...(local ? [] : ["2FA enabled", "2FA off"]),
      ]
    : Array.from(new Set(d.plans.values()));
  const offset =
    Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1)) * size;
  const controls = { reload, done: notify };
  function person(u: Person) {
    const usage = d.userUsage.get(u.id) ?? [];
    const links = d.byUser.get(u.id) ?? [];
    return (
      <tr key={u.id}>
        <th scope="row">{u.full_name || "—"}</th>
        <td>{u.email}</td>
        <td className="ad-role">{u.is_admin ? "Super Admin" : [...new Set(links.map(l=>l.role))].join(", ") || "—"}</td>
        <td><span className="ad-state" data-active={!u.archived_at&&!u.suspended}>{u.archived_at?"Archived":u.suspended?"Suspended":"Active"}</span></td>
        <td>{local?"—":u.mfa?"On":"Off"}</td>
        <td>{count(usage).toLocaleString()}</td>
        <td>{date(u.last_sign_in_at)}</td>
        <td><Action title={u.full_name || u.email} busy={busy} trigger={<>View<span className="ad-sr"> {u.email}</span> →</>}>
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="ad-more">
          <div className="ad-facts">
            <span>
              <small>Registered</small>
              {date(u.created_at)}
            </span>
            <span>
              <small>Latest change in 30 days</small>
              {date(last(usage))}
            </span>
            <span>
              <small>Workspace memberships</small>
              {links.length}
            </span>
          </div>

          <div className="ad-facts">
            <span>
              <small>Department</small>
              {u.department || "—"}
            </span>
            <span>
              <small>Job title</small>
              {u.job_title || "—"}
            </span>
            <span>
              <small>Phone</small>
              {u.phone || "—"}
            </span>
          </div>
          <small>
            {u.email} ·{" "}
            {u.email_confirmed_at ? "Email verified" : "Email unverified"}
          </small>
          <small>Account ID · {u.id}</small>
          {!u.is_admin && (
            <Manage
              {...controls}
              label="Edit profile"
              operation="profile"
              subject={u.email}
              target={u.id}
              fields={[
                ["name", "Full name", u.full_name, 100],
                ["department", "Department", u.department, 100],
                ["job_title", "Job title", u.job_title, 100],
                ["phone", "Phone", u.phone, 40],
              ]}
            />
          )}
          <h3>Workspace access</h3>
          {links.map((m) => {
            const b = d.spaces.get(m.business_id);
            if (!b) return null;
            const activity = usage.filter((a) => a.business_id === b.id);
            return (
              <div className="ad-row" key={b.id}>
                <span>
                  <strong>
                    {b.name} · {m.role}
                  </strong>
                  <small>
                    {[b.industry, locationText(d.locations.get(b.id))]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <span>
                  {d.plans.get(b.id)}
                  <small>
                    {b.plan} · {rate(b)}
                  </small>
                </span>
                <span>
                  {count(activity)} changes
                  <small>
                    {activity
                      .map(
                        (a) =>
                          (a.module && a.module !== "unknown"
                            ? label(a.module)
                            : "Unattributed") +
                          " (" +
                          a.actions +
                          ")",
                      )
                      .join(", ") || "No changes in 30 days"}
                  </small>
                </span>
              </div>
            );
          })}
          {[
            ...grouped(
              usage.filter(
                (a) => !links.some((m) => m.business_id === a.business_id),
              ),
              (a) => a.business_id,
            ),
          ].map(([id, activity]) => (
            <div className="ad-row" key={id}>
              <strong>{d.spaceName(id)}</strong>
              <span>Former member</span>
              <span>
                {count(activity)} changes<small>{date(last(activity))}</small>
              </span>
            </div>
          ))}
          {!u.is_admin && (
            <div className="ad-actions">
              <Manage
                {...controls}
                label={u.archived_at ? "Restore account" : "Archive account"}
                operation={u.archived_at ? "restore_user" : "archive_user"}
                subject={u.email}
                target={u.id}
              />
              {!u.suspended && (
                <button
                  disabled={busy}
                  className="plain"
                  onClick={() => update(u, "revoke")}
                >
                  End sessions
                </button>
              )}
              {!u.archived_at && (
                <button
                  disabled={busy}
                  className={u.suspended ? "" : "ad-danger"}
                  onClick={() => update(u, u.suspended ? "restore" : "suspend")}
                >
                  {u.suspended ? "Unblock user" : "Block user"}
                </button>
              )}
            </div>
          )}
        </div>
        </Action></td>
      </tr>
    );
  }
  function space(b: Workspace) {
    const info = d.locations.get(b.id);
    const usage = d.spaceUsage.get(b.id) ?? [];
    const members = d.bySpace.get(b.id) ?? [];
    const records = d.spaceRecords.get(b.id) ?? [];
    const approved = !!data.senders?.includes(b.id);
    const activityByMember = grouped(usage, (row) => row.user_id);
    return (
      <tr key={b.id}>
        <th scope="row">{b.name}<small>{locationText(info)}</small></th>
        <td>{b.industry || "—"}</td>
        <td>{d.plans.get(b.id)}</td>
        <td>{rate(b)}</td>
        <td>{members.length}</td>
        <td>{b.modules.length}</td>
        <td>{count(usage).toLocaleString()}</td>
        <td><Action title={b.name} busy={busy} trigger={<>View<span className="ad-sr"> {b.name}</span> →</>}>
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="ad-more">
          <div className="ad-facts">
            <span>
              <small>Owner</small>
              {d.userName(b.owner_id)}
            </span>
            <span>
              <small>Created</small>
              {date(b.created_at)}
            </span>
            <span>
              <small>Plan</small>
              {b.plan || "Unspecified"}
              {b.trial_ends_at && (
                <small>Trial deadline · {date(b.trial_ends_at)}</small>
              )}
            </span>
            <span>
              <small>Reported team size</small>
              {info?.team_size || "Unspecified"}
            </span>
            <span>
              <small>Pending invitations</small>
              {d.invites.get(b.id)?.length || 0}
            </span>
            <span>
              <small>Latest change in 30 days</small>
              {date(last(usage))}
            </span>
          </div>

          <small>Workspace ID · {b.id} · {b.storage_mode==="desktop"?"Local records":"Cloud records"}</small>
          <div className="ad-actions">
            <Manage
              {...controls}
              label="Edit business"
              operation="business"
              subject={b.name}
              target={b.id}
              fields={[
                ["name", "Business name", b.name, 100],
                ["industry", "Industry", b.industry, 80],
                ["city", "City", info?.city, 100],
                ["country", "Country", info?.country, 100],
                ["team_size", "Team size", info?.team_size, 40],
              ]}
            />
            {b.access_state && b.access_state !== "open" ? (
              <Manage
                {...controls}
                label="Restore business"
                operation="unblock"
                subject={b.name}
                target={b.id}
              />
            ) : (
              <>
                <Manage
                  {...controls}
                  label="Block business"
                  operation="block"
                  subject={b.name}
                  target={b.id}
                />
                <Manage
                  {...controls}
                  label="Archive business"
                  operation="archive"
                  subject={b.name}
                  target={b.id}
                />
              </>
            )}
          </div>
          {data.invites
            .filter((i: any) => i.business_id === b.id && i.invitation_id)
            .map((i: any) => (
              <div key={i.invitation_id}>
                <p>
                  {i.recipient} · {i.role} · Expires {date(i.expires_at)}
                </p>
                <Manage
                  {...controls}
                  label="Cancel invite"
                  operation="cancel_invite"
                  subject={i.recipient}
                  invitation_id={i.invitation_id}
                  target={b.id}
                />
              </div>
            ))}
          <h3>People and access</h3>
          {members.map((m) => (
            <div className="ad-row" key={m.user_id}>
              <strong>{d.userName(m.user_id)}</strong>
              <span>{m.role}</span>
              <span>
                {count(activityByMember.get(m.user_id) ?? [])} changes
                {m.role !== "owner" && !d.people.get(m.user_id)?.is_admin && (
                  <>
                    <Manage
                      {...controls}
                      label={m.role === "staff" ? "Make manager" : "Make staff"}
                      operation={m.role === "staff" ? "manager" : "staff"}
                      subject={d.userName(m.user_id)}
                      target={b.id}
                      member_id={m.user_id}
                    />
                    <Manage
                      {...controls}
                      label="Remove member"
                      operation="remove"
                      subject={d.userName(m.user_id)}
                      target={b.id}
                      member_id={m.user_id}
                    />
                  </>
                )}
              </span>
            </div>
          ))}
          <h3>Enabled modules</h3>
          {b.modules.map((id) => {
            const actions = usage.filter((a) => a.module === id);
            return (
              <div className="ad-row" key={id}>
                <strong>{label(id)}</strong>
                <span>
                  {Number(
                    records.find((r) => r.module === id)?.count ?? 0,
                  ).toLocaleString()}{" "}
                  records
                </span>
                <span>
                  {count(actions)} changes
                  {actions.length > 0 && <small>{date(last(actions))}</small>}
                </span>
              </div>
            );
          })}
          {usage.some((a) => a.module === "unknown") && (
            <p>
              {count(usage.filter((a) => a.module === "unknown"))} changes could
              not be attributed to a module.
            </p>
          )}
          {!local && b.modules.includes("email") && (
            <div className="ad-actions">
              <button disabled={busy} onClick={() => mail(b, !approved)}>
                {approved ? "Revoke external mail" : "Approve external mail"}
              </button>
            </div>
          )}
        </div>
        </Action></td>
      </tr>
    );
  }
  return (
    <section className="ad-directory" aria-label={tab + " directory"}>
      <div className="ad-search">
        <input
          type="search"
          aria-label="Filter results"
          value={query}
          placeholder={
            people
              ? "Name, email, workspace or role"
              : "Business, member, city or module"
          }
          onChange={(e) => {
            search(e.target.value);
            jump(0);
          }}
        />
        <select
          aria-label={
            people ? "Filter by role or security" : "Filter by subscription"
          }
          value={filter}
          onChange={(e) => {
            select(e.target.value);
            jump(0);
          }}
        >
          <option value="">
            {people ? "All accounts" : "All subscriptions"}
          </option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o[0].toUpperCase() + o.slice(1)}
            </option>
          ))}
        </select>
        {(query || filter) && <button className="plain" onClick={()=>{search("");select("");jump(0)}}>Reset</button>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="pa-scroll">
        <table aria-label={tab} className="pa-table">
          <thead><tr>{(people
            ? ["Name","Email","Role","Status","2FA","Cloud edits · 30d","Last sign-in","Actions"]
            : ["Business","Industry","Subscription","Rate","Team","Modules","Cloud edits · 30d","Actions"]
          ).map(name=><th scope="col" key={name}>{name}</th>)}</tr></thead>
          <tbody>
            {rows.slice(offset,offset+size).map(id=>people?person(d.people.get(id)!):space(d.spaces.get(id)!))}
            {!rows.length&&<tr><td colSpan={8}>No matching {tab.toLowerCase()}.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="ad-pages">
        <strong>
          {rows.length
            ? offset + 1 + "–" + Math.min(rows.length, offset + size) + " of "
            : ""}
          {rows.length} {tab.toLowerCase()}
        </strong>
        {rows.length > size && (
          <>
            <button
              className="plain"
              aria-label="Previous page"
              disabled={!offset}
              onClick={() => jump(offset / size - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="plain"
              aria-label="Next page"
              disabled={offset + size >= rows.length}
              onClick={() => jump(offset / size + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </>
        )}
      </div>
    </section>
  );
}

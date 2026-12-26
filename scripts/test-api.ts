import { charge, limits, standard, type Term } from "../src/term";
import { DatabaseSync } from "node:sqlite";

import { randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { Connect } from "vite";
import { catalog, resolve, sum, issue } from "../src/catalog";
if (process.env.NTH_TEST !== "1") throw Error("Tests only");
const db = new DatabaseSync(":memory:");
db.exec(
  "CREATE TABLE IF NOT EXISTS localstate (id INTEGER PRIMARY KEY, state TEXT)",
);
const get = db.prepare("SELECT state FROM localstate WHERE id=1");
const put = db.prepare("INSERT OR REPLACE INTO localstate VALUES(1,?)");
const fail = (message: string): never => {
  throw new Error(message);
};
export const testApi: Connect.NextHandleFunction = async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  try {
    if (
      req.method !== "POST" ||
      req.headers["content-type"] !== "application/json" ||
      req.headers.origin !== "http://" + req.headers.host ||
      !/^((127\.0\.0\.1)|localhost):\d+$/.test(req.headers.host || "")
    )
      fail("Test request denied.");
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 500000) fail("Record too large");
    }
    const { action, p } = JSON.parse(raw);
    const s = JSON.parse(String(get.get()?.state || "null")) || {
      users: [],
      sessions: {},
      businesses: [],
      members: [],
      records: [],
      catalog:
        process.env.NTH_TEST === "1"
          ? [
              ...catalog,
              {
                id: "repairs",
                name: "Repairs",
                category: "Services",
                price: 150,
                description: "Track repairs",
                requires: ["inventory"],
                fields: [{ key: "serial", label: "Serial number" }],
              },
            ]
          : catalog,
    };
    const key =
      req.headers.cookie?.match(/(?:^|; )nxlocal=([a-f0-9-]+)/)?.[1] || "";
    const session = s.sessions[key];
    const u = s.users.find(
      (x: any) => x.id === session?.id && session.until > Date.now(),
    );
    const email = String(p.email || "")
        .trim()
        .toLowerCase(),
      now = new Date().toISOString();
    const safe = ({ id, email, created_at }: any) => ({
      id,
      email,
      created_at,
    });
    const role = (id: string) =>
      s.members.find((x: any) => x.business_id === id && x.email === u?.email)
        ?.role;
    for (const m of catalog)
      if (!s.catalog.some((r: any) => r.id === m.id)) s.catalog.push(m);
    const run = () => {
      if (action === "catalog") return s.catalog;
      if (action === "session") return u ? safe(u) : null;
      if (action === "logout") {
        delete s.sessions[key];
        res.setHeader(
          "Set-Cookie",
          "nxlocal=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0",
        );
        return null;
      }
      if (action === "login" || action === "register") {
        if (
          !/^\S+@\S+\.\S+$/.test(email) ||
          typeof p.password !== "string" ||
          p.password.length < 8
        )
          fail("Enter a valid email and at least 8 password characters.");
        let user = s.users.find((x: any) => x.email === email);
        if (action === "register") {
          if (user) fail("This email is already registered.");
          const id = randomUUID();
          user = {
            profile: { full_name: p.full_name },
            id,
            email,
            hash: scryptSync(p.password, id, 64).toString("hex"),
            created_at: now,
          };
          s.users.push(user);
        } else if (
          !user ||
          !timingSafeEqual(
            scryptSync(p.password, user.id, 64),
            Buffer.from(user.hash, "hex"),
          )
        )
          fail("Incorrect email or password.");
        if (user.suspended) fail("Account access suspended.");
        delete s.sessions[key];
        for (const [k, v] of Object.entries<any>(s.sessions))
          if (v.until < Date.now()) delete s.sessions[k];
        user.last_sign_in_at = now;
        const token = randomUUID();
        s.sessions[token] = { id: user.id, until: Date.now() + 86400000 };
        res.setHeader(
          "Set-Cookie",
          "nxlocal=" +
            token +
            "; HttpOnly; Path=/; SameSite=Strict; Max-Age=86400",
        );
        return safe(user);
      }
      if (!u) fail("Sign in again to continue.");
      if (action === "profile")
        return u.profile || { full_name: u.email.split("@")[0] };
      if (action === "save_profile") {
        u.profile = p;
        return p;
      }
      if (action === "home")
        return {
          admin: s.users[0].id === u.id,
          businesses: s.businesses
            .filter((b: any) => role(b.id))
            .map((b: any) => ({ ...b, role: role(b.id) })),
        };
      if (action === "checkout") {
        const modules = resolve(p.modules, s.catalog);
        const term: Term = p.term ?? standard;
        if (
          !["personal", "business"].includes(term.plan) ||
          !Object.hasOwn(limits, term.unit) ||
          !Number.isInteger(term.count) ||
          term.count < 1 ||
          term.count > limits[term.unit]
        )
          fail("Invalid billing cycle");
        if (p.business_id) {
          const existing = s.businesses.find(
            (x: any) => x.id === p.business_id && x.owner_id === u.id,
          );
          if (!existing?.trial_ends_at || existing.cycle_total !== p.total)
            fail("Invalid trial");
          existing.trial_ends_at = null;
          existing.simulated = true;
          return { id: existing.id };
        }
        if (
          p.trial &&
          s.businesses.some(
            (x: any) => x.owner_id === u.id && x.trial_started_at,
          )
        )
          fail("Trial already used");
        if (
          issue(modules) ||
          !modules.length ||
          !p.name.trim() ||
          modules.reduce(
            (n, id) => n + charge(sum([id], s.catalog), term),
            0,
          ) !== p.total
        )
          fail("Check your workspace name and refresh pricing.");
        const b = {
          id: randomUUID(),
          owner_id: u.id,
          modules,
          name: p.name,
          industry: p.industry,
          status: "active",
          monthly: sum(modules, s.catalog),
          simulated: !p.trial,
          trial_started_at: p.trial ? now : null,
          trial_ends_at: p.trial
            ? new Date(Date.parse(now) + 7 * 86400000).toISOString()
            : null,
          cycle_total: p.total,
          plan: term.plan,
          billing_unit: term.unit,
          billing_count: term.count,
          created_at: now,
        };
        s.businesses.push(b);
        s.members.push({ business_id: b.id, email: u.email, role: "owner" });
        return { id: b.id, business_id: b.id, trial_ends_at: b.trial_ends_at };
      }
      if (
        action === "manage" ||
        action === "extend_trial" ||
        action === "admin" ||
        action === "user_access" ||
        action === "price"
      ) {
        if (s.users[0].id !== u.id) fail("Admin only");
        if (action === "manage") {
          const b = s.businesses.find((x: any) => x.id === p.target),
            person = s.users.find((x: any) => x.id === p.target);
          const op = p.operation,
            v = p.details;
          if (!v.reason.trim()) fail("Reason required");
          if (
            ["archive_user", "restore_user"].includes(op) &&
            person &&
            person.id !== u.id
          ) {
            person.archived_at = op === "archive_user" ? now : null;
            person.suspended = !!person.archived_at;
            return null;
          }
          if (op === "profile" && person && person.id !== u.id) {
            Object.assign(person.profile, {
              full_name: v.name,
              department: v.department,
              job_title: v.job_title,
              phone: v.phone,
            });
            return null;
          }
          if (!b) fail("Unknown business");
          if (op === "business") {
            b.name = v.name;
            b.industry = v.industry;
            b.settings = { ...b.settings, ...v };
            return null;
          }
          if (["block", "archive", "unblock"].includes(op)) {
            b.access_state =
              op === "block"
                ? "blocked"
                : op === "archive"
                  ? "archived"
                  : "open";
            b.status = op === "unblock" ? "active" : "inactive";
            return null;
          }
          const m = s.members.find(
            (x: any) =>
              x.business_id === b.id &&
              x.email === s.users.find((z: any) => z.id === v.member_id)?.email,
          );
          if (!m || m.role === "owner") fail("Protected member");
          if (op === "remove")
            s.members = s.members.filter((x: any) => x !== m);
          else m.role = op;
          return null;
        }
        if (action === "extend_trial") {
          const b = s.businesses.find((x: any) => x.id === p.business_id);
          if (
            !b?.trial_ends_at ||
            b.status !== "active" ||
            !Number.isInteger(p.days) ||
            p.days < 1 ||
            p.days > 30 ||
            !p.reason?.trim() ||
            p.reason.length > 250
          )
            fail("Check trial and extension details.");
          const next =
            Math.max(Date.now(), Date.parse(b.trial_ends_at)) +
            86400000 * p.days;
          if (next > Date.parse(b.trial_started_at) + 37 * 86400000)
            fail("Extension exceeds 37 days from the start of this trial.");
          b.trial_ends_at = new Date(next).toISOString();
          return b.trial_ends_at;
        }
        if (action === "user_access") {
          const target = s.users.find((x: any) => x.id === p.target);
          if (
            !target ||
            target.id === u.id ||
            !["suspend", "restore", "revoke"].includes(p.operation)
          )
            fail("Access denied");
          if (p.operation !== "revoke")
            target.suspended = p.operation === "suspend";
          for (const [key, session] of Object.entries<any>(s.sessions))
            if (session.id === target.id) delete s.sessions[key];
          return null;
        }
        if (action === "price") {
          if (!Number.isSafeInteger(p.price) || p.price < 1)
            fail("Invalid price");
          s.catalog.find((x: any) => x.id === p.id).price = p.price;
          return null;
        }
        return {
          audit: (s.audit || []).slice(0, 100),
          usage: (s.audit || [])
            .filter(
              (a: any) =>
                a.module && Date.parse(a.at) > Date.now() - 30 * 86400000,
            )
            .map((a: any) => ({
              ...a,
              user_id: a.actor,
              actions: 1,
              last_at: a.at,
            })),
          records: s.records.map((x: any) => ({
            business_id: x.business_id,
            module: x.module,
            count: 1,
          })),
          locations: s.businesses.map((b: any) => ({
            business_id: b.id,
            ...b.settings,
          })),
          invites: s.members.filter(
            (m: any) => !s.users.some((x: any) => x.email === m.email),
          ),
          senders: [],
          subscriptions: [],
          users: s.users.map((x: any) => ({
            ...safe(x),
            last_sign_in_at: x.last_sign_in_at,
            is_admin: x.id === u.id,
            suspended: x.suspended,
            archived_at: x.archived_at,
            full_name: x.profile?.full_name,
          })),
          members: s.members.map((x: any) => ({
            ...x,
            user_id: s.users.find((a: any) => a.email === x.email)?.id,
          })),
          businesses: s.businesses,
        };
      }
      const id = p.business_id,
        r = role(id);
      if (!r) fail("Access denied");
      const b = s.businesses.find((x: any) => x.id === id);
      if (b.trial_ends_at && Date.parse(b.trial_ends_at) <= Date.now())
        fail("Trial ended");
      if (action === "settings") return { name: b.name, ...b.settings };
      if (action === "save_settings") {
        if (r !== "owner") fail("Owner only");
        b.settings = p;
        b.name = p.name;
        b.receipt_footer = p.receipt_footer;
        return null;
      }
      if (["mail", "save_mail", "delete_mail"].includes(action)) {
        if (!b.modules.includes("email")) fail("Email unavailable");
        s.mail ??= [];
        const inbox = s.mail.filter(
          (m: any) =>
            m.business_id === id &&
            (m.sender === u.email ||
              (m.status === "internal" && m.recipient === u.email)),
        );
        if (action === "mail") return inbox;
        const draft = inbox.find(
          (m: any) =>
            m.id === p.id && m.sender === u.email && m.status === "draft",
        );
        if (p.id && !draft) fail("Draft unavailable");
        if (action === "delete_mail") {
          s.mail = s.mail.filter((m: any) => m !== draft);
          return null;
        }
        const recipient = (p.recipient || "").trim().toLowerCase();
        const internal =
          s.members.some(
            (m: any) => m.business_id === id && m.email === recipient,
          ) && s.users.some((x: any) => x.email === recipient);
        const row = {
          id: p.id || randomUUID(),
          recipient,
          sender: u.email,
          subject: p.subject,
          body: p.body,
          business_id: id,
          created_at: now,
          status: p.send ? (internal ? "internal" : "queued") : "draft",
        };
        if (draft) Object.assign(draft, row);
        else s.mail.unshift(row);
        return row;
      }
      if (action === "team" || action === "member") {
        if (r !== "owner" || b.plan === "personal")
          fail("Team access requires Business");
        if (action === "team")
          return s.members
            .filter((x: any) => x.business_id === id)
            .map((x: any) => ({
              ...x,
              status: s.users.some((a: any) => a.email === x.email)
                ? "joined"
                : "pending",
            }));
        if (
          email === u.email ||
          !["manager", "staff", "remove"].includes(p.role)
        )
          fail("Invalid role");
        s.members = s.members.filter(
          (x: any) => x.business_id !== id || x.email !== email,
        );
        if (p.role !== "remove")
          s.members.push({ email, business_id: id, role: p.role });
        return null;
      }
      const allowed = (m: string) =>
        b.modules.includes(m) &&
        (r !== "staff" ||
          ![
            "employees",
            "attendance",
            "expenses",
            "accounting",
            "payroll",
            "ai",
            "automation",
          ].includes(m));
      const rows = s.records.filter(
        (x: any) => x.business_id === id && allowed(x.module),
      );
      if (action === "records") return rows;
      const row = rows.find((x: any) => x.id === p.id);
      if (action === "remove" && row && r !== "staff") {
        s.records = s.records.filter((x: any) => x !== row);
        return null;
      }
      if (action === "save" && allowed(p.module)) {
        if (p.id) {
          if (!row || row.module !== p.module) fail("Record unavailable");
          row.data = p.data;
        } else
          s.records.unshift({
            id: randomUUID(),
            module: p.module,
            data: p.data,
            business_id: id,
            created_at: now,
          });
        return null;
      }
      fail("Action unavailable.");
    };
    const mod =
      action === "remove"
        ? s.records.find((x: any) => x.id === p.id)?.module
        : action === "save"
          ? p.module
          : null;
    const result = run();
    if (
      u &&
      [
        "save",
        "remove",
        "extend_trial",
        "user_access",
        "price",
        "member",
        "checkout",
        "save_settings",
      ].includes(action)
    ) {
      s.audit ??= [];
      s.audit.unshift({
        at: now,
        actor: u.id,
        business_id: p.business_id || result?.business_id,
        module: mod,
        action: action === "user_access" ? "user." + p.operation : action,
        resource: p.target || p.reason || p.id || mod,
      });
    }
    if (
      !["home", "session", "catalog", "records", "team", "admin"].includes(
        action,
      )
    )
      put.run(JSON.stringify(s));
    res.end(JSON.stringify(result));
  } catch (err) {
    res.statusCode = 400;
    res.end(
      JSON.stringify({
        error: err instanceof Error ? err.message : "Request failed",
      }),
    );
  }
};


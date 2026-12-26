import { createClient } from "@supabase/supabase-js";
import { catalog } from "./catalog";
const url = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_ANON_KEY;
declare const __ERP_TEST__: boolean;
declare global {
  interface Window {
    openERPDesktop?: {
      guestMenu:(enabled:boolean|null,token?:string,id?:string)=>Promise<string>;
      savedSession:(action:"read"|"write"|"clear",value?:string)=>Promise<string|null>;
      execute: (token: string, action: string, p: unknown) => Promise<any>;
      openWeb: (route: string) => Promise<void>;
    };
  }
}
export const desktop =
  location.protocol === "openerp:" && !!window.openERPDesktop;
export const openWeb = (route = "/app") =>
  window.openERPDesktop?.openWeb(route);
export const local = __ERP_TEST__;
const sessionKey="openerp-desktop-auth";
let temporary=sessionStorage.getItem("desktop-shared")==="1";
const deviceStorage={
  async getItem(k:string){
    if(k!==sessionKey||temporary)return sessionStorage.getItem(k);
    return window.openERPDesktop!.savedSession("read");
  },
  async setItem(k:string,v:string){
    if(k!==sessionKey||temporary)return sessionStorage.setItem(k,v);
    await window.openERPDesktop!.savedSession("write",v);
  },
  async removeItem(k:string){
    sessionStorage.removeItem(k);
    if(k===sessionKey)await window.openERPDesktop!.savedSession("clear");
  }
};
export const sb =
  url && key
    ? createClient(url, key, { auth: desktop ?
      {storageKey:sessionKey,storage:deviceStorage,detectSessionInUrl:false,persistSession:true,autoRefreshToken:true} :
      {storage:window.sessionStorage} })
    : null;
export type Business = {
  id: string;
  name: string;
  industry: string;
  modules: string[];
  role: string;
  status: string;
  access_state?: string;
  storage_mode?: "desktop" | "legacy";
  pending_plan?: {
    state: "preparing" | "scheduled";
    effective_at: string | null;
    modules: string[];
    plan: string;
    billing_unit: string;
    billing_count: number;
    cycle_total: number;
  } | null;
  plan?: string;
  billing_unit?: string;
  billing_count?: number;
  cycle_total?: number;
  monthly?: number;
  trial_started_at?: string | null;
  trial_ends_at?: string | null;
  receipt_footer?: string;
};
export type Entry = {
  stockAdjustment?: number;
  id: string;
  module: string;
  data: Record<string, any>;
  created_at: string;
};
export type User = { id: string; email: string };
export const message = (e: any) =>
  e?.message || "Request failed. Please try again.";
async function read(q: PromiseLike<any>) {
  const { data, error } = await q;
  if (error) throw error;
  return data;
}
export async function api(action: string, p: any = {}): Promise<any> {
  if (local) {
    const res = await fetch("/__test-api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, p }),
    });
    const result = await res.json();
    if (!res.ok) throw Error(result.error);
    return result;
  }
  if (!sb) {
    if (action === "session") return null;
    if (action === "catalog") return catalog;
    throw Error(
      "Supabase is not configured. Set both VITE_SUPABASE variables.",
    );
  }
  const workspace = p.business_id;
  if (
    desktop &&
    [
      "screen_pin",
      "records",
      "save",
      "remove",
      "settings",
      "save_settings",
      "backup",
      "restore",
    ].includes(action)
  ) {
    const token = (await read(sb.auth.getSession())).session?.access_token;
    if (!token) throw Error("Sign in again to open your local workspace.");
    return window.openERPDesktop!.execute(token, action, p);
  }
  switch (action) {
    case "change_plan": {
      if (p.trial)
        return read(
          sb.rpc("change_trial_plan", {
            workspace,
            selection: p.modules,
            chosen_plan: p.term.plan,
            cycle: p.term.unit,
            periods: p.term.count,
            expected: p.total,
          }),
        );
      return api("checkout", {
        name: p.name,
        industry: p.industry,
        business_id: workspace,
        term: p.term,
        total: p.total,
        modules: p.modules,
        change_plan: true,
      });
    }
    case "catalog": {
      const response = await fetch(
        url +
          "/rest/v1/modules?select=id,name,description,category,price,requires,fields&order=id",
        { headers: { apikey: key }, credentials: "omit" },
      );
      if (!response.ok) throw Error("Catalog unavailable. Please try again.");
      const rows = await response.json();
      return rows
        .filter((row: { id: string }) => row.id !== "ai")
        .map((r: any) => {
          const base = catalog.find((m) => m.id === r.id);
          return {
            ...r,
            name: base?.name ?? r.name,
            category: r.category ?? base?.category ?? "Other",
            description:
              r.description ??
              base?.description ??
              "Manage " + r.name + " records.",
          };
        });
    }
    case "session": {
      const current=(await read(sb.auth.getSession())).session;
      if(desktop&&current){
        const {error,data}=await sb.auth.getUser();
        if(error && [401,403,404].includes(error.status??0)){
          await deviceStorage.removeItem(sessionKey);
          return null;
        }
        if(error)throw error;
        return data.user;
      }
      return current?.user;
    }
    case "login":
      if(desktop){
        await deviceStorage.removeItem(sessionKey);
        temporary=p.remember!==true;
        sessionStorage.setItem("desktop-shared",temporary?"1":"0");
        delete p.remember;
      }
      return (await read(sb.auth.signInWithPassword(p))).user;
    case "register":
      return (
        await read(
          sb.auth.signUp({
            email: p.email,
            password: p.password,
            options: {
              data: {
                full_name: p.full_name,
                initial_plan: Object.fromEntries(
                  [...new URLSearchParams(location.search)].filter(([k]) =>
                    ["industry", "modules", "plan", "count", "unit"].includes(
                      k,
                    ),
                  ),
                ),
              },
              emailRedirectTo: location.origin + "/app",
            },
          }),
        )
      ).session?.user;
    case "logout":
      if(desktop){
        await window.openERPDesktop!.guestMenu(false);
        try{await sb.auth.signOut({scope:"local"})}
        finally{await deviceStorage.removeItem(sessionKey)}
        return;
      }
      return read(sb.auth.signOut());

    case "profile":
      return read(sb.from("profiles").select("*").single());
    case "save_profile": {
      const {
        full_name,
        job_title,
        phone,
        timezone,
        signature,
        department,
        date_format,
        clock_format,
        inbox_order,
        reply_signature,
      } = p;
      return read(
        sb
          .from("profiles")
          .update({
            full_name,
            job_title,
            phone,
            timezone,
            signature,
            department,
            date_format,
            clock_format,
            inbox_order,
            reply_signature,
          })
          .eq("user_id", (await api("session")).id)
          .select("*")
          .single(),
      );
    }
    case "settings": {
      const row = await read(
        sb
          .from("businesses")
          .select("name,business_settings(*)")
          .eq("id", workspace)
          .single(),
      );
      return { name: row.name, ...row.business_settings };
    }
    case "save_settings":
      return read(sb.rpc("save_settings", { workspace, details: p }));
    case "mail":
      return read(
        sb
          .from("mail")
          .select("*")
          .eq("business_id", workspace)
          .order("created_at", { ascending: false })
          .limit(500),
      );
    case "delete_mail":
      return read(
        sb
          .from("mail")
          .delete()
          .eq("business_id", workspace)
          .eq("id", p.id)
          .select("id")
          .single(),
      );
    case "save_mail": {
      const result = await read(sb.rpc("save_mail", { workspace, details: p }));
      if (result.status !== "queued") return result;
      const { data } = await sb.functions
        .invoke("send-mail", { body: { id: result.id } })
        .catch(() => ({ data: null }));
      return data?.status ? data : result;
    }
    case "home": {
      await read(sb.rpc("claim_invitations"));
      const businesses = await read(
        sb.from("businesses").select("*,business_settings(receipt_footer)"),
      );
      const kitchens:Business[] = desktop ? await read(sb.rpc("dining",{action:"assignments",p:{}})) : [];
      return {
        admin: !desktop && (await read(sb.rpc("is_platform_admin"))),
        initialPlan: businesses.length
          ? null
          : (await read(sb.auth.getSession())).session?.user.user_metadata
              .initial_plan,
        businesses: kitchens.filter(k=>!businesses.some((b:Business)=>b.id===k.id)).concat(await Promise.all(
          businesses.map(async (b: Business) => ({
            ...b,
            ...(desktop&&b.storage_mode==="desktop"&&b.status==="active"?{modules:(await read(sb.rpc("desktop_entitlement",{workspace:b.id})))?.modules??[]}:{}),
            receipt_footer: (b as any).business_settings?.receipt_footer,
            role: await read(sb.rpc("business_role", { workspace: b.id })),
          })),
        )),
      };
    }
    case "chef-invite":
    case "checkout":
    case "assistant": {
      const { error, data } = await sb.functions.invoke(action, { body: p });
      if (error) {
        const details = await error.context?.json?.().catch(() => null);
        throw Error(details?.error || error.message);
      }
      return data;
    }
    case "team_modules":
      return read(sb.rpc("team_modules",{workspace}));
    case "assign_modules":
      return read(sb.rpc("assign_modules",{workspace,member_email:p.email,member_role:p.role,selected:p.modules}));
    case "team":
      return read(sb.rpc("team", { workspace }));
    case "member":
      return read(
        sb.rpc("set_member", {
          workspace,
          member_email: p.email,
          member_role: p.role,
        }),
      );
    case "user_access":
      return read(
        sb.rpc("admin_user_access", {
          target: p.target,
          operation: p.operation,
        }),
      );
    case "extend_trial":
      return read(
        sb.rpc("admin_extend_trial", {
          workspace,
          days: p.days,
          reason: p.reason,
        }),
      );
    case "manage":
      if (["archive_user", "restore_user"].includes(p.operation))
        return read(
          sb.rpc("admin_archive_user", {
            target: p.target,
            archive: p.operation === "archive_user",
            reason: p.details.reason,
          }),
        );
      return read(sb.rpc("admin_manage", p));
    case "admin":
      return {
        ...(await read(sb.rpc("admin_summary"))),
        ...(await read(sb.rpc("admin_insights"))),
        senders: await read(sb.rpc("admin_mail_approvals")),
      };
    case "mail_permission":
      return read(
        sb.rpc("admin_mail_permission", { workspace, approved: p.approved }),
      );
    case "price":
      return read(
        sb.rpc("admin_set_price", { module_id: p.id, new_price: p.price }),
      );
    case "records": {
      const rows: Entry[] = [];
      for (;;) {
        const last = rows.at(-1);
        let query = sb
          .from("records")
          .select("id,module,data,created_at")
          .eq("business_id", workspace)
          .order("created_at", { ascending: false })
          .order("id")
          .limit(500);
        if (last)
          query = query
            .lte("created_at", last.created_at)
            .or(
              `created_at.lt.${last.created_at},and(created_at.eq.${last.created_at},id.gt.${last.id})`,
            );
        const part = await read(query);
        rows.push(...part);
        if (part.length < 500) return rows;
      }
    }
    case "save":
      return read(
        (p.id
          ? sb
              .from("records")
              .update({ data: p.data })
              .eq("id", p.id)
              .eq("business_id", workspace)
          : sb.from("records").insert(p)
        )
          .select("id")
          .single(),
      );
    case "remove":
      return read(
        sb
          .from("records")
          .delete()
          .eq("id", p.id)
          .eq("business_id", workspace)
          .select("id")
          .single(),
      );
    default:
      throw Error("Unsupported action");
  }
}

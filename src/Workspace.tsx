import Retail, { groups } from "./retail/Retail";
import RetailOverview from "./retail/Overview";
import HR from "./operations/HR";
import Desk from "./restaurant/Desk";
import {syncMenu,syncCounter} from "./restaurant/service";
import { desktop, openWeb } from "./api";
import WebDashboard from "./WebDashboard";
import { DesktopStorage } from "./DesktopStorage";
import { SetupStatus } from "./SetupStatus";
import Access from "./Access";
import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  Shield,
  CreditCard,
  Tags,
  ScrollText,
  UserRoundCog,
  Plus,
  LogOut,
  Menu,
  X,
  RefreshCw,
  Boxes,
  Utensils,
  ShoppingCart,
  Armchair,
  ChefHat,
  Receipt,
  BookOpen,
  Truck,
  Clock,
  Wallet,
  GraduationCap,
  Contact,
  Mail,
  Folder,
  Calendar,
  ChartColumn,
  BrainCircuit,
  Workflow,
  ArrowRight,
  Building2,
  Check,
  Download,
} from "lucide-react";
import { Brand } from "./public/Brand";
import { catalog, label, money } from "./catalog";
import { api, message, type Business, type User, type Entry } from "./api";
import { Insights } from "./Insights";
import { Operations, getStock } from "./operations/Operations";
import { Admin, Team, Assistant, Automation, alerts } from "./Tools";
import { Account } from "./Account";
import { Finance } from "./Finance";
import { UserRound, Settings, Landmark } from "lucide-react";
const icons: Record<string, typeof Menu> = {
  storage: Download,
  overview: LayoutDashboard,
  profile: UserRound,
  preferences: Settings,
  general: Contact,
  merchandise: Boxes,
  counter: ShoppingCart,
  books: Landmark,
  statements: ChartColumn,
  settings: Settings,
  email: Mail,
  accounting: Landmark,
  menu: Utensils,
  orders: ShoppingCart,
  tables: Armchair,
  kitchen: ChefHat,
  billing: Receipt,
  inventory: Boxes,
  recipes: BookOpen,
  purchasing: Truck,
  employees: Users,
  attendance: Clock,
  payroll: Wallet,
  students: GraduationCap,
  fees: Receipt,
  crm: Contact,
  marketing: Mail,
  projects: Folder,
  appointments: Calendar,
  expenses: ChartColumn,
  ai: BrainCircuit,
  automation: Workflow,
  team: Users,
  admin: Shield,
};
const title = (id: string) =>
  (
    ({
      preferences: "Settings & Preferences",
      general: "General Info",
      merchandise: "Inventory",
      counter: "Sale",
      books: "Accounts",
      statements: "Reports",
      storage: "Local data",
      overview: "Overview",
      qr: "Table QR & chefs",
      profile: "My profile",
      settings: "Business settings",
      team: "Roles & permissions",
      admin: "Platform admin",
    }) as Record<string, string>
  )[id] || label(id);
export default function Workspace({
  user,
  logout,
}: {
  user: User;
  logout: () => void;
}) {
  const nav = useNavigate(),
    location = useLocation(),
    params = new URLSearchParams(location.search);
  const [home, setHome] = useState<{
      admin: boolean;
      businesses: Business[];
    }>(),
    [error, setError] = useState(""),
    [open, setOpen] = useState(false);
  const key = "nx-active-" + user.id;
  const [id, setId] = useState(localStorage.getItem(key) || "");
  const requested = params.get("view");
  const rootAdmin =
    home?.admin &&
    (!requested ||
      requested === "admin" ||
      (requested === "profile" && !params.has("workspace")));
  const sections = [
    ["Users", Users],
    ["Businesses", Building2],
    ["Subscriptions", CreditCard],
    ["Usage", ChartColumn],
    ["Module pricing", Tags],
    ["Audit log", ScrollText],
  ] as const;
  const section = sections.find(
    ([name]) => name === params.get("section"),
  )?.[0];
  const platform = rootAdmin;
  const b = platform
    ? undefined
    : home?.businesses.find((b) => b.id === id) || home?.businesses[0];
  const webPlan = !!b && !desktop && b.storage_mode === "desktop";
  const restricted = !!b?.access_state && b.access_state !== "open";
  const deadline = b?.trial_ends_at ? Date.parse(b.trial_ends_at) : 0;
  const [clock, setClock] = useState(Date.now);
  const expired = !!deadline && deadline <= clock;
  useEffect(() => {
    if (!deadline) return;
    const update = () => setClock(Date.now());
    update();
    const timer = setInterval(update, 60000);
    const exact = setTimeout(
      update,
      Math.min(2147483647, Math.max(0, deadline - Date.now() + 50)),
    );
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(exact);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [deadline]);
  const [dataset, setData] = useState<{ id: string; rows: Entry[] }>();
  const loading = useRef(0);
  const [waiting, setWaiting] = useState(params.get("checkout") === "success");
  useEffect(() => {
    let stopped = false,
      timer: number,
      tries = 0;
    async function init() {
      try {
        const h = await api("home");
        if (stopped) return;
        if (waiting) {
          const previous = JSON.parse(
            sessionStorage.getItem("nx-before") || "[]",
          );
          const conversion = sessionStorage.getItem("nx-convert-" + user.id);
          const created = h.businesses.find(
            (x: Business) =>
              (conversion
                ? x.id === conversion && !x.trial_ends_at
                : !previous.includes(x.id)) &&
              x.status === "active" &&
              x.role === "owner",
          );
          if (!created) {
            if (++tries < 15) timer = window.setTimeout(init, 2000);
            else
              setError(
                "Still waiting for payment verification. Refresh to check again.",
              );
            return;
          }
          sessionStorage.removeItem("nx-convert-" + user.id);
          localStorage.setItem(key, created.id);
          setId(created.id);
          setWaiting(false);
          nav("/app?view=overview", { replace: true });
        }
        setHome(h);
        const first = sessionStorage.getItem("nx-new");
        sessionStorage.removeItem("nx-new");
        if (!desktop && !h.businesses.length && (!h.admin || first))
          nav(
            "/onboarding" +
              (sessionStorage.getItem("nx-query") ||
                (h.initialPlan
                  ? "?" + new URLSearchParams(h.initialPlan)
                  : "")),
            {
              replace: true,
            },
          );
      } catch (e) {
        setError(message(e));
      }
    }
    init();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [waiting]);
  const [locked, setLocked] = useState(false),
    [unlockError, setUnlockError] = useState("");
  const refresh = useCallback(async () => {
    if (locked) return;
    if (webPlan || expired || !b || b.status !== "active") return;
    if(b.role==="chef"){setData({id:b.id,rows:[]});return}
    const ticket = ++loading.current;
    try {
      const rows = await api("records", { business_id: b.id });
      if (desktop && ticket === loading.current) {
        const settings = await api("settings", { business_id: b.id });
        if (ticket === loading.current)
          setHome(
            (current) =>
              current && {
                ...current,
                businesses: current.businesses.map((x) =>
                  x.id === b.id
                    ? {
                        ...x,
                        name: settings.name || x.name,
                        receipt_footer: settings.receipt_footer,
                        retailSettings: settings,
                      }
                    : x,
                ),
              },
          );
      }
      if (ticket === loading.current) {
        setData({ id: b.id, rows });
        setError("");
        if(desktop && b.industry==="Restaurant" && b.role==="owner" && ["kitchen","tables","menu","billing","orders"].every(m=>b.modules.includes(m)))
          await syncMenu(b,rows).catch(e=>{if(ticket===loading.current)setError("Online menu sync failed. "+message(e))});
      }
    } catch (e) {
      if (ticket === loading.current) {
        setData(undefined);
        setError(message(e));
      }
    }
  }, [b?.id, b?.status,b?.role,b?.modules.join(","), expired, webPlan, locked]);
  useEffect(() => {
    refresh();
    const timer = setInterval(
      () => {
        if (!document.hidden && !webPlan) {
          if (desktop)
            api("home")
              .then(setHome)
              .catch(() => setData(undefined));
          void refresh();
        }
      },
      desktop ? 120000 : 30000,
    );
    return () => {
      clearInterval(timer);
      loading.current++;
    };
  }, [refresh]);
  const modules =
    (restricted ? undefined : b)?.modules.filter(
      (m) =>
        (!desktop || !["email", "ai"].includes(m)) &&
        (b!.role !== "staff" ||
          ![
            "employees",
            "attendance",
            "payroll",
            "expenses",
            "accounting",
            "ai",
            "automation",
          ].includes(m)),
    ) || [];
  const retailModules = [
    "menu",
    "orders",
    "billing",
    "inventory",
    "purchasing",
  ];
  const retail =
    desktop &&
    b?.industry === "Retail" &&
    b.role !== "staff" &&
    retailModules.every((m) => modules.includes(m));
  const restaurant=desktop && b?.industry==="Restaurant" && (b.role==="chef" ||
    (["owner","manager"].includes(b.role) && ["menu","orders","billing","tables","kitchen"].every(m=>modules.includes(m))));
  const items = [
    ...(home?.admin ? ["admin"] : []),
    ...(b
      ? [
          ...(b.role==="chef"?[]:["overview"]),
          ...(restaurant && b.role!=="chef"?["history"]:[]),
          ...(restaurant && b.role==="owner"?["qr"]:[]),
          ...(retail
            ? Object.keys(groups).filter(
                (g) => g !== "preferences" || b.role === "owner",
              )
            : []),
          ...catalog
            .filter(
              (m) => (!webPlan || m.id === "email") && modules.includes(m.id),
            )
            .map((m) => m.id),
          ...(!restricted && b.role === "owner"
            ? desktop
              ? ["settings", "storage",...(b.plan==="business"?["team"]:[])]
              : webPlan
                ? b.plan === "personal"
                  ? []
                  : ["team"]
                : b.plan === "personal"
                  ? ["settings"]
                  : ["team", "settings"]
            : []),
        ]
      : []),
    "profile",
  ];
  const restaurantSections:Record<string,string>={menu:"Menu",inventory:"Inventory",kitchen:"Kitchen",tables:"Tables",billing:"Slips",orders:"Orders",history:"History"};
  useEffect(()=>{
    if(!restaurant||!b||b.role==="chef"||locked||expired||dataset?.id!==b.id)return;
    let stop=false,timer:number;
    async function poll(){
      try{
        if(await syncCounter(dataset!.id,dataset!.rows)&&!stop)await refresh();
      }catch(e){if(!stop)setError("Chef sync failed. "+message(e))}
      if(!stop)timer=window.setTimeout(poll,8000);
    }
    void poll();
    return ()=>{stop=true;clearTimeout(timer)};
  },[dataset,restaurant,b?.id,b?.role,locked,expired,refresh]);
  const displayTitle=(id:string)=>restaurant&&restaurantSections[id]||title(id);
  const navigation=restaurant?["overview",...Object.keys(restaurantSections),"team","profile"].filter(m=>items.includes(m)):items;
  const view =
    items.find((m) => m === params.get("view")) ||
    (!b && home?.admin ? "admin" : items[0]);
  const go = (v: string) => {
    if (retail)
      v =
        (
          {
            menu: "merchandise&tab=Products",
            inventory: "merchandise&tab=Products",
            orders: "counter",
            billing: "counter",
            purchasing: "merchandise&tab=Purchases",
          } as Record<string, string>
        )[v] || v;
    nav(
      "/app?view=" +
        v +
        (v === "profile" && b && home?.admin ? "&workspace=1" : ""),
    );
    setOpen(false);
    window.scrollTo(0, 0);
  };
  if (!home || waiting)
    return (
      <div className="nx center">
        {error && <button onClick={logout}>Sign out</button>}
        {error || (waiting ? "Verifying payment…" : "Loading workspaces…")}
        {error && (
          <button onClick={() => window.location.reload()}>Refresh</button>
        )}
      </div>
    );
  if (desktop && !b)
    return (
      <div className="nx center">
        <h1>No workspace yet</h1>
        <p>
          Choose your modules and plan on the website, then refresh this app.
        </p>
        <button onClick={() => openWeb("/onboarding")}>
          Set up on the web
        </button>
        <button onClick={() => window.location.reload()}>Refresh</button>
        <button className="plain" onClick={logout}>
          Sign out
        </button>
      </div>
    );
  if (locked && b)
    return (
      <div className="nx center">
        <form
          className="panel"
          onSubmit={async (e) => {
            e.preventDefault();
            const current = new FormData(e.currentTarget).get("pin");
            try {
              await api("screen_pin", {
                business_id: b.id,
                mode: "unlock",
                current,
              });
              setLocked(false);
              setUnlockError("");
            } catch (e) {
              setUnlockError(message(e));
            }
          }}
        >
          <h1>Workspace locked</h1>
          <label>
            Enter your six-digit PIN
            <input
              autoFocus
              name="pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]{6}"
              required
            />
          </label>
          {unlockError && <p role="alert">{unlockError}</p>}
          <button>Unlock</button>
        </form>
      </div>
    );
  const rows = !expired && dataset?.id === b?.id ? dataset?.rows : undefined;
  const save = async (
    module: string,
    data: Record<string, any>,
    id?: string,
  ) => {
    await api("save", { module, data, id, business_id: b!.id });
    await refresh();
  };
  const remove = async (id: string) => {
    await api("remove", { id, business_id: b!.id });
    await refresh();
  };
  const retailGroup = retail ? groups[view] : undefined;
  const tab = retailGroup?.find((t) => t === params.get("tab")) ||
    (retail && view === "general" ? "Parties" : retailGroup?.[0]);
  const retailGo = (t: string, party?: string) => {
    const group = Object.keys(groups).find((k) => groups[k].includes(t));
    if (group)
      go(
        group +
          "&tab=" +
          encodeURIComponent(t) +
          (party ? "&party=" + encodeURIComponent(party) : ""),
      );
    else if (items.includes(t)) go(t);
  };
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }),
    );
    a.download = "workspace-records.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className={"nx shell" + (open ? " drawer" : "")}>
      {open && (
        <button
          className="shade"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
      <aside>
        <Link to={desktop ? "/app" : "/"}>
          <Brand />
        </Link>
        <button
          className="nx-mobile plain"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        >
          <X />
        </button>
        {home.businesses.length > (desktop && retail ? 1 : 0) && (
          <select
            aria-label="Business"
            value={b?.id ?? ""}
            onChange={(e) => {
              localStorage.setItem(key, e.target.value);
              setId(e.target.value);
              go("overview");
            }}
          >
            {!b && (
              <option value="" disabled>
                Open a workspace
              </option>
            )}
            {home.businesses.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
        <nav>
          {home.admin && (
            <>
              <button
                aria-current={view === "admin" && !section ? "page" : undefined}
                onClick={() => go("admin")}
              >
                <Shield size={18} />
                Platform admin
              </button>
              {platform &&
                sections.map(([name, Icon]) => (
                  <button
                    key={name}
                    aria-current={
                      view === "admin" && section === name ? "page" : undefined
                    }
                    onClick={() =>
                      go("admin&section=" + encodeURIComponent(name))
                    }
                  >
                    <Icon size={18} />
                    {name}
                  </button>
                ))}
            </>
          )}
          {navigation
            .filter(
              (m) =>
                m !== "admin" &&
                !(
                  retail &&
                  [...retailModules, "settings", "storage"].includes(m)
                ),
            )
            .map((m) => {
              const Icon = m === "profile" ? UserRoundCog : icons[m] || Boxes;
              return (
                <button
                  key={m}
                  aria-current={m === view ? "page" : undefined}
                  onClick={() => go(m)}
                >
                  <Icon size={18} />
                  {displayTitle(m)}
                </button>
              );
            })}
        </nav>
        {desktop ? (
          <button onClick={() => openWeb()}>
            <CreditCard size={17} />
            Plans and account ↗
          </button>
        ) : (
          <Link to="/onboarding">
            <Plus size={17} /> New business
          </Link>
        )}
        <footer>
          <span>
            {user.email}
            <small>{b?.role || "Super Admin"}</small>
          </span>
          <button aria-label="Log out" onClick={logout}>
            <LogOut size={18} />
          </button>
        </footer>
      </aside>
      <main>
        {!desktop && <header>
          <button
            className="plain nx-mobile"
            aria-label="Open menu"
            onClick={() => setOpen(true)}
          >
            <Menu />
          </button>
          <span>
            {b?.name || "OpenERP Digital"} /{" "}
            <strong>
              {view === "admin" && section ? section : displayTitle(view)}
            </strong>
          </span>

          <button
            className="plain"
            aria-label="Refresh workspace"
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={17} />
          </button>
        </header>}
        <div
          className={tab || (retail && view==="overview") ? "desk retail-desk" : "desk"}
          data-tool={view}
          key={b?.id + "-" + view}
        >
          <div className="desk-title">
            {desktop && <button className="plain nx-mobile" aria-label="Open menu" onClick={()=>setOpen(true)}><Menu /></button>}
            <h1
              aria-label={view === "admin" && section ? section : displayTitle(view)}
            >
              {view === "admin" && section ? section : displayTitle(view)}
            </h1>
            {view === "overview" && b?.role === "owner" && rows && !desktop && (
              <button className="plain" onClick={download}>
                <Download size={16} /> Export records
              </button>
            )}
          </div>
          {error && <div role="alert">
            <p>{error.includes("safeStorage.decryptString")
              ?view==="kitchen"&&restaurant?"QR orders only. Windows could not unlock local counter orders.":"Windows could not unlock this workspace. Open OpenERP from the original Windows account and device. Keep the existing workspace files and backups."
              :error}</p>
            {!rows&&b&&<button onClick={()=>void refresh()}>Retry loading records</button>}
          </div>}
          {b &&
            !restricted &&
            ((view === "overview" && !retail && !webPlan && !restaurant) ||
              (expired && !["profile", "admin"].includes(view))) && (
              <SetupStatus uid={user.id} b={b} expired={expired} />
            )}
          {restricted && view !== "profile" ? (
            <p role="alert">
              Workspace access is restricted. Contact the platform
              administrator.
            </p>
          ) : webPlan && view === "overview" && b ? (
            <WebDashboard
              b={b}
              refresh={async () => setHome(await api("home"))}
            />
          ) : expired && !["profile", "admin"].includes(view) ? null : view ===
              "profile" ||
            view === "settings" ||
            view === "email" ? (
            <Account
              {...{
                view,
                user,
                business: b,
                refresh: () => {
                  api("home")
                    .then((h) => {
                      setHome(h);
                      if (desktop) void refresh();
                    })
                    .catch((e) => setError(message(e)));
                },
              }}
            />
          ) : view === "admin" ? (
            <Admin />
          ) : !b ? null : b.status !== "active" ? (
            <p>This subscription is inactive. Contact the business owner.</p>
          ) : view === "team" ? (
            b.storage_mode==="desktop"?<Access key={b.id} b={b}/>:<Team business={b} />
          ) : view === "storage" ? (
            <DesktopStorage b={b} />
          ) : restaurant && view==="kitchen" && !locked && !expired && modules.includes("kitchen") ? (
            <Desk key={b.id+view} {...{b,view,go,refresh}} rows={rows??[]}/>
          ) : !rows ? (
            error?null:<p>Loading records…</p>
          ) : restaurant && ["qr","overview","kitchen","history"].includes(view) ? (
            <>
              <Desk key={b.id+view} {...{b,rows,view,go,refresh}}/>
            </>
          ) : tab ? (
            <Retail
              tab={tab}
              ctx={{
                records: rows,
                onLock: () => setLocked(true),
                partyId: params.get("party"),
                settings: {
                  ...(b as any).retailSettings,
                  autoPrint: (b as any).retailSettings?.autoPrint === "true",
                  footer: b.receipt_footer,
                },
                saveSettings: async (fields: any) => {
                  await api("save_settings", { ...fields, business_id: b.id });
                  await refresh();
                },
                b,
                remove,
                go: retailGo,
                save: async (module: string, data: any, id?: string) => {
                  const result = await api("save", {
                    module,
                    data,
                    id,
                    business_id: b.id,
                  });
                  await refresh();
                  return result;
                },
              }}
            />
          ) : view === "accounting" ? (
            <Finance business={b} records={rows} save={save} />
          ) : view === "overview" && b.industry==="HR" && modules.includes("employees") ? (
            <HR {...{rows,modules,go}}/>
          ) : view === "overview" && retail ? (
            <RetailOverview b={b} rows={rows} go={retailGo}/>
          ) : view === "overview" ? (
            <Overview {...{ b, rows, modules, go }} />
          ) : view === "ai" ? (
            <Assistant business={b} rows={rows} />
          ) : view === "automation" ? (
            <Automation {...{ rows, save, modules }} />
          ) : (
            <Operations
              moduleId={view}
              dishPhotos={desktop&&b.industry==="Restaurant"&&b.role==="owner"}
              restaurantMenu={desktop&&b.industry==="Restaurant"}
              restaurantOwner={restaurant&&b.role==="owner"?b:undefined}
              business={b.name}
              receiptFooter={b.receipt_footer}
              modules={modules}
              records={rows}
              save={save}
              remove={remove}
              readOnlyDelete={b.role === "staff"}
            />
          )}
          {b && !restricted && !expired && view==="overview" && (retail||webPlan||restaurant) && <SetupStatus uid={user.id} b={b} expired={false}/>}
        </div>
      </main>
    </div>
  );
}
function Overview({
  b,
  rows,
  modules,
  go,
}: {
  b: Business;
  rows: Entry[];
  modules: string[];
  go: (v: string) => void;
}) {
  const list = (id: string) => rows.filter((r) => r.module === id);
  const notes = alerts(rows).filter(
    (n) =>
      modules.includes("automation") &&
      rows.some(
        (r) =>
          r.module === "automation" && r.data.rule === n.rule && r.data.active,
      ),
  );
  const totals = rows
    .filter(
      (r) =>
        ["orders", "billing", "fees"].includes(r.module) &&
        r.data.payment === "Paid",
    )
    .reduce((s, r) => s + Number(r.data.total ?? r.data.amount ?? 0), 0);
  return (
    <div className="overview">
      <Insights
        business={b}
        rows={rows}
        modules={modules}
        go={go}
        totals={totals}
      />
      {notes.map((n) => (
        <button key={n.id} className="plain" onClick={() => go(n.target)}>
          {n.text} <ArrowRight size={16} />
        </button>
      ))}
      <h3>Business tools</h3>
      <div className="tools-grid">
        {catalog
          .filter((m) => modules.includes(m.id))
          .map((m) => {
            const Icon = icons[m.id] || Boxes,
              count = list(m.id).length;
            return (
              <button key={m.id} onClick={() => go(m.id)}>
                <Icon size={22} />
                <strong>{m.name}</strong>
                <small>
                  {m.id === "inventory"
                    ? list(m.id).filter(
                        (i) => getStock(i, rows) <= i.data.threshold,
                      ).length + " low stock items"
                    : count
                      ? count + " records"
                      : m.description}
                </small>
                <ArrowRight size={17} />
              </button>
            );
          })}
      </div>
      {b.role === "owner" && b.plan !== "personal" && (
        <button
          className="plain"
          onClick={() => (desktop ? openWeb() : go("team"))}
        >
          <Users size={17} /> Manage team access
        </button>
      )}
    </div>
  );
}

import { useState } from "react";
import { Plus, Trash2, Pencil, Check } from "lucide-react";
import { money, type Entry } from "../operations/model";
import Stock from "./Stock";
import Accounts from "./Accounts";
import Sales from "./Sales";
import "./retail.css";
import Directory, { master, isKind } from "./Directory";
import Preferences from "./Preferences";
import { Popup } from "../Popup";
import {
  Building2,
  MapPinned,
  MapPin,
  Users,
  Contact,
  Ratio,
  Layers,
  ListTree,
  ShoppingCart,
  Package,
  Tags,
  ReceiptText,
  Undo2,
  History,
  FileText,
  ClipboardList,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  BookMarked,
  Wallet,
  CalendarCheck,
  Printer,
  Lock,
  Database,
  HardDrive,
  Info,
  Type,
} from "lucide-react";
import "./layout.css";
export const groups: Record<string, string[]> = {
  general: [
    "Company Info",
    "Province Info",
    "Area Info",
    "Party Type",
    "Parties",
  ],
  merchandise: [
    "Unit Info",
    "Product Category",
    "Sub Category",
    "Purchases",
    "Products",
    "Brands",
  ],
  counter: [
    "Sales",
    "Sales returns",
    "Sales History & Invoices",
    "Quotations",
    "Claims",
  ],
  books: [
    "Cash Receipt (CRV)",
    "Cash Payment (CPV)",
    "Party Ledger",
    "Vouchers Register",
    "Expenses",
    "Daily closing",
  ],
  statements: ["Reports"],
  preferences: [
    "Thermal Slip & Printer",
    "Security & PIN",
    "Supabase",
    "Database & Backups",
    "System & About",
    "Display & Font Size",
  ],
};
const icons: Record<string, (typeof Info)[]> = {
  general: [Building2, MapPinned, MapPin, Users, Contact],
  merchandise: [
    Ratio,
    Layers,
    ListTree,
    ShoppingCart,
    Package,
    Tags,
  ],
  counter: [ReceiptText, Undo2, History, FileText, ClipboardList],
  books: [
    ArrowDownLeft,
    ArrowUpRight,
    BookOpen,
    BookMarked,
    Wallet,
    CalendarCheck,
  ],
  preferences: [Printer, Lock, Database, HardDrive, Info, Type],
};
const titles: Record<string, string> = {
  Parties: "Party / Vendor",
  Products: "Product Info",
  Purchases: "Purchase",
  Sales: "Sale Voucher",
  "Sales returns": "Sale Return",
};
export default function Retail({ ctx, tab }: any) {
  const [company, setCompany] = useState(false);
  const [saved, setSaved] = useState(false);
  const companyRoute = tab === "Company Info";
  const closeCompany = () => setCompany(false);
  const info = ctx.settings || {};
  const hasInfo = info.companySaved==="true" || ["legal_name","registration","contactPerson","phone","address","email","tax"].some(k=>info[k]?.trim());
  const group =
    Object.keys(groups).find((k) => groups[k].includes(tab)) || "general";
  const Page = master[tab]
    ? Directory
    : group === "preferences" || tab === "Company Info"
      ? Preferences
      : ["Claims", "Daily closing"].includes(tab)
        ? Register
        : group === "merchandise"
          ? Stock
          : group === "counter"
            ? Sales
            : Accounts;
  return (
    <div
      className="retail-work"
      style={{
        fontSize: "14px",
        zoom: (parseInt(ctx.settings?.fontSize) || 14) / 14,
      }}
    >
      {groups[group].length > 1 && (
        <div className="rt-tabs">
          {groups[group].map((t, i) => {
            const Icon = icons[group][i];
            const count = master[t]
              ? ctx.records.filter((r: Entry) => isKind(r, master[t])).length
              : t === "Products"
                ? ctx.records.filter((r: Entry) => r.module === "inventory")
                    .length
                : null;
            return (
              <button
                key={t}
                aria-pressed={tab === t}
                onClick={() => {
                  setSaved(false);
                  ctx.go(t);
                }}
              >
                <Icon size={16} />
                {titles[t] || t}
                {count !== null && <span>{count}</span>}
              </button>
            );
          })}
        </div>
      )}
      {saved&&<p role="status" className="rd-saved">Company information saved.</p>}
      {companyRoute && company && <Popup title="Company Info" close={closeCompany}>
        <Preferences ctx={{...ctx,onSaved:()=>{closeCompany();setSaved(true)}}} tab="Company Info"/>
      </Popup>}
      {companyRoute ? <section className="company-directory">
        <header><h2>Company Info</h2>
          {!hasInfo && <button aria-haspopup="dialog" onClick={()=>setCompany(true)}><Plus size={16}/>Add Info</button>}
        </header>
        <div className="rd-scroll">
          <table aria-label="Company Info">
            <thead><tr>{["Company name","Registered name","Contact person","Phone","Email","City","NTN / STRN","Actions"].map(h=><th key={h}>{h}</th>)}</tr></thead>
            <tbody>{hasInfo ? <tr>
              <td><strong>{info.name || ctx.b.name}</strong></td>
              {["legal_name","contactPerson","phone","email","city","tax"].map(k=><td key={k}>{info[k] || "—"}</td>)}
              <td><button className="plain" aria-haspopup="dialog" onClick={()=>setCompany(true)}><Pencil size={15}/>Edit</button></td>
            </tr> : <tr><td colSpan={8}>No company information added yet.</td></tr>}</tbody>
          </table>
        </div>
      </section> : <Page key={tab} ctx={ctx} tab={tab} />}
    </div>
  );
}
const today = () => {
  const d = new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
function Register({ ctx, tab }: any) {
  const claim = tab === "Claims",
    closing = tab === "Daily closing";
  const kind = claim ? "claim" : "closing";
  const [id, edit] = useState(""),
    [form, set] = useState<any>({ date: today(), status: "Open" }),
    [err, error] = useState(""),
    [busy, lock] = useState(false);
  const rows: Entry[] = ctx.records.filter(
    (r: Entry) => r.module === "retail" && r.data.kind === kind,
  );
  const update = (k: string, v: string) => set({ ...form, [k]: v });
  function reset() {
    edit("");
    set({ date: today(), status: "Open" });
    error("");
  }
  const flows: Record<string, number> = {
    "Cash sales": 0,
    Receipts: 0,
    Purchases: 0,
    Payments: 0,
    Returns: 0,
    Expenses: 0,
  };
  if (closing)
    for (const r of ctx.records) {
      const d = r.data;
      if (
        d.date !== form.date ||
        (d.method && d.method !== "Cash" && d.method !== "Split") ||
        d.status === "Cancelled" ||
        d.payment === "Refunded"
      )
        continue;
      if (r.module === "orders" && d.retail && d.status === "Ready")
        flows["Cash sales"] += Number(d.paid || 0);
      if (r.module === "orders" && d.payment === "Paid")
        flows["Cash sales"] += d.method === "Split" ? d.cash : d.total;
      if (r.module === "purchasing" && d.status === "Received")
        flows.Purchases -= Number(d.paid || 0);
      if (r.module !== "retail") continue;
      if (d.kind === "expense") flows.Expenses -= d.amount;
      if (d.kind === "payment")
        d.direction === "In"
          ? (flows.Receipts += d.amount)
          : (flows.Payments -= d.amount);
      if (d.kind === "saleReturn") flows.Returns -= d.paid;
      if (d.kind === "purchaseReturn") flows.Returns += d.paid;
    }
  const expected =
    Math.round(
      (Number(form.opening || 0) +
        Object.values(flows).reduce((a, b) => a + b, 0)) *
        100,
    ) / 100;
  async function commit(remove?: string) {
    if (busy) return;
    lock(true);
    error("");
    try {
      if (remove) await ctx.remove(remove);
      else {
        const data = closing
          ? {
              kind,
              name: "Closing " + form.date,
              date: form.date,
              opening: +form.opening,
              counted: +form.counted,
              expected,
              flows,
              note: form.note,
            }
          : claim
            ? { ...form, kind, amount: +form.amount }
            : { kind, name: form.name.trim(), parent: form.parent };
        if (
          !claim &&
          rows.some(
            (r) =>
              r.id !== id &&
              r.data.name.toLowerCase() === data.name.toLowerCase(),
          )
        )
          throw Error(
            closing
              ? "This date already has a closing."
              : "This name is already in use.",
          );
        await ctx.save("retail", data, id || undefined);
      }
      reset();
    } catch (e: any) {
      error(e.message);
    } finally {
      lock(false);
    }
  }
  const field = (k: string, label: string, type = "text", required = true) => (
    <label>
      {label}
      <input
        type={type}
        value={form[k] ?? ""}
        required={required}
        min={type === "number" ? 0 : undefined}
        step={type === "number" ? ".01" : undefined}
        onChange={(e) => update(k, e.target.value)}
      />
    </label>
  );
  return (
    <div className="rt-register">
      {closing && (
        <div className="rt-totals">
          {Object.entries({
            ...flows,
            Expected: expected,
            Difference: Number(form.counted || 0) - expected,
          }).map(([k, v]) => (
            <div key={k}>
              {k}
              <strong>{money(v)}</strong>
            </div>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void commit();
        }}
      >
        {(claim || closing) && field("date", "Date", "date")}
        {!closing && field("name", claim ? "Claim reference" : "Name")}
        {claim && (
          <>
            <label>
              Party
              <select
                required
                value={form.partyId || ""}
                onChange={(e) => update("partyId", e.target.value)}
              >
                <option value="">Choose party</option>
                {ctx.records
                  .filter(
                    (r: Entry) =>
                      r.module === "retail" &&
                      ["customer", "supplier"].includes(r.data.kind),
                  )
                  .map((r: Entry) => (
                    <option key={r.id} value={r.id}>
                      {r.data.name}
                    </option>
                  ))}
              </select>
            </label>
            {field("amount", "Amount", "number")}
            <label>
              Status
              <select
                value={form.status}
                onChange={(e) => update("status", e.target.value)}
              >
                {["Open", "Approved", "Rejected", "Settled"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {closing && (
          <>
            {field("opening", "Opening cash", "number")}
            {field("counted", "Counted cash", "number")}
          </>
        )}
        {(claim || closing) && field("note", "Notes", "text", false)}
        <button disabled={busy}>
          {id ? <Check size={16} /> : <Plus size={16} />}
          {id ? "Update" : closing ? "Record closing" : "Add"}
        </button>
        {id && (
          <button type="button" className="plain" onClick={reset}>
            Cancel
          </button>
        )}
      </form>
      {err && <p role="alert">{err}</p>}
      {rows.map(({ id, data: d }) => (
        <div key={id} className="rt-line">
          <strong>{d.name}</strong>
          <span>
            {d.parent}
            {claim &&
              [
                d.date,
                ctx.records.find((r: Entry) => r.id === d.partyId)?.data.name,
                d.status,
                money(d.amount),
              ].join(" · ")}
            {closing &&
              "Expected " +
                money(d.expected) +
                " · Counted " +
                money(d.counted) +
                " · Difference " +
                money(d.counted - d.expected)}{" "}
            {d.note}
          </span>
          {!closing && (
            <>
              <button
                className="plain"
                aria-label="Edit"
                onClick={() => {
                  edit(id);
                  set(d);
                }}
              >
                <Pencil size={16} />
              </button>
              <button
                className="plain"
                aria-label="Delete"
                disabled={busy}
                onClick={() => {
                  if (confirm("Delete " + d.name + "?")) void commit(id);
                }}
              >
                <Trash2 size={16} />
              </button>
            </>
          )}
        </div>
      ))}
      {!rows.length && <p>No entries yet.</p>}
    </div>
  );
}

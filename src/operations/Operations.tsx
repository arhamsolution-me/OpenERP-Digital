import {Action} from "../Popup"
import {Photo} from "../restaurant/Photo";
import TableCode from "../restaurant/TableCode";
import type {Business} from "../api";
import {catalog} from "../catalog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pencil, Plus, Printer, Search, Trash2, X } from "lucide-react";
import {
  getStock,
  money,
  netPay,
  schemas,
  unitsFor,
  type Data,
  type Entry,
  type Props,
  type Field,
  type Line,
} from "./model";
import { Sales } from "./Sales";
import "./operations.css";
import { SlipPreview } from "./Slips";
export { getStock } from "./model";
export type { Entry } from "./model";

export function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="op-row op-between">
        <h3>{title}</h3>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Finder({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <label className="op-search">
      <Search />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function Document({ entry, business, footer }: { entry: Entry; business: string; footer?:string }) {
  const { data, module } = entry;
  return (
    <div className="op-document">
      <h2>{business}</h2>
      <p>
        {module === "payroll"
          ? "Payslip"
          : module === "fees"
            ? "Student fee"
            : module === "menu"
              ? "Menu"
              : data.payment
                ? "Receipt"
                : "Invoice"}{" "}
        #{entry.id.slice(0, 8).toUpperCase()}
      </p>
      <small>
        {new Date(data.paidAt || entry.created_at).toLocaleString()}
      </small>
      <h3>{data.name}</h3>
      <p>{data.description || data.month || data.table}</p>
      {data.lines?.map((line: Line) => (
        <div className="op-row op-between" key={line.itemId}>
          <span>
            {line.qty} × {line.name}
          </span>
          <b>{money(line.qty * line.price)}</b>
        </div>
      ))}
      {module === "payroll" && (
        <>
          <p>Base salary {money(data.base)}</p>
          <p>Allowance {money(data.bonus)}</p>
          <p>Deduction {money(data.deduction)}</p>
        </>
      )}
      <hr />
      <div className="op-row op-between">
        <b>Total</b>
        <strong>{money(data.total ?? data.amount)}</strong>
      </div>
      <p>
        {data.payment || data.status} {data.method || ""}
      </p>{footer&&<p>{footer}</p>}
    </div>
  );
}

type PanelProps = Props & { receiptFooter?:string; readOnlyDelete?: boolean; dishPhotos?:boolean; restaurantOwner?:Business;restaurantMenu?:boolean };
export type Tools = PanelProps & {
  run: (action: () => Promise<void>) => Promise<void>;
  print: (entry: Entry) => void;
  busy: boolean;
  error: string;
  clear: () => void;
};
import {attendanceSummary,localDay} from "./HR";
export function Operations(props: PanelProps) {
  return <Panel key={props.business + ":" + props.moduleId} {...props} />;
}

function Panel(props: PanelProps) {
  const [doc, print] = useState<Entry | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const run = async (action: () => Promise<void>) => {
    if (saving.current) return;
    setError("");
    saving.current = true;
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError(
        (e as Error)?.message ||
          "Could not save. Check your connection and try again.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const tools = {
    ...props,
    print,
    run,
    busy,
    error,
    clear: () => setError(""),
  };
  return (
    <section className="nx-ops" aria-busy={busy}>
      {error && (
        <p className="op-danger" role="alert">
          {error}
        </p>
      )}
      {["orders", "billing", "kitchen"].includes(props.moduleId) ? (
        <Sales {...tools} />
      ) : (
        <Register {...tools} />
      )}
      {doc && props.restaurantMenu && ["orders","billing"].includes(doc.module) ? (
        <Dialog title="Print preview" close={() => print(null)}>
          <SlipPreview row={doc} business={props.business} footer={props.receiptFooter}/>
        </Dialog>
      ) : doc && (
        <Dialog title="Print preview" close={() => print(null)}>
          <Document footer={props.receiptFooter} entry={doc} business={props.business} />
          <button className="op-primary" onClick={() => window.print()}>
            <Printer />
            Print
          </button>
        </Dialog>
      )}
    </section>
  );
}

function audience(row: Entry, records: Entry[]) {
  return records.filter(
    (r) =>
      r.module === "crm" &&
      r.data.consent === "Opted in" &&
      (row.data.audience === "All" || r.data.stage === row.data.audience),
  );
}
function downloadAudience(row: Entry, records: Entry[]) {
  const addresses = audience(row, records).map((c) => String(c.data.email));
  const blob = new Blob([[...new Set(addresses)].join("\n")], {
    type: "text/plain",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "subscribers.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

function Register({
  restaurantOwner,
  dishPhotos,
  restaurantMenu,
  moduleId: id,
  modules,
  records,
  save,
  remove,
  run,
  print,
  busy,
  error,
  clear,
  readOnlyDelete,
  business,
}: Tools) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [floor, setFloor] = useState("");
  const [department,setDepartment]=useState("");
  const [period,setPeriod]=useState("");
  const [status,setStatus]=useState("");
  const hr=["employees","attendance","payroll"].includes(id);
  const [category,setCategory]=useState("");
  const food=id==="menu"&&restaurantMenu;
  const [draft, setDraft] = useState<Data | null>(null);
  const [processing,setProcessing]=useState(false);
  const [qr,setQr]=useState<Entry>();
  const [editing, setEditing] = useState("");
  const [preview, setPreview] = useState(false);
  const config=catalog.find(m=>m.id===id) as {description:string,fields?:Field[]}|undefined;
 const schema = schemas[id] ?? (config && {noun:"record",help:config.description,fields:[{key:"name",label:"Name"},...(config.fields||[]).filter(f=>/^[a-z][a-z0-9_]+$/.test(f.key)&&!["name","constructor","prototype"].includes(f.key)),{key:"notes",label:"Notes",optional:true}]});
  if (!schema) return <p>Choose an active module to start working.</p>;
  const { noun, help } = schema;
  const fields = schema.fields.filter(
    (f) => !f.ref || !f.optional || modules.includes(f.ref),
  );
  const rows = records.filter((r) => r.module === id);
  const categories=[...new Set(rows.map(r=>String(r.data.category||"")).filter(Boolean))].sort();
  if(food){
    fields.splice(2,0,{key:"portion",label:"Serving size",type:"positive"},{key:"saleUnit",label:"Selling unit",options:["pcs","kg","g","L","ml","plate","bowl","cup","glass","bottle","slice","box","pack","serving","dozen"]});
    fields.forEach((f,i)=>{if(f.key==="price"||f.key==="stockId")fields[i]={...f,label:f.key==="price"?"Price per serving (Rs)":"Direct stock (optional)"}});
  }
  const byId = (key: string) => records.find((r) => r.id === key);
  const linked = (f: Field) =>
    records.filter(
      (r) =>
        r.module === f.ref &&
        !(id === "recipes" && f.ref === "menu" && r.data.stockId),
    );
  const required = fields.find(
    (f) => f.ref && !f.optional && !linked(f).length,
  );
  const active = (key: string) =>
    records.some(
      (r) =>
        r.module === "orders" &&
        r.data.tableId === key &&
        !["Completed", "Cancelled"].includes(r.data.status),
    );
  const needle = query.trim().toLowerCase();
  const floors = Array.from(
    new Set(rows.map((r) => r.data.floor || "Main floor")),
  );
  const currentFloor = floors.includes(floor) ? floor : "";
  const filtered = rows.filter(
    (r) =>
      (!department||(id==="employees"?r:byId(r.data.employeeId))?.data.department===department)&&
      (!period||(r.data.date||r.data.month)===period)&&
      (!status||r.data.status===status)&&
      (!food||!category||r.data.category===category)&&
      (!currentFloor || (r.data.floor || "Main floor") === currentFloor) &&
      (String(r.data.name).toLowerCase().includes(needle) ||
        fields.some((f) =>
          String(f.ref ? byId(r.data[f.key])?.data.name : (r.data[f.key] ?? ""))
            .toLowerCase()
            .includes(needle),
        )),
  );
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / 20) - 1),
  );
  const open = (row?: Entry) => {
    clear();
    setEditing(row?.id ?? "");
    const initial: Data = {};
    for (const f of fields) {
      initial[f.key] =
        f.options?.[0] ?? (["bonus", "deduction"].includes(f.key) ? 0 : "");
    }
    if (id === "tables") initial.floor = currentFloor || "Main floor";
    if(id==="attendance")initial.date=period||localDay();
    if(id==="payroll")initial.month=period||localDay().slice(0,7);
    if(id==="employees"&&department&&!row)initial.department=department;
    if(food){
      initial.portion=1;
      initial.category=category;
      initial.saleUnit=byId(row?.data.stockId)?.data.unit||"pcs";
    }
    setDraft({ ...initial, ...row?.data,...(food&&row?.data.baseName?{name:row.data.baseName}:{}) });
  };
  const close = () => {
    if (!busy&&!processing) {
      setDraft(null);
      clear();
    }
  };
  const change = (key: string, value: string) => {
    const next = { ...draft, [key]: value };
   if(food&&key==="stockId"&&value&&next.saleUnit==="pcs"&&Number(next.portion)===1)next.saleUnit=byId(value)?.data.unit||"pcs";
    if (id === "payroll" && key === "employeeId")
      next.base = byId(value)?.data.salary ?? "";
    if (id === "recipes" && key === "stockId")
      next.unit = byId(value)?.data.unit ?? "";
    setDraft(next);
  };
  const submit = () =>
    run(async () => {
      const data: Data = {};
      for (const f of fields) {
        const raw = String(draft?.[f.key] ?? "").trim();
        if (!raw && !f.optional)
          throw new Error("Enter " + f.label.toLowerCase() + ".");
        if (f.ref && raw && !linked(f).some((r) => r.id === raw))
          throw new Error("Choose an existing " + f.label.toLowerCase() + ".");
        data[f.key] = numeric(f) ? Number(raw) : raw;
      }
      if(food){
        const measured=["kg","g","L","ml"].includes(data.saleUnit);
        if(!measured&&!Number.isSafeInteger(data.portion))throw Error("Use whole numbers for counted servings.");
        const unit=byId(data.stockId)?.data.unit;
        if(unit&&!(measured?unitsFor(unit).includes(data.saleUnit):unit==="pcs"))throw Error("Choose a stock item with a compatible unit.");
        data.baseName=data.name;
        data.name=data.baseName+(data.saleUnit==="pcs"&&data.portion===1?"":" · "+data.portion+" "+data.saleUnit);
        data.category=categories.find(c=>c.toLowerCase()===data.category.toLowerCase())||data.category;
      }
      if(id==="employees"&&data.staffCode&&rows.some(r=>r.id!==editing&&r.data.staffCode?.toLowerCase()===data.staffCode.toLowerCase()))throw Error("Staff ID already exists.");
      if(id==="attendance"){
        if(["Absent","Leave"].includes(data.status)&&(data.clockIn||data.clockOut))throw Error("Remove clock times for absence or leave.");
        if(data.clockOut&&(!data.clockIn||data.clockOut<=data.clockIn))throw Error("Enter a clock-in before clock-out for a same-day shift.");
        if(byId(data.employeeId)?.data.joined>data.date)throw Error("Date is before the employee's start date.");
      }
      if(id==="payroll"&&byId(data.employeeId)?.data.joined?.slice(0,7)>data.month)throw Error("Month is before the employee's start date.");
      const firstRef = fields.find((f) => f.ref);
      if (!data.name && firstRef)
        data.name = byId(data[firstRef.key])?.data.name;
      if (id === "recipes") data.name += " / " + byId(data.stockId)?.data.name;
      const unique: Record<string, string[]> = {
        menu: ["name", "category"],
        inventory: ["name"],
        tables: ["name", "floor"],
        recipes: ["itemId", "stockId"],
        attendance: ["employeeId", "date"],
        payroll: ["employeeId", "month"],
        students: ["code"],
        crm: ["email"],
      };
      if (
        rows.some(
          (r) =>
            r.id !== editing &&
            unique[id]?.every(
              (k) =>
                String(r.data[k]).toLowerCase() ===
                String(data[k]).toLowerCase(),
            ),
        )
      )
        throw new Error(
          "This " + noun + " already exists. Edit the existing entry instead.",
        );
      if (
        id === "menu" &&
        data.stockId &&
        records.some((r) => r.module === "recipes" && r.data.itemId === editing)
      )
        throw new Error("Remove the recipe before linking direct stock.");
      if (id === "inventory" && editing) {
        const item = byId(editing)!;
        if (item.data.unit !== data.unit)
          throw new Error("Stock units cannot be changed after creation.");
        if (getStock({ ...item, data }, records) < 0)
          throw new Error("This opening quantity would leave negative stock.");
      }
      if (id === "payroll") {
        data.amount = netPay(data.base,data.bonus,data.deduction);
        if (data.amount < 0) throw new Error("Deductions exceed gross salary.");
        if (data.amount >= 1_000_000_000) throw new Error("Net pay must be below Rs 1 billion.");
      }
      if (data.status === "Paid") {
        data.paidAt = new Date().toISOString();
        if (id === "fees") data.payment = "Paid";
      }
      if(id==="menu" && draft?.photo)data.photo=draft.photo;
      await save(id, data, editing || undefined);
      setDraft(null);
      setPage(0);
      setQuery("");
      setDepartment("");setPeriod("");setStatus("");
      setFloor("");
      setCategory("");
    });
  const discard = (row: Entry) =>
    run(async () => {
      if (
        records.some(
          (r) =>
            r.id !== row.id &&
            (Object.values(r.data).includes(row.id) ||
              r.data.requirements?.[row.id] ||
              r.data.lines?.some((l: Line) => l.itemId === row.id)),
        )
      )
        throw new Error(
          "This " +
            noun +
            " is linked to another record. Keep it for the transaction history.",
        );
      if (
        window.confirm("Delete " + row.data.name + "? This cannot be undone.")
      )
        await remove(row.id);
    });
  const extra: Record<string, string> = {
    inventory: "On hand",
    tables: "Availability",
    payroll: "Net pay",
    marketing: "Eligible contacts",
  };
  const cell = (row: Entry, f: Field) => {
    const value = row.data[f.key];
    if(food&&f.key==="name")return row.data.baseName||value;
    if(food&&f.key==="portion")return value??1;
    if(food&&f.key==="saleUnit")return value||byId(row.data.stockId)?.data.unit||"pcs";
    if (f.key === "floor") return value || "Main floor";
    if (f.ref)
      return (
        byId(value)?.data.name ||
        (id === "attendance" ? row.data.name : value ? "Missing link" : "None")
      );
    if (f.type === "money") return money(value);
    if (f.type === "textarea")
      return (
        <Action title="Message" trigger="Read message">
          {value}
        </Action>
      );
    if (id === "purchasing" && f.key === "quantity")
      return value + " " + byId(row.data.stockId)?.data.unit;
    return String(value ?? "");
  };
  return (
    <>
      {hr?<div className="hr-filter">
        <select aria-label="Department filter" value={department} onChange={e=>{setDepartment(e.target.value);setPage(0)}}><option value="">All departments</option>
        {[...new Set(records.filter(r=>r.module==="employees").map(r=>r.data.department).filter(Boolean))].sort().map(d=><option key={d}>{d}</option>)}</select>
        {id!=="employees"&&<>
        <input type={id==="attendance"?"date":"month"} aria-label="Filter period" value={period} onChange={e=>{setPeriod(e.target.value);setPage(0)}}/>
        <select aria-label="Status filter" value={status} onChange={e=>{setStatus(e.target.value);setPage(0)}}><option value="">All statuses</option>{fields.find(f=>f.key==="status")?.options?.map(s=><option key={s}>{s}</option>)}</select></>}
        <button type="button" onClick={()=>{setDepartment("");setPeriod("");setStatus("");setQuery("");setPage(0)}}>Reset</button>
        <strong>{filtered.length} records</strong>
      </div>:<p className="op-muted">{help}</p>}
      <div className="op-row op-between op-toolbar">
        <Finder
          value={query}
          onChange={(v) => {
            setQuery(v);
            setPage(0);
          }}
          label={"Search " + (id === "purchasing" ? "purchases" : noun + "s")}
        />
        {id === "tables" && rows.length > 0 && (
          <select
            aria-label="Filter by floor"
            className="op-filter"
            value={currentFloor}
            onChange={(e) => {
              setFloor(e.target.value);
              setPage(0);
            }}
          >
            <option value="">All floors</option>
            {floors.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        )}
        <div className="op-row">
          {food&&<select className="op-filter" aria-label="Menu category" value={category} onChange={e=>{setCategory(e.target.value);setPage(0)}}><option value="">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select>}
          {id === "menu" && rows.some((r) => r.data.status === "Available") && (
            <button onClick={() => setPreview(true)}>Preview menu</button>
          )}
          {!required && (
            <button className="op-primary" onClick={() => open()}>
              <Plus />
              Add {noun}
            </button>
          )}
        </div>
      </div>
      {required && (
        <p className="op-note">
          Add{" "}
          {required.ref === "menu"
            ? "a menu item without direct stock"
            : "a record in " + required.ref}{" "}
          first to create a {noun}.
        </p>
      )}
      {filtered.length === 0 ? (
        !required && (
          <div className="op-empty">
            <h3>{query || rows.length ? "No matches" : "No " + noun + "s yet"}</h3>
            <p>
              {query || rows.length ? "Check the spelling or clear the filters."
                : "Use Add " + noun + " to create your first entry."}
            </p>
          </div>
        )
      ) : (
        <div className="op-scroll">
          <table>
            <thead>
              <tr>
                {fields.map((f) => (
                  <th key={f.key}>{f.label}</th>
                ))}
                {extra[id] && <th>{extra[id]}</th>}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered
                .slice(currentPage * 20, currentPage * 20 + 20)
                .map((row) => {
                  const locked =
                    ["fees", "payroll", "purchasing"].includes(id) &&
                    ["Paid", "Received"].includes(row.data.status);
                  const balance =
                    id === "inventory" ? getStock(row, records) : 0;
                  return (
                    <tr key={row.id}>
                      {fields.map((f) => (
                        <td key={f.key} data-label={f.label}>
                          {id==="menu"&&f.key==="name"&&row.data.photo?.src&&<img className="dish-admin-thumb" alt="" src={row.data.photo.src}/>}
                          {cell(row, f)}
                        </td>
                      ))}
                      {id === "inventory" && (
                        <td
                          data-label={extra[id]}
                          className={
                            balance <= row.data.threshold ? "op-low" : ""
                          }
                        >
                          {balance} {row.data.unit}
                          {balance <= row.data.threshold ? " · Low" : ""}
                        </td>
                      )}
                      {id === "tables" && (
                        <td data-label={extra[id]}>
                          {active(row.id) ? "Occupied" : "Free"}
                        </td>
                      )}
                      {id === "payroll" && (
                        <td data-label={extra[id]}>{money(row.data.amount)}</td>
                      )}
                      {id === "marketing" && (
                        <td data-label={extra[id]}>
                          {audience(row, records).length}
                        </td>
                      )}
                      <td>
                        <div className="op-row op-tools">
                          {id==="tables"&&restaurantOwner&&<button type="button" onClick={()=>setQr(row)}>Show QR</button>}
                          {["fees", "payroll"].includes(id) && (
                            <button
                              aria-label={"Print " + row.data.name}
                              onClick={() => print(row)}
                            >
                              <Printer />
                            </button>
                          )}
                          {id === "marketing" &&
                            audience(row, records).length > 0 && (
                              <button
                                onClick={() => downloadAudience(row, records)}
                              >
                                Export emails
                              </button>
                            )}
                          {locked && id === "purchasing" && (
                            <small>Posted</small>
                          )}
                          {!locked && (
                            <button
                              aria-label={"Edit " + row.data.name}
                              onClick={() => open(row)}
                            >
                              <Pencil />
                            </button>
                          )}
                          {!locked && !readOnlyDelete && (
                            <button
                              disabled={busy}
                              aria-label={"Delete " + row.data.name}
                              onClick={() => discard(row)}
                            >
                              <Trash2 />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > 20 && (
        <div className="op-row op-toolbar">
          <button
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous
          </button>
          Page {currentPage + 1} of {Math.ceil(filtered.length / 20)}
          <button
            disabled={(currentPage + 1) * 20 >= filtered.length}
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </button>
        </div>
      )}
      {id === "expenses" && filtered.length > 0 && (
        <p className="op-note">
          Total for matching expenses{" "}
          <b>
            {money(filtered.reduce((n, r) => n + Number(r.data.amount), 0))}
          </b>
        </p>
      )}
      {preview && (
        <Dialog close={() => setPreview(false)} title="Menu preview">
          <div className="op-document">
            <h2>{business}</h2>
            {Array.from(
              new Set(
                rows
                  .filter((r) => r.data.status === "Available")
                  .map((r) => r.data.category),
              ),
            ).map((category) => (
              <div key={category}>
                <h3>{category}</h3>
                {rows
                  .filter(
                    (r) =>
                      r.data.status === "Available" &&
                      r.data.category === category,
                  )
                  .map((r) => (
                    <div className="op-row op-between" key={r.id}>
                      <span>{r.data.name}</span>
                      <b>{money(r.data.price)}</b>
                    </div>
                  ))}
              </div>
            ))}
          </div>
          <button className="op-primary" onClick={() => window.print()}>
            <Printer />
            Print menu
          </button>
        </Dialog>
      )}
      {qr&&restaurantOwner&&<Dialog title={qr.data.name+" · Menu QR"} close={()=>setQr(undefined)}>
        <TableCode b={restaurantOwner} table={qr} rows={records}/>
      </Dialog>}
      {draft && (
        <Dialog title={(editing ? "Edit " : "Add ") + noun} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if(!processing)void submit();
            }}
          >
            {id==="menu"&&dishPhotos&&<Photo value={draft.photo} pending={setProcessing} change={photo=>setDraft(prev=>prev&&({...prev,photo}))}/>}
            {food&&<p style={{gridColumn:"1 / -1"}}>Set the price for one serving, such as 250 ml or 0.5 kg. Add another size as a separate item. Use direct stock for a single ingredient or a recipe for a prepared dish.</p>}
            {fields.map((f) => {
              const options =
                f.key === "unit" && id === "recipes"
                  ? unitsFor(byId(draft.stockId)?.data.unit).filter(Boolean)
                  : f.options;
              const props = {
                value: draft[f.key],
                required: !f.optional,
                onChange: (e: { target: { value: string } }) =>
                  change(f.key, e.target.value),
              };
              return (
                <label key={f.key}>
                  {f.label}
                  {f.optional ? " (optional)" : ""}
                  {id === "purchasing" && f.key === "quantity" && draft.stockId
                    ? " in " + byId(draft.stockId)?.data.unit
                    : ""}
                  {food&&f.key==="category"?<><input {...props} list="dish-categories" placeholder="Choose or type a category" maxLength={120}/><datalist id="dish-categories">{categories.map(c=><option key={c} value={c}/>)}</datalist></>:f.ref ? (
                    <select {...props}>
                      <option value="">
                        {f.optional
                          ? "None"
                          : "Select " + f.label.toLowerCase()}
                      </option>
                      {linked(f).map((r) => (
                        <option value={r.id} key={r.id}>
                          {r.data.name}{" "}
                          {r.data.staffCode || r.data.code ||
                            r.data.role ||
                            r.data.category ||
                            r.data.unit}
                        </option>
                      ))}
                    </select>
                  ) : options ? (
                    <select
                      {...props}
                      disabled={
                        !!editing && id === "inventory" && f.key === "unit"
                      }
                    >
                      {!options.length && (
                        <option value="">Choose an ingredient first</option>
                      )}
                      {options.map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  ) : f.type === "textarea" ? (
                    <textarea rows={4} maxLength={3000} {...props} />
                  ) : numeric(f) ? (
                    <input
                      {...props}
                      type="number"
                      max="999999999"
                      min={
                        f.type === "integer"
                          ? 1
                          : f.type === "positive"
                            ? 0.000001
                            : 0
                      }
                      step={
                        f.type === "integer"
                          ? 1
                          : f.type === "money"
                            ? 0.01
                            : 0.000001
                      }
                    />
                  ) : (
                    <input {...props} type={f.type || "text"} maxLength={120} />
                  )}
                </label>
              );
            })}
            {id==="payroll"&&modules.includes("attendance")&&draft.employeeId&&draft.month&&<p className="op-note" style={{gridColumn:"1 / -1"}}>{attendanceSummary(records,draft.employeeId,draft.month)}. Enter deductions manually.</p>}
            {id === "payroll" && (
              <p>
                Net pay{" "}
                <b>{money(netPay(+draft.base,+draft.bonus,+draft.deduction))}</b>
              </p>
            )}
            {["Paid", "Received"].includes(draft.status) && (
              <p className="op-note">This will lock the entry after saving.</p>
            )}
            {error && (
              <p className="op-danger" role="alert">
                {error}
              </p>
            )}
            <div className="op-row">
              <button disabled={busy||processing} className="op-primary">
                {busy ? "Saving…" : "Save " + noun}
              </button>
              <button type="button" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
function numeric(f: Field) {
  return ["integer", "positive", "money", "count"].includes(f.type ?? "");
}

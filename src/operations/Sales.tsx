import { useState } from "react";
import { Minus, Plus, Printer,Utensils } from "lucide-react";
import { Dialog, Finder, type Tools } from "./Operations";
import { SlipRegister } from "./Slips";
import {
  checkStock,
  money,
  requirements,
  type Entry,
  type Line,
} from "./model";

const closed = (row: Entry) =>
  ["Completed", "Cancelled"].includes(row.data.status);
const methods = ["Cash", "Card", "Bank transfer"];
const stations = ["Kitchen", "Bar", "Grill", "Dessert"];
const priorities = ["Normal", "Rush", "VIP"];
const stationOf = (row: Entry) => String(row.data.kitchen_station || "KITCHEN");
const priorityOf = (row: Entry) =>
  priorities.find((p) => p.toUpperCase() === row.data.priority) || "Normal";

export function Sales({
  restaurantMenu,
  moduleId: id,
  modules,
  records,
  save,
  run,
  busy,
  error,
  clear,
  print,
}: Tools) {
  const [query, setQuery] = useState("");
  const [category,setCategory]=useState("");
  const [cart, setCart] = useState<Line[]>([]);
  const [tableId, setTable] = useState("");
  const [note, setNote] = useState("");
  const [station, setStation] = useState(id === "kitchen" ? "" : "KITCHEN");
  const [priority, setPriority] = useState("NORMAL");
  const [stage, setStage] = useState("");
  const [collect, setCollect] = useState<Entry | "manual" | null>(null);
  const [history, setHistory] = useState(false);
  const billing = id === "billing",
    kitchen = id === "kitchen";
  const orders = records.filter((r) => r.module === "orders");
  const tables = records.filter(
    (r) =>
      r.module === "tables" &&
      !orders.some((o) => o.data.tableId === r.id && !closed(o)),
  );
  const catalog = records.filter(
    (r) => r.module === "menu" && r.data.status === "Available",
  );
  const categories=[...new Set(catalog.map(r=>String(r.data.category||"Other")))].sort();
  const results = catalog.filter((r) =>
    (!category||!categories.includes(category)||(r.data.category||"Other")===category)&&
    (r.data.name + " " + r.data.category)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const total =
    cart.reduce((n, l) => n + Math.round(l.price * 100) * l.qty, 0) / 100;
  const docs = billing
    ? records.filter(
        (r) =>
          ["fees", "billing"].includes(r.module) ||
          (r.module === "orders" &&
            ["Ready", "Completed"].includes(r.data.status)),
      )
    : orders;
  const tickets = docs
    .filter((r) =>
      kitchen
        ? (!station || stationOf(r) === station) &&
          (stage
            ? r.data.status === stage
            : ["Queued", "Preparing"].includes(r.data.status))
        : (billing
            ? Boolean(r.data.payment || r.data.status === "Paid")
            : closed(r)) === history,
    )
    .sort(
      (a, b) =>
        (kitchen &&
          priorities.indexOf(priorityOf(b)) -
            priorities.indexOf(priorityOf(a))) ||
        (history ? -1 : 1) * a.created_at.localeCompare(b.created_at),
    );
  const change = (line: Line, by: number) => {
    setCart((old) =>
      old.some((l) => l.itemId === line.itemId)
        ? old
            .map((l) =>
              l.itemId === line.itemId ? { ...l, qty: l.qty + by } : l,
            )
            .filter((l) => l.qty > 0)
        : [...old, line],
    );
  };
  const place = () =>
    run(async () => {
      if (!cart.length) return;
      const table = tables.find((t) => t.id === tableId);
      if (tableId && !table)
        throw new Error("This table is occupied. Select a free table.");
      const needs = requirements(cart, records, modules.includes("recipes"));
      checkStock(needs, records);
      const queue = modules.includes("kitchen");
      const name = "Order " + crypto.randomUUID().slice(0, 8).toUpperCase();
      await save("orders", {
        name,
        total,
        lines: cart,
        note: note.trim(),
        tableId,
        table: table
          ? table.data.name + " · " + (table.data.floor || "Main floor")
          : "Counter",
        requirements: needs,
        ...(queue ? { priority, kitchen_station: station } : {}),
        status: queue ? "Queued" : "Ready",
        ...(!queue ? { consumption: needs } : {}),
      });
      setCart([]);
      setNote("");
      setTable("");
      setHistory(false);
      setPriority("NORMAL");
      setStation("KITCHEN");
    });
  const progress = (row: Entry, status: string) =>
    run(async () => {
      const updated = { ...row.data, status };
      if (status === "Preparing") {
        checkStock(row.data.requirements, records);
        Object.assign(updated, { consumption: row.data.requirements });
      }
      if (
        status === "Cancelled" &&
        !window.confirm(
          "Cancel this ticket? Any stock already used will remain deducted.",
        )
      )
        return;
      await save(row.module, updated, row.id);
    });
  const refund = (row: Entry) =>
    run(async () => {
      if (
        window.confirm(
          "Record a full refund? Return the funds separately. Stock will stay unchanged.",
        )
      ) {
        await save(
          row.module,
          {
            ...row.data,
            payment: "Refunded",
            refundedAt: new Date().toISOString(),
          },
          row.id,
        );
      }
    });
  const pay = (form: FormData) =>
    run(async () => {
      const payment = {
        method: form.get("method"),
        payment: "Paid",
        paidAt: new Date().toISOString(),
      };
      if (collect === "manual") {
        const name = String(form.get("name")).trim();
        if (!name) throw new Error("Enter the payment description.");
        await save("billing", {
          name,
          amount: Number(form.get("amount")),
          ...payment,
        });
      } else if (collect) {
        await save(
          collect.module,
          {
            ...collect.data,
            ...payment,
            status: collect.module === "fees" ? "Paid" : "Completed",
          },
          collect.id,
        );
      }
      setCollect(null);
      setHistory(true);
    });
  const begin = (row: Entry | "manual") => {
    clear();
    setCollect(row);
  };
  return (
    <>
      {id === "orders" && (
        <div className="op-pos">
          <div className={restaurantMenu?"dish-picker":undefined}>
            <Finder
              value={query}
              label="Find by item or category"
              onChange={setQuery}
            />
            {restaurantMenu&&<div className="dish-filters">{["",...categories].map(c=><button key={c} aria-pressed={c===(categories.includes(category)?category:"")} onClick={()=>setCategory(c)}>{c||"All dishes"} <small>{c?catalog.filter(r=>(r.data.category||"Other")===c).length:catalog.length}</small></button>)}</div>}
            {!results.length ? (
              <p className="op-empty">
                {catalog.length
                  ? "No matching items. Clear your search."
                  : "Add an available item in Menu & products to take orders."}
              </p>
            ) : (
              <div className="op-products">
                {results.map(({ id: key, data }) => (
                  <button
                    key={key}
                    onClick={() =>
                      change(
                        {
                          itemId: key,
                          name: data.name,
                          price: Number(data.price),
                          qty: 1,
                        },
                        1,
                      )
                    }
                  >
                    {restaurantMenu&&<div className="dish-cover">
                      {data.photo?.src?<img src={data.photo.src} alt="" loading="lazy"/>:<Utensils size={30}/>}
                      {cart.some(l=>l.itemId===key)&&<strong>{cart.find(l=>l.itemId===key)?.qty} in order</strong>}
                    </div>}
                    <small>{data.category}</small>
                    <b>{data.baseName||data.name}</b>
                    {restaurantMenu&&<small>{data.saleUnit?data.portion+" "+data.saleUnit:"1 serving"}</small>}
                    <span>
                      {money(data.price)} <Plus />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="op-cart">
            <div className="op-row op-between">
              <h3>New order</h3>
              {cart.length > 0 && (
                <button onClick={() => setCart([])}>Clear</button>
              )}
            </div>
            {modules.includes("tables") && (
              <select
                aria-label="Table"
                value={tableId}
                onChange={(e) => setTable(e.target.value)}
              >
                <option value="">Counter / takeaway</option>
                {tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.data.name} · {t.data.floor || "Main floor"}
                  </option>
                ))}
              </select>
            )}
            {modules.includes("kitchen") && (
              <div className="op-routing">
                <label>
                  Station
                  <select
                    aria-label="Station"
                    value={station}
                    onChange={(e) => setStation(e.target.value)}
                  >
                    {stations.map((s) => (
                      <option key={s} value={s.toUpperCase()}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Priority
                  <select
                    aria-label="Priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  >
                    {priorities.map((p) => (
                      <option key={p} value={p.toUpperCase()}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {!cart.length && <p>Select a product to add it here.</p>}
            {cart.map((l) => (
              <div className="op-row op-between" key={l.itemId}>
                <div>
                  {restaurantMenu&&catalog.find(r=>r.id===l.itemId)?.data.photo?.src&&<img className="dish-admin-thumb" src={catalog.find(r=>r.id===l.itemId)?.data.photo.src} alt=""/>}{l.name}
                  <small>{money(l.qty * l.price)}</small>
                </div>
                <div className="op-row">
                  <button
                    aria-label={"Remove one " + l.name}
                    onClick={() => change(l, -1)}
                  >
                    <Minus />
                  </button>
                  {l.qty}
                  <button
                    aria-label={"Add one " + l.name}
                    onClick={() => change(l, 1)}
                  >
                    <Plus />
                  </button>
                </div>
              </div>
            ))}
            <input
              aria-label="Order note"
              placeholder="Order note (optional)"
              maxLength={180}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="op-row op-between">
              <b>Total</b>
              <strong>{money(total)}</strong>
            </div>
            <button
              disabled={busy || !cart.length}
              className="op-primary"
              onClick={place}
            >
              {modules.includes("kitchen") ? "Send to kitchen" : "Place order"}
            </button>
          </div>
        </div>
      )}
      {restaurantMenu && billing ? (
        <SlipRegister {...{tickets,history,setHistory,begin,busy,print,refund}} />
      ) : restaurantMenu && id==="orders" ? (
        <OrderRegister {...{tickets,history,setHistory,begin,busy,print,progress,records}} billing={modules.includes("billing")} />
      ) : <>
      <div className="op-row op-between op-toolbar">
        {kitchen ? (
          <>
            <h3>Preparation queue</h3>
            <div className="op-row">
              <select
                className="op-filter"
                aria-label="Filter by station"
                value={station}
                onChange={(e) => setStation(e.target.value)}
              >
                <option value="">All stations</option>
                {stations.map((s) => (
                  <option key={s} value={s.toUpperCase()}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                className="op-filter"
                aria-label="Filter by ticket status"
                value={stage}
                onChange={(e) => setStage(e.target.value)}
              >
                <option value="">Active tickets</option>
                <option>Queued</option>
                <option>Preparing</option>
                <option>Ready</option>
                <option>Completed</option>
                <option>Cancelled</option>
              </select>
            </div>
          </>
        ) : (
          <div className="op-row">
            <button aria-pressed={!history} onClick={() => setHistory(false)}>
              {billing ? "To collect" : "Open orders"}
            </button>
            <button aria-pressed={history} onClick={() => setHistory(true)}>
              {billing ? "Receipts" : "History"}
            </button>
          </div>
        )}
        {billing && (
          <button className="op-primary" onClick={() => begin("manual")}>
            <Plus />
            New receipt
          </button>
        )}
      </div>
      {!tickets.length && (
        <p className="op-empty">
          {kitchen
            ? station || stage
              ? "No tickets match these filters. Check another station or status."
              : "No tickets waiting. Send an order from Orders & POS."
            : history
              ? "Completed transactions will appear here."
              : billing
                ? "No payments due. Create a receipt to record a direct payment."
                : "Open orders appear here after checkout."}
        </p>
      )}
      <div className={kitchen ? "op-kitchen" : "op-list"}>
        {tickets.map((row) => {
          const { data: d } = row;
          return (
            <article key={row.id} className="op-ticket">
              <div>
                <small>
                  {new Date(row.created_at).toLocaleString()}{" "}
                  {d.table && " · " + d.table}
                </small>
                <h3>{d.name}</h3>
                {d.kitchen_station && !billing && (
                  <p className="op-routing-label">
                    {stations.find((s) => s.toUpperCase() === stationOf(row))} ·{" "}
                    <b className={priorityOf(row) === "Normal" ? "" : "op-low"}>
                      {priorityOf(row)}
                    </b>
                  </p>
                )}
                {d.lines?.map((l: Line) => (
                  <div key={l.itemId}>
                    <b>{l.qty} ×</b> {l.name}
                  </div>
                ))}
                {d.note && <p className="op-note">{d.note}</p>}
                {d.description && <p>{d.description}</p>}
              </div>
              <div className="op-actions">
                <div className="op-row">
                  <b>{d.payment || d.status}</b>
                  {!kitchen && <strong>{money(d.total ?? d.amount)}</strong>}
                </div>
                <div className="op-row">
                  {kitchen && ["Queued", "Preparing"].includes(d.status) && (
                    <button
                      disabled={busy}
                      className="op-primary"
                      onClick={() =>
                        progress(
                          row,
                          d.status === "Queued" ? "Preparing" : "Ready",
                        )
                      }
                    >
                      {d.status === "Queued" ? "Start preparing" : "Mark ready"}
                    </button>
                  )}
                  {id === "orders" && !closed(row) && (
                    <button
                      disabled={busy}
                      onClick={() => progress(row, "Cancelled")}
                    >
                      Cancel
                    </button>
                  )}
                  {id === "orders" &&
                    d.status === "Ready" &&
                    !modules.includes("billing") && (
                      <button
                        disabled={busy}
                        className="op-primary"
                        onClick={() => progress(row, "Completed")}
                      >
                        Complete
                      </button>
                    )}
                  {((billing && !history) ||
                    (id === "orders" &&
                      d.status === "Ready" &&
                      modules.includes("billing"))) && (
                    <button
                      className="op-primary"
                      disabled={busy}
                      onClick={() => begin(row)}
                    >
                      Record payment
                    </button>
                  )}
                  {billing && d.payment === "Paid" && row.module !== "fees" && (
                    <button disabled={busy} onClick={() => refund(row)}>
                      Record refund
                    </button>
                  )}
                  {!kitchen &&
                    modules.includes("billing") &&
                    (d.payment || d.status === "Paid") && (
                      <button onClick={() => print(row)}>
                        <Printer />
                        Receipt
                      </button>
                    )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      </>}
      {collect && (
        <Dialog
          title={collect === "manual" ? "New receipt" : "Record payment"}
          close={() => {
            if (!busy) {
              clear();
              setCollect(null);
            }
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void pay(new FormData(e.currentTarget));
            }}
          >
            {collect === "manual" ? (
              <>
                <label>
                  Description
                  <input required name="name" maxLength={120} />
                </label>
                <label>
                  Amount (Rs)
                  <input
                    required
                    name="amount"
                    type="number"
                    min="0.01"
                    max="999999999"
                    step="0.01"
                  />
                </label>
              </>
            ) : (
              <h3>
                {collect.data.name} ·{" "}
                {money(collect.data.total ?? collect.data.amount)}
              </h3>
            )}
            <label>
              Payment method
              <select name="method">
                {methods.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <p>
              Confirm only after receiving the funds. This records the payment
              without charging a card.
            </p>
            {error && (
              <p className="op-danger" role="alert">
                {error}
              </p>
            )}
            <button className="op-primary" disabled={busy}>
              {busy ? "Saving…" : "Confirm payment"}
            </button>
          </form>
        </Dialog>
      )}
    </>
  );
}

function OrderRegister({tickets,history,setHistory,begin,busy,print,progress,records,billing}:{
  tickets:Entry[];history:boolean;setHistory:(value:boolean)=>void;begin:(row:Entry)=>void;
  busy:boolean;print:(row:Entry)=>void;progress:(row:Entry,status:string)=>void;records:Entry[];billing:boolean
}){
  const [search,setSearch]=useState("");
  const [state,setState]=useState("");
  const [page,setPage]=useState(0);
  function select(past:boolean){setHistory(past);setSearch("");setState("");setPage(0)}
  const query=search.trim().toLowerCase();
  const matches=tickets.filter(({id,data:d})=>
    (!state||d.status===state)&&(!query||[id,d.name,d.table,d.customer,d.note,d.kitchen_station,...(d.lines||[]).map((l:Line)=>l.name)].join(" ").toLowerCase().includes(query)));
  const limit=20;
  const current=Math.min(page,Math.max(0,Math.ceil(matches.length/limit)-1));
  const images=new Map(records.filter(r=>r.module==="menu"&&r.data.photo?.src).map(r=>[r.id,r.data.photo.src]));
  const columns=["Order","Date","Time","Table","Floor","Guest","Dish","Qty","Rate","Station","Priority","Notes","Status","Payment","Method","Total","Actions"];
  return <section className="order-register">
    <div className="op-row op-between">
      <div className="op-row">
        <button aria-pressed={!history} onClick={()=>select(false)}>Open orders</button>
        <button aria-pressed={history} onClick={()=>select(true)}>History</button>
      </div>
      <div className="op-row">
        <Finder value={search} label="Order, table, guest or dish" onChange={v=>{setSearch(v);setPage(0)}}/>
        <select aria-label="Order status" value={state} onChange={e=>{setState(e.target.value);setPage(0)}}>
          <option value="">All statuses</option>
          {(history?["Completed","Cancelled"]:["Queued","Preparing","Ready"]).map(s=><option key={s}>{s}</option>)}
        </select>
        <button onClick={()=>select(history)}>Reset</button>
      </div>
    </div>
    <div className="op-scroll">
      <table aria-label={history?"Order history":"Open orders"}>
        <thead><tr>{columns.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
        {matches.slice(current*limit,(current+1)*limit).map(row=>{
          const d=row.data, date=new Date(row.created_at);
          const [table,...floor]=String(d.table||"Counter").split(" · ");
          const lines:(Line|null)[]=d.lines?.length?d.lines:[null];
          const span=lines.length;
          return <tbody key={row.id}>{lines.map((l,i)=><tr key={i}>
            {!i&&<>
              <td rowSpan={span}>{d.name}</td>
              <td rowSpan={span}>{date.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"2-digit"})}</td>
              <td rowSpan={span}>{date.toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit"})}</td>
              <td rowSpan={span}>{table}</td><td rowSpan={span}>{floor.join(" · ")||"—"}</td><td rowSpan={span}>{d.customer||"—"}</td>
            </>}
            <td className="order-dish">{l&&images.has(l.itemId)&&<img src={images.get(l.itemId)} loading="lazy" alt=""/>}{l?.name||"—"}</td>
            <td>{l?.qty??"—"}</td><td>{l?money(l.price):"—"}</td>
            {!i&&<>
              <td rowSpan={span}>{d.kitchen_station||"—"}</td>
              <td rowSpan={span}>{d.priority?priorityOf(row):"—"}</td>
              <td rowSpan={span} className="order-note">{d.note||d.description||"—"}</td>
              <td rowSpan={span}><b data-status={d.status}>{d.status}</b></td>
              <td rowSpan={span}>{d.payment||(closed(row)?"—":"Unpaid")}</td>
              <td rowSpan={span}>{d.method||"—"}</td>
              <td rowSpan={span}><strong>{money(d.total??d.amount)}</strong></td>
              <td rowSpan={span} className="order-controls">
                <div className="op-row">
                  {d.status==="Ready"&&<button disabled={busy} className="op-primary" onClick={()=>billing?begin(row):progress(row,"Completed")}>{billing?"Record payment":"Complete"}</button>}
                  {!closed(row)&&<button disabled={busy} onClick={()=>progress(row,"Cancelled")}>Cancel</button>}
                  {billing&&d.payment?<button onClick={()=>print(row)}><Printer/> Receipt</button>:closed(row)?"—":null}
                </div>
              </td>
            </>}
          </tr>)}</tbody>
        })}
      </table>
      {!matches.length&&<p>{tickets.length?"No matches. Reset filters.":history?"No completed or cancelled orders.":"No open orders."}</p>}
    </div>
    <div className="op-row op-between">
      <small>{matches.length?current*limit+1:0}–{Math.min(matches.length,(current+1)*limit)} of {matches.length} orders</small>
      {matches.length>limit&&<div className="op-row"><button disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><button disabled={(current+1)*limit>=matches.length} onClick={()=>setPage(current+1)}>Next</button></div>}
    </div>
  </section>;
}

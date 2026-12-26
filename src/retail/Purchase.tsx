import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Pencil,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { Popup } from "../Popup";
import { money, round, type Entry, type Data } from "../operations/model";
import "./Purchase.css";

type Product = Entry & { menuId?: string; onHand: number };
type Props = {
  ctx: any;
  products: Product[];
  suppliers: Entry[];
  receipts: Entry[];
  returns: Entry[];
  open: (title: string, data: Data) => void;
  remaining: (row: Entry) => number;
};
const date = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
const cents = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.trim().toLowerCase();
const empty = () => ({
  stockId: "",
  packs: 0,
  units: 0,
  bonus: 0,
  unitCost: 0,
  price: 0,
  wholesalePrice: 0,
  disc: 0,
  packSize: 1,
  product: "",
  menuId: "",
});
type Line = ReturnType<typeof empty>;
const qty = (l: Line) => round(l.packs * l.packSize + l.units + l.bonus);
const net = (l: Line) =>
  cents((qty(l) - l.bonus) * l.unitCost * (1 - l.disc / 100));
const amount = (rows: Data[]) =>
  cents(rows.reduce((sum, r) => sum + r.amount, 0));
const initialNo = (records: Entry[]) =>
  String(
    records.reduce(
      (n, r) =>
        /^\d{1,12}$/.test(r.data.invoice) ? Math.max(n, +r.data.invoice) : n,
      0,
    ) + 1,
  );
export default function Purchase({
  ctx,
  products,
  suppliers,
  receipts,
  returns,
  remaining,
  open,
}: Props) {
  const [invoice, setInvoice] = useState(() => initialNo(receipts)),
    [party, choose] = useState(""),
    [day, changeDay] = useState(date),
    [mode, setMode] = useState("Credit");
  const [lines, list] = useState<Line[]>([]),
    [line, update] = useState(empty),
    [editing, edit] = useState(-1),
    [query, search] = useState(""),
    [expanded, expand] = useState(true),
    [more, toggle] = useState(false),
    [sync, setSync] = useState(true);
  const [discount, setDiscount] = useState("0"),
    [absolute, setAbsolute] = useState(false),
    [freight, ship] = useState(0),
    [partial, pay] = useState(0);
  const [modal, show] = useState(""),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [notice, notify] = useState(""),
    [filter, historySearch] = useState(""),
    [filterDate, setDate] = useState(""),
    [find, lookup] = useState(""),
    [printRows, preview] = useState<Data[]>([]);
  const field = useRef<HTMLInputElement>(null);
  const [cursor,highlight]=useState(0);
  const finder=useRef<HTMLInputElement>(null);
  const activeRow=useRef<HTMLTableRowElement>(null);
  useEffect(()=>{if(modal==="Products")finder.current?.focus()},[modal]);
  useEffect(()=>{activeRow.current?.scrollIntoView({block:"nearest"})},[cursor]);
  const [group, filterBy] = useState(""),
    [inStock, available] = useState(false);
  const current = products.find((p) => p.id === line.stockId);
  const supplier = suppliers.find((p) => p.id === party);
  const gross = cents(lines.reduce((n, l) => n + net(l), 0));
  const rebate = cents(
    absolute ? Number(discount) : (gross * Number(discount)) / 100,
  );
  const payable = cents(gross - rebate + freight);
  const paid = mode === "Cash" ? payable : mode === "Partial" ? partial : 0;
  const rows = () => {
    let accumulated = 0,
      allocated = 0,
      remainder = paid;
    return lines.map((l, i) => {
      accumulated = cents(accumulated + net(l));
      const target = gross ? cents((rebate * accumulated) / gross) : 0;
      const vendorDiscount = cents(target - allocated);
      allocated = target;
      const charge = i === 0 ? freight : 0,
        quantity = qty(l);
      const discount = cents(
        cents(quantity * l.unitCost) - net(l) + vendorDiscount,
      );
      const amount = cents(quantity * l.unitCost - discount + charge);
      const payment = Math.min(remainder, amount);
      remainder = cents(remainder - payment);
      return {
        ...l,
        quantity,
        discount,
        amount,
        paid: payment,
        freight: charge,
        vendorDiscount,
        partyId: party,
        supplier: supplier?.data.name || "",
        invoice: invoice.trim(),
        date: day,
        status: "Received",
        paymentMode: mode,
        name: l.product + " · " + invoice.trim(),
      };
    });
  };
  function resetLine() {
    edit(-1);
    update(empty());
    search("");
    toggle(false);
    fail("");
  }
  function clear(number = initialNo(receipts)) {
    list([]);
    resetLine();
    setInvoice(number);
    choose("");
    changeDay(date());
    setMode("Credit");
    setDiscount("0");
    setAbsolute(false);
    ship(0);
    pay(0);
    show("");
    notify("");
  }
  function catalog() {
    highlight(0);
    lookup(query);
    filterBy("");
    available(false);
    show("Products");
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "F1" && !busy && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        e.stopPropagation();
        catalog();
      }
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [query, busy]);
  function select(p: Product) {
    const d = p.data;
    update({
      ...empty(),
      stockId: p.id,
      menuId: p.menuId || "",
      price: +d.price || 0,
      wholesalePrice: +d.wholesalePrice || +d.price || 0,
      unitCost: +d.cost || 0,
      product: d.name,
      packSize: Math.max(1, Number(d.packSize) || 1),
      units: Number(d.packSize) > 1 ? 0 : 1,
    });
    search(d.name);
    expand(true);
    fail("");
    show("");
  }
  function type(value: string) {
    search(value);
    const match = products.find((p) =>
      [p.data.name, p.data.sku, p.data.barcode].some(
        (v) => v && norm(v) === norm(value),
      ),
    );
    if (match) select(match);
    else if (line.stockId) update(empty());
  }
  function add(e: FormEvent) {
    e.preventDefault();
    notify("");
    if (!current) return fail("Choose a product from the catalog.");
    if (!(qty(line) > 0) || line.disc > 100 || net(line) < 0)
      return fail("Enter a quantity and a discount between 0 and 100%.");
    if (lines.some((l, i) => l.stockId === line.stockId && i !== editing))
      return fail(
        "This product is already on the voucher. Edit its quantity in the table.",
      );
    list(
      editing < 0
        ? [...lines, line]
        : lines.map((l, i) => (i === editing ? line : l)),
    );
    resetLine();
    field.current?.focus();
  }
  async function save() {
    if (busy) return;
    fail("");
    notify("");
    if (!invoice.trim() || !supplier || !day || !lines.length)
      return fail(
        "Enter a voucher number, supplier, date and at least one item.",
      );
    if (line.stockId || query)
      return fail("Add the current item or clear its fields first.");
    if (
      !Number.isFinite(payable) ||
      +discount < 0 ||
      rebate > gross ||
      (!absolute && +discount > 100) ||
      paid < 0 ||
      paid > payable ||
      freight < 0
    )
      return fail("Review discount, freight and payment.");
    if (
      receipts.some(
        (r) =>
          r.data.partyId === party &&
          norm(String(r.data.invoice)) === norm(invoice),
      )
    )
      return fail(
        "This supplier already has a purchase with that voucher number.",
      );
    if (sync && lines.some((l) => !l.menuId))
      return fail(
        "Link each item to a sales price under Products or turn off catalog updates.",
      );
    lock(true);
    try {
      const entries = rows();
      await ctx.save("retailPurchase", { rows: entries, updatePrices: sync });
      clear(
        String(
          Math.max(
            +initialNo(receipts),
            /^\d{1,12}$/.test(invoice) ? +invoice + 1 : 1,
          ),
        ),
      );
      preview(entries.map((row) => ({ ...row, posted: true })));
      notify("Voucher #" + invoice + " saved. Stock received.");
    } catch (error) {
      fail(error instanceof Error ? error.message : "Could not save voucher.");
    } finally {
      lock(false);
    }
  }
  const ledger = new Map<string, Entry[]>();
  for (const r of [...receipts, ...returns]) {
    const key = r.data.voucher || r.id;
    const group = ledger.get(key) || [];
    group.push(r);
    ledger.set(key, group);
  }
  const history = Array.from(ledger.values())
    .filter(
      (batch) =>
        (!filterDate || batch[0].data.date === filterDate) &&
        batch.some((r) =>
          norm(
            [r.data.invoice, r.data.supplier, r.data.name].join(" "),
          ).includes(norm(filter)),
        ),
    )
    .sort((a, b) => b[0].created_at.localeCompare(a[0].created_at));
  const matches = products.filter(
    (p) =>
      (!group || p.data.category === group) &&
      (!inStock || p.onHand > 0) &&
      norm(
        [
          p.data.sku,
          p.data.name,
          p.data.category,
          p.data.alias,
          p.data.barcode,
          p.data.location,
        ].join(" "),
      ).includes(norm(find)),
  );
  function print(data: Data[]) {
    preview(data);
    show("Print purchase voucher");
  }
  function num(
    label: string,
    k:
      | "packs"
      | "units"
      | "bonus"
      | "unitCost"
      | "wholesalePrice"
      | "price"
      | "disc",
  ) {
    return (
      <label>
        {label}
        <input
          type="number"
          min="0"
          max={k === "disc" ? 100 : undefined}
          step={
            k === "packs" ? 1 : k === "units" || k === "bonus" ? 0.000001 : 0.01
          }
          value={line[k] || ""}
          placeholder="0"
          onChange={(e) => update({ ...line, [k]: Number(e.target.value) })}
        />
      </label>
    );
  }
  return (
    <div className="pv">
      <div className="pv-tools">
        <label>
          <CalendarDays size={14} />
          Date
          <input
            type="date"
            value={filterDate}
            onChange={(e) => {
              setDate(e.target.value);
              show("Purchase history");
            }}
          />
        </label>
        <label>
          <Search size={14} />
          Voucher
          <input
            type="search"
            placeholder="Search voucher…"
            value={filter}
            onChange={(e) => historySearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") show("Purchase history");
            }}
          />
          <button
            className="plain"
            aria-label="Search vouchers"
            onClick={() => show("Purchase history")}
          >
            <ChevronDown size={15} />
          </button>
        </label>
        <button onClick={catalog}>
          <Search size={14} />
          Products (F1)
        </button>
        <button className="plain" onClick={() => show("Purchase history")}>
          <History size={14} />
          History
        </button>
        <button
          className="plain"
          disabled={!lines.length && !printRows.length}
          onClick={() => print(lines.length ? rows() : printRows)}
        >
          <Printer size={14} />
          Print
        </button>
        <button
          className="plain pv-danger"
          disabled={busy || (!lines.length && !query && !party)}
          onClick={() => show("Discard draft")}
        >
          <Trash2 size={14} />
          Delete
        </button>
      </div>
      <fieldset disabled={busy}>
        <div className="pv-box">
          <div className="pv-head">
            <label>
              Voucher #
              <input
                value={invoice}
                onChange={(e) => setInvoice(e.target.value)}
                maxLength={64}
              />
            </label>
            <label>
              Party name *
              <select value={party} onChange={(e) => choose(e.target.value)}>
                <option value="">Select party name</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.data.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Entry date
              <input
                type="date"
                value={day}
                onChange={(e) => changeDay(e.target.value)}
              />
            </label>
            <label>
              Payment mode
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="Credit">Credit (add to party)</option>
                <option value="Cash">Cash (paid in full)</option>
                <option value="Partial">Partial payment</option>
              </select>
            </label>
            {mode === "Partial" && (
              <label>
                Paid
                <input
                  type="number"
                  min={0}
                  max={payable}
                  step=".01"
                  value={partial}
                  onChange={(e) => pay(cents(+e.target.value))}
                />
              </label>
            )}
            {!suppliers.length && (
              <button className="plain" onClick={() => ctx.go("Parties")}>
                Add supplier
              </button>
            )}
            <button
              className="pv-toggle"
              aria-label={
                expanded ? "Collapse item entry" : "Expand item entry"
              }
              onClick={() => expand(!expanded)}
              aria-expanded={expanded}
            >
              <Plus size={14} />
              Add item
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          </div>
          {expanded && (
            <form onSubmit={add}>
              <div className="pv-grid">
                <label>
                  Sr #
                  <input
                    readOnly
                    value={editing < 0 ? lines.length + 1 : editing + 1}
                  />
                </label>
                <label>
                  Product name *
                  <input
                    list="pv-products"
                    ref={field}
                    value={query}
                    placeholder="Type product name or press F1…"
                    onChange={(e) => type(e.target.value)}
                  />
                </label>
                <datalist id="pv-products">
                  {products
                    .filter((p) =>
                      norm(
                        [p.data.name, p.data.sku, p.data.barcode].join(" "),
                      ).includes(norm(query)),
                    )
                    .slice(0, 80)
                    .map((p) => (
                      <option key={p.id} value={p.data.name}>
                        {p.data.sku} · {p.onHand} {p.data.unit}
                      </option>
                    ))}
                </datalist>
                {num("Pack qty", "packs")}
                {num("Unit qty", "units")}
                {num("Trade price", "unitCost")}
                {num("Wholesale price", "wholesalePrice")}
                {num("Individual price", "price")}
                {num("Disc %", "disc")}
                <label>
                  Net total<output>{money(net(line))}</output>
                </label>
              </div>
              <div className="pv-buttons">
                {current && (
                  <span>
                    {current.onHand} {current.data.unit} available ·{" "}
                    {line.packSize} per pack · Receiving {qty(line)}
                  </span>
                )}
                {more && num("Bonus units", "bonus")}
                {(query || editing >= 0) && (
                  <button type="button" className="plain" onClick={resetLine}>
                    Clear item
                  </button>
                )}
                <button type="submit">
                  <Plus size={14} />
                  {editing < 0 ? "Add item" : "Update item"}
                </button>
                <button
                  type="button"
                  className="plain"
                  onClick={() => toggle(!more)}
                >
                  Bonus units
                </button>
                <button
                  type="button"
                  className="plain"
                  disabled={!current}
                  onClick={() => show("Change price")}
                >
                  Change price
                </button>
                <label>
                  <input
                    type="checkbox"
                    checked={sync}
                    onChange={(e) => setSync(e.target.checked)}
                  />
                  Update catalog prices
                </label>
              </div>
            </form>
          )}
        </div>
        {error && <div role="alert">{error}</div>}
        {notice && <p role="status">{notice}</p>}
        <div className="pv-sheet">
          <div className="pv-title">
            Voucher line items <strong>{lines.length} items</strong>
          </div>
          <div className="pv-overflow">
            <table>
              <thead>
                <tr>
                  {[
                    "Sr",
                    "Product name",
                    "P qty",
                    "U qty",
                    "Bonus",
                    "T price",
                    "Pack",
                    "P price",
                    "W price",
                    "Retail",
                    "Disc %",
                    "Amount",
                    "Action",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.stockId}>
                    <td>{i + 1}</td>
                    <td>{l.product}</td>
                    <td>{l.packs}</td>
                    <td>{l.units}</td>
                    <td>{l.bonus}</td>
                    <td>{l.unitCost}</td>
                    <td>{l.packSize}</td>
                    <td>{cents(l.unitCost * (1 - l.disc / 100))}</td>
                    <td>{l.wholesalePrice}</td>
                    <td>{l.price}</td>
                    <td>{l.disc}</td>
                    <td>{money(net(l))}</td>
                    <td>
                      <button
                        className="plain"
                        aria-label={"Edit " + l.product}
                        onClick={() => {
                          edit(i);
                          update(l);
                          search(l.product);
                          expand(true);
                          toggle(!!l.bonus);
                        }}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        className="plain pv-danger"
                        aria-label={"Remove " + l.product}
                        onClick={() => {
                          list(lines.filter((_, j) => j !== i));
                          resetLine();
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!lines.length && (
            <div className="pv-empty">
              <ShoppingCart size={38} />
              <p>
                No items added — select a product above and click{" "}
                <b>+ Add item</b>
              </p>
            </div>
          )}
        </div>
        <div className="pv-totals">
          <span>
            Items <b>{lines.length}</b>
          </span>
          <span>
            Total qty <b>{round(lines.reduce((n, l) => n + qty(l), 0))}</b>
          </span>
          <button
            className="plain"
            onClick={() =>
              lines.length || query || party ? show("Discard draft") : clear()
            }
          >
            + New voucher
          </button>
          <label>
            Subtotal (gross) <b>{money(gross)}</b>
          </label>
          <label>
            Vendor discount
            <input
              aria-label="Vendor discount percent"
              type="number"
              min={0}
              max={100}
              step=".01"
              value={
                absolute
                  ? gross
                    ? cents((rebate * 100) / gross)
                    : 0
                  : discount
              }
              onChange={(e) => {
                setAbsolute(false);
                setDiscount(e.target.value);
              }}
            />
            % − Rs
            <input
              aria-label="Vendor discount amount"
              type="number"
              min={0}
              max={gross}
              step=".01"
              value={absolute ? discount : rebate}
              onChange={(e) => {
                setAbsolute(true);
                setDiscount(e.target.value);
              }}
            />
          </label>
          <label>
            Freight
            <input
              type="number"
              min={0}
              step=".01"
              value={freight}
              onChange={(e) => ship(cents(+e.target.value))}
            />
          </label>
          <label>
            Net payable <output>{money(payable)}</output>
          </label>
          <button onClick={save}>
            <Check size={16} />
            {busy ? "Saving…" : "Save voucher"}
          </button>
        </div>
      </fieldset>
      {modal && (
        <Popup title={modal==="Products"?"Purchase product lookup · F1":modal} close={() => show("")}>
          {modal === "Discard draft" ? (
            <>
              <p>
                Discard this unsaved voucher and start again? Posted stock and
                payments are unchanged.
              </p>
              <button onClick={() => clear()}>Discard draft</button>
            </>
          ) : modal === "Change price" ? (
            <>
              <p>
                {line.product} · Catalog updates apply when the voucher is
                saved.
              </p>
              <div className="pv-head">
                {num("Trade price", "unitCost")}
                {num("Wholesale price", "wholesalePrice")}
                {num("Individual price", "price")}
                <button
                  onClick={() => {
                    setSync(true);
                    show("");
                  }}
                >
                  Use prices
                </button>
              </div>
            </>
          ) : modal === "Products" ? (
            <div className="pv-finder">
              <div className="pv-filters">
                <div><Search size={17}/>
                <input
                  ref={finder}
                  aria-label="Find product"
                  autoFocus
                  placeholder="Code, name or barcode"
                  value={find}
                  onChange={(e) => {highlight(0);lookup(e.target.value)}}
                  onKeyDown={(e) => {
                    if(["ArrowUp","ArrowDown"].includes(e.key)){
                      e.preventDefault();
                      highlight(Math.max(0,Math.min(matches.length-1,cursor+(e.key==="ArrowDown"?1:-1))));
                    }
                    if (e.key === "Enter" && matches[cursor]) select(matches[cursor]);
                  }}
                />
                </div>
                <select
                  aria-label="Category"
                  value={group}
                  onChange={(e) => {highlight(0);filterBy(e.target.value)}}
                >
                  <option value="">All categories</option>
                  {[
                    ...new Set(
                      products.map((p) => p.data.category).filter(Boolean),
                    ),
                  ]
                    .sort()
                    .map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                </select>
                <label>
                  <input
                    type="checkbox"
                    checked={inStock}
                    onChange={(e) => {highlight(0);available(e.target.checked)}}
                  />
                  In stock only
                </label>
                <button className="plain" onClick={()=>{lookup("");filterBy("");available(false);highlight(0);finder.current?.focus()}}>Reset</button>
                <button onClick={() => ctx.go("Products")}>Product info</button>
              </div>
              <div className="pv-overflow">
                <table>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Product</th>
                      <th>Stock</th>
                      <th>Cost</th>
                      <th>Wholesale</th>
                      <th>Retail</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matches.slice(Math.floor(cursor/50)*50, Math.floor(cursor/50)*50+50).map((p,i) => (
                      <tr key={p.id} aria-selected={cursor%50===i} ref={cursor%50===i?activeRow:null} onClick={()=>{highlight(Math.floor(cursor/50)*50+i);finder.current?.focus()}} onDoubleClick={() => select(p)}>
                        <td>{p.data.sku}</td>
                        <td>{p.data.name}</td>
                        <td>
                          {p.onHand} {p.data.unit}
                        </td>
                        <td>{money(p.data.cost || 0)}</td>
                        <td>{money(p.data.wholesalePrice || 0)}</td>
                        <td>{money(p.data.price || 0)}</td>
                        <td>
                          <button onClick={e=>{e.stopPropagation();select(p)}}>Choose</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!matches.length&&<div className="pv-none"><ShoppingCart size={32}/><strong>{products.length?"No products match these filters":"Your product catalog is empty"}</strong>{products.length?"Reset the filters or search by code, name or barcode.":"Open Product info to add your first product."}</div>}
              </div>
              <div className="pv-guide"><strong>{matches.length} products</strong>
                {matches.length>50&&<><button disabled={cursor<50} onClick={()=>highlight(Math.floor(cursor/50)*50-50)}>Previous</button>
                <button disabled={Math.floor(cursor/50)*50+50>=matches.length} onClick={()=>highlight(Math.floor(cursor/50)*50+50)}>Next</button></>}
                <span>↑ ↓ Select　 Enter Choose　 Esc Close</span></div>
            </div>
          ) : modal === "Purchase history" ? (
            <>
              <div className="pv-head">
                <input
                  aria-label="Search purchase history"
                  autoFocus
                  type="search"
                  placeholder="Voucher, party or item"
                  value={filter}
                  onChange={(e) => historySearch(e.target.value)}
                />
                <input
                  aria-label="History date"
                  type="date"
                  value={filterDate}
                  onChange={(e) => setDate(e.target.value)}
                />
                <button
                  className="plain"
                  onClick={() => {
                    historySearch("");
                    setDate("");
                  }}
                >
                  Reset
                </button>
              </div>
              {!history.length && <p>No matching vouchers.</p>}
              {history.map((batch) => {
                const r = batch[0],
                  d = r.data;
                return (
                  <details key={r.id}>
                    <summary>
                      #{d.invoice || "—"} · {d.supplier} · {d.date} ·{" "}
                      {d.kind === "purchaseReturn" ? "Returned" : d.status} ·{" "}
                      {money(amount(batch.map((b) => b.data)))}
                    </summary>
                    <div className="pv-overflow">
                      <table>
                        <tbody>
                          {batch.map((entry) => {
                            const d = entry.data;
                            return (
                              <tr key={entry.id}>
                                <td>{d.product || d.name}</td>
                                <td>{d.quantity} units</td>
                                <td>{money(d.amount)}</td>
                                <td>
                                  {d.status === "Ordered" ? (
                                    <button
                                      onClick={() => {
                                        show("");
                                        open("Receive purchase", {
                                          sourceId: entry.id,
                                          stockId: d.stockId,
                                        });
                                      }}
                                    >
                                      Receive
                                    </button>
                                  ) : d.status === "Received" &&
                                    remaining(entry) > 0 &&
                                    d.partyId ? (
                                    <button
                                      className="plain"
                                      onClick={() => {
                                        show("");
                                        open("Purchase return", {
                                          sourceId: entry.id,
                                          stockId: d.stockId,
                                          partyId: d.partyId,
                                          invoice: d.invoice,
                                          date: date(),
                                          paid: 0,
                                          quantity: remaining(entry),
                                        });
                                      }}
                                    >
                                      Return
                                    </button>
                                  ) : null}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <button
                      className="plain"
                      onClick={() => print(batch.map((r) => r.data))}
                    >
                      <Printer size={14} />
                      Print
                    </button>
                  </details>
                );
              })}
            </>
          ) : (
            <>
              <article className="pv-print">
                <h2>{ctx.b?.name}</h2>
                <h3>
                  {printRows[0]?.kind === "purchaseReturn"
                    ? "Purchase return"
                    : "Purchase voucher"}{" "}
                  #{printRows[0]?.invoice}{" "}
                  {printRows[0]?.voucher ||
                  printRows[0]?.kind ||
                  printRows[0]?.posted
                    ? ""
                    : "· Preview"}
                </h3>
                <p>
                  {printRows[0]?.supplier} · {printRows[0]?.date} ·{" "}
                  {printRows[0]?.paymentMode}
                </p>
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Qty</th>
                      <th>Rate</th>
                      <th>Discount</th>
                      <th>Freight</th>
                      <th>Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {printRows.map((d, i) => (
                      <tr key={i}>
                        <td>{d.product || d.name}</td>
                        <td>{d.quantity}</td>
                        <td>{d.unitCost ?? "—"}</td>
                        <td>{money(d.discount || 0)}</td>
                        <td>{money(d.freight || 0)}</td>
                        <td>{money(d.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <h3>
                  Net {money(amount(printRows))} · Paid{" "}
                  {money(printRows.reduce((n, d) => n + (d.paid || 0), 0))}
                </h3>
              </article>
              <button onClick={() => window.print()}>
                <Printer size={15} />
                Print
              </button>
            </>
          )}
        </Popup>
      )}
    </div>
  );
}

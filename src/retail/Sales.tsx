import { useState, useEffect, useMemo, useRef } from "react";
import {
  Printer,
  Search,
  Trash2,
  Plus,
  ShoppingCart,
  History,
  RotateCcw,
} from "lucide-react";
import { Popup } from "../Popup";
import {
  requirements,
  checkStock,
  getStock,
  money,
  type Entry,
  type Line,
  type Data,
} from "../operations/model";
import "./Sales.css";

type Context = {
  settings?: Data;
  records: Entry[];
  save: (module: string, data: Data, id?: string) => Promise<void>;
  b: { name: string; modules: string[] };
};
type Props = { ctx: Context; tab: string };
const today = () => {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
const docNo = (prefix: string) =>
  prefix + "-" + crypto.randomUUID().slice(0, 8).toUpperCase();
const gross = (lines: Line[]) =>
  lines.reduce(
    (sum, line) => sum + Math.round(line.price * 100) * line.qty,
    0,
  ) / 100;
const round = (n: number) => Math.round(n * 100) / 100;
// Round the cumulative entitlement, then subtract refunds already issued.
// Rounding each partial return independently loses pennies on split returns.
function refundDue(original: Line[], returned: Record<string,number>, subtotal: number, total: number, refunded: number) {
  const grossCents = Math.round(gross(original) * 100);
  if (!grossCents || !subtotal) return 0;
  const prior = original.reduce((s,l)=>s+Math.round(l.price*100)*(returned[l.itemId]||0),0);
  const current = Math.round(subtotal*100);
  const paid = Math.round(total*100);
  const share = (value:number)=>Math.round(value*paid/grossCents);
  const target = share(prior+current)-refunded;
  // Legacy invoices can have accumulated rounding drift. Keep each refund
  // within the store's one-paisa tolerance and the outstanding balance.
  return Math.max(0,Math.min(paid-refunded,current,share(current)+1,Math.max(share(current)-1,target)))/100;
}
const status = (d: Data) =>
  d.kind === "quote"
    ? "Quotation"
    : d.kind === "saleReturn"
      ? "Returned"
      : d.payment || (d.status === "Ready" ? "Credit" : d.status);
const when = (row: Entry) => row.data.date || row.created_at.slice(0, 10);
const matches = (row: Entry, q: string) =>
  [row.data.name, row.data.customer, row.data.phone, row.data.invoice]
    .join(" ")
    .toLowerCase()
    .includes(q.trim().toLowerCase());
const totalOf = (d: Data) => d.amount ?? d.total;

function Document({
  settings = {},
  auto = false,
  b,
  d,
  close,
}: {
  settings?: Data;
  auto?: boolean;
  b: Context["b"];
  d: Data;
  close: () => void;
}) {
  const paper = ["80mm", "58mm"].includes(settings.paper)
    ? settings.paper
    : "A4";
  useEffect(() => {
    if (auto) {
      const t = setTimeout(() => window.print(), 180);
      return () => clearTimeout(t);
    }
  }, [auto]);
  return (
    <Popup
      title={
        d.kind === "quote"
          ? "Quotation"
          : d.kind === "saleReturn"
            ? "Sale return"
            : "Sales invoice"
      }
      close={close}
    >
      <article className="sv-print" data-paper={paper}>
        <style>
          {paper === "A4"
            ? "@page{size:A4;margin:12mm}"
            : "@page{size:auto;margin:0}"}
        </style>
        <div className="sv-heading">
          <h2>{settings.name || b.name}</h2>
          {[
            settings.subtitle,
            settings.address,
            [settings.phone, settings.email].filter(Boolean).join(" · "),
            settings.tax && "Tax ID " + settings.tax,
          ]
            .filter(Boolean)
            .map((v, i) => (
              <div key={i}>{v}</div>
            ))}
          <h3>
            {d.preview
              ? "Draft · Not posted"
              : d.kind === "quote"
                ? settings.estimateHeading || "Estimate"
                : d.kind === "saleReturn"
                  ? "Sale return"
                  : settings.invoiceHeading || "Sales invoice"}
          </h3>
        </div>
        <div className="sv-row">
          <strong>{d.name}</strong>
          <span>
            {d.date} · {status(d)}
          </span>
        </div>
        <p>
          {d.customer || "Walk-in customer"} {d.phone}
        </p>
        {d.invoice && <p>Original invoice {d.invoice}</p>}
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Qty</th>
              <th>Rate</th>
              <th>Gross</th>
            </tr>
          </thead>
          <tbody>
            {(d.lines || d.items).map((l: Line) => (
              <tr key={l.itemId}>
                <td>{l.name}</td>
                <td>{l.qty}</td>
                <td>{money(l.price)}</td>
                <td>{money(l.qty * l.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.discount > 0 && <p>Discount {money(d.discount)}</p>}
        <div className="sv-row">
          <strong>
            {d.kind === "saleReturn" ? "Refund" : "Total"} {money(totalOf(d))}
          </strong>
          <span>
            {d.method === "Split"
              ? "Cash " + money(d.cash) + " · Card " + money(d.card)
              : d.method}
          </span>
        </div>
        {d.note && <p>{d.note}</p>}
        {d.tendered > 0 && (
          <p>
            Cash received {money(d.tendered)} · Change{" "}
            {money(d.tendered - totalOf(d))}
          </p>
        )}
        {settings.footer && <p className="sv-heading">{settings.footer}</p>}
      </article>
      <button type="button" onClick={() => window.print()}>
        <Printer size={16} />
        Print
      </button>
    </Popup>
  );
}
export default function Sales({ ctx, tab }: Props) {
  return <Voucher key={tab} ctx={ctx} tab={tab} />;
}
function Voucher({ ctx, tab }: Props) {
  const { records, save, b } = ctx;
  const returns = tab === "Sales returns",
    [quote, setQuote] = useState(tab === "Quotations");
  const [showProducts, browse] = useState(false),
    [list, setList] = useState(false),
    [auto, setAuto] = useState(ctx.settings?.autoPrint === true),
    [printNow, triggerPrint] = useState(false);
  const [bill, setBill] = useState("All invoices"),
    [payFilter, setPayFilter] = useState(""),
    [page, setPage] = useState(0),
    [sheet, setSheet] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const [received, setReceived] = useState("");
  const [history, setHistory] = useState(tab === "Sales History & Invoices"),
    [query, setQuery] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [date, setDate] = useState(today),
    [note, setNote] = useState(""),
    [partyId, setParty] = useState(""),
    [customer, setCustomer] = useState(""),
    [phone, setPhone] = useState("");
  const [rates, setRates] = useState<Record<string, string>>({}),
    [cuts, setCuts] = useState<Record<string, string>>({}),
    [cash, setCash] = useState("");
  const [mode, setMode] = useState("Retail"),
    [method, setMethod] = useState("Cash"),
    [discount, setDiscount] = useState(""),
    [pct, setPct] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({}),
    [search, setSearch] = useState(""),
    [orderId, setOrder] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [view, setView] = useState<Data | null>(null);
  const lock = useRef(false);
  const [name, setName] = useState(() =>
    docNo(quote ? "QT" : returns ? "SR" : "SV"),
  );
  const lookup = useMemo(
    () => new Map(records.map((r) => [r.id, r])),
    [records],
  );
  const parties = records.filter(
    (r) =>
      r.module === "retail" &&
      r.data.kind === "customer" &&
      r.data.active !== false &&
      r.data.status !== "Inactive",
  );
  const invoices = records.filter(
    (r) => r.module === "orders" && r.data.retail,
  );
  const [quoteId, setQuoteId] = useState("");
  const openQuotes = records.filter(
    (r) =>
      r.module === "retail" &&
      r.data.kind === "quote" &&
      !invoices.some((o) => o.data.quoteId === r.id),
  );
  const salesReturns = records.filter(
    (r) => r.module === "retail" && r.data.kind === "saleReturn",
  );
  const docs = returns
    ? salesReturns
    : [...invoices, ...openQuotes].sort((x, y) =>
        y.created_at.localeCompare(x.created_at),
      );
  const typeOf = (d: Data) =>
    d.kind === "quote"
      ? "Estimated bills"
      : d.payment === "Paid"
        ? "Paid bills"
        : d.status === "Ready"
          ? "Credit bills"
          : status(d);
  const filtered = docs.filter(
    (r) =>
      matches(r, query) &&
      (!from || when(r) >= from) &&
      (!to || when(r) <= to) &&
      (bill === "All invoices" || typeOf(r.data) === bill) &&
      (!payFilter || r.data.method === payFilter),
  );
  const limit = 12;
  const pages = Math.max(1, Math.ceil(filtered.length / limit));
  const visiblePage = Math.min(page, pages - 1);
  const products = useMemo(
    () =>
      records
        .filter((r) => r.module === "menu" && r.data.status === "Available")
        .map(({ id, data: d }) => {
          const stock = lookup.get(d.stockId);
          const price =
            (rates[id] || mode) === "Wholesale" && d.wholesalePrice > 0
              ? d.wholesalePrice
              : d.price;
          return {
            itemId: id,
            category: d.category || stock?.data.category || "General",
            name: d.name,
            price,
            stock,
            retail: d.price,
            wholesale: d.wholesalePrice || d.price,
            sku: d.sku || stock?.data.sku,
            barcode: d.barcode || stock?.data.barcode,
            cost: d.cost ?? stock?.data.cost,
          };
        }),
    [records, mode, lookup, rates],
  );
  const results = products.filter((p) =>
    [p.name, p.sku, p.barcode]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const [filter, setFilter] = useState("");
  const [inStock, setInStock] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [term, setTerm] = useState("");
  const [notice, setNotice] = useState("");
  const searchBox = useRef<HTMLInputElement>(null);
  const selectedRow = useRef<HTMLTableRowElement>(null);
  const balances = useMemo(()=>{
    const values = new Map<string,number>();
    if(!showProducts) return values;
    for(const r of records) {
      if(r.module==="inventory") values.set(r.id,Number(r.data.quantity)+Number(r.stockAdjustment??0));
    }
    for(const {module,data} of records){
      if(module==="orders") for(const [id,n] of Object.entries(data.consumption||{}))
        values.set(id,(values.get(id)??0)-Number(n));
      if(module==="purchasing" && data.status==="Received")
        values.set(data.stockId,(values.get(data.stockId)??0)+Number(data.quantity));
    }
    return values;
  },[records,showProducts]);
  const matchesF1 = useMemo(()=>showProducts ? products.filter(p=>
    (!filter || p.category===filter) &&
    [p.sku,p.name,p.barcode,p.category].join(" ").toLowerCase().includes(term.trim().toLowerCase())
  ).map(p=>({...p,onHand:p.stock?round(balances.get(p.stock.id)??0):null}))
    .filter(p=>!inStock || (p.onHand??0)>0) : [],[showProducts,products,filter,term,inStock,balances]);
  const pageStart = Math.floor(cursor/50)*50;
  function openLookup(){
    setFilter("");setInStock(false);setTerm("");setCursor(0);setNotice("");browse(true);
  }
  useEffect(()=>{
    if(showProducts) searchBox.current?.focus();
  },[showProducts]);
  useEffect(()=>{
    selectedRow.current?.scrollIntoView({block:"nearest"});
  },[cursor,term,filter,inStock]);
  function pickRate(p:typeof matchesF1[number],rate:string,keep=false){
    setRates(old=>({...old,[p.itemId]:rate}));
    add(p.itemId);
    if(!keep) return browse(false);
    setNotice(p.name+" added · "+rate);
    searchBox.current?.select();
  }
  const source = lookup.get(orderId)?.data;
  const returned: Record<string, number> = {};
  for (const row of salesReturns)
    if (row.data.orderId === orderId)
      for (const item of row.data.items)
        returned[item.itemId] = (returned[item.itemId] || 0) + item.qty;
  const original: (Line & {cost?:number})[] = source?.lines || [];
  const available = (l: Line) => l.qty - (returned[l.itemId] || 0);
  const lines = (returns ? original : products)
    .filter((p) => qty[p.itemId] > 0)
    .map(({ itemId, name, price, cost }) => ({
      itemId,
      name,
      price: returns ? price : round(price - Number(cuts[itemId] || 0)),
      rateMode: rates[itemId] || mode,
      unitDiscount: returns ? 0 : Number(cuts[itemId] || 0),
      qty: qty[itemId],
      stockId: lookup.get(itemId)?.data.stockId || "",
      cost: cost ?? lookup.get(itemId)?.data.cost ?? 0,
    }));
  const subtotal = gross(lines);
  const refunded = salesReturns
    .filter((r) => r.data.orderId === orderId)
    .reduce((sum, r) => sum + Math.round(r.data.amount*100), 0);
  const amount = returns
    ? refundDue(original,returned,subtotal,source?.total??0,refunded)
    : round(
        subtotal -
          (pct ? round((subtotal * Number(discount)) / 100) : Number(discount)),
      );
  const saved = round(subtotal - amount);
  const units = lines.reduce((s, l) => s + l.qty, 0);
  const validOrders = invoices.filter(
    (r) =>
      r.data.status === "Completed" &&
      r.data.payment === "Paid" &&
      matches(r, search),
  );
  function pick(id: string) {
    setParty(id);
    setCustomer(lookup.get(id)?.data.name || "");
    setPhone(lookup.get(id)?.data.phone || "");
  }
  function reset() {
    setReceived("");
    setSheet(0);
    setPct(false);
    setRates({});
    setCuts({});
    setCash("");
    setQuoteId("");
    setName(docNo(quote ? "QT" : returns ? "SR" : "SV"));
    setQty({});
    setSearch("");
    setOrder("");
    setDiscount("");
    setNote("");
    pick("");
    setError("");
    setMethod("Cash");
    setDate(today());
  }
  function loadQuote(id: string) {
    if (!id) {
      reset();
      return;
    }
    const quote = lookup.get(id)?.data;
    if (
      !quote ||
      quote.items.some(
        (l: Line) => !products.some((p) => p.itemId === l.itemId),
      )
    ) {
      setError("A quoted product is unavailable. Check the product catalog.");
      return;
    }
    setError("");
    setQuote(false);
    setQuoteId(id);
    setHistory(false);
    setSheet(0);
    setMethod("Cash");
    setReceived("");
    setName(docNo("SV"));
    setSearch("");
    setMode(quote.rateMode);
    setRates(
      Object.fromEntries(
        quote.items.map((l: Data) => [l.itemId, l.rateMode || quote.rateMode]),
      ),
    );
    setCuts(
      Object.fromEntries(
        quote.items.map((l: Data) => [l.itemId, String(l.unitDiscount || 0)]),
      ),
    );
    setParty(quote.partyId);
    setCustomer(quote.customer);
    setPhone(quote.phone);
    setNote(quote.note);
    setPct(false);
    setDiscount(String(quote.discount));
    setQty(Object.fromEntries(quote.items.map((l: Line) => [l.itemId, l.qty])));
  }
  function add(id: string) {
    setSheet(0);
    setQty((old) => ({ ...old, [id]: (old[id] || 0) + 1 }));
    setSearch("");
    setError("");
  }
  async function submit() {
    if (lock.current) return;
    setError("");
    lock.current = true;
    setBusy(true);
    try {
      if (
        !lines.length ||
        !date ||
        lines.some((l) => !Number.isSafeInteger(l.qty))
      )
        throw Error("Enter a date and whole product quantities.");
      if (
        lines.some((l) => l.price < 0) ||
        saved < 0 ||
        amount < 0 ||
        !Number.isFinite(amount)
      )
        throw Error("Check the discount amount.");
      const common = {
        name,
        profitMethod: list ? "List" : "Direct",
        date,
        note,
        amount,
        discount: saved,
        customer,
        phone,
        partyId,
      };
      let data: Data;
      if (returns) {
        if (!source || original.some((l) => qty[l.itemId] > available(l)))
          throw Error("Return quantities cannot exceed the remaining sale.");
        data = {
          ...common,
          kind: "saleReturn",
          orderId,
          invoice: source.name,
          customer: source.customer,
          partyId: source.partyId || "",
          phone: source.phone,
          items: lines,
          paid: amount,
        };
        await save("retail", data);
      } else if (quote) {
        data = {
          ...common,
          kind: "quote",
          rateMode: mode,
          total: amount,
          items: lines,
        };
        await save("retail", data);
      } else {
        const credit = method === "Credit";
        if (
          (method === "Cash" || method === "Credit") &&
          (!Number.isFinite(Number(received)) || Number(received) < 0)
        )
          throw Error("Check cash received.");
        if (method === "Cash" && received !== "" && Number(received) < amount)
          throw Error("Enter the full cash amount or select a credit sale.");
        if (method === "Split" && !(Number(cash) > 0 && Number(cash) < amount))
          throw Error(
            "Enter a cash amount between zero and the invoice total.",
          );
        if (credit && Number(received) >= amount)
          throw Error("For full payment choose Cash.");
        if (credit && !partyId)
          throw Error("Select a customer account for a credit sale.");
        const needs = requirements(
          lines,
          records,
          b.modules.includes("recipes"),
        );
        checkStock(needs, records);
        data = {
          ...common,
          quoteId,
          retail: true,
          ...(method === "Cash" && received !== ""
            ? { tendered: Number(received) }
            : {}),
          ...(method === "Split"
            ? { cash: Number(cash), card: round(amount - Number(cash)) }
            : {}),
          rateMode: mode,
          total: amount,
          lines,
          requirements: needs,
          consumption: needs,
          table: "Counter",
          status: credit ? "Ready" : "Completed",
          paid: credit ? Number(received) : amount,
          ...(credit ? { cashReceived: Number(received) } : {}),
          ...(credit
            ? {}
            : { payment: "Paid", paidAt: new Date().toISOString(), method }),
        };
        await save("orders", data);
      }
      reset();
      triggerPrint(auto);
      setView(data);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not save voucher. Review the entries and try again.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const cost = lines.reduce(
    (s, l) => s + l.qty * l.cost,
    0,
  );
  const listTotal = lines.reduce(
    (s, l) => s + l.qty * (lookup.get(l.itemId)?.data.price || 0),
    0,
  );
  const profit = round(amount - cost),
    basis = list ? listTotal : amount;
  const ledger = partyId
    ? records.reduce(
        (sum, { module, data: d }) => {
          if (
            d.partyId !== partyId ||
            d.status === "Cancelled" ||
            d.payment === "Refunded"
          )
            return sum;
          if (module === "orders")
            return sum + (d.payment === "Paid" ? 0 : d.total - (d.paid || 0));
          if (d.kind === "payment")
            return (
              sum +
              (d.direction === "In" ? -1 : 1) * (d.amount + (d.discount || 0))
            );
          if (d.kind === "saleReturn") return sum - (d.amount - (d.paid || 0));
          return sum;
        },
        Number(lookup.get(partyId)?.data.opening || 0),
      )
    : 0;
  const billLines = returns ? original : lines;
  const sheets = Math.max(1, Math.ceil(billLines.length / limit)),
    current = Math.min(sheet, sheets - 1);
  function newBill() {
    if (lines.length && !confirm("Clear this voucher?")) return;
    reset();
    setHistory(false);
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        view ||
        busy ||
        showProducts ||
        history ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.key === "F1" && !returns) {
        e.preventDefault();
        setSearch("");
        openLookup();
      }
      if (e.key === "F2") {
        e.preventDefault();
        newBill();
      }
      if (e.key === "F10" || (e.ctrlKey && e.key.toLowerCase() === "s")) {
        e.preventDefault();
        if (units) form.current?.requestSubmit();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  return (
    <div className="sv">
      {showProducts && (
        <Popup
          title="Product lookup · F1"
          close={() => {
            browse(false);
            setSearch("");
          }}
        >
          <div className="sv-lookup">
            <div className="f1-tools">
            <input
              ref={searchBox}
              autoFocus
              type="search"
              aria-label="Search catalog"
              placeholder="Search product, barcode, SKU or category"
              value={term}
              onChange={(e) => {setTerm(e.target.value);setCursor(0);setNotice("")}}
              onKeyDown={(e) => {
                if(e.key==="Escape"){e.preventDefault();browse(false);setSearch("");return}
                if(e.key==="ArrowDown" || e.key==="ArrowUp"){
                  e.preventDefault();
                  setCursor(Math.max(0,Math.min(matchesF1.length-1,cursor+(e.key==="ArrowDown"?1:-1))));
                }
                if (e.key === "Enter" && matchesF1[cursor]) {
                  e.preventDefault();
                  if(!e.repeat) pickRate(matchesF1[cursor],e.shiftKey?"Wholesale":mode,true);
                }
              }}
            />
            <select aria-label="Product category" value={filter} onChange={e=>{setFilter(e.target.value);setCursor(0)}}>
              <option value="">All categories</option>
              {[...new Set(products.map(p=>String(p.category)))].sort().map(c=><option key={c}>{c}</option>)}
            </select>
            <select aria-label="Stock filter" value={inStock?"available":"all"} onChange={e=>{setInStock(e.target.value==="available");setCursor(0)}}>
              <option value="all">All stock</option><option value="available">In stock only</option>
            </select>
            <button className="plain" onClick={()=>{openLookup();searchBox.current?.focus()}}>Reset</button>
            </div>
            <div className="f1-scroll">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Stock</th>
                  <th>In bill</th>
                  <th>Retail</th>
                  <th>Wholesale</th>
                </tr>
              </thead>
              <tbody>
                {matchesF1.slice(pageStart,pageStart+50).map((p,i) => (
                  <tr key={p.itemId} ref={i+pageStart===cursor?selectedRow:null} aria-selected={i+pageStart===cursor} onClick={()=>{setCursor(pageStart+i);searchBox.current?.focus()}}>
                    <td>{p.sku || "—"}</td>
                    <td><strong>{p.name}</strong><small>{p.barcode}</small></td>
                    <td>{p.category}</td>
                    <td>{p.onHand??"—"}</td>
                    <td>{qty[p.itemId]||0}</td>
                    {["Retail", "Wholesale"].map((m) => (
                      <td key={m}>
                        <button
                          type="button"
                          className="plain"
                          aria-label={m + " " + p.name}
                          onClick={(e) => {e.stopPropagation();pickRate(p,m)}}
                        >
                          {money(m === "Retail" ? p.retail : p.wholesale)}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!matchesF1.length && <div className="f1-none"><Search size={28}/><strong>{products.length?"No matching products":"No products available for sale"}</strong>{products.length?"Try another search or reset the filters.":"Add a product in Inventory → Product Info and make it available for sale."}</div>}
            </div>
            <div className="f1-tools"><span aria-live="polite">{notice} {matchesF1.length} matches</span>
            {matchesF1.length>50 && <><button disabled={!pageStart} onClick={()=>setCursor(pageStart-50)}>Previous</button><button disabled={pageStart+50>=matchesF1.length} onClick={()=>setCursor(pageStart+50)}>Next</button></>}
            <span>↑ ↓ Select · Enter Add ({mode}) · Shift + Enter Wholesale · Esc Close</span>
            <button onClick={()=>browse(false)}>Done</button></div>
          </div>
        </Popup>
      )}
      {history ? (
        <>
          <div className="sv-row sv-filters">
            {!returns &&
              [
                "All invoices",
                "Paid bills",
                "Estimated bills",
                "Credit bills",
              ].map((v) => (
                <button
                  key={v}
                  aria-pressed={bill === v}
                  onClick={() => {
                    setBill(v);
                    setPage(0);
                  }}
                >
                  {v}{" "}
                  <b>
                    {v === "All invoices"
                      ? docs.length
                      : docs.filter((r) => typeOf(r.data) === v).length}
                  </b>
                </button>
              ))}
            <button className="plain" onClick={() => setHistory(false)}>
              {returns ? "Sale return" : "Sale voucher"}
            </button>
            {!returns && (
              <small>
                Convert an estimate to a paid invoice to deduct stock.
              </small>
            )}
          </div>
          <div className="sv-row sv-filters">
            <input
              aria-label="Find voucher"
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="Voucher, customer or phone"
            />
            <input
              aria-label="From"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(0);
              }}
            />
            <input
              aria-label="To"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(0);
              }}
            />
            {!returns && (
              <select
                aria-label="Payment filter"
                value={payFilter}
                onChange={(e) => {
                  setPayFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">All payments</option>
                {["Cash", "Bank transfer", "Card", "Split"].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            )}
            <button
              onClick={() => {
                setFrom(today());
                setTo(today());
                setPage(0);
              }}
            >
              Today
            </button>
            <button
              onClick={() => {
                setFrom("");
                setTo("");
                setPage(0);
              }}
            >
              All time
            </button>
            <button
              onClick={() => {
                setBill("All invoices");
                setFrom("");
                setTo("");
                setQuery("");
                setPayFilter("");
                setPage(0);
              }}
            >
              Reset
            </button>
            <small>{filtered.length} vouchers</small>
            <button
              disabled={!visiblePage}
              onClick={() => setPage(visiblePage - 1)}
            >
              Prev
            </button>
            <span>
              Page {visiblePage + 1} / {pages}
            </span>
            <button
              disabled={visiblePage + 1 >= pages}
              onClick={() => setPage(visiblePage + 1)}
            >
              Next
            </button>
          </div>
          <div className="sv-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "#",
                    "Voucher #",
                    "Date",
                    "Customer",
                    "Contact / area",
                    "Items",
                    "Gross",
                    "Disc.",
                    "Net total",
                    "Paid",
                    "Payment & status",
                    "Actions",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered
                  .slice(visiblePage * limit, (visiblePage + 1) * limit)
                  .map((r, i) => {
                    const d = r.data,
                      items = d.lines || d.items,
                      base =
                        gross(items) +
                        items.reduce(
                          (s: number, l: Data) =>
                            s + (l.unitDiscount || 0) * l.qty,
                          0,
                        );
                    return (
                      <tr key={r.id}>
                        <td>{visiblePage * limit + i + 1}</td>
                        <td>
                          <b>{d.name}</b>
                        </td>
                        <td>{when(r)}</td>
                        <td>{d.customer || "Walk-in Cash Customer"}</td>
                        <td>
                          {[d.phone, lookup.get(d.partyId)?.data.area]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </td>
                        <td>{items.length}</td>
                        <td>{money(base)}</td>
                        <td>{money(round(base - totalOf(d)))}</td>
                        <td>
                          <strong>{money(totalOf(d))}</strong>
                        </td>
                        <td>{money(d.paid || 0)}</td>
                        <td>
                          <span className="sv-tag">
                            {d.kind === "quote" ? "Estimated" : status(d)}{" "}
                            {d.method}
                          </span>
                        </td>
                        <td>
                          <button className="plain" onClick={() => setView(d)}>
                            View
                          </button>
                          {d.kind === "quote" && (
                            <button
                              onClick={() => {
                                if (
                                  !lines.length ||
                                  confirm(
                                    "Replace this voucher with the estimate?",
                                  )
                                )
                                  loadQuote(r.id);
                              }}
                            >
                              Convert to paid
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
            {!filtered.length && <p>No matching vouchers.</p>}
          </div>
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <fieldset disabled={busy}>
            <div className="sv-row sv-head">
              {" "}
              <label>
                Entry date
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <span>
                Invoice # <b>{name}</b>
              </span>
              {!returns && (
                <>
                  Rate mode{" "}
                  <div className="sv-switch">
                    {["Retail", "Wholesale"].map((m) => (
                      <button
                        type="button"
                        key={m}
                        aria-pressed={mode === m}
                        onClick={() => {
                          setMode(m);
                          setRates({});
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  Profit method{" "}
                  <div className="sv-switch">
                    {["Direct", "List"].map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={list === (m === "List")}
                        onClick={() => setList(m === "List")}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={openLookup}>
                    <Search size={14} /> Products (F1)
                  </button>
                </>
              )}
              <button
                className="plain"
                type="button"
                onClick={() => setHistory(true)}
              >
                <History size={14} />
                History
              </button>
              <button
                className="plain"
                type="button"
                onClick={() => {
                  const row = docs[0]?.data;
                  if (lines.length)
                    setView({
                      name,
                      date,
                      note,
                      customer,
                      phone,
                      lines,
                      discount: saved,
                      total: amount,
                      preview: true,
                    });
                  else if (row) setView(row);
                  else setError("Add items or select a voucher from history.");
                }}
              >
                <Printer size={14} />
                {lines.length ? "Print draft" : "Last invoice"}
              </button>
              <button className="plain" type="button" onClick={newBill}>
                + New bill (F2)
              </button>
            </div>
            {!returns && !quote && openQuotes.length > 0 && (
              <div className="sv-row">
                <label>
                  Load a quotation
                  <select
                    value={quoteId}
                    onChange={(e) => loadQuote(e.target.value)}
                  >
                    <option value="">New sale</option>
                    {openQuotes.map((q) => (
                      <option value={q.id} key={q.id}>
                        {q.data.name} · {q.data.customer || "Walk-in"} ·{" "}
                        {money(q.data.total)}
                      </option>
                    ))}
                  </select>
                </label>
                <small>Check current prices before saving the invoice.</small>
              </div>
            )}
            <div className="sv-row">
              {returns ? (
                <>
                  <label>
                    Find paid sale
                    <input
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setOrder("");
                        setQty({});
                      }}
                      placeholder="Number or buyer"
                    />
                  </label>
                  <label>
                    Original invoice
                    <select
                      required
                      value={orderId}
                      onChange={(e) => {
                        setOrder(e.target.value);
                        setQty({});
                      }}
                    >
                      <option value="">Select paid invoice</option>
                      {validOrders.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.data.name} · {r.data.customer || "Walk-in"} ·{" "}
                          {money(r.data.total)}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label>
                    Party / customer
                    <select
                      value={partyId}
                      onChange={(e) => pick(e.target.value)}
                    >
                      <option value="">Walk-in customer</option>
                      {parties.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.data.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Buyer name
                    <input
                      value={customer}
                      onChange={(e) => setCustomer(e.target.value)}
                      readOnly={!!partyId}
                      placeholder="Optional"
                    />
                  </label>
                  <label>
                    Phone
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </label>
                  {!quote && (
                    <label>
                      Payment mode
                      <select
                        value={method}
                        onChange={(e) => {
                          setMethod(e.target.value);
                          setReceived("");
                        }}
                      >
                        {[
                          "Cash",
                          "Bank transfer",
                          "Card",
                          "Credit",
                          "Split",
                        ].map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    Bill status
                    <select
                      value={quote ? "Estimated bill" : "Posted bill"}
                      onChange={(e) => {
                        const estimate = e.target.value === "Estimated bill";
                        setQuote(estimate);
                        setName(docNo(estimate ? "QT" : "SV"));
                        setQuoteId("");
                      }}
                    >
                      <option>Posted bill</option>
                      <option>Estimated bill</option>
                    </select>
                  </label>
                  <label>
                    Khata balance<output>{money(ledger)}</output>
                  </label>
                </>
              )}
            </div>
            {!returns && (
              <div className="sv-row">
                <b>Bill line items</b>
                <span className="sv-tag">{lines.length} items</span>{" "}
                <div className="sv-find">
                  <Search size={16} />
                  <input
                    type="search"
                    aria-label="Find product"
                    value={search}
                    placeholder="Scan barcode or search product name / SKU"
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const match =
                          results.find(
                            (x) => x.barcode === search || x.sku === search,
                          ) || (results.length === 1 ? results[0] : null);
                        if (match) add(match.itemId);
                      }
                    }}
                  />
                  {search && (
                    <div>
                      {results.slice(0, 10).map((p) => (
                        <button
                          type="button"
                          key={p.itemId}
                          onClick={() => add(p.itemId)}
                        >
                          {p.sku} {p.name}
                          <strong>{money(p.price)}</strong>
                        </button>
                      ))}
                      {!results.length && <p>No available products found.</p>}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="plain"
                  onClick={() => {
                    if (!lines.length || confirm("Clear this voucher?"))
                      reset();
                  }}
                >
                  <RotateCcw size={15} />
                  Clear
                </button>
              </div>
            )}
            <div className="sv-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "#",
                      "Code",
                      "Product description",
                      returns ? "Returnable" : "Stock",
                      ...(!returns ? ["Rate type"] : []),
                      "Unit rate",
                      "Quantity",
                      ...(!returns ? ["Discount"] : []),
                      "Amount",
                      "",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {billLines
                    .slice(current * limit, (current + 1) * limit)
                    .map((l, i) => {
                      const p = products.find((x) => x.itemId === l.itemId);
                      const stock = p?.stock,
                        count = qty[l.itemId] || 0;
                      return (
                        <tr key={l.itemId}>
                          <td>{current * limit + i + 1}</td>
                          <td>{p?.sku || "—"}</td>
                          <td>
                            <strong>{l.name}</strong>
                          </td>
                          <td>
                            {returns
                              ? available(l)
                              : stock
                                ? getStock(stock, records)
                                : "—"}
                          </td>
                          {!returns && (
                            <td>
                              <select
                                aria-label={"Rate for " + l.name}
                                value={rates[l.itemId] || mode}
                                onChange={(e) =>
                                  setRates({
                                    ...rates,
                                    [l.itemId]: e.target.value,
                                  })
                                }
                              >
                                <option>Retail</option>
                                <option>Wholesale</option>
                              </select>
                            </td>
                          )}
                          <td>{money(returns ? l.price : p?.price || 0)}</td>
                          <td>
                            <input
                              aria-label={"Quantity for " + l.name}
                              type="number"
                              min={returns ? 0 : 1}
                              max={returns ? available(l) : undefined}
                              value={count}
                              onChange={(e) =>
                                setQty({
                                  ...qty,
                                  [l.itemId]: Number(e.target.value),
                                })
                              }
                            />
                          </td>
                          {!returns && (
                            <td>
                              <input
                                type="number"
                                min="0"
                                step=".01"
                                max={p?.price}
                                placeholder="0"
                                aria-label={"Unit discount for " + l.name}
                                value={cuts[l.itemId] || ""}
                                onChange={(e) =>
                                  setCuts({
                                    ...cuts,
                                    [l.itemId]: e.target.value,
                                  })
                                }
                              />
                            </td>
                          )}
                          <td>{money(count * l.price)}</td>
                          <td>
                            <button
                              type="button"
                              aria-label={"Remove " + l.name}
                              className="plain"
                              onClick={() => setQty({ ...qty, [l.itemId]: 0 })}
                            >
                              <Trash2 size={15} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
              {!(returns ? original : lines).length && (
                <p>
                  <ShoppingCart size={32} />
                  {returns
                    ? "Choose an invoice to select items for return."
                    : products.length
                      ? "Search or scan your first product above."
                      : "Add an available product to start a voucher."}
                </p>
              )}
            </div>
            <div className="sv-row sv-pages">
              <span>
                Showing {Math.min(billLines.length, (current + 1) * limit)} of{" "}
                {billLines.length} entries
              </span>
              <button
                type="button"
                disabled={!current}
                onClick={() => setSheet(current - 1)}
              >
                Prev
              </button>
              <button
                type="button"
                disabled={current + 1 >= sheets}
                onClick={() => setSheet(current + 1)}
              >
                Next
              </button>
            </div>
            <div className="sv-row sv-foot">
              <section>
                <span>
                  <strong>{units}</strong> units · {lines.length} items
                </span>
                {!returns && (
                  <div className="sv-tag">
                    Est. profit ({list ? "List" : "Direct"}){" "}
                    <strong>
                      {money(profit)} ·{" "}
                      {(basis ? (profit * 100) / basis : 0).toFixed(1)}%{" "}
                      {list ? "spread" : "margin"}
                    </strong>
                  </div>
                )}
                <label>
                  Remarks
                  <input
                    value={note}
                    placeholder="Optional"
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
              </section>
              <section>
                <span>
                  Gross <strong>{money(subtotal)}</strong>
                </span>
                {!returns && (
                  <label>
                    Discount
                    <div className="sv-row">
                      <input
                        type="number"
                        min="0"
                        step=".01"
                        max={pct ? 100 : subtotal}
                        value={discount}
                        placeholder="0"
                        onChange={(e) => setDiscount(e.target.value)}
                      />
                      <select
                        aria-label="Discount type"
                        value={pct ? "%" : "Rs"}
                        onChange={(e) => {
                          setPct(e.target.value === "%");
                          setDiscount("");
                        }}
                      >
                        <option>Rs</option>
                        <option>%</option>
                      </select>
                    </div>
                  </label>
                )}
                <span>
                  {returns ? "Refund" : "Net total"}{" "}
                  <strong>{money(amount)}</strong>
                </span>
              </section>
              <section>
                {!returns && !quote && ["Cash", "Credit"].includes(method) && (
                  <>
                    <label>
                      Cash received
                      <input
                        type="text"
                        inputMode="decimal"
                        pattern="[0-9]+([.][0-9]{1,2})?"
                        placeholder={method === "Credit" ? "0" : String(amount)}
                        value={received}
                        onChange={(e) => setReceived(e.target.value)}
                      />
                    </label>
                    <span>
                      {method === "Credit" ? "Balance due" : "Change"}{" "}
                      <strong>
                        {money(
                          method === "Credit"
                            ? amount - Number(received)
                            : Math.max(0, Number(received) - amount),
                        )}
                      </strong>
                    </span>
                  </>
                )}
                {!returns &&
                  !quote &&
                  ["Card", "Bank transfer"].includes(method) && (
                    <span>
                      {method} <strong>{money(amount)}</strong>
                    </span>
                  )}
                {quote && (
                  <p>
                    Stock is deducted when an estimate is converted to an
                    invoice.
                  </p>
                )}
                {method === "Split" && !quote && !returns && (
                  <label>
                    Cash portion
                    <input
                      required
                      type="number"
                      min=".01"
                      max={round(amount - 0.01)}
                      step=".01"
                      value={cash}
                      onChange={(e) => setCash(e.target.value)}
                    />
                    Card {money(round(amount - Number(cash)))}
                  </label>
                )}
              </section>
              <section>
                <button disabled={busy || !units} type="submit">
                  <Plus size={16} />
                  {busy
                    ? "Saving…"
                    : returns
                      ? "Record return"
                      : quote
                        ? "Save quotation"
                        : "Save invoice"}
                </button>
                <div className="sv-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={auto}
                      onChange={(e) => setAuto(e.target.checked)}
                    />{" "}
                    Auto-print
                  </label>
                  <small>Ctrl+S / F10</small>
                </div>
              </section>
            </div>
            {error && <p role="alert">{error}</p>}
            {returns && (
              <small>
                Record the returned goods here. Issue the refund separately.
              </small>
            )}
          </fieldset>
        </form>
      )}
      {view && (
        <Document
          settings={ctx.settings}
          auto={printNow}
          b={b}
          d={view}
          close={() => {
            triggerPrint(false);
            setView(null);
          }}
        />
      )}
    </div>
  );
}

import {
  useState,
  useEffect,
  useMemo,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Printer,
  ArrowRight,
  ArrowLeft,
  CalendarDays,
  ReceiptText,
  Boxes,
  ShoppingCart,
  Users,
  ChartNoAxesCombined,
  Download,
  Plus,
  Pencil,
  BookOpen,
  Trash2,
} from "lucide-react";
import { Popup } from "../Popup";
import { money, getStock, type Data, type Entry } from "../operations/model";
import "./Accounts.css";

const day = (date = new Date()) =>
  new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const num = (v: any) => Number(v) || 0;
const round = (v: number) => Math.round(v * 100) / 100;
const balance = (v: number) =>
  money(Math.abs(round(v))) +
  (round(v) > 0 ? " Dr" : round(v) < 0 ? " Cr" : "");
const categories = {
  Sales: [
    "Bill-wise sales",
    "Customer sales",
    "Item sales",
    "Territory sales",
    "Bill margins",
    "Sales returns",
  ],
  Purchases: [
    "Bill-wise purchases",
    "Supplier purchases",
    "Item purchases",
    "Purchase returns",
  ],
  Inventory: [
    "Stock valuation",
    "Low stock",
    "Out of stock",
    "Category totals",
  ],
  Accounts: [
    "Customer receivables",
    "Supplier payables",
    "Receipts",
    "Payments",
    "Expenses",
    "Daily cash flow",
    "Day register",
  ],
  Performance: ["Profit and loss"],
};
const lookup = (r: Entry) => (r.module === "retail" ? r.data.kind : r.module);
function books(records: Entry[]) {
  const parties = records
    .filter((r) => ["customer", "supplier"].includes(lookup(r)))
    .sort((a, b) => a.data.name.localeCompare(b.data.name));
  const index = new Map(records.map((r) => [r.id, r]));
  const stock = records.filter((r) => r.module === "inventory");
  const items = records
    .flatMap((r) => {
      const d = r.data,
        k = lookup(r),
        date = d.date || day(new Date(r.created_at));
      const title: Record<string, string> = {
        orders: "Sale",
        purchasing: "Purchase",
        saleReturn: "Sales return",
        purchaseReturn: "Purchase return",
        expense: "Expense",
        payment: d.direction === "In" ? "Receipt" : "Payment",
      };
      if (
        !title[k] ||
        d.status === "Cancelled" ||
        d.payment === "Refunded" ||
        (k === "purchasing" && d.status !== "Received")
      )
        return [];
      const party = index.get(d.partyId)?.data;
      const amount = num(k === "orders" ? (d.total ?? d.amount) : d.amount);
      const paid =
        ["expense", "payment"].includes(k) || d.payment === "Paid"
          ? amount
          : num(d.paid);
      const sign =
        ["orders", "purchaseReturn"].includes(k) ||
        (k === "payment" && d.direction === "In")
          ? 1
          : -1;
      const movement = round(
        k === "payment"
          ? -sign * (paid + num(d.discount))
          : sign * (amount - paid),
      );
      const lines: Data[] = d.lines || d.items || [];
      const cost = lines.reduce(
        (s, l) =>
          s +
          num(l.qty ?? l.quantity) *
            num(l.cost ?? index.get(l.itemId)?.data.cost),
        0,
      );
      return [
        {
          r,
          d,
          k,
          date,
          party,
          amount,
          paid,
          net: sign * paid,
          movement,
          cost,
          lines,
          title: title[k],
          name: d.name || r.id.slice(0, 8),
          who: party?.name || d.supplier || d.customer || d.category || "—",
        },
      ];
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.r.created_at.localeCompare(b.r.created_at),
    );
  return { parties, index, stock, items };
}
function Table({
  headers,
  rows,
  actions,
  title,
  extra,
}: {
  extra?: ReactNode;
  headers: string[];
  rows: any[][];
  actions?: (id: string) => ReactNode;
  title: string;
}) {
  const [q, query] = useState(""),
    [page, setPage] = useState(0);
  const matches = rows.filter((r) =>
    r.join(" ").toLowerCase().includes(q.trim().toLowerCase()),
  );
  const last = Math.max(0, Math.ceil(matches.length / 25) - 1),
    pos = Math.min(page, last);
  function download() {
    const csv = [headers, ...matches]
      .map((r) =>
        r
          .slice(0, headers.length)
          .map((cell) => {
            const v = String(cell ?? "");
            return (
              '"' +
              (/^[\s]*[=@+\-]/.test(v) ? "'" : "") +
              v.replaceAll('"', '""') +
              '"'
            );
          })
          .join(","),
      )
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8;" }),
    );
    a.download = title + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <>
      <div className="ra-bar ra-hide">
        <input
          type="search"
          placeholder={
            extra ? "Voucher, party, phone or reference" : "Search records"
          }
          value={q}
          onChange={(e) => {
            query(e.target.value);
            setPage(0);
          }}
        />
        {extra}
        <small>
          Showing {matches.length} {extra ? "vouchers" : "records"}
        </small>
        <button className="plain" onClick={download}>
          <Download size={16} />
          CSV
        </button>
        <button className="plain" onClick={() => window.print()}>
          <Printer size={16} />
          Print
        </button>
      </div>
      <div className="ra-scroll">
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
              {actions && <th className="ra-hide">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {matches.map((row, i) => (
              <tr
                key={i}
                className={Math.floor(i / 25) === pos ? "" : "ra-extra"}
              >
                {row.slice(0, headers.length).map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
                {actions && <td className="ra-hide">{actions(row.at(-1))}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {!matches.length && <p>No matching records.</p>}
      </div>
      {!!last && (
        <div className="ra-bar ra-hide">
          <button
            className="plain"
            disabled={!pos}
            onClick={() => setPage(pos - 1)}
          >
            Previous
          </button>
          {pos + 1} / {last + 1}
          <button
            className="plain"
            disabled={pos === last}
            onClick={() => setPage(pos + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
function Stats({ data }: { data: Record<string, string | number> }) {
  return (
    <div className="ra-stats">
      {Object.entries(data).map(([name, value]) => (
        <div key={name}>
          <small>{name}</small>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
const reportGroups = [
  {
    title: "Today's Daily Register",
    report: "Day register",
    icon: CalendarDays,
    description: "Check today’s counter sales, receipts, payments and returns.",
  },
  {
    title: "Sales & Revenue",
    report: "Bill-wise sales",
    icon: ReceiptText,
    description: "Compare invoices, customers, territories, items and margins.",
  },
  {
    title: "Stock & Inventory",
    report: "Stock valuation",
    icon: Boxes,
    description:
      "Review stock value, category totals and items that need restocking.",
  },
  {
    title: "Purchases & Vendor",
    report: "Bill-wise purchases",
    icon: ShoppingCart,
    description:
      "Trace purchase bills, supplier totals, items received and returns.",
  },
  {
    title: "Customer & Supplier Accounts",
    report: "Customer receivables",
    icon: Users,
    description:
      "Check outstanding balances, voucher activity and daily cash flow.",
  },
  {
    title: "Profit & Loss",
    report: "Profit and loss",
    icon: ChartNoAxesCombined,
    description:
      "Compare net sales with costs and expenses to estimate profit.",
  },
];
function ReportHub({ ctx }: any) {
  const [active, open] = useState("");
  const [last, setLast] = useState("");
  if (active)
    return (
      <Screen
        ctx={ctx}
        tab="Reports"
        initial={active}
        back={() => {
          setLast(active);
          open("");
        }}
      />
    );
  return (
    <section className="ra-hub" aria-label="Business Reports">
      <div>
        <h2>Business Reports</h2>
        <p>
          Choose a report, filter the records, then print or export a CSV file.
        </p>
      </div>
      <div className="ra-groups">
        {reportGroups.map(({ title, report, description, icon: Icon }) => (
          <button
            key={report}
            type="button"
            autoFocus={last === report}
            aria-label={"Open Report · " + title}
            onClick={() => open(report)}
          >
            <strong>
              <Icon size={17} aria-hidden />
              {title}
            </strong>
            <span>{description}</span>
            <b>
              Open Report <ArrowRight size={15} aria-hidden />
            </b>
          </button>
        ))}
      </div>
    </section>
  );
}
export default function Accounts({ ctx, tab }: any) {
  if (tab === "Reports") return <ReportHub ctx={ctx} />;
  return <Screen key={tab} ctx={ctx} tab={tab} />;
}
function Screen({ ctx, tab, initial, back }: any) {
  const records: Entry[] = ctx.records;
  const { items, parties, index, stock } = useMemo(
    () => books(records),
    [records],
  );
  const receipt = tab === "Cash Receipt (CRV)",
    voucher = receipt || tab === "Cash Payment (CPV)",
    register = tab === "Vouchers Register",
    expenseTab = tab === "Expenses";
  const [filter, setFilter] = useState("");
  const [reversing, ask] = useState<Entry | null>(null);
  const reversed = new Set(
    items
      .filter((t) => t.k === "payment" && t.d.reversalOf)
      .map((t) => t.d.reversalOf),
  );
  const code = (income: boolean) =>
    (income ? "CRV-" : "CPV-") + crypto.randomUUID().slice(0, 8).toUpperCase();
  function blank(): Data {
    return {
      kind: "payment",
      direction: receipt ? "In" : "Out",
      name: code(receipt),
      date: day(),
      method: "Cash",
      partyId: "",
      discount: 0,
    };
  }
  const [view, setView] = useState(
    tab === "Party Ledger" || tab === "Accounts"
      ? "Party ledger"
      : tab === "Reports"
        ? initial
        : register || expenseTab
          ? tab
          : "All parties",
  );
  const [pid, select] = useState<string>(
      tab === "Party Ledger" ? ctx.partyId || "" : "",
    ),
    [from, start] = useState(initial === "Day register" ? day() : ""),
    [to, end] = useState(initial === "Day register" ? day() : "");
  const [draft, edit] = useState<Data | null>(() => (voucher ? blank() : null)),
    [err, error] = useState(""),
    [busy, lock] = useState(false);
  const [picker, pick] = useState(false),
    [search, find] = useState("");
  const [slip, show] = useState<Data | null>(null);
  const [area, territory] = useState(""),
    [method, mode] = useState("");
  const report = tab === "Reports",
    directory = tab === "Parties" && view !== "Party ledger",
    ledger = view === "Party ledger",
    inventory = categories.Inventory.includes(view);
  const current = index.get(pid)?.data;
  const inRange = (date: string) =>
    (!from || date >= from) && (!to || date <= to);
  const selected = items.filter(
    (t) =>
      inRange(t.date) &&
      (!pid || pid === t.d.partyId) &&
      (!area || area === t.party?.area) &&
      (!method || method === t.d.method),
  );
  const balances = new Map(parties.map((p) => [p.id, num(p.data.opening)]));
  for (const t of items)
    if (!to || t.date <= to)
      balances.set(t.d.partyId, num(balances.get(t.d.partyId)) + t.movement);
  function change(v: string) {
    setView(v);
    select("");
    start(v === "Day register" ? day() : "");
    end(v === "Day register" ? day() : "");
    territory("");
    mode("");
    show(null);
    error("");
  }
  async function reverse(row: Entry) {
    if (busy) return;
    const d = row.data,
      income = d.direction === "Out";
    lock(true);
    error("");
    try {
      const compensation = {
        kind: "payment",
        partyId: d.partyId,
        reversalOf: row.id,
        amount: d.amount,
        discount: num(d.discount),
        date: day(),
        method: d.method,
        direction: income ? "In" : "Out",
        name: code(income),
        reference: d.name,
        notes: "Reversal of " + d.name,
      };
      await ctx.save("retail", compensation);
      show(compensation);
    } catch (e: any) {
      error(e.message);
    } finally {
      ask(null);
      lock(false);
    }
  }
  function fresh() {
    edit(blank());
    show(null);
    error("");
  }
  function open(kind: string, direction = "In", id?: string) {
    error("");
    edit(
      id
        ? { ...index.get(id)?.data, id }
        : kind === "payment"
          ? {
              kind,
              direction,
              date: day(),
              method: "Cash",
              partyId: pid,
              discount: 0,
            }
          : kind === "expense"
            ? { kind, date: day(), method: "Cash" }
            : { kind, opening: 0, creditLimit: 0 },
    );
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        voucher &&
        !picker &&
        !busy &&
        e.ctrlKey &&
        ["n", "s"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        if (e.key.toLowerCase() === "n") fresh();
        else
          document
            .querySelector<HTMLFormElement>(".ra-voucher")
            ?.requestSubmit();
      }

      if (
        e.key === "F1" &&
        (!draft || draft.kind === "payment") &&
        !directory &&
        !register &&
        !expenseTab &&
        !reversing &&
        !inventory
      ) {
        e.preventDefault();
        find("");
        pick(true);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [
    draft,
    directory,
    inventory,
    picker,
    busy,
    reversing,
    voucher,
    register,
    expenseTab,
  ]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft || busy) return;
    const { id, ...d } = draft;
    const payment = d.kind === "payment",
      expense = d.kind === "expense";
    if (!payment && !String(d.name || "").trim()) return error("Enter a name.");
    if (payment || expense) {
      if (!num(d.amount) || num(d.amount) < 0)
        return error("Enter a positive amount.");
      if (payment) {
        if (!index.has(d.partyId)) return error("Choose a party.");
        d.discount = num(d.discount);
        d.name ||= code(d.direction === "In");
        if (
          items.some(
            (t) =>
              t.k === "payment" &&
              t.d.partyId === d.partyId &&
              t.date === d.date &&
              t.amount === d.amount &&
              t.d.direction === d.direction,
          ) &&
          !window.confirm(
            "A matching voucher exists for this date. Save another?",
          )
        )
          return;
      }
    } else {
      d.name = d.name.trim();
      d.opening = num(d.opening);
      d.creditLimit = num(d.creditLimit);
      if (
        parties.some(
          (p) =>
            p.id !== id &&
            ((d.code && p.data.code === d.code) ||
              (p.data.name.toLowerCase() === d.name.toLowerCase() &&
                p.data.kind === d.kind)),
        )
      )
        return error("That party name or code is already in use.");
    }
    lock(true);
    error("");
    try {
      await ctx.save("retail", d, id);
      edit(voucher ? blank() : null);
      if (payment || expense) {
        if (!voucher && !expenseTab) change("Voucher history");
        show(d);
      }
    } catch (e: any) {
      error(e.message);
    } finally {
      lock(false);
    }
  }
  async function remove(id: string) {
    if (items.some((t) => t.d.partyId === id))
      return error("A party with ledger activity cannot be deleted.");
    if (
      !window.confirm(
        "Delete " + index.get(id)?.data.name + "? This changes the ledger.",
      )
    )
      return;
    lock(true);
    try {
      await ctx.remove(id);
      show(null);
    } catch (e: any) {
      error(e.message);
    } finally {
      lock(false);
    }
  }
  const partySelect = (
    value: string,
    set: (id: string) => void,
    required = false,
  ) => (
    <select
      aria-label="Party"
      required={required}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">{required ? "Choose a party" : "All parties"}</option>
      {parties.map((p) => (
        <option key={p.id} value={p.id}>
          {p.data.name} · {p.data.kind}
        </option>
      ))}
    </select>
  );
  function field(
    key: string,
    label: string,
    type = "text",
    required = false,
    min?: number,
    placeholder?: string,
  ) {
    return (
      <label>
        {label}
        <input
          type={type}
          required={required}
          min={min}
          placeholder={placeholder}
          maxLength={160}
          step={type === "number" ? "0.01" : undefined}
          value={draft?.[key] ?? ""}
          onChange={(e) =>
            edit({
              ...draft,
              [key]:
                type === "number" && e.target.value !== ""
                  ? Number(e.target.value)
                  : e.target.value,
            })
          }
        />
      </label>
    );
  }
  const pay = draft?.kind === "payment",
    expense = draft?.kind === "expense";
  const chosen = index.get(draft?.partyId)?.data;
  const previous = !draft?.partyId
    ? 0
    : items
        .filter((t) => t.d.partyId === draft?.partyId)
        .reduce(
          (v, t) => v + t.movement,
          num(index.get(draft?.partyId)?.data.opening),
        );
  const settlement = num(draft?.amount) + num(draft?.discount);
  const sum = (kind: string, field: "amount" | "cost" | "paid" = "amount") =>
    selected.filter((t) => t.k === kind).reduce((n, t) => n + t[field], 0);
  let headers: string[] = [],
    rows: any[][] = [],
    actions: ((id: string) => ReactNode) | undefined,
    stats: Record<string, string | number> = {};
  const sales = selected.filter((t) => t.k === "orders"),
    purchases = selected.filter((t) => t.k === "purchasing");
  const groups = new Map<string, number[]>();
  function add(name: string, ...numbers: number[]) {
    const old = groups.get(name);
    groups.set(
      name,
      numbers.map((n, i) => n + (old?.[i] || 0)),
    );
  }
  if (
    directory ||
    ["Customer receivables", "Supplier payables"].includes(view)
  ) {
    headers = [
      "Code",
      "Name",
      "Type",
      "Phone",
      "Territory",
      "Balance",
      "Credit limit",
    ];
    let dr = 0,
      cr = 0;
    for (const p of parties) {
      const d = p.data,
        b = round(balances.get(p.id) || 0);
      if (
        (view.startsWith("Customer") && d.kind !== "customer") ||
        (view.startsWith("Supplier") && d.kind !== "supplier") ||
        (pid && pid !== p.id) ||
        (area && area !== d.area)
      )
        continue;
      dr += Math.max(0, b);
      cr += Math.max(0, -b);
      rows.push([
        d.code || "—",
        d.name,
        d.kind,
        d.phone || "—",
        d.area || "—",
        balance(b),
        money(num(d.creditLimit)),
        p.id,
      ]);
    }
    stats = { Parties: rows.length, Receivable: money(dr), Payable: money(cr) };
    if (directory)
      actions = (id) => (
        <>
          <button
            className="plain"
            onClick={() => {
              change("Party ledger");
              select(id);
            }}
          >
            <BookOpen size={15} />
            Ledger
          </button>
          <button
            aria-label="Edit party"
            className="plain"
            onClick={() => open("", "", "" + id)}
          >
            <Pencil size={15} />
          </button>
          <button
            disabled={busy}
            aria-label="Delete party"
            className="plain"
            onClick={() => remove(id)}
          >
            <Trash2 size={15} />
          </button>
        </>
      );
  } else if (register) {
    headers = [
      "Date",
      "Voucher #",
      "Type",
      "Party name",
      "Area / city",
      "Amount",
      "Discount",
      "Net amount",
      "Mode",
    ];
    rows = items
      .filter((t) => t.k === "payment" && (!filter || t.d.direction === filter))
      .reverse()
      .map((t) => [
        t.date,
        t.name,
        t.d.direction === "In" ? "CRV" : "CPV",
        t.who,
        t.party?.area || t.party?.city || "—",
        money(t.amount),
        money(num(t.d.discount)),
        money(t.amount + num(t.d.discount)),
        t.d.method,
        t.party?.phone,
        t.d.reference,
        t.d.transaction,
        t.d.notes,
        t.r.id,
      ]);
    actions = (id) => {
      const r = index.get(id)!;
      return (
        <>
          <button className="plain" onClick={() => show(r.data)}>
            Load
          </button>
          {r.data.reversalOf ? (
            <small>Reversal</small>
          ) : reversed.has(id) ? (
            <small>Reversed</small>
          ) : (
            <button
              className="plain ra-reverse"
              disabled={busy}
              onClick={() => ask(r)}
            >
              Reverse
            </button>
          )}
        </>
      );
    };
  } else if (ledger) {
    headers = [
      "Date",
      "Voucher #",
      "Type",
      "Narration / Details",
      "Debit (Dr)",
      "Credit (Cr)",
      "Running balance",
    ];
    let opening =
        num(current?.opening) +
        items
          .filter((t) => t.d.partyId === pid && t.date < from)
          .reduce((n, t) => n + t.movement, 0),
      running = opening,
      dr = 0,
      cr = 0;
    for (const t of selected)
      if (pid) {
        const debit = Math.max(0, t.movement),
          credit = Math.max(0, -t.movement);
        running += t.movement;
        dr += debit;
        cr += credit;
        rows.push([
          t.date,
          t.name,
          t.title,
          [t.d.reference, t.d.transaction, t.d.notes || t.d.note]
            .filter(Boolean)
            .join(" · ") || "—",
          money(debit),
          money(credit),
          balance(running),
        ]);
      }
    stats = {
      "Opening balance": balance(opening),
      Debits: money(dr),
      Credits: money(cr),
      "Closing balance": balance(running),
    };
  } else if (inventory) {
    headers = [
      "SKU",
      "Product",
      "Category",
      "On hand",
      "Unit cost",
      "Stock value",
    ];
    let value = 0;
    for (const s of stock) {
      const d = s.data,
        q = getStock(s, records),
        cost = num(d.cost),
        cat = d.category || "Uncategorized";
      if (
        (view === "Low stock" && q > num(d.threshold)) ||
        (view === "Out of stock" && q > 0)
      )
        continue;
      value += q * cost;
      if (view === "Category totals") add(cat, 1, q * cost);
      else
        rows.push([
          d.sku || "—",
          d.name,
          cat,
          q + " " + d.unit,
          money(cost),
          money(q * cost),
        ]);
    }
    if (view === "Category totals") {
      headers = ["Category", "Products", "Value"];
      rows = Array.from(groups, ([k, [n, v]]) => [k, n, money(v)]);
    }
    stats = { "Stock value at current cost": money(value) };
  } else if (view === "Profit and loss") {
    headers = ["Item", "Amount"];
    const net = sum("orders") - sum("saleReturn"),
      cost = sum("orders", "cost") - sum("saleReturn", "cost");
    const discounts = selected
      .filter((t) => t.k === "payment")
      .reduce(
        (v, t) => v + (t.d.direction === "In" ? 1 : -1) * num(t.d.discount),
        0,
      );
    const profit = net - cost - sum("expense") - discounts;
    rows = [
      ["Gross sales", sum("orders")],
      ["Returns", sum("saleReturn")],
      ["Net sales", net],
      ["Estimated cost of sales", cost],
      ["Gross profit", net - cost],
      ["Expenses", sum("expense")],
      ["Net voucher discounts", discounts],
      ["Estimated net profit", profit],
    ].map(([k, v]) => [k, money(Number(v))]);
    stats = { "Net sales": money(net), "Estimated profit": money(profit) };
  } else if (
    [
      "Customer sales",
      "Territory sales",
      "Supplier purchases",
      "Item purchases",
      "Item sales",
    ].includes(view)
  ) {
    headers = [
      "Group",
      view.startsWith("Item") ? "Quantity" : "Bills",
      "Total",
    ];
    for (const t of view.includes("purchases") ? purchases : sales) {
      if (view === "Item sales") {
        // Allocate the bill discount proportionally, keeping the sum of
        // item totals equal to the invoice, including fractional paisas.
        const weights = t.lines.map(l => Math.round(num(l.price)*100)*num(l.qty));
        const gross = weights.reduce((s,v)=>s+v,0);
        const total = Math.round(t.amount*100);
        let accumulated=0, posted=0;
        t.lines.forEach((l,i)=>{
          accumulated+=weights[i];
          const target=gross ? Math.round(total*accumulated/gross) : 0;
          add(l.name,num(l.qty),(target-posted)/100);
          posted=target;
        });
      } else if (view === "Item purchases")
        add(
          index.get(t.d.stockId)?.data.name || t.name,
          num(t.d.quantity),
          t.amount,
        );
      else
        add(
          view === "Territory sales" ? t.party?.area || "Unassigned" : t.who,
          1,
          t.amount,
        );
    }
    rows = Array.from(groups, ([k, [n, v]]) => [k, n, money(v)]);
  } else if (view === "Daily cash flow") {
    headers = ["Day", "In", "Out", "Net"];
    for (const t of selected)
      add(t.date, Math.max(0, t.net), Math.max(0, -t.net));
    rows = Array.from(groups, ([k, [a, b]]) => [
      k,
      money(a),
      money(b),
      money(a - b),
    ]);
  } else if (view === "Bill margins") {
    headers = ["Date", "Bill", "Customer", "Sales", "Cost", "Profit", "Margin"];
    rows = sales.map((t) => [
      t.date,
      t.name,
      t.who,
      money(t.amount),
      money(t.cost),
      money(t.amount - t.cost),
      t.amount ? round(((t.amount - t.cost) * 100) / t.amount) + "%" : "—",
    ]);
  } else {
    headers = [
      "Date",
      "Document",
      "Type",
      "Party / Category",
      "Method",
      "Amount",
      "In",
      "Out",
    ];
    const matches = selected.filter((t) =>
      view === "Voucher history"
        ? ["payment", "expense"].includes(t.k)
        : view === "Day register" ||
          (
            {
              "Bill-wise sales": "Sale",
              "Bill-wise purchases": "Purchase",
              Expenses: "Expense",
              Receipts: "Receipt",
              Payments: "Payment",
              "Sales returns": "Sales return",
              "Purchase returns": "Purchase return",
            } as Data
          )[view] === t.title,
    );
    rows = matches.map((t) => [
      t.date,
      t.name,
      t.title,
      t.who,
      t.d.method || "—",
      money(t.amount),
      money(Math.max(0, t.net)),
      money(Math.max(0, -t.net)),
      t.r.id,
    ]);
    stats = {
      Documents: rows.length,
      Total: money(matches.reduce((v, t) => v + t.amount, 0)),
      "Money in": money(matches.reduce((v, t) => v + Math.max(0, t.net), 0)),
      "Money out": money(matches.reduce((v, t) => v + Math.max(0, -t.net), 0)),
    };
    if (!report)
      actions = (id) => (
        <>
          <button className="plain" onClick={() => show(index.get(id)!.data)}>
            View slip
          </button>
        </>
      );
  }

  const areas = [
    ...new Set(
      [
        ...parties.map((p) => p.data.area),
        ...records.filter((r) => lookup(r) === "area").map((r) => r.data.name),
      ].filter(Boolean),
    ),
  ];
  return (
    <div
      className={
        "ra-books" + (register ? " ra-register" : ledger ? " ra-ledger" : "")
      }
    >
      {expenseTab && (
        <div>
          <button onClick={() => open("expense")}>
            <Plus size={16} />
            Add expense
          </button>
        </div>
      )}
      {(report || tab === "Parties" || tab === "Accounts") && (
        <div className="ra-bar ra-hide">
          {report && (
            <button type="button" className="plain" onClick={back}>
              <ArrowLeft size={16} />
              All reports
            </button>
          )}
          {report ? (
            <select
              autoFocus
              aria-label="Report"
              value={view}
              onChange={(e) => change(e.target.value)}
            >
              {Object.entries(categories).map(([k, list]) => (
                <optgroup key={k} label={k}>
                  {list.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          ) : (
            (tab === "Parties"
              ? ["All parties", "Customers", "Suppliers", "Party ledger"]
              : ["Party ledger", "Voucher history"]
            ).map((v) => (
              <button
                key={v}
                className={view === v ? "" : "plain"}
                onClick={() => change(v)}
              >
                {v}
              </button>
            ))
          )}
          {tab === "Parties" ? (
            <>
              <button onClick={() => open("customer")}>
                <Plus size={16} />
                Customer
              </button>
              <button onClick={() => open("supplier")}>
                <Plus size={16} />
                Supplier
              </button>
            </>
          ) : (
            !report && (
              <>
                <button onClick={() => open("payment")}>
                  Cash receipt · CRV
                </button>
                <button onClick={() => open("payment", "Out")}>
                  Cash payment · CPV
                </button>
                <button onClick={() => open("expense")}>Expense</button>
              </>
            )
          )}
        </div>
      )}{" "}
      {!directory && !inventory && !register && !voucher && (
        <div className="ra-bar ra-hide">
          {!expenseTab && (
            <>
              <label className="ra-party-label">
                Select party account{partySelect(pid, select, ledger)}
              </label>
              <button
                className="plain"
                onClick={() => {
                  find("");
                  pick(true);
                }}
              >
                Select · F1
              </button>
            </>
          )}
          <label>
            From date
            <input
              type="date"
              max={to}
              value={from}
              onChange={(e) => start(e.target.value)}
            />
          </label>
          <label>
            To date
            <input
              type="date"
              min={from}
              value={to}
              onChange={(e) => end(e.target.value)}
            />
          </label>
          <button
            className="plain"
            onClick={() => {
              start(day());
              end(day());
            }}
          >
            Today
          </button>
          <button
            className="plain"
            onClick={() => {
              start(day().slice(0, 8) + "01");
              end(day());
            }}
          >
            This month
          </button>
          <button
            className="plain"
            onClick={() => {
              start("");
              end("");
            }}
          >
            All time
          </button>
          {ledger && (
            <button className="plain" onClick={() => window.print()}>
              <Printer size={15} />
              Print ledger
            </button>
          )}
          {report && (
            <select
              aria-label="Payment method"
              value={method}
              onChange={(e) => mode(e.target.value)}
            >
              <option value="">All methods</option>
              {[...new Set(items.map((t) => t.d.method).filter(Boolean))].map(
                (v) => (
                  <option key={v}>{v}</option>
                ),
              )}
            </select>
          )}
        </div>
      )}
      {report && !inventory && areas.length > 0 && (
        <select
          className="ra-hide"
          aria-label="Territory"
          value={area}
          onChange={(e) => territory(e.target.value)}
        >
          <option value="">All territories</option>
          {areas.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      )}
      {err && !draft && <p role="alert">{err}</p>}
      {slip && (
        <div className="ra-slip">
          <h3>
            {ctx.b?.name} · {slip.name}
          </h3>
          <p>
            {slip.date} ·{" "}
            {slip.kind === "expense"
              ? slip.category
              : slip.direction === "In"
                ? "Receipt"
                : "Payment"}{" "}
            · {index.get(slip.partyId)?.data.name} · {slip.method}
          </p>
          <strong>{money(slip.amount)}</strong>
          {!!slip.discount && <p>Discount {money(slip.discount)}</p>}
          <p>
            {slip.reference} {slip.transaction} {slip.notes}
          </p>
          <div className="ra-hide">
            <button className="plain" onClick={() => window.print()}>
              Print slip
            </button>
            <button className="plain" onClick={() => show(null)}>
              Close
            </button>
          </div>
        </div>
      )}
      {reversing && (
        <Popup title="Reverse voucher" busy={busy} close={() => ask(null)}>
          <p>
            Post an opposite entry dated {day()} for {reversing.data.name} ·{" "}
            {index.get(reversing.data.partyId)?.data.name}? This offsets{" "}
            {money(reversing.data.amount)} and a discount of{" "}
            {money(num(reversing.data.discount))}. The original voucher stays on
            the ledger.
          </p>
          <button disabled={busy} onClick={() => reverse(reversing)}>
            Confirm reversal
          </button>
        </Popup>
      )}
      {voucher && draft ? (
        <form className="ra-voucher" onSubmit={submit}>
          <div className="ra-bar">
            <strong>{receipt ? "Cash receipt" : "Cash payment"}</strong>
            <small>Press F1 to search party accounts</small>
            <span>Status · {busy ? "Saving" : "New entry"}</span>
            <button
              type="button"
              className="plain"
              disabled={busy}
              onClick={fresh}
              title="Ctrl+N"
            >
              + New
            </button>
            <button disabled={busy} title="Ctrl+S">
              Save Voucher
            </button>
            <button
              className="plain"
              type="button"
              onClick={() => window.print()}
              disabled={!slip}
              title="Print the last posted voucher"
            >
              <Printer size={14} />
              Print Slip
            </button>
          </div>
          {err && <p role="alert">{err}</p>}
          <div className="ra-entry">
            <label>
              Voucher No
              <input readOnly value={draft.name} />
            </label>
            {field("date", "Entry date", "date", true)}
            {field(
              "reference",
              "Manual / Ref No",
              "text",
              false,
              undefined,
              "Optional manual book ref #",
            )}
            <div className="ra-choice">
              Party account selection
              <div>
                {partySelect(
                  draft.partyId,
                  (v) => edit({ ...draft, partyId: v }),
                  true,
                )}
                <button
                  type="button"
                  onClick={() => {
                    find("");
                    pick(true);
                  }}
                >
                  F1 Search
                </button>
              </div>
            </div>
          </div>
          <div className="ra-identity">
            <div>
              <small>Selected party title</small>
              <b>{chosen?.name || "No party selected"}</b>
              <small>{chosen?.kind || "Select a customer or supplier"}</small>
            </div>
            <div>
              <small>City / territory</small>
              <b>{chosen?.area || chosen?.city || "—"}</b>
            </div>
            <div>
              <small>Phone contact</small>
              <b>{chosen?.phone || "—"}</b>
            </div>
            <div>
              <small>Current ledger balance</small>
              <b>{balance(previous)}</b>
            </div>
          </div>
          <div className="ra-calc">
            <div>
              Previous balance<strong>{balance(previous)}</strong>
            </div>
            {field(
              "amount",
              receipt ? "Cash received amount (Rs.)" : "Cash paid amount (Rs.)",
              "number",
              true,
              0.01,
              "0.00",
            )}
            {field(
              "discount",
              "Discount / concession (Rs.)",
              "number",
              false,
              0,
              "0.00",
            )}
            <div>
              Net settlement amount<strong>{money(settlement)}</strong>
            </div>
            <div>
              New remaining balance
              <strong>
                {balance(previous + (receipt ? -1 : 1) * settlement)}
              </strong>
            </div>
          </div>
          <div className="ra-details">
            <label>
              Payment mode
              <select
                value={draft.method}
                onChange={(e) => edit({ ...draft, method: e.target.value })}
              >
                <option value="Cash">Cash Account</option>
                <option>Bank / Cheque</option>
                <option>Online / Transfer</option>
                <option>Card</option>
              </select>
            </label>
            {field(
              "transaction",
              "Cheque / transaction ref #",
              "text",
              false,
              undefined,
              "Enter cheque / bank slip ref",
            )}
            {field(
              "notes",
              "Narration / description / remarks",
              "text",
              false,
              undefined,
              "Enter voucher remarks / narration",
            )}
          </div>
        </form>
      ) : (
        <>
          <h3>
            {view}
            {current ? " · " + current.name : ""}
          </h3>
          {ledger && current && (
            <p>
              {current?.phone} {current?.area} {current?.address} · Invoices and
              purchases show their unpaid portion.
            </p>
          )}
          {!inventory && !directory && !register && !ledger && (
            <small>
              {from || "Start"} – {to || "Present"} {area} {method}
            </small>
          )}
          {["Profit and loss", "Bill margins"].includes(view) && (
            <small>
              Uses recorded costs where available, then current item costs.
              Missing costs count as zero.
            </small>
          )}
          {from && to && from > to ? (
            <p role="alert">Check the date range.</p>
          ) : (
            <>
              {!register && <Stats data={stats} />}
              <Table
                key={view + pid}
                headers={headers}
                rows={rows}
                actions={actions}
                title={view}
                extra={
                  register ? (
                    <select
                      aria-label="Voucher type"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="">All vouchers</option>
                      <option value="In">Cash receipts (CRV)</option>
                      <option value="Out">Cash payments (CPV)</option>
                    </select>
                  ) : null
                }
              />
            </>
          )}
        </>
      )}
      {!voucher && draft && (
        <Popup
          title={
            pay
              ? draft.direction === "In"
                ? "Cash receipt voucher"
                : "Cash payment voucher"
              : expense
                ? "New expense"
                : (draft.id ? "Edit " : "New ") + draft.kind
          }
          close={() => edit(null)}
          busy={busy}
        >
          <form className="ra-form" onSubmit={submit}>
            {pay || expense ? (
              <>
                {pay ? (
                  <>
                    <div className="ra-bar">
                      {partySelect(
                        draft.partyId,
                        (v) => edit({ ...draft, partyId: v }),
                        true,
                      )}
                      <button
                        type="button"
                        className="plain"
                        onClick={() => {
                          find("");
                          pick(true);
                        }}
                      >
                        Search · F1
                      </button>
                    </div>
                    <Stats
                      data={{
                        Previous: balance(previous),
                        Settlement: money(settlement),
                        Remaining: balance(
                          previous +
                            (draft.direction === "In" ? -1 : 1) * settlement,
                        ),
                      }}
                    />
                  </>
                ) : (
                  <>
                    {field("name", "Expense", "text", true)}
                    {field("category", "Category", "text", true)}
                  </>
                )}
                {field("date", "Date", "date", true)}
                {field("amount", "Amount (Rs)", "number", true, 0.01)}
                {pay && field("discount", "Discount (Rs)", "number", false, 0)}
                <label>
                  Payment mode
                  <select
                    value={draft.method}
                    onChange={(e) => edit({ ...draft, method: e.target.value })}
                  >
                    {["Cash", "Bank / Cheque", "Online / Transfer", "Card"].map(
                      (m) => (
                        <option key={m}>{m}</option>
                      ),
                    )}
                  </select>
                </label>
                {field("reference", "Reference")}
                <small>Posted entries cannot be edited or deleted.</small>
              </>
            ) : (
              <>
                {field("name", "Name", "text", true)}
                {field("code", "Code")}
                {field("phone", "Phone", "tel")}
                {field("email", "Email", "email")}
                {field("address", "Address")}
                {["province", "partyType"].map((k) => (
                  <label key={k}>
                    {k === "province" ? "Province" : "Party type"}
                    <select
                      value={draft[k] || ""}
                      onChange={(e) => edit({ ...draft, [k]: e.target.value })}
                    >
                      <option value="">Unspecified</option>
                      {records
                        .filter((r: Entry) => lookup(r) === k)
                        .map((r: Entry) => (
                          <option key={r.id}>{r.data.name}</option>
                        ))}
                    </select>
                  </label>
                ))}
                <label>
                  Territory
                  <input
                    list="ra-areas"
                    maxLength={100}
                    value={draft.area || ""}
                    onChange={(e) => edit({ ...draft, area: e.target.value })}
                  />
                  <datalist id="ra-areas">
                    {areas.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </datalist>
                </label>
                {field("opening", "Opening balance (Rs)", "number")}
                {field("creditLimit", "Credit limit (Rs)", "number", false, 0)}
                <small>
                  Use positive for receivables and negative for payables.
                </small>
              </>
            )}
            {field("notes", "Notes")}
            {err && <p role="alert">{err}</p>}
            <button disabled={busy}>
              {busy ? "Saving…" : "Save " + (pay ? "voucher" : draft.kind)}
            </button>
          </form>
        </Popup>
      )}
      {picker && (
        <Popup title="Party search" close={() => pick(false)}>
          <input
            autoFocus
            type="search"
            placeholder="Name, phone, code or area"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          {parties
            .filter((p) =>
              [p.data.name, p.data.phone, p.data.area, p.data.code]
                .join(" ")
                .toLowerCase()
                .includes(search.toLowerCase()),
            )
            .map((p) => (
              <div key={p.id}>
                <button
                  className="plain"
                  onClick={() => {
                    draft ? edit({ ...draft, partyId: p.id }) : select(p.id);
                    pick(false);
                  }}
                >
                  {p.data.name} · {p.data.kind} {p.data.phone} {p.data.area}
                </button>
              </div>
            ))}
        </Popup>
      )}
    </div>
  );
}

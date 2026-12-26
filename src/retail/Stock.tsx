import Purchase from "./Purchase";
import { useState, useMemo, useEffect, type FormEvent } from "react";
import {
  Plus,
  Download,
  Search,
  ScanBarcode,
  History,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { Popup } from "../Popup";
import {
  getStock,
  money,
  round,
  type Entry,
  type Data,
} from "../operations/model";
import "./Stock.css";

const cents = (value: number) => Math.round(value * 100) / 100;
const today = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
const dateOf = (row: Entry) => row.data.date || row.created_at.slice(0, 10);
const choices = (values: string[]) =>
  Array.from(new Set(values.filter(Boolean))).sort();
const units = ["pcs", "kg", "g", "L", "ml"];
const norm = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase();
function download(rows: unknown[][], name: string) {
  const csv = rows
    .map((row) =>
      row
        .map((v) => {
          const s = String(v ?? "");
          return (
            '"' +
            (/^[\s]*[=+@-]/.test(s) ? "'" : "") +
            s.replaceAll('"', '""') +
            '"'
          );
        })
        .join(","),
    )
    .join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
  );
  link.download = name + "-" + today() + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function Stock({ ctx, tab }: any) {
  const records: Entry[] = ctx.records;
  const stockView = tab === "Stock",
    purchases = tab === "Purchases",
    finder = tab === "Find product";
  const [q, search] = useState(""),
    [group, category] = useState(""),
    [filter, status] = useState(""),
    [sub, setSub] = useState(""),
    [sort, order] = useState("code"),
    [page, setPage] = useState(0);
  const [modal, show] = useState(""),
    [draft, set] = useState<Data>({}),
    [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [message, notify] = useState("");

  const reset = () => {
    search("");
    category("");
    status("");
    setSub("");
    order("code");

    setPage(0);
  };
  useEffect(() => {
    reset();
    notify("");
    show("");
  }, [tab]);
  useEffect(() => {
    setPage(0);
  }, [q, filter, group, sub, sort]);
  const { products, receipts, suppliers, returns } = useMemo(() => {
    const menus = new Map(
      records
        .filter((r) => r.module === "menu")
        .map((r) => [r.data.stockId, r]),
    );
    const byStock = new Map<string, Entry[]>();
    for (const row of records) {
      const ids =
        row.module === "purchasing"
          ? [row.data.stockId]
          : row.module === "orders"
            ? Object.keys(row.data.consumption ?? {})
            : [];
      for (const id of ids) {
        let entries = byStock.get(id);
        if (!entries) byStock.set(id, (entries = []));
        entries.push(row);
      }
    }
    const products = records
      .filter((r) => r.module === "inventory")
      .map((r) => {
        const m = menus.get(r.id),
          d: Data = {
            ...r.data,
            ...m?.data,
            unit: r.data.unit,
            quantity: r.data.quantity,
            threshold: r.data.threshold,
          };
        const entries = byStock.get(r.id) ?? [];
        let received = 0,
          sold = 0;
        for (const entry of entries) {
          if (entry.module === "purchasing" && entry.data.status === "Received")
            received += entry.data.quantity;
          if (entry.module === "orders") sold += entry.data.consumption[r.id];
        }
        return {
          ...r,
          data: d,
          menuId: m?.id,
          onHand: getStock(r, entries),
          received: round(received),
          sold: round(sold),
        };
      });
    const suppliers = records.filter(
      (r) =>
        r.module === "retail" &&
        r.data.kind === "supplier" &&
        r.data.status !== "Inactive",
    );
    const returns = records.filter(
      (r) => r.module === "retail" && r.data.kind === "purchaseReturn",
    );
    const receipts = records
      .filter((r) => r.module === "purchasing")
      .sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
    return { products, receipts, suppliers, returns };
  }, [records]);
  const lookup = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );
  const product = (id: string) => lookup.get(id);
  const source = receipts.find((r) => r.id === draft.sourceId);
  const remaining = (r: Entry) =>
    round(
      r.data.quantity -
        returns
          .filter((x) => x.data.sourceId === r.id)
          .reduce((sum, x) => sum + x.data.quantity, 0),
    );
  const stock = product(draft.stockId);
  const groups = choices(products.map((p) => p.data.category));
  const masters = (kind: string) =>
    records.filter(
      (r) =>
        r.module === "retail" &&
        r.data.kind === kind &&
        r.data.status !== "Inactive",
    );
  const cmp = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const results = products
    .filter(
      ({ data: d, onHand }) =>
        (!group || d.category === group) &&
        (!sub || d.subcategory === sub) &&
        (!filter ||
          (filter === "Available"
            ? onHand > 0
            : filter === "Low"
              ? onHand > 0 && onHand <= d.threshold
              : onHand === 0)) &&
        norm(
          [
            d.name,
            d.sku,
            d.barcode,
            d.alias,
            d.brand,
            d.category,
            d.subcategory,
            d.location,
            d.altCode,
          ].join(" "),
        ).includes(norm(q)),
    )

    .sort((a, b) => {
      switch (sort) {
        case "name":
          return cmp.compare(a.data.name, b.data.name);
        case "nameDesc":
          return cmp.compare(b.data.name, a.data.name);
        case "price":
          return (b.data.price || 0) - (a.data.price || 0);
        case "priceAsc":
          return (a.data.price || 0) - (b.data.price || 0);
        case "high":
          return b.onHand - a.onHand;
        case "low":
          return a.onHand - b.onHand;
        case "codeDesc":
          return cmp.compare(b.data.sku || "", a.data.sku || "");
        default:
          return cmp.compare(a.data.sku || "", b.data.sku || "");
      }
    });
  const count = results.length,
    size = 30,
    offset = page * size;
  const patch = (data: Data) => set((prev) => ({ ...prev, ...data }));
  function open(title: string, data: Data = {}) {
    set(data);
    show(title);
    fail("");
    notify("");
  }
  const edit = (p?: (typeof products)[number]) =>
    open(
      p ? "Edit product" : "Add product",
      p
        ? { ...p.data, id: p.id, menuId: p.menuId }
        : {
            unit: "pcs",
            quantity: 0,
            threshold: 5,
            status: "Available",
            category: "General",
            sku: "P-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
          },
    );
  const [extras, setExtras] = useState<Data[]>([]);
  function changeLine(i: number, values: Data) {
    setExtras(extras.map((r, j) => (i === j ? { ...r, ...values } : r)));
  }
  function buy(id = "") {
    setExtras([]);
    open("New purchase", {
      stockId: id,
      unitCost: product(id)?.data.cost ?? "",
      quantity: 1,
      date: today(),
      discount: 0,
      freight: 0,
      paid: 0,
      status: "Received",
    });
  }
  const firstAmount = source
    ? Number(draft.quantity) === remaining(source)
      ? cents(
          source.data.amount -
            returns
              .filter((r) => r.data.sourceId === source.id)
              .reduce((s, r) => s + r.data.amount, 0),
        )
      : cents((source.data.amount * draft.quantity) / source.data.quantity)
    : cents(
        draft.quantity * draft.unitCost -
          Number(draft.discount || 0) +
          Number(draft.freight || 0),
      );
  const lineAmount = (line: Data) =>
    cents(
      line.quantity * line.unitCost -
        Number(line.discount || 0) +
        Number(line.freight || 0),
    );
  const amount = source
    ? firstAmount
    : cents(extras.reduce((sum, line) => sum + lineAmount(line), firstAmount));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    lock(true);
    fail("");
    try {
      if (modal === "Add product" || modal === "Edit product") {
        const { id, menuId, stockId, quantity, threshold, unit, ...rest } =
          draft;
        const categoryId = masters("category").find(
          (r) => norm(r.data.name) === norm(draft.category),
        )?.id;
        const subcategoryId = masters("subcategory").find(
          (r) =>
            norm(r.data.name) === norm(draft.subcategory) &&
            (!r.data.parentId || r.data.parentId === categoryId),
        )?.id;
        const brandId = masters("brand").find(
          (r) => norm(r.data.name) === norm(draft.brand),
        )?.id;
        const unitId =
          masters("unit").find((r) => r.data.symbol === unit)?.id ||
          draft.unitId;
        if (
          draft.packSize &&
          (!Number.isSafeInteger(Number(draft.packSize)) ||
            Number(draft.packSize) < 1)
        )
          throw Error("Pack size must be a positive whole number.");
        for (const key of ["category", "subcategory", "brand", "unit"]) {
          const value = norm(draft[key]);
          if (!value) continue;
          const linked = records.filter(
            (r) =>
              r.module === "retail" &&
              r.data.kind === key &&
              norm(key === "unit" ? r.data.symbol : r.data.name) === value,
          );
          if (
            linked.length &&
            !linked.some(
              (r) =>
                r.data.status !== "Inactive" &&
                (!r.data.parentId || r.data.parentId === categoryId),
            )
          )
            throw Error(
              "Choose an active " + key + " that matches this product.",
            );
        }
        const data = {
          ...rest,
          unit,
          unitId,
          categoryId,
          subcategoryId,
          brandId,
          name: draft.name.trim(),
          category: draft.category.trim(),
          sku: draft.sku.trim(),
          barcode: (draft.barcode || "").trim(),
          cost: Number(draft.cost),
          price: Number(draft.price),
          wholesalePrice: Number(draft.wholesalePrice || draft.price),
          status: draft.status || "Available",
        };
        if (!data.name || !data.category || !data.sku)
          throw Error("Enter a name, category and code.");
        const ids = [norm(data.sku), norm(data.barcode)].filter(Boolean);
        if (
          products.some(
            (p) =>
              p.id !== id &&
              [p.data.sku, p.data.barcode].some((v) => ids.includes(norm(v))),
          )
        )
          throw Error("Another product has this code or barcode.");
        await ctx.save(
          "retailProduct",
          {
            inventory: {
              ...data,
              quantity: Number(quantity),
              threshold: Number(threshold),
              unit,
            },
            menu: data,
            menuId,
          },
          id,
        );
        notify("Product saved in inventory and the sales catalog.");
      } else if (modal === "New purchase" || modal === "Purchase return") {
        const party = suppliers.find((r) => r.id === draft.partyId);
        if (!stock || (!party && !source))
          throw Error("Choose a product and supplier.");
        if (
          !Number.isFinite(amount) ||
          amount < 0 ||
          Number(draft.paid) > amount
        )
          throw Error("Check the total and payment.");
        if (
          source &&
          Number(draft.quantity) > Math.min(remaining(source), stock.onHand)
        )
          throw Error("Quantity exceeds available return stock.");
        const data = {
          ...draft,
          amount,
          quantity: Number(draft.quantity),
          paid: Number(draft.paid),
          supplier: party?.data.name || source?.data.supplier,
          name: stock.data.name + " · " + draft.invoice,
        };
        if (source)
          await ctx.save("retail", { ...data, kind: "purchaseReturn" });
        else if (extras.length) {
          let remainingPaid = Number(draft.paid);
          const rows = [draft, ...extras].map((line) => {
            const target = product(line.stockId),
              total = lineAmount(line);
            if (!target || total < 0 || !Number.isFinite(total))
              throw Error("Check each product and amount.");
            const paid = Math.min(remainingPaid, total);
            remainingPaid = cents(remainingPaid - paid);
            return {
              ...data,
              stockId: target.id,
              quantity: Number(line.quantity),
              unitCost: Number(line.unitCost),
              discount: Number(line.discount || 0),
              freight: Number(line.freight || 0),
              amount: total,
              paid,
              name: target.data.name + " · " + draft.invoice,
            };
          });
          await ctx.save("retailPurchase", { rows });
        } else
          await ctx.save("purchasing", {
            ...data,
            unitCost: Number(draft.unitCost),
            discount: Number(draft.discount),
            freight: Number(draft.freight),
          });
        notify(
          source
            ? "Purchase return recorded."
            : draft.status === "Received"
              ? "Purchase received in stock."
              : "Purchase order saved.",
        );
      } else if (modal === "Receive purchase" && source) {
        await ctx.save(
          "purchasing",
          { ...source.data, status: "Received", receivedDate: today() },
          source.id,
        );
        notify("Stock received.");
      }
      show("");
    } catch (err) {
      fail(err instanceof Error ? err.message : "Could not save this entry.");
    } finally {
      lock(false);
    }
  }
  function input(
    label: string,
    key: string,
    type = "text",
    required = false,
    max?: number,
    list?: string,
  ) {
    return (
      <label>
        {label}
        <input
          type={type}
          list={list}
          min={
            type === "number"
              ? key === "quantity" &&
                ["Purchase return", "New purchase"].includes(modal)
                ? 0.000001
                : 0
              : undefined
          }
          step={
            type === "number"
              ? ["quantity", "threshold"].includes(key)
                ? 0.000001
                : 0.01
              : undefined
          }
          max={max}
          maxLength={180}
          value={draft[key] ?? ""}
          required={required}
          onChange={(e) =>
            patch({
              [key]: e.target.value,
              ...(key === "category" ? { subcategory: "" } : {}),
            })
          }
        />
      </label>
    );
  }
  function pick(label: string, key: string, items: string[]) {
    return (
      <label>
        {label}
        <select
          value={draft[key] || items[0]}
          disabled={key === "unit" && !!draft.id}
          onChange={(e) => patch({ [key]: e.target.value })}
        >
          {items.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
    );
  }

  const margin = (d: Data) =>
    d.price > 0 ? cents(((d.price - (d.cost || 0)) * 100) / d.price) : 0;
  const heads = stockView
    ? [
        "Code",
        "Product",
        "Opening",
        "Received",
        "Sold",
        "Net returns",
        "Low at",
        "On hand",
      ]
    : [
        "Sr",
        "Code",
        "Product name",
        "Category",
        "Unit",
        "Pack",
        "Purchase (Rs.)",
        "Margin",
        "Retail (Rs.)",
        "W.P. (Rs.)",
        "Stock",
      ];
  const exportRows = () =>
    download(
      [
        heads,
        ...results.map(
          ({ data: d, onHand, received, sold, stockAdjustment }, i) =>
            stockView
              ? [
                  d.sku,
                  d.name,
                  d.quantity,
                  received,
                  sold,
                  stockAdjustment || 0,
                  d.threshold,
                  onHand,
                ]
              : [
                  i + 1,
                  d.sku,
                  d.name,
                  d.category,
                  d.unit,
                  d.packSize || 1,
                  d.cost,
                  margin(d) + "%",
                  d.price,
                  d.wholesalePrice,
                  onHand,
                ],
        ),
      ],
      tab,
    );
  const movements = stock
    ? records
        .filter(
          (r) =>
            (r.module === "purchasing" &&
              r.data.status === "Received" &&
              r.data.stockId === stock.id) ||
            (r.module === "orders" && r.data.consumption?.[stock.id]) ||
            (r.module === "retail" &&
              !!r.data.restock?.[stock.id] &&
              ["purchaseReturn", "saleReturn"].includes(r.data.kind)),
        )
        .sort((a, b) => dateOf(b).localeCompare(dateOf(a)))
    : [];
  return (
    <div className={purchases ? "rs-vouchers" : "rs-stock"}>
      {message && (
        <div className="rs-note" role="status">
          {message}
        </div>
      )}
      {purchases ? (
        <Purchase
          {...{ ctx, products, suppliers, receipts, returns, remaining, open }}
        />
      ) : (
        <>
          <div className="rs-toolbar">
            <label className="rs-search">
              <ScanBarcode size={15} />
              Search
              <input
                autoFocus={finder}
                placeholder="Search code, title, barcode…"
                aria-label="Search records"
                value={q}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && results.length === 1)
                    open("Product details", { stockId: results[0].id });
                }}
              />
            </label>
            <label>
              Category
              <select
                value={group}
                onChange={(e) => {
                  category(e.target.value);
                  setSub("");
                }}
              >
                <option value="">All categories</option>
                {choices([
                  ...groups,
                  ...masters("category").map((r) => r.data.name),
                ]).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Sub category
              <select
                disabled={!group}
                value={sub}
                onChange={(e) => setSub(e.target.value)}
              >
                <option value="">All subcategories</option>
                {choices(
                  products
                    .filter((p) => p.data.category === group)
                    .map((p) => p.data.subcategory),
                ).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Stock
              <select value={filter} onChange={(e) => status(e.target.value)}>
                <option value="">All stock</option>
                <option value="Available">In stock</option>
                <option value="Low">Low stock</option>
                <option>Out of stock</option>
              </select>
            </label>
            <label>
              Sort
              <select
                aria-label="Sort products"
                value={sort}
                onChange={(e) => order(e.target.value)}
              >
                <option value="code">Code (asc)</option>
                <option value="codeDesc">Code (desc)</option>
                <option value="name">Name A–Z</option>
                <option value="nameDesc">Name Z–A</option>
                <option value="high">Most stock</option>
                <option value="low">Least stock</option>
                <option value="price">Highest price</option>
                <option value="priceAsc">Lowest price</option>
              </select>
            </label>
            <button className="plain" onClick={reset}>
              Reset
            </button>
            <button
              className="plain"
              disabled={!count}
              onClick={exportRows}
              title="Export CSV"
              aria-label="Export CSV"
            >
              <Download size={15} />
            </button>
            <span>{count} products</span>
            <button onClick={() => edit()}>
              <Plus size={15} />
              Add product
            </button>
          </div>
          <div className="rs-scroll">
            <table>
              <thead>
                <tr>
                  {heads.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {results.slice(offset, offset + size).map((p, i) => {
                  const d = p.data;
                  return (
                    <tr
                      key={p.id}
                      onDoubleClick={() =>
                        open("Product details", { stockId: p.id })
                      }
                    >
                      {!stockView && <td>{offset + i + 1}</td>}
                      <td>
                        {d.sku || "—"}
                        <small>{d.barcode}</small>
                      </td>
                      <td>
                        <button
                          className="plain"
                          onClick={() =>
                            open("Product details", { stockId: p.id })
                          }
                        >
                          {d.name}
                        </button>
                        <small>{d.alias || d.brand}</small>
                      </td>
                      {stockView ? (
                        <>
                          <td>{d.quantity}</td>
                          <td>{p.received}</td>
                          <td>{p.sold}</td>
                          <td>{p.stockAdjustment || 0}</td>
                          <td>{d.threshold}</td>
                        </>
                      ) : (
                        <>
                          <td>
                            {d.category}
                            <small>{d.subcategory}</small>
                          </td>
                          <td>{d.unit}</td>
                          <td>{d.packSize || 1}</td>
                          <td>{money(d.cost || 0)}</td>
                          <td>{margin(d)}%</td>
                          <td>{p.menuId ? money(d.price) : "Unlinked"}</td>
                          <td>{money(d.wholesalePrice ?? d.price ?? 0)}</td>
                        </>
                      )}
                      <td>
                        <strong
                          className={p.onHand <= d.threshold ? "rs-low" : ""}
                        >
                          {p.onHand} {d.unit}
                        </strong>
                      </td>
                      <td>
                        <button className="plain" onClick={() => edit(p)}>
                          Edit
                        </button>
                        <button className="plain" onClick={() => buy(p.id)}>
                          Buy
                        </button>
                        <button
                          aria-label={"History for " + d.name}
                          className="plain"
                          onClick={() =>
                            open("Product details", { stockId: p.id })
                          }
                        >
                          <History size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!count && (
            <div className="rs-empty">
              <Search size={25} />
              <h3>
                {purchases ? "No purchases found" : "No matching products"}
              </h3>
              <p>
                {q || filter || group
                  ? "Try changing your filters."
                  : purchases
                    ? "Choose a product and supplier to record a purchase."
                    : "Add a product to set its price and opening stock."}
              </p>
            </div>
          )}
          <div className="rs-foot">
            {count} products ·{" "}
            {"Stock at cost " +
              money(
                results.reduce((n, p) => n + p.onHand * (p.data.cost || 0), 0),
              )}
            <div>
              <button
                className="plain"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>{" "}
              {page + 1} / {Math.max(1, Math.ceil(count / size))}{" "}
              <button
                className="plain"
                disabled={offset + size >= count}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
      {modal && (
        <Popup title={modal} close={() => show("")} busy={busy}>
          {modal === "Product details" && stock ? (
            <>
              <h3>
                {stock.data.name} · {stock.onHand} {stock.data.unit}
              </h3>
              <p>{stock.data.description}</p>
              <p>
                Retail {money(stock.data.price || 0)} · Wholesale{" "}
                {money(stock.data.wholesalePrice ?? stock.data.price ?? 0)} ·
                Location {stock.data.location || "—"}
              </p>
              <div className="rs-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Movement</th>
                      <th>Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((r) => {
                      const delta =
                        r.module === "purchasing"
                          ? r.data.quantity
                          : r.module === "orders"
                            ? -r.data.consumption[stock.id]
                            : r.data.restock[stock.id];
                      return (
                        <tr key={r.id}>
                          <td>{dateOf(r)}</td>
                          <td>{r.data.name}</td>
                          <td>
                            {delta > 0 ? (
                              <ArrowDownLeft size={14} />
                            ) : (
                              <ArrowUpRight size={14} />
                            )}
                            {delta}
                          </td>
                        </tr>
                      );
                    })}
                    <tr>
                      <td>{dateOf(stock)}</td>
                      <td>Opening balance</td>
                      <td>{stock.data.quantity}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="rs-foot">
                <button className="plain" onClick={() => edit(stock)}>
                  Edit product
                </button>
                <button onClick={() => buy(stock.id)}>New purchase</button>
              </div>
            </>
          ) : (
            <form onSubmit={submit}>
              {modal === "Receive purchase" ? (
                <p>
                  Receive {source?.data.quantity} {stock?.data.unit} of{" "}
                  {stock?.data.name} from {source?.data.supplier}? Posted
                  purchases cannot be edited.
                </p>
              ) : modal === "New purchase" || modal === "Purchase return" ? (
                <>
                  {source ? (
                    <p>
                      {stock?.data.name} · {source.data.supplier} ·{" "}
                      {remaining(source)} returnable
                    </p>
                  ) : (
                    <>
                      <label>
                        Supplier
                        <select
                          value={draft.partyId || ""}
                          required
                          onChange={(e) => patch({ partyId: e.target.value })}
                        >
                          <option value="">Select supplier</option>
                          {suppliers.map((s) => (
                            <option value={s.id} key={s.id}>
                              {s.data.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {!suppliers.length && (
                        <button
                          type="button"
                          onClick={() => {
                            show("");
                            ctx.go("Parties");
                          }}
                        >
                          Add a supplier in Parties
                        </button>
                      )}
                      <label>
                        Product
                        <select
                          required
                          value={draft.stockId}
                          onChange={(e) =>
                            patch({
                              stockId: e.target.value,
                              unitCost:
                                product(e.target.value)?.data.cost ?? "",
                            })
                          }
                        >
                          <option value="">Select product</option>
                          {products.map((s) => (
                            <option value={s.id} key={s.id}>
                              {s.data.name} · {s.onHand} {s.data.unit}
                            </option>
                          ))}
                        </select>
                      </label>
                      {!products.length && (
                        <button type="button" onClick={() => edit()}>
                          Add product
                        </button>
                      )}
                    </>
                  )}
                  <div className="rs-fields">
                    {!source &&
                      input("Invoice number", "invoice", "text", true)}
                    {input("Date", "date", "date", true)}
                    {input(
                      "Quantity",
                      "quantity",
                      "number",
                      true,
                      source ? remaining(source) : undefined,
                    )}
                    {!source && (
                      <>
                        {input("Unit cost", "unitCost", "number", true)}
                        {input("Discount (Rs)", "discount", "number")}
                        {input("Freight (Rs)", "freight", "number")}
                        {pick("Status", "status", ["Received", "Ordered"])}
                      </>
                    )}
                    {input(
                      source ? "Refund received" : "Amount paid",
                      "paid",
                      "number",
                      true,
                      Math.max(0, amount) || 0,
                    )}
                  </div>
                  <div className="rs-note">
                    {!source && (
                      <div style={{ width: "100%" }}>
                        {extras.map((line, i) => (
                          <div className="rs-fields" key={i}>
                            <label>
                              Product {i + 2}
                              <select
                                required
                                value={line.stockId}
                                onChange={(e) =>
                                  changeLine(i, {
                                    stockId: e.target.value,
                                    unitCost:
                                      product(e.target.value)?.data.cost ?? "",
                                  })
                                }
                              >
                                <option value="">Select product</option>
                                {products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.data.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {Object.entries({
                              quantity: "Quantity",
                              unitCost: "Unit cost",
                              discount: "Discount",
                              freight: "Freight",
                            }).map(([key, label]) => (
                              <label key={key}>
                                {label}
                                <input
                                  required
                                  type="number"
                                  min={key === "quantity" ? 0.000001 : 0}
                                  step={key === "quantity" ? 0.000001 : 0.01}
                                  value={line[key]}
                                  onChange={(e) =>
                                    changeLine(i, { [key]: e.target.value })
                                  }
                                />
                              </label>
                            ))}
                            <span>{money(lineAmount(line) || 0)}</span>
                            <button
                              type="button"
                              className="plain"
                              onClick={() =>
                                setExtras(extras.filter((_, j) => j !== i))
                              }
                            >
                              Remove line
                            </button>
                          </div>
                        ))}
                        <button
                          className="plain"
                          type="button"
                          onClick={() =>
                            setExtras([
                              ...extras,
                              {
                                stockId: "",
                                quantity: 1,
                                unitCost: "",
                                discount: 0,
                                freight: 0,
                              },
                            ])
                          }
                        >
                          + Add purchase line
                        </button>
                      </div>
                    )}
                    Total {money(amount || 0)} · Outstanding{" "}
                    {money((amount || 0) - Number(draft.paid))}{" "}
                    <button
                      type="button"
                      className="plain"
                      onClick={() => patch({ paid: Math.max(0, amount || 0) })}
                    >
                      Pay in full
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="rs-fields">
                    {input("Product name", "name", "text", true)}
                    {input("Urdu name", "alias")}
                    {input("Product code", "sku", "text", true)}
                    {input("Barcode", "barcode")}
                    {input("Additional code", "altCode")}
                    {input("Location", "location")}
                    {["category", "subcategory", "brand"].map((key, i) => (
                      <div key={key}>
                        {input(
                          ["Category", "Subcategory", "Brand"][i],
                          key,
                          "text",
                          i === 0,
                          undefined,
                          "rs-" + key,
                        )}
                        <datalist id={"rs-" + key}>
                          {choices([
                            ...products.map((p) => p.data[key]),
                            ...records
                              .filter(
                                (r) =>
                                  r.module === "retail" &&
                                  r.data.kind === key &&
                                  r.data.status !== "Inactive" &&
                                  (!r.data.parentId ||
                                    masters("category").find(
                                      (m) => m.id === r.data.parentId,
                                    )?.data.name === draft.category),
                              )
                              .map((r) => r.data.name),
                          ]).map((v) => (
                            <option key={v} value={v} />
                          ))}
                        </datalist>
                      </div>
                    ))}
                    {pick(
                      "Unit",
                      "unit",
                      choices([
                        ...units,
                        draft.unit,
                        ...masters("unit").map((r) => r.data.symbol),
                      ]),
                    )}
                    {input("Pack size", "packSize", "number")}
                    {pick("Sales status", "status", [
                      "Available",
                      "Unavailable",
                    ])}
                    {input("Unit cost", "cost", "number", true)}
                    {input("Retail price", "price", "number", true)}
                    {input("Wholesale price", "wholesalePrice", "number")}
                    {input("Opening quantity", "quantity", "number", true)}
                    {input("Low stock at", "threshold", "number", true)}
                    {input("Description", "description")}
                  </div>
                  <div className="rs-note">
                    Profit per unit{" "}
                    {money((draft.price || 0) - (draft.cost || 0))} · Margin{" "}
                    {draft.price > 0
                      ? cents(
                          ((draft.price - (draft.cost || 0)) * 100) /
                            draft.price,
                        )
                      : 0}
                    %
                  </div>
                </>
              )}
              {error && <div role="alert">{error}</div>}
              <button type="submit" disabled={busy}>
                {busy
                  ? "Saving…"
                  : modal === "Receive purchase"
                    ? "Confirm receipt"
                    : modal === "Purchase return"
                      ? "Save return"
                      : modal === "New purchase"
                        ? "Save purchase"
                        : "Save product"}
              </button>
            </form>
          )}
        </Popup>
      )}
    </div>
  );
}

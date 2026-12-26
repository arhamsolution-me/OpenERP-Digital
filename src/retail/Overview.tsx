import { useMemo, useState } from "react";
import {
  Plus,
  Wallet, Undo2, Truck,
  ChartSpline,
  ChartLine,
  ReceiptText,
  PackageOpen,
} from "lucide-react";
import { type Entry, money, round } from "../operations/model";
import "./Overview.css";

const day = (d: Date) =>
  new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const short = (date: string) =>
  new Date(date + "T12:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
const compact = new Intl.NumberFormat("en-GB", {
  notation: "compact",
  maximumFractionDigits: 1,
});
function summarize(rows: Entry[], period: number, today: string) {
  const series = Array.from({ length: period }, (_, i) => {
    const d = new Date(today + "T12:00");
    d.setDate(d.getDate() + 1 + i - period);
    return { date: day(d), sales: 0, purchases: 0 };
  });
  const dates = new Map(series.map((p) => [p.date, p]));
  const movement = new Map<string, number>();
  const adjust = (id: string, n: number) =>
    movement.set(id, (movement.get(id) || 0) + n);
  const invoices: Entry[] = [];
  let sales = 0,
    purchases = 0,
    returns = 0;
  for (const r of rows) {
    const d = r.data;
    if (r.module === "orders")
      for (const [k, v] of Object.entries(d.consumption || {}))
        adjust(k, -Number(v));
    if (r.module === "purchasing" && d.status === "Received")
      adjust(d.stockId, Number(d.quantity));
    const point = dates.get(d.date || day(new Date(r.created_at)));
    if (!point || d.status === "Cancelled" || d.payment === "Refunded")
      continue;
    if (
      r.module === "orders" &&
      (d.status === "Completed" || (d.retail && d.status === "Ready"))
    ) {
      invoices.push(r);
      const value = Number(d.total);
      sales += value;
      point.sales += value;
    } else if (r.module === "purchasing" && d.status === "Received") {
      purchases += d.amount;
      point.purchases += d.amount;
    } else if (r.module === "retail" && d.kind === "saleReturn")
      returns += d.amount;
  }
  const stock = rows
    .filter((r) => r.module === "inventory")
    .map((r) => ({
      ...r,
      onHand: round(
        r.data.quantity + (r.stockAdjustment || 0) + (movement.get(r.id) || 0),
      ),
    }));
  const low = stock
    .filter((r) => r.onHand <= r.data.threshold)
    .sort((a, b) => a.onHand - b.onHand);
  const out = low.filter((r) => r.onHand <= 0).length;
  invoices.sort(
    (a, b) =>
      (b.data.date || b.created_at).localeCompare(
        a.data.date || a.created_at,
      ) || b.created_at.localeCompare(a.created_at),
  );
  return {
    series,
    sales,
    returns,
    purchases,
    invoices,
    low,
    count: stock.length,
    buckets: [stock.length - low.length, low.length - out, out],
  };
}
type Summary = ReturnType<typeof summarize>;
function Trend({ summary: s }: { summary: Summary }) {
  const [curve, setCurve] = useState(false),
    [j, pick] = useState<number | null>(null);
  const { series } = s,
    n = series.length;
  const max = Math.max(1, ...series.flatMap((d) => [d.sales, d.purchases]));
  const power = Math.pow(10, Math.floor(Math.log10(max)));
  const limit = Math.ceil(max / power) * power;
  const x = (i: number) => (i * 1000) / (n - 1);
  const y = (val: number) => 196 - (val / limit) * 190;
  const line = (key: "sales" | "purchases") =>
    series
      .map((d, i) => {
        if (!i) return "M0 " + y(d[key]);
        const mid = x(i - 0.5);
        return (
          (curve
            ? "C" +
              mid +
              " " +
              y(series[i - 1][key]) +
              " " +
              mid +
              " " +
              y(d[key]) +
              " "
            : "L") +
          x(i) +
          " " +
          y(d[key])
        );
      })
      .join(" ");
  const idx = j ?? n - 1,
    point = series[idx];
  return (
    <section className="ro-chart">
      <div className="ro-bar">
        <h2>Daily trade</h2>
        {series.some(d=>d.sales || d.purchases) &&
        <div className="ro-toggle">
          {[ChartLine, ChartSpline].map((Icon, i) => (
            <button
              key={i}
              aria-label={i ? "Smooth curve" : "Straight lines"}
              title={i ? "Smooth curve" : "Straight lines"}
              aria-pressed={curve === !!i}
              onClick={() => setCurve(!!i)}
            >
              <Icon size={18} />
            </button>
          ))}
        </div>}
      </div>
      {!series.some(d=>d.sales || d.purchases) ? (
        <div className="ro-empty">
          <ChartSpline size={36} strokeWidth={1.5}/>
          <strong>No trade recorded this period</strong>
          <span>Posted sales and purchases will appear here.</span>
        </div>
      ) : <>
      <div className="ro-legend" aria-live="polite">
        <b>{short(point.date)}</b>
        <span>
          Sales <strong>{money(point.sales)}</strong>
        </span>
        <span>
          Purchases <strong>{money(point.purchases)}</strong>
        </span>
      </div>
      <div
        className="ro-plot"
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          pick(
            Math.max(
              0,
              Math.min(
                n - 1,
                Math.round(((e.clientX - box.left) / box.width) * (n - 1)),
              ),
            ),
          );
        }}
        onPointerLeave={() => pick(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((r) => (
          <span key={r} style={{ top: y(limit * r) / 2 + "%" }}>
            {compact.format(r * limit)}
          </span>
        ))}
        <svg
          viewBox="0 0 1000 200"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g key={String(curve)}>
            {(["sales", "purchases"] as const).map((k, i) => (
              <path
                key={k}
                pathLength={1}
                d={line(k)}
                stroke={i ? "#a55a28" : "#08765b"}
                strokeWidth={i ? 2 : 3}
                className="ro-draw"
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        </svg>
        {j !== null && <i style={{ left: x(idx) / 10 + "%" }} />}
        {(["purchases", "sales"] as const).map((k) => (
          <em
            key={k}
            style={{
              background: k === "sales" ? "#08765b" : "#a55a28",
              left: x(idx) / 10 + "%",
              top: y(point[k]) / 2 + "%",
            }}
          />
        ))}
        <input
          aria-label="Inspect trade by day"
          aria-valuetext={
            short(point.date) +
            ", sales " +
            money(point.sales) +
            ", purchases " +
            money(point.purchases)
          }
          type="range"
          min="0"
          max={n - 1}
          value={idx}
          onChange={(e) => pick(+e.target.value)}
        />
      </div>
      <div className="ro-dates">
        {[0, 1, 2, 3].map((i) => (
          <span key={i}>
            {short(series[Math.round(((n - 1) * i) / 3)].date)}
          </span>
        ))}
      </div>
      </>}
    </section>
  );
}
const colours = ["#08715b", "#cf853c", "#934552"];
function Stock({ summary: s }: { summary: Summary }) {
  return (
    <section className="ro-stock">
      <h2>Stock on hand</h2>
      <div className="ro-ring">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle
            cx={50}
            cy={50}
            r={41}
            fill="none"
            stroke="#e8efea"
            strokeWidth={13}
          />
          {s.count > 0 &&
            s.buckets.map((v, i) => (
              <circle
                key={i}
                cx={50}
                cy={50}
                r={41}
                transform="rotate(-90 50 50)"
                pathLength={100}
                fill="none"
                stroke={colours[i]}
                strokeWidth={13}
                strokeDasharray={(100 * v) / s.count + " 100"}
                strokeDashoffset={
                  (-100 * s.buckets.slice(0, i).reduce((a, b) => a + b, 0)) /
                  s.count
                }
              />
            ))}
        </svg>
        <div>
          <b>{s.count.toLocaleString()}</b>Products
        </div>
      </div>
      {["Above threshold", "Low stock", "Out of stock"].map((t, i) => (
        <div key={t} className="ro-key">
          <i style={{ background: colours[i] }} />
          {t}
          <strong>{s.buckets[i]}</strong>
        </div>
      ))}
    </section>
  );
}
export default function RetailOverview({
  b,
  rows,
  go,
}: {
  b: { name: string };
  rows: Entry[];
  go: (tab: string) => void;
}) {
  const [period, change] = useState(7),
    today = day(new Date());
  const s = useMemo(
    () => summarize(rows, period, today),
    [rows, period, today],
  );
  return (
    <div className="retail-overview">
      <div className="ro-bar ro-head">
        <div>
          <h1>{b.name}</h1>
          <span>
            {short(s.series[0].date)} to {short(today)}
          </span>
        </div>
        <label>
          Period
          <select value={period} onChange={(e) => change(+e.target.value)}>
            {[7, 30, 90].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
        </label>
        <button onClick={() => go("Sales")}>
          <Plus size={16} />
          New sale
        </button>
      </div>
      <div className="ro-sheet">
        <dl>
          {([
            ["Net sales", money(s.sales - s.returns), Wallet],
            ["Invoices", s.invoices.length, ReceiptText],
            ["Sales returns", money(s.returns), Undo2],
            ["Purchases received", money(s.purchases), Truck],
          ] as const).map(([k, v, Icon]) => (
            <div key={k}>
              <dt>{k}<Icon size={18} aria-hidden/></dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="ro-grid">
          <Trend key={period} summary={s} />
          <Stock summary={s} />
        </div>
      </div>
      <div className="ro-grid ro-bottom">
        <section>
          <div className="ro-bar">
            <h2>Recent invoices</h2>
            <button
              className="plain"
              onClick={() => go("Sales History & Invoices")}
            >
              View history
            </button>
          </div>
          {!s.invoices.length ? (
            <p>
              <ReceiptText size={18} />
              No sales recorded in this period.
            </p>
          ) : (
            s.invoices.slice(0, 5).map((r) => (
              <div key={r.id} className="ro-row">
                <span>{r.data.name}</span>
                <span>
                  {r.data.customer || "Walk-in"}
                  <small>
                    {short(r.data.date || day(new Date(r.created_at)))}
                  </small>
                </span>
                <span>{r.data.payment === "Paid" ? "Paid" : "Credit"}</span>
                <strong>{money(r.data.total)}</strong>
              </div>
            ))
          )}
        </section>
        <section>
          <div className="ro-bar">
            <h2>Reorder list</h2>
            <button
              className="plain"
              onClick={() => go(s.low.length ? "Purchases" : "Products")}
            >
              {s.low.length ? "Purchase" : "Product info"}
            </button>
          </div>
          {s.low.length ? (
            s.low.slice(0, 5).map((r) => (
              <div className="ro-row" key={r.id}>
                <span>
                  {r.data.name}
                  <small>
                    Threshold {r.data.threshold} {r.data.unit}
                  </small>
                </span>
                <strong>
                  {r.onHand} {r.data.unit}
                </strong>
              </div>
            ))
          ) : (
            <p>
              <PackageOpen size={18} />
              {s.count
                ? "All products are above their thresholds."
                : "Add products to track stock levels."}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

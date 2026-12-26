import {Action} from "./Popup"
import { useState, useMemo, useEffect, useRef } from "react";
import { ArrowRight, Download, Plus, X } from "lucide-react";
import type { Business, Entry } from "./api";
import "./finance.css";

type Props = {
  records: Entry[];
  save: (
    module: string,
    data: Record<string, any>,
    id?: string,
  ) => Promise<void>;
  business: Business;
};
const chart = [
  ["1000", "Cash", "Assets"],
  ["1010", "Bank & card clearing", "Assets"],
  ["1100", "Accounts receivable", "Assets"],
  ["1200", "Inventory", "Assets"],
  ["1500", "Equipment", "Assets"],
  ["2000", "Accounts payable", "Liabilities"],
  ["2100", "Loans payable", "Liabilities"],
  ["3000", "Owner capital", "Equity"],
  ["3100", "Owner withdrawals", "Equity"],
  ["4000", "Sales", "Income"],
  ["4100", "Tuition", "Income"],
  ["4200", "Other income", "Income"],
  ["5000", "Cost of goods sold", "Expenses"],
  ["5100", "Operating expenses", "Expenses"],
  ["5200", "Payroll", "Expenses"],
] as const;
type Group = (typeof chart)[number][2];
const names = new Map<string, string>(
  chart.map(([code, name]) => [code, name]),
);
type Posting = {
  id: string;
  date: string;
  name: string;
  source: string;
  debit: string;
  credit: string;
  cents: bigint;
};
const format = new Intl.NumberFormat("en-PK");
function currency(c: bigint) {
  const abs = c < 0n ? -c : c;
  return (
    (c < 0n ? "−" : "") +
    format.format(abs / 100n) +
    "." +
    String(abs % 100n).padStart(2, "0")
  );
}
const businessDay = (value: string) => value.slice(0, 10);
function buildJournal(records: Entry[]) {
  const entries: Posting[] = [];
  let invalid = 0;
  for (const r of records) {
    const d = r.data;
    let debit = "",
      credit = "",
      source = "",
      date = d.paidAt || r.created_at;
    switch (r.module) {
      case "accounting":
        debit = d.debit;
        credit = d.credit;
        source = "Journal";
        date = d.date;
        break;
      case "expenses":
        debit = "5100";
        credit = "1000";
        date = d.date;
        source = "Expense";
        break;
      case "payroll":
        if (d.status !== "Paid") continue;
        debit = "5200";
        credit = "1000";
        source = "Payroll";
        break;
      case "orders":
      case "billing":
      case "fees":
        if (!["Paid", "Refunded"].includes(d.payment)) continue;
        debit = ["Card", "Bank transfer"].includes(d.method) ? "1010" : "1000";
        credit = r.module === "fees" ? "4100" : "4000";
        source =
          r.module === "orders"
            ? "Order"
            : r.module === "fees"
              ? "Fee"
              : "Receipt";
        break;
      default:
        continue;
    }
    const amount = Math.round(
      Number(r.module === "orders" ? d.total : d.amount) * 100,
    );
    if (
      !Number.isSafeInteger(amount) ||
      amount < 0 ||
      !names.has(debit) ||
      !names.has(credit) ||
      debit === credit ||
      typeof date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}/.test(date)
    ) {
      invalid++;
      continue;
    }
    if (!amount) continue;
    const entry = {
      id: r.id,
      date: businessDay(date),
      name: String(d.name || r.id),
      source,
      debit,
      credit,
      cents: BigInt(amount),
    };
    entries.push(entry);
    if (
      d.payment === "Refunded" &&
      ["orders", "billing", "fees"].includes(r.module)
    ) {
      if (typeof d.refundedAt === "string")
        entries.push({
          ...entry,
          source: "Refund",
          id: r.id + "-refund",
          date: businessDay(d.refundedAt),
          debit: credit,
          credit: debit,
        });
      else invalid++;
    }
  }
  return {
    entries: entries.sort((a, b) => b.date.localeCompare(a.date)),
    invalid,
  };
}
function balances(rows: Posting[]) {
  const net = new Map<string, bigint>();
  for (const row of rows) {
    net.set(row.debit, (net.get(row.debit) || 0n) + row.cents);
    net.set(row.credit, (net.get(row.credit) || 0n) - row.cents);
  }
  function value(code: string) {
    const sign = code[0] === "1" || code[0] === "5" ? 1n : -1n;
    return (net.get(code) || 0n) * sign;
  }
  function total(group: Group) {
    return chart.reduce(
      (sum, [code, , type]) => (type === group ? sum + value(code) : sum),
      0n,
    );
  }
  return { value, total, profit: total("Income") - total("Expenses") };
}
function exportJournal(rows: Posting[]) {
  const lines = rows.map((r) => [
    r.id,
    r.date,
    r.source,
    r.name,
    r.debit,
    names.get(r.debit),
    r.credit,
    names.get(r.credit),
    currency(r.cents).replaceAll(",", ""),
  ]);
  const quote = (s: string | undefined) =>
    '"' +
    String(s ?? "")
      .replace(/^(?=\s*[=+@-])/, "'")
      .replaceAll('"', '""') +
    '"';
  const csv = [
    "ID,Date,Source,Description,Debit code,Debit account,Credit code,Credit account,Amount (PKR)",
    ...lines.map((line) => line.map(quote).join(",")),
  ].join("\r\n");
  const a = document.createElement("a");
  a.download = "journal.csv";
  a.href = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8;" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 500);
}
function Editor({
  save,
  close,
  done,
}: {
  save: Props["save"];
  close: () => void;
  done: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [id] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  async function post(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const name = String(data.name).trim();
    if (!name) return setError("Enter a description.");
    if (data.debit === data.credit)
      return setError("Choose two different accounts.");
    setBusy(true);
    try {
      await save("accounting", {
        ...data,
        name,
        amount: Number(data.amount),
        postingId: id,
      });
      done();
    } catch (e: any) {
      setBusy(false);
      setError(
        e?.message || "Posting failed. Check your connection and try again.",
      );
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  return (
    <dialog
      className="fin-editor"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-labelledby="fin-title"
    >
      <div className="fin-heading">
        <h2 id="fin-title">New journal entry</h2>
        <button
          disabled={busy}
          aria-label="Close"
          className="plain"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <form onSubmit={post}>
        <label>
          Description
          <input
            name="name"
            required
            maxLength={150}
            placeholder="e.g. Owner deposit"
          />
        </label>
        <div className="fin-pair">
          <label>
            Posting date
            <input type="date" name="date" defaultValue={today} required />
          </label>
          <label>
            Amount (PKR)
            <input
              name="amount"
              type="number"
              min="0.01"
              max="999999999999.99"
              step="0.01"
              required
              placeholder="0.00"
            />
          </label>
        </div>
        {["Debit", "Credit"].map((side) => (
          <label key={side}>
            {side} account
            <select name={side.toLowerCase()} defaultValue="" required>
              <option value="" disabled>
                Select an account
              </option>
              {chart.map(([code, name]) => (
                <option key={code} value={code}>
                  {code} · {name}
                </option>
              ))}
            </select>
          </label>
        ))}
        <p>
          Each side receives the same amount. Posted entries are permanent. To
          correct an error, post a new entry with the accounts reversed.
        </p>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>
          {busy ? "Posting…" : "Post journal entry"}
        </button>
      </form>
    </dialog>
  );
}

export function Finance({ records, save, business }: Props) {
  const [tab, select] = useState("Journal"),
    [editing, edit] = useState(false);
  const [start, from] = useState(""),
    [end, to] = useState(""),
    [account, pick] = useState(""),
    [query, search] = useState(""),
    [page, move] = useState(0);
  const { entries, invalid } = useMemo(() => buildJournal(records), [records]);
  const isJournal = tab === "Journal",
    pl = tab === "Profit & loss",
    sheet = tab === "Balance sheet";
  const asOf = useMemo(
    () => entries.filter((r) => !end || r.date <= end),
    [entries, end],
  );
  const period = useMemo(
    () => asOf.filter((r) => r.date >= start),
    [asOf, start],
  );
  const report = useMemo(
    () => balances(pl ? period : asOf),
    [pl, period, asOf],
  );
  const visible = useMemo(
    () =>
      period.filter(
        (r) =>
          (!account || r.debit === account || r.credit === account) &&
          [r.name, r.source, r.id]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    [period, account, query],
  );
  const pages = Math.max(1, Math.ceil(visible.length / 25)),
    current = Math.min(pages - 1, page);
  function openLedger(id: string) {
    select("Journal");
    pick(id);
    search("");
    move(0);
    if (!pl) from("");
  }
  function row(label: string, amount: bigint, code?: string) {
    return (
      <div
        className={code ? "fin-row" : "fin-row fin-total"}
        key={code || label}
      >
        {code ? (
          <button className="plain" onClick={() => openLedger(code)}>
            {label}
            <ArrowRight size={14} />
          </button>
        ) : (
          <span>{label}</span>
        )}
        <span>{currency(amount)}</span>
      </div>
    );
  }
  function group(type: Group) {
    return (
      <section>
        <h3>{type}</h3>
        {chart
          .filter(([, , t]) => type === t)
          .map(([code, name]) => row(name, report.value(code), code))}
        {row("Total " + type.toLowerCase(), report.total(type))}
      </section>
    );
  }
  if (!["owner", "manager"].includes(business.role))
    return <p>Ask an owner or manager for access to accounting.</p>;
  return (
    <section className="nth-fin">
      <div className="fin-heading">
        <div className="filters">
          {[
            "Journal",
            "Chart of accounts",
            "Profit & loss",
            "Balance sheet",
          ].map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => select(t)}>
              {t}
            </button>
          ))}
        </div>
        <button onClick={() => edit(true)}>
          <Plus size={16} />
          New entry
        </button>
      </div>
      <div className="fin-paper">
        <div className="fin-heading">
          <h2>{isJournal && account ? names.get(account) + " ledger" : tab}</h2>
          <small>{business.name} · PKR</small>
        </div>
        <div className="fin-controls">
          {(isJournal || pl) && (
            <label>
              From
              <input
                type="date"
                value={start}
                onChange={(e) => {
                  from(e.target.value);
                  move(0);
                }}
              />
            </label>
          )}
          <label>
            {isJournal || pl ? "Through" : "As of"}
            <input
              type="date"
              value={end}
              onChange={(e) => {
                to(e.target.value);
                move(0);
              }}
            />
          </label>
          {isJournal && (
            <>
              <label>
                Account
                <select
                  value={account}
                  onChange={(e) => {
                    pick(e.target.value);
                    move(0);
                  }}
                >
                  <option value="">All accounts</option>
                  {chart.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Search
                <input
                  placeholder="Description or source"
                  type="search"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    move(0);
                  }}
                />
              </label>
              <button
                className="plain"
                disabled={!visible.length}
                onClick={() => exportJournal(visible)}
              >
                <Download size={16} />
                CSV
              </button>
            </>
          )}
        </div>
        {invalid > 0 && (
          <p role="alert">
            Review source data. {invalid} invalid postings were excluded.
          </p>
        )}
        {(isJournal || pl) && end && start > end ? (
          <p role="alert">Choose an end date on or after the start date.</p>
        ) : isJournal ? (
          <>
            {visible.length ? (
              <>
                <div className="fin-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Description</th>
                        <th>Debit</th>
                        <th>Credit</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible
                        .slice(current * 25, current * 25 + 25)
                        .map((r) => (
                          <tr key={r.id}>
                            <td>{r.date}</td>
                            <td>
                              <strong>{r.name}</strong>
                              <small>
                                {r.source} · {r.id.slice(0, 8)}
                              </small>
                            </td>
                            <td>{names.get(r.debit)}</td>
                            <td>{names.get(r.credit)}</td>
                            <td>{currency(r.cents)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                <div className="fin-pager">
                  <small>{visible.length} entries</small>
                  {pages > 1 && (
                    <>
                      <button
                        className="plain"
                        disabled={!current}
                        onClick={() => move(current - 1)}
                      >
                        Previous
                      </button>
                      {current + 1} / {pages}
                      <button
                        className="plain"
                        disabled={current + 1 === pages}
                        onClick={() => move(current + 1)}
                      >
                        Next
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : (
              <p className="fin-none">
                {entries.length
                  ? "No matching entries. Change the account, search or date range."
                  : "The journal is empty. Post an opening balance or record a transaction in a connected module."}
              </p>
            )}
          </>
        ) : pl ? (
          <>
            <div className="fin-statements">
              {group("Income")}
              {group("Expenses")}
            </div>
            {row("Net income", report.profit)}
          </>
        ) : sheet ? (
          <div className="fin-statements">
            <div>{group("Assets")}</div>
            <div>
              {group("Liabilities")}
              {group("Equity")}
              {row("Accumulated earnings", report.profit)}
              {row(
                "Liabilities & equity with earnings",
                report.total("Liabilities") +
                  report.total("Equity") +
                  report.profit,
              )}
            </div>
          </div>
        ) : (
          <div className="fin-scroll">
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Type</th>
                  <th>Normal side</th>
                  <th>Balance</th>
                </tr>
              </thead>
              <tbody>
                {chart.map(([id, name, type]) => (
                  <tr key={id}>
                    <td>
                      <button className="plain" onClick={() => openLedger(id)}>
                        {id} · {name}
                      </button>
                    </td>
                    <td>{type}</td>
                    <td>
                      {["Assets", "Expenses"].includes(type) || id === "3100"
                        ? "Debit"
                        : "Credit"}
                    </td>
                    <td>
                      {currency(
                        id === "3100" ? -report.value(id) : report.value(id),
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Action title="Report calculations" trigger="How these figures are calculated">
        <p>
          Reports use your current records. Recorded sales, receipts and fees
          debit cash or bank on payment. Refunds reverse the sale on the refund
          date. Expenses and paid payroll credit cash. Changes to the original
          records update these figures. Timestamps use UTC.
        </p>
        <p>
          Use a manual entry for opening balances, inventory costs, loans,
          accruals and other adjustments. Avoid entering a transaction twice.
          The balance sheet includes all earnings through the selected date.
        </p>
      </Action>
      {editing && (
        <Editor
          save={save}
          close={() => edit(false)}
          done={() => {
            edit(false);
            select("Journal");
            from("");
            to("");
            pick("");
            search("");
            move(0);
          }}
        />
      )}
    </section>
  );
}

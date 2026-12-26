import { useState, useMemo } from "react";
import {
  Search,
  Plus,
  EllipsisVertical,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Trash2,
  BookOpen,
  Check,
} from "lucide-react";
import { Popup } from "../Popup";
import { money, type Data, type Entry } from "../operations/model";
export const master: Record<string, string> = {
  "Province Info": "province",
  "Area Info": "area",
  "Party Type": "partyType",
  Parties: "party",
  "Unit Info": "unit",
  "Product Category": "category",
  "Sub Category": "subcategory",
  Brands: "brand",
};
const names: Record<string, string> = {
  province: "Province",
  area: "Area",
  partyType: "Party Type",
  party: "Party / Vendor",
  unit: "Unit",
  category: "Category",
  subcategory: "Sub Category",
  brand: "Brand",
};
const columns: Record<string, string[]> = {
  province: ["Province name", "Code", "Status", "Associated areas"],
  area: ["Area name", "City", "Province", "Postal / code", "Status"],
  partyType: ["Party type name", "Code", "Description / notes", "Status"],
  party: [
    "Party / business name",
    "Party type",
    "Contact person",
    "Phone",
    "Email",
    "Address",
    "Location / area",
    "NTN #",
    "Opening balance",
    "Status",
  ],
  unit: ["Unit name", "Symbol", "Status"],
  category: ["Category name", "Code", "Subcategories", "Status"],
  subcategory: ["Sub category name", "Code", "Parent category", "Status"],
  brand: ["Brand", "Code", "Status"],
};
export const isKind = (r: Entry, k: string) =>
  r.module === "retail" &&
  (k === "party"
    ? ["supplier", "customer"].includes(r.data.kind)
    : r.data.kind === k);
export default function Directory({ ctx, tab }: any) {
  const k = master[tab],
    party = k === "party",
    title = names[k];
  const [q, search] = useState(""),
    [filter, select] = useState(""),
    [type, selectType] = useState(""),
    [page, jump] = useState(0);
  const [draft, edit] = useState<Data | null>(null),
    [id, setId] = useState(""),
    [err, error] = useState(""),
    [busy, lock] = useState(false),
    [action, show] = useState<Entry | null>(null);
  const records: Entry[] = ctx.records;
  const list = (kind: string) =>
    records
      .filter((r) => isKind(r, kind))
      .sort((a, b) => a.data.name.localeCompare(b.data.name));
  const idx = useMemo(
    () => new Map(records.map((r) => [r.id, r.data])),
    [records],
  );
  const label = (d: Data, key: string) =>
    idx.get(d[key + "Id"])?.name || d[key] || "";
  const parent = k === "subcategory" ? "category" : "province",
    link = k === "subcategory" ? "parent" : "province";
  const rows = list(k).filter(
    ({ data: d }) =>
      (!filter || label(d, link) === filter) &&
      (!type || label(d, "partyType") === type || d.kind === type) &&
      [
        ...Object.values(d),
        label(d, "area"),
        label(d, "province"),
        label(d, "partyType"),
        label(d, "parent"),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const size = 15,
    last = Math.max(0, Math.ceil(rows.length / size) - 1),
    pos = Math.min(last, page);
  const counts = new Map<string, number>();
  if (k === "category" || k === "province")
    for (const { data: d } of list(k === "province" ? "area" : "subcategory")) {
      const name = label(d, k === "province" ? "province" : "parent");
      counts.set(name, (counts.get(name) || 0) + 1);
    }
  function cells(d: Data) {
    const status = (
      <span className={"rd-status " + (d.status === "Inactive" ? "off" : "")}>
        {d.status || "Active"}
      </span>
    );
    const count = counts.get(d.name) || 0;
    switch (k) {
      case "province":
        return [
          d.name,
          d.code,
          status,
          count + " " + (count === 1 ? "area" : "areas"),
        ];
      case "area":
        return [d.name, d.city, label(d, "province"), d.postal, status];
      case "partyType":
        return [d.name, d.code, d.notes, status];
      case "party":
        return [
          d.name,
          label(d, "partyType") ||
            (d.kind === "supplier" ? "Vendor" : "Customer"),
          d.contactPerson,
          d.phone,
          d.email,
          d.address,
          [label(d, "area"), d.city, label(d, "province")]
            .filter(Boolean)
            .join(", "),
          d.ntn,
          money(d.opening || 0),
          status,
        ];
      case "unit":
        return [d.name, d.symbol, status];
      case "category":
        return [d.name, d.code, count, status];
      case "subcategory":
        return [d.name, d.code, label(d, "parent"), status];
      default:
        return [d.name, d.code, status];
    }
  }
  function open(r?: Entry) {
    error("");
    show(null);
    setId(r?.id || "");
    edit(
      r
        ? { ...r.data }
        : {
            kind: party ? "customer" : k,
            status: "Active",
            opening: 0,
            creditLimit: 0,
          },
    );
  }
  function patch(key: string, v: string) {
    edit({ ...draft, [key]: v });
  }
  function field(key: string, label: string, required = false, type = "text") {
    return (
      <label>
        {label}
        {required ? " *" : ""}
        <input
          type={type}
          required={required}
          maxLength={key === "notes" ? 500 : 160}
          step={type === "number" ? ".01" : undefined}
          min={key === "creditLimit" ? 0 : undefined}
          value={draft?.[key] ?? ""}
          onChange={(e) => patch(key, e.target.value)}
        />
      </label>
    );
  }
  function pick(kind: string, key = kind, required = false) {
    const options = list(kind).filter(
      (r) =>
        (r.data.status !== "Inactive" || r.id === draft?.[key + "Id"]) &&
        (kind !== "area" ||
          !draft?.provinceId ||
          r.data.provinceId === draft.provinceId),
    );
    return (
      <label>
        {names[kind]}
        {required ? " *" : ""}
        <select
          required={required}
          value={
            draft?.[key + "Id"] ||
            options.find((r) => r.data.name === draft?.[key])?.id ||
            ""
          }
          onChange={(e) => {
            const value = e.target.value,
              d = idx.get(value);
            edit({
              ...draft,
              [key + "Id"]: value,
              [key]: d?.name || "",
              ...(kind === "province"
                ? { areaId: "", area: "", city: "" }
                : {}),
              ...(kind === "area" && d
                ? {
                    city: d.city,
                    provinceId: d.provinceId,
                    province: label(d, "province"),
                  }
                : {}),
            });
          }}
        >
          <option value="">Select {names[kind].toLowerCase()}</option>
          {options.map((r) => (
            <option key={r.id} value={r.id}>
              {r.data.name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  async function save(remove = false) {
    if (busy) return;
    lock(true);
    error("");
    try {
      if (remove && action) {
        await ctx.remove(action.id);
        show(null);
        return;
      }
      if (!draft) return;
      const data: Data = { ...draft, name: draft.name.trim() };
      if (!data.name) throw Error("Enter a name.");
      if (party) {
        data.opening = Number(data.opening || 0);
        data.creditLimit = Number(data.creditLimit || 0);
      }
      for (const key of ["name", "code", "symbol"])
        if (
          data[key] &&
          list(k).some(
            (r) =>
              r.id !== id &&
              r.data[key]?.trim().toLowerCase() ===
                data[key].trim().toLowerCase() &&
              (key !== "name" ||
                ((!party || r.data.kind === data.kind) &&
                  (k !== "subcategory" || r.data.parentId === data.parentId))),
          )
        )
          throw Error("This " + key + " is already in use.");
      await ctx.save("retail", data, id || undefined);
      edit(null);
      search("");
      select("");
      selectType("");
      jump(0);
    } catch (e: any) {
      error(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="rd">
      <div className="rd-bar">
        <label className="rd-search">
          <Search size={15} />
          <input
            type="search"
            aria-label={"Search " + title}
            placeholder={
              party
                ? "Search name, code, phone or area"
                : k === "area"
                  ? "Search area or city"
                  : "Search by name or code"
            }
            value={q}
            onChange={(e) => {
              search(e.target.value);
              jump(0);
            }}
          />
        </label>
        {party && (
          <select
            aria-label="Filter party type"
            value={type}
            onChange={(e) => {
              selectType(e.target.value);
              jump(0);
            }}
          >
            <option value="">All party types</option>
            <option value="customer">Customers</option>
            <option value="supplier">Vendors</option>
            {list("partyType").map((r) => (
              <option key={r.id}>{r.data.name}</option>
            ))}
          </select>
        )}
        {(party || k === "area" || k === "subcategory") && (
          <select
            aria-label="Filter by parent"
            value={filter}
            onChange={(e) => {
              select(e.target.value);
              jump(0);
            }}
          >
            <option value="">
              {parent === "province" ? "All provinces" : "All categories"}
            </option>
            {list(parent).map((r) => (
              <option key={r.id}>{r.data.name}</option>
            ))}
          </select>
        )}
        <button onClick={() => open()}>
          <Plus size={16} />
          Add {title}
        </button>
      </div>
      <div className="rd-scroll">
        <table>
          <thead>
            <tr>
              {!party && <th>Sr #</th>}
              {columns[k].map((t) => (
                <th key={t}>{t}</th>
              ))}
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(pos * size, (pos + 1) * size).map((r, i) => (
              <tr key={r.id}>
                {!party && <td>{pos * size + i + 1}</td>}
                {cells(r.data).map((v, n) => (
                  <td key={n} title={typeof v === "string" ? v : undefined}>
                    {n === 0 ? (
                      <button className="rd-name" onClick={() => open(r)}>
                        {v}
                      </button>
                    ) : v || v === 0 ? (
                      v
                    ) : (
                      "—"
                    )}
                  </td>
                ))}
                <td>
                  <button
                    className="plain"
                    aria-label={"Actions for " + r.data.name}
                    onClick={() => {
                      error("");
                      show(r);
                    }}
                  >
                    <EllipsisVertical size={17} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="rd-empty">
            {q || type || filter
              ? "No matching entries."
              : "No entries yet. Add a record to get started."}
          </p>
        )}
      </div>
      <div className="rd-pages">
        <span>
          Showing {rows.length ? pos * size + 1 : 0}–
          {Math.min((pos + 1) * size, rows.length)} of {rows.length} entries
        </span>
        <button className="plain" disabled={!pos} onClick={() => jump(pos - 1)}>
          <ChevronLeft size={15} />
          Previous
        </button>
        {[...new Set([0, pos - 1, pos, pos + 1, last])]
          .filter((n) => n >= 0 && n <= last)
          .map((n) => (
            <button
              className={n === pos ? "" : "plain"}
              key={n}
              onClick={() => jump(n)}
            >
              {n + 1}
            </button>
          ))}
        <button
          className="plain"
          disabled={pos === last}
          onClick={() => jump(pos + 1)}
        >
          Next
          <ChevronRight size={15} />
        </button>
      </div>
      {action && (
        <Popup title={action.data.name} busy={busy} close={() => show(null)}>
          <div className="rd-actions">
            <button onClick={() => open(action)}>
              <Pencil size={16} />
              Edit
            </button>
            {party && (
              <button
                className="plain"
                onClick={() => ctx.go("Party Ledger", action.id)}
              >
                <BookOpen size={16} />
                Party Ledger
              </button>
            )}
            <button
              className="plain"
              disabled={busy}
              onClick={() => {
                if (confirm("Delete " + action.data.name + "?"))
                  void save(true);
              }}
            >
              <Trash2 size={16} />
              Delete
            </button>
          </div>
          {err && <p role="alert">{err}</p>}
        </Popup>
      )}
      {draft && (
        <Popup
          title={(id ? "Edit " : "Add ") + title}
          busy={busy}
          close={() => edit(null)}
        >
          <form
            className={party?"rd-form rd-party":"rd-form"}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {field("name", party ? "Business name" : title + " name", true)}
            {k === "unit"
              ? field("symbol", "Symbol", true)
              : field("code", "Code")}
            {party && (
              <>
                <label>
                  Account role
                  <select
                    disabled={!!id}
                    value={draft.kind}
                    onChange={(e) => patch("kind", e.target.value)}
                  >
                    <option value="customer">Customer</option>
                    <option value="supplier">Vendor / Supplier</option>
                  </select>
                </label>
                {pick("partyType")}
                {field("contactPerson", "Contact person")}
                {field("phone", "Phone", false, "tel")}
                {field("email", "Email", false, "email")}
                {field("ntn", "NTN #")}
                {field("address", "Address")}
                {pick("province")}
                {pick("area")}
                {field("city", "City")}
                {field("opening", "Opening balance (Rs)", false, "number")}
                {field("creditLimit", "Credit limit (Rs)", false, "number")}
                <small>
                  Positive balances are receivable. Negative balances are
                  payable. Zero means no credit limit.
                </small>
              </>
            )}
            {k === "area" && (
              <>
                {pick("province", "province", true)}
                {field("city", "City", true)}
                {field("postal", "Postal code")}
              </>
            )}
            {k === "subcategory" && pick("category", "parent", true)}
            {field("notes", "Description / notes")}
            <label>
              Status
              <select
                value={draft.status || "Active"}
                onChange={(e) => patch("status", e.target.value)}
              >
                <option>Active</option>
                <option>Inactive</option>
              </select>
            </label>
            {err && <p role="alert">{err}</p>}
            <button disabled={busy}>
              <Check size={16} />
              Save {title}
            </button>
          </form>
        </Popup>
      )}
    </section>
  );
}

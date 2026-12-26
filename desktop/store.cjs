"use strict";
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");
const {
  randomBytes,
  randomUUID,
  createCipheriv,
  createDecipheriv,
  createHmac,
  timingSafeEqual,
} = require("node:crypto");
const { isDeepStrictEqual: same } = require("node:util");

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const requireTrue = (test, message = "Invalid record.") => {
  if (!test) throw Error(message);
};
const dependencies = {
  orders: ["menu"],
  tables: ["orders"],
  kitchen: ["orders"],
  recipes: ["inventory", "orders"],
  purchasing: ["inventory"],
  attendance: ["employees"],
  payroll: ["employees"],
  fees: ["students", "billing"],
  marketing: ["crm"],
};
const restricted = new Set([
  "employees",
  "attendance",
  "payroll",
  "expenses",
  "accounting",
  "ai",
  "automation",
]);
const uniqueFields = {
  inventory: ["name"],
  menu: ["category", "name"],
  tables: ["floor", "name"],
  employees: null,
  recipes: ["itemId", "stockId"],
  attendance: ["employeeId", "date"],
  payroll: ["employeeId", "month"],
  students: ["code"],
  crm: ["email"],
  accounting: ["postingId"],
  automation: ["rule"],
};
const links = {
  employeeId: "employees",
  studentId: "students",
  stockId: "inventory",
  itemId: "menu",
  tableId: "tables",
};
const units = { pcs: "pcs", kg: "g", g: "g", ml: "ml", L: "ml" };
const factor = (u) => (u === "kg" || u === "L" ? 1000 : 1);
function servingSize(item,unit){
  if(!item.saleUnit)return 1;
  const measured=["kg","g","L","ml"].includes(item.saleUnit);
  requireTrue(measured||["pcs","plate","bowl","cup","glass","bottle","slice","box","pack","serving","dozen"].includes(item.saleUnit),"Invalid serving unit.");
  requireTrue(Number.isFinite(item.portion)&&item.portion>0&&(measured||Number.isSafeInteger(item.portion)),"Invalid serving size.");
  if(!unit)return;
  requireTrue(measured?units[unit]===units[item.saleUnit]:unit==="pcs","Incompatible stock unit.");
  const amount=item.portion*(item.saleUnit==="dozen"?12:factor(item.saleUnit))/factor(unit);
  requireTrue(round(amount)>0&&Math.abs(round(amount)-amount)<1e-9,"Serving is too precise for this stock unit.");
  return round(amount);
}
const round = (n) => Math.round(n * 1e6) / 1e6;
const cents = (n) => Math.round(n * 100);
const numeric = (n) =>
  typeof n === "number" &&
  Number.isFinite(n) &&
  n >= 0 &&
  n <= 999999999.999999;
const money = (n) => numeric(n) && cents(n) / 100 === n;
const text = (v) => typeof v === "string" && v.trim().length > 0;
const date = (v) =>
  typeof v === "string" &&
  /^\d{4}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const instant = (v) => typeof v === "string" && Number.isFinite(Date.parse(v));
const omit = (d, fields) =>
  Object.fromEntries(Object.entries(d).filter(([k]) => !fields.includes(k)));
const chart = new Set(
  "1000 1010 1100 1200 1500 2000 2100 3000 3100 4000 4100 4200 5000 5100 5200".split(
    " ",
  ),
);
const required = {
  attendance: ["employeeId"],
  payroll: ["employeeId"],
  fees: ["studentId"],
  purchasing: ["stockId"],
  recipes: ["stockId", "itemId"],
};
const states = {
  menu: ["Available", "Unavailable"],
  attendance: ["Present", "Absent", "Leave", "Late"],
  payroll: ["Draft", "Paid"],
  fees: ["Pending", "Paid"],
  purchasing: ["Ordered", "Received"],
};
function binding(module, d) {
  if (module === "retail" && d.kind === "closing")
    return JSON.stringify(["closing", d.date]);
  if (module === "employees" && d.staffCode) {
    requireTrue(text(d.staffCode), "Invalid staff ID.");
    return JSON.stringify(["employees",d.staffCode.trim().toLowerCase()]);
  }
  const keys =
    module === "orders" &&
    d.tableId &&
    !["Completed", "Cancelled"].includes(d.status)
      ? ["tableId"]
      : Object.hasOwn(uniqueFields, module)
        ? uniqueFields[module]
        : null;
  if (!keys) return null;
  return JSON.stringify([
    module,
    ...keys.map((k) => {
      requireTrue(text(d[k]), "Missing " + k + ".");
      return d[k].trim().toLowerCase();
    }),
  ]);
}
function references(d) {
  return new Set(
    [
      ...Object.keys(links).map((k) => d[k]),
      ...(d.lines || []).map((l) => l.itemId),
      ...Object.keys(d.requirements || {}),
      d.partyId,
      d.quoteId,
      d.reversalOf,
      d.provinceId,
      d.areaId,
      d.partyTypeId,
      d.parentId,
      d.unitId,
      d.categoryId,
      d.subcategoryId,
      d.brandId,
      d.orderId,
      d.sourceId,
      ...Object.keys(d.restock || {}),
      ...(d.items || []).map((l) => l.itemId),
    ].filter(Boolean),
  );
}
function mutable(row, deleting) {
  const { module: m, data: d } = row;
  requireTrue(
    !(
      m === "accounting" ||
      (m === "retail" &&
        [
          "payment",
          "expense",
          "saleReturn",
          "purchaseReturn",
          "closing",
        ].includes(d.kind)) ||
      (deleting && ["orders", "billing"].includes(m)) ||
      (["fees", "payroll"].includes(m) && d.status === "Paid") ||
      (m === "purchasing" && d.status === "Received") ||
      d.payment === "Refunded"
    ),
    "Posted records cannot be changed.",
  );
}
function validateOrder(d, old, has, get, related, balance) {
  const prev = old?.status;
  if (!old) {
    requireTrue(
      Array.isArray(d.lines) && d.lines.length && d.lines.length <= 500,
      "Choose a menu item.",
    );
    requireTrue(
      d.retail && has("retail")
        ? ["Ready", "Completed"].includes(d.status)
        : d.status === (has("kitchen") ? "Queued" : "Ready"),
      "Invalid initial order state.",
    );
    const needed = {};
    let total = 0;
    function need(key, qty) {
      requireTrue(
        has("inventory") && get(key, "inventory"),
        "Stock item unavailable.",
      );
      needed[key] = round((needed[key] || 0) + qty);
    }
    for (const line of d.lines) {
      const item = get(line.itemId, "menu").data;
      requireTrue(
        item.status === "Available" &&
          money(line.price) &&
          money(line.unitDiscount ?? 0) &&
          cents(
            d.retail &&
              (line.rateMode || d.rateMode) === "Wholesale" &&
              item.wholesalePrice > 0
              ? item.wholesalePrice
              : item.price,
          ) ===
            cents(line.price) +
              (d.retail ? cents(line.unitDiscount ?? 0) : 0) &&
          item.name === line.name &&
          Number.isSafeInteger(line.qty) &&
          line.qty > 0,
        "Menu changed. Refresh the order.",
      );
      total += cents(line.price) * line.qty;
      if (item.stockId) need(item.stockId, line.qty*servingSize(item,get(item.stockId,"inventory").data.unit));
      else if (has("recipes"))
        for (const { data: r } of related(line.itemId, "recipes")) {
          const stock = get(r.stockId, "inventory").data;
          need(
            r.stockId,
            line.qty * ((factor(r.unit) * r.quantity) / factor(stock.unit)),
          );
        }
    }
    requireTrue(
      Number.isSafeInteger(total) &&
        money(d.total) &&
        d.total === (total - (d.retail ? cents(d.discount ?? 0) : 0)) / 100 &&
        same(needed, d.requirements),
      "Price or stock requirements changed.",
    );
  } else {
    const editable = ["status", "consumption", "payment", "paidAt", "method"];
    requireTrue(
      same(omit(d, editable), omit(old, editable)),
      "Order details cannot change.",
    );
    const next = {
      Queued: ["Preparing", "Cancelled"],
      Preparing: ["Ready", "Cancelled"],
      Ready: ["Completed", "Cancelled"],
    };
    requireTrue(
      next[prev]?.includes(d.status),
      "Order state changed. Refresh.",
    );
  }
  if (d.status === "Completed" && has("billing"))
    requireTrue(d.payment === "Paid", "Record payment first.");
  else
    requireTrue(
      !("payment" in d) && !("paidAt" in d) && !("method" in d),
      "Payment unavailable.",
    );
  if (d.status === "Queued" || (prev === "Queued" && d.status === "Cancelled"))
    requireTrue(!("consumption" in d));
  else
    requireTrue(same(d.consumption, d.requirements), "Invalid stock movement.");
  if (!old || d.status === "Preparing")
    for (const [stock, qty] of Object.entries(d.requirements))
      requireTrue(
        has("inventory") && balance(stock) >= qty,
        "Insufficient stock. Refresh before continuing.",
      );
}
function validateRetail(d, old, { get, related, balance }) {
  const kind = d.kind;
  requireTrue(!old || old.data.kind === kind, "Record type cannot change.");
  if (
    [
      "province",
      "category",
      "brand",
      "area",
      "subcategory",
      "partyType",
      "unit",
      "route",
      "warehouse",
      "salesman",
    ].includes(kind)
  )
    return;
  if (["customer", "supplier"].includes(kind)) {
    requireTrue(
      money(Math.abs(d.opening ?? 0)) && money(d.creditLimit ?? 0),
      "Check opening balance and credit limit.",
    );
    return;
  }
  if (d.reversalOf) {
    const prev = get(d.reversalOf, "retail").data;
    requireTrue(
      kind === "payment" &&
        prev.kind === "payment" &&
        !prev.reversalOf &&
        prev.partyId === d.partyId &&
        prev.method === d.method &&
        prev.direction !== d.direction &&
        prev.amount === d.amount &&
        (prev.discount || 0) === (d.discount || 0) &&
        !related(d.reversalOf, "retail").some(
          (r) => r.data.reversalOf === d.reversalOf,
        ),
      "Voucher cannot be reversed.",
    );
  }
  if (kind === "quote") {
    requireTrue(
      Array.isArray(d.items) && d.items.length && money(d.total),
      "Invalid quotation.",
    );
    for (const line of d.items) get(line.itemId, "menu");
    return;
  }
  requireTrue(date(d.date), "Invalid posting date.");
  if (kind === "closing") {
    requireTrue(
      money(d.counted) && money(d.opening) && Number.isFinite(d.expected),
      "Check drawer amounts.",
    );
    return;
  }
  requireTrue(money(d.amount), "Invalid posting amount.");
  if (kind === "claim") {
    requireTrue(
      ["Open", "Approved", "Rejected", "Settled"].includes(d.status),
      "Check claim status.",
    );
    return;
  }
  if (kind === "expense" || kind === "payment") {
    requireTrue(
      d.amount > 0 &&
        (kind === "expense" ||
          (d.partyId &&
            ["In", "Out"].includes(d.direction) &&
            money(d.discount ?? 0))),
      "Check payment.",
    );
    return;
  }
  requireTrue(
    money(d.paid ?? 0) && (d.paid ?? 0) <= d.amount,
    "Invalid settlement.",
  );
  if (kind === "purchaseReturn") {
    const source = get(d.sourceId, "purchasing").data;
    const prior = related(d.sourceId, "retail").filter(
      (r) => r.data.kind === kind,
    );
    requireTrue(
      source.status === "Received" &&
        source.stockId === d.stockId &&
        (source.partyId || "") === (d.partyId || "") &&
        numeric(d.quantity) &&
        d.quantity > 0 &&
        balance(d.stockId) >= d.quantity &&
        round(prior.reduce((s, r) => s + r.data.quantity, d.quantity)) <=
          source.quantity &&
        Math.abs(
          cents((source.amount * d.quantity) / source.quantity) -
            cents(d.amount),
        ) <= 1 &&
        prior.reduce((s, r) => s + cents(r.data.amount), cents(d.amount)) <=
          cents(source.amount),
      "Check purchase return quantity and value.",
    );
    d.restock = { [d.stockId]: -d.quantity };
    return;
  }
  requireTrue(
    kind === "saleReturn" && Array.isArray(d.items) && d.items.length,
    "Unknown retail entry.",
  );
  const source = get(d.orderId, "orders").data;
  requireTrue(
    source.status === "Completed" &&
      source.payment === "Paid" &&
      (source.partyId || "") === (d.partyId || ""),
    "Choose a paid invoice.",
  );
  const prior = related(d.orderId, "retail").filter(
    (r) => r.data.kind === kind,
  );
  const remaining = new Map();
  let subtotal = 0,
    value = 0;
  for (const line of source.lines) {
    remaining.set(line.itemId, (remaining.get(line.itemId) || 0) + line.qty);
    subtotal += cents(line.price) * line.qty;
  }
  for (const r of prior)
    for (const l of r.data.items)
      remaining.set(l.itemId, remaining.get(l.itemId) - l.qty);
  d.restock = {};
  for (const line of d.items) {
    const item = get(line.itemId, "menu").data;
    requireTrue(
      item.stockId &&
        Number.isSafeInteger(line.qty) &&
        line.qty > 0 &&
        remaining.get(line.itemId) >= line.qty,
      "Return exceeds sold quantity.",
    );
    remaining.set(line.itemId, remaining.get(line.itemId) - line.qty);
    const stock = source.lines.find((l) => l.itemId === line.itemId);
    requireTrue(
      (stock.stockId || item.stockId) === item.stockId &&
        source.requirements[item.stockId] >= line.qty,
      "Stock link changed.",
    );
    d.restock[item.stockId] = (d.restock[item.stockId] || 0) + line.qty;
    value += cents(stock.price) * line.qty;
  }
  requireTrue(
    Math.abs(
      cents(d.amount) -
        (subtotal ? Math.round((value * cents(source.total)) / subtotal) : 0),
    ) <= 1 &&
      prior.reduce((s, r) => s + cents(r.data.amount), cents(d.amount)) <=
        cents(source.total),
    "Check refund amount.",
  );
}

function validate(module, d, old, ctx) {
  const { has, get, related, balance } = ctx;
  requireTrue(text(d.name), "Enter a name.");
  if (old) mutable(old, false);
  requireTrue(!("restock" in d), "Invalid movement.");
  if (d.quoteId && !old)
    requireTrue(
      module === "orders" &&
        has("retail") &&
        get(d.quoteId, "retail").data.kind === "quote" &&
        !related(d.quoteId, "orders").length,
      "Quotation has already been converted or is unavailable.",
    );
  if (module === "purchasing" && d.partyId) {
    requireTrue(
      money(d.unitCost) &&
        money(d.discount) &&
        money(d.freight) &&
        money(d.paid) &&
        d.paid <= d.amount &&
        cents(d.quantity * d.unitCost - d.discount + d.freight) ===
          cents(d.amount),
      "Check purchase totals.",
    );
  }
  if (module === "orders" && d.retail) {
    requireTrue(
      date(d.date) &&
        d.total === d.amount &&
        (d.status === "Ready"
          ? d.partyId && money(d.paid) && d.paid < d.total
          : d.paid === d.total),
      "Check invoice date, customer and settlement.",
    );
  }
  if (d.retail)
    requireTrue(
      has("retail") && money(d.discount ?? 0),
      "Retail package required.",
    );
  if (d.partyId) {
    const account = get(d.partyId, "retail").data;
    const party = account.kind;
    if (
      !old &&
      !d.reversalOf &&
      !["saleReturn", "purchaseReturn"].includes(d.kind)
    )
      requireTrue(account.status !== "Inactive", "This party is inactive.");
    if (
      module === "orders" &&
      d.retail &&
      d.status === "Ready" &&
      account.creditLimit > 0 &&
      !old
    ) {
      let due = cents(account.opening || 0);
      for (const { data: t } of related(d.partyId, "orders"))
        if (t.status === "Ready" && t.retail)
          due += cents(t.total) - cents(t.paid || 0);
      for (const { data: t } of related(d.partyId, "retail"))
        if (t.kind === "payment")
          due +=
            (t.direction === "In" ? -1 : 1) *
            (cents(t.amount) + cents(t.discount || 0));
      requireTrue(
        due + cents(d.total) - cents(d.paid) <= cents(account.creditLimit),
        "This sale exceeds the customer credit limit.",
      );
    }
    requireTrue(
      has("retail") &&
        (["orders"].includes(module)
          ? party === "customer"
          : module === "purchasing"
            ? party === "supplier"
            : ["customer", "supplier"].includes(party)),
      "Invalid party.",
    );
  }
  if (module === "orders" && old?.data.retail)
    requireTrue(false, "Use Sales returns to reverse retail sales.");
  if (module === "orders" && old?.data.payment === "Paid")
    requireTrue(
      !related(old.id, "retail").some((r) => r.data.kind === "saleReturn"),
      "Returns already recorded.",
    );
  if (has("retail")) {
    for (const [key, kind] of Object.entries({
      provinceId: "province",
      areaId: "area",
      parentId: "category",
      partyTypeId: "partyType",
      unitId: "unit",
      categoryId: "category",
      subcategoryId: "subcategory",
      brandId: "brand",
    })) {
      if (!d[key]) continue;
      const target = get(d[key], "retail").data;
      requireTrue(
        target.kind === kind &&
          (target.status !== "Inactive" || old?.data[key] === d[key]),
        "Choose an active " + kind + ".",
      );
      if (key === "areaId")
        requireTrue(
          !target.provinceId || target.provinceId === d.provinceId,
          "Area and province do not match.",
        );
      if (key === "subcategoryId")
        requireTrue(
          !target.parentId || target.parentId === d.categoryId,
          "Check subcategory.",
        );
      if (key === "unitId")
        requireTrue(target.symbol === d.unit, "Check unit symbol.");
    }
    if (
      module === "retail" &&
      old &&
      [
        "unit",
        "category",
        "subcategory",
        "brand",
        "area",
        "partyType",
        "province",
      ].includes(d.kind) &&
      ["name", "symbol", "parentId", "provinceId"].some(
        (k) => old.data[k] !== d[k],
      )
    ) {
      requireTrue(
        ["inventory", "retail", "menu"].every(
          (m) => !related(old.id, m).length,
        ),
        "This entry is in use. Keep its name and links or add another entry.",
      );
    }
  }
  if (module === "retail") validateRetail(d, old, ctx);
  if (["orders", "billing"].includes(module) && old?.data.payment === "Paid") {
    const skip = ["payment", "refundedAt"];
    requireTrue(
      d.payment === "Refunded" &&
        instant(d.refundedAt) &&
        same(omit(old.data, skip), omit(d, skip)),
      "Payment already recorded.",
    );
    return;
  }
  for (const [field, mod] of Object.entries(links)) {
    if (d[field] || required[module]?.includes(field)) {
      requireTrue(has(mod), "This record requires " + mod + ".");
      get(d[field], mod);
    }
  }
  if (module !== "orders")
    requireTrue(!("lines" in d || "requirements" in d || "consumption" in d));
  if (Object.hasOwn(states, module))
    requireTrue(states[module].includes(d.status), "Invalid status.");
  if (["fees", "purchasing", "payroll", "expenses"].includes(module))
    requireTrue(money(d.amount), "Invalid amount.");
  if (
    [
      "attendance",
      "accounting",
      "expenses",
      "appointments",
      "marketing",
    ].includes(module)
  )
    requireTrue(date(d.date), "Invalid date.");
  if (["fees", "projects"].includes(module))
    requireTrue(date(d.due), "Invalid due date.");
  if (["payroll", "fees"].includes(module) && d.status === "Paid")
    requireTrue(instant(d.paidAt), "Payment date required.");
  if (d.payment !== undefined) {
    requireTrue(
      ["orders", "billing", "fees"].includes(module) &&
        d.payment === "Paid" &&
        instant(d.paidAt),
      "Invalid payment.",
    );
    if (module !== "fees")
      requireTrue(
        ["Cash", "Card", "Bank transfer"].includes(d.method) ||
          (module === "orders" &&
            d.retail &&
            d.method === "Split" &&
            money(d.cash) &&
            money(d.card) &&
            d.cash > 0 &&
            d.card > 0 &&
            cents(d.cash) + cents(d.card) === cents(d.total)),
        "Invalid payment method.",
      );
  }
  switch (module) {
    case "inventory":
      requireTrue(
        (Object.hasOwn(units, d.unit) ||
          (has("retail") && text(d.unitId) && text(d.unit))) &&
          numeric(d.quantity) &&
          numeric(d.threshold),
        "Invalid quantity, threshold or unit.",
      );
      if (old) {
        requireTrue(old.data.unit === d.unit, "Stock units cannot change.");
        requireTrue(
          round(balance(old.id) + d.quantity - old.data.quantity) >= 0,
          "Stock would become negative.",
        );
      }
      break;
    case "recipes":
      requireTrue(
        numeric(d.quantity) &&
          d.quantity >= 1e-6 &&
          units[d.unit] === units[get(d.stockId, "inventory").data.unit],
        "Check quantity and recipe units.",
      );
      requireTrue(
        !get(d.itemId, "menu").data.stockId,
        "This menu item already consumes stock directly.",
      );
      break;
    case "purchasing":
      requireTrue(
        numeric(d.quantity) && d.quantity >= 1e-6,
        "Invalid purchase quantity.",
      );
      break;
    case "menu":
      if(d.saleUnit)servingSize(d,d.stockId?get(d.stockId,"inventory").data.unit:null);
      if(d.photo)requireTrue(typeof d.photo.src==="string" && d.photo.src.length<=90000 &&
        /^data:image\/webp;base64,[a-zA-Z0-9+/]+=*$/.test(d.photo.src) && uuid.test(d.photo.revision) &&
        typeof d.photo.shared==="boolean","Invalid dish photo.");
      if (has("retail") && old && old.data.stockId !== d.stockId)
        requireTrue(
          !related(old.id, "orders").length,
          "Sold items cannot change stock links.",
        );
      requireTrue(money(d.price), "Invalid price.");
      if (old && d.stockId)
        requireTrue(
          !related(old.id, "recipes").length,
          "Remove the recipe before linking direct stock.",
        );
      break;
    case "tables":
      requireTrue(
        Number.isSafeInteger(d.seats) && d.seats > 0,
        "Invalid seat count.",
      );
      break;
    case "employees":
      requireTrue(money(d.salary), "Check salary.");
      if(d.joined){
        requireTrue(date(d.joined),"Invalid start date.");
        if(old && old.data.joined!==d.joined){
          requireTrue(!related(old.id,"attendance").some(r=>r.data.date<d.joined) &&
            !related(old.id,"payroll").some(r=>r.data.month<d.joined.slice(0,7)),
            "Start date conflicts with existing staff records.");
        }
      }
      break;
    case "attendance": {
      const joined=get(d.employeeId,"employees").data.joined;
      requireTrue(!joined||d.date>=joined,"Attendance before start date.");
      for(const t of [d.clockIn,d.clockOut]){
        if(t)requireTrue(/^([01]\d|2[0-3]):[0-5]\d$/.test(t),"Invalid clock time.");
      }
      requireTrue(!d.clockOut||(d.clockIn&&d.clockOut>d.clockIn),"Check same-day shift times.");
      requireTrue(!["Leave","Absent"].includes(d.status)||(!d.clockIn&&!d.clockOut),"Remove clock times.");
      break;
    }
    case "payroll":
      requireTrue(!(get(d.employeeId,"employees").data.joined?.slice(0,7)>d.month),"Payroll before start date.");
      requireTrue(
        /^\d{4}-(0[1-9]|1[0-2])$/.test(d.month) &&
          [d.base, d.bonus, d.deduction].every(money) &&
          cents(d.base) + cents(d.bonus) - cents(d.deduction) ===
            cents(d.amount),
        "Check payroll month and net pay.",
      );
      break;
    case "fees":
      requireTrue(
        (d.payment === "Paid") === (d.status === "Paid"),
        "Check fee status.",
      );
      break;
    case "accounting":
      requireTrue(
        chart.has(d.debit) &&
          chart.has(d.credit) &&
          d.debit !== d.credit &&
          uuid.test(d.postingId) &&
          d.amount > 0 &&
          d.amount <= 999999999999.99 &&
          cents(d.amount) / 100 === d.amount &&
          d.name.length <= 150,
        "Check the journal date, amount and accounts.",
      );
      break;
    case "automation":
      requireTrue(
        ["inventory", "projects", "fees"].includes(d.rule) &&
          has(d.rule) &&
          typeof d.active === "boolean",
        "Unsupported automation.",
      );
      break;
    case "billing":
      requireTrue(
        !old && d.payment === "Paid" && money(d.amount) && d.amount > 0,
        "Invalid receipt.",
      );
      break;
    case "orders":
      validateOrder(d, old?.data, has, get, related, balance);
      break;
  }
}

// The wrapped key lives beside the ciphertext. The OS keychain must unlock it.
// AAD authenticates the workspace, row identity and metadata on every read.
function openStore(folder, safeStorage) {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const handles = new Map();
  function connect(space) {
    if (handles.has(space)) return handles.get(space);
    const db = new DatabaseSync(path.join(folder, space + ".sqlite"));
    try {
      db.exec(`
        PRAGMA trusted_schema=OFF;
        PRAGMA busy_timeout=5000;
        PRAGMA journal_mode=WAL;
        PRAGMA synchronous=FULL;
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY CHECK(id=1),wrapped BLOB NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY,module TEXT NOT NULL,created_at TEXT NOT NULL,payload BLOB NOT NULL,identity_tag BLOB UNIQUE) STRICT;
        CREATE INDEX IF NOT EXISTS chronology ON entries(created_at DESC,id);
        CREATE INDEX IF NOT EXISTS modules ON entries(module,created_at DESC);
        CREATE TABLE IF NOT EXISTS refs(source TEXT NOT NULL REFERENCES entries ON DELETE CASCADE,target TEXT NOT NULL REFERENCES entries ON DELETE RESTRICT, PRIMARY KEY(source,target)) STRICT;
        CREATE INDEX IF NOT EXISTS incoming ON refs(target);
      `);
      function unwrap(wrapped) {
        const key = Buffer.from(
          safeStorage.decryptString(Buffer.from(wrapped)),
          "base64",
        );
        requireTrue(key.length === 32, "Cannot unlock workspace.");
        return key;
      }
      db.exec("BEGIN IMMEDIATE");
      if (!db.prepare("SELECT 1 FROM meta").get()) {
        const wrapped = safeStorage.encryptString(
          randomBytes(32).toString("base64"),
        );
        db.prepare("INSERT INTO meta VALUES(1,?)").run(wrapped);
      }
      db.exec("COMMIT");
      const readKey = db.prepare("SELECT wrapped FROM meta");
      const main = readKey.get();
      const key = unwrap(main.wrapped);
      const keyed = (purpose) =>
        createHmac("sha256", key).update(purpose).digest();
      const indexKey = keyed("OpenERP:identity");
      const aad = ({ id, module, created_at }) =>
        Buffer.from(JSON.stringify([1, space, id, module, created_at]));
      function decode(row, secret = key) {
        const payload = Buffer.from(row.payload);
        const cipher = createDecipheriv(
          "aes-256-gcm",
          secret,
          payload.subarray(0, 12),
        );
        cipher.setAAD(aad(row));
        cipher.setAuthTag(payload.subarray(12, 28));
        const data = JSON.parse(
          Buffer.concat([
            cipher.update(payload.subarray(28)),
            cipher.final(),
          ]).toString(),
        );
        return {
          id: row.id,
          module: row.module,
          created_at: row.created_at,
          data,
        };
      }
      const write = db.prepare(
        "INSERT INTO entries VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,identity_tag=excluded.identity_tag",
      );
      const unbind = db.prepare("DELETE FROM refs WHERE source=?");
      const link = db.prepare("INSERT INTO refs VALUES(?,?)");
      function store(row, insertOnly = false) {
        const { id, module, data, created_at } = row;
        const payload = Buffer.from(JSON.stringify(data));
        requireTrue(payload.length <= 65536, "Record exceeds 64 KB.");
        const iv = randomBytes(12),
          cipher = createCipheriv("aes-256-gcm", key, iv);
        cipher.setAAD(aad(row));
        const body = Buffer.concat([cipher.update(payload), cipher.final()]);
        const tag = binding(module, data);
        const identity = tag
          ? createHmac("sha256", indexKey).update(tag).digest()
          : null;
        try {
          write.run(
            id,
            module,
            created_at,
            Buffer.concat([iv, cipher.getAuthTag(), body]),
            identity,
          );
        } catch (e) {
          if (e.errcode === 2067)
            throw Error(
              "Duplicate record or occupied table. Refresh the workspace.",
            );
          throw e;
        }
        if (!insertOnly) unbind.run(id);
        if (module !== "settings")
          for (const target of references(data)) link.run(id, target);
      }
      const find = db.prepare("SELECT * FROM entries WHERE id=?");
      function get(id, module) {
        requireTrue(
          typeof id === "string" && uuid.test(id),
          "Missing linked record.",
        );
        const row = find.get(id);
        requireTrue(
          row && (!module || row.module === module),
          "Missing or incompatible linked record.",
        );
        return decode(row);
      }
      const incoming = db.prepare(
        "SELECT e.* FROM refs x JOIN entries e ON e.id=x.source WHERE x.target=? AND e.module=?",
      );
      const related = (id, module) =>
        incoming.all(id, module).map((row) => decode(row));
      function returned(id) {
        return related(id, "retail").reduce(
          (sum, r) => sum + (r.data.restock?.[id] ?? 0),
          0,
        );
      }
      function balance(id) {
        let amount = get(id, "inventory").data.quantity;
        for (const row of incoming.iterate(id, "purchasing")) {
          const { data } = decode(row);
          if (data.status === "Received") amount += data.quantity;
        }
        for (const row of incoming.iterate(id, "orders"))
          amount -= decode(row).data.consumption?.[id] ?? 0;
        return round(amount + returned(id));
      }
      // Stream encrypted rows to avoid temporary plaintext files or database-sized buffers.
      // The final MAC covers the complete ordered snapshot, including its header.
      function backup(filename) {
        const dir = path.join(folder, "backups");
        if (!filename) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const target =
          filename ||
          path.join(
            dir,
            space + "-" + Date.now() + "-" + randomUUID() + ".erpbackup",
          );
        const fd = fs.openSync(target, "wx", 0o600);
        let complete = false;
        try {
          const mac = createHmac("sha256", keyed("OpenERP:backup"));
          const line = (value) => {
            const chunk = Buffer.from(JSON.stringify(value) + "\n");
            mac.update(chunk);
            fs.writeFileSync(fd, chunk);
          };
          line([
            "OpenERP-1",
            space,
            Buffer.from(main.wrapped).toString("base64"),
          ]);
          for (const row of db
            .prepare("SELECT * FROM entries ORDER BY rowid")
            .iterate()) {
            decode(row);
            line([
              row.id,
              row.module,
              row.created_at,
              Buffer.from(row.payload).toString("base64"),
            ]);
          }
          fs.writeFileSync(fd, mac.digest("hex") + "\n");
          fs.fsyncSync(fd);
          complete = true;
          return { path: target };
        } finally {
          fs.closeSync(fd);
          if (!complete) fs.unlinkSync(target);
        }
      }
      function restore(filename) {
        requireTrue(
          typeof filename === "string" &&
            path.isAbsolute(filename) &&
            fs.statSync(filename).isFile(),
          "Choose a backup file.",
        );
        const fd = fs.openSync(filename, "r");
        let secret;
        try {
          const lines = readLines(fd);
          const [version, workspace, wrapped] = JSON.parse(lines.next().value);
          requireTrue(
            version === "OpenERP-1" && workspace === space,
            "Backup belongs to a different workspace.",
          );
          secret = unwrap(Buffer.from(wrapped, "base64"));
          const signKey = createHmac("sha256", secret)
            .update("OpenERP:backup")
            .digest();
          const mac = createHmac("sha256", signKey).update(
            JSON.stringify([version, workspace, wrapped]) + "\n",
          );
          const safety = backup();
          // All writes remain inside the enclosing immediate transaction.
          db.exec(
            "DELETE FROM refs; DELETE FROM entries; PRAGMA defer_foreign_keys=ON;",
          );
          let done = false;
          for (const line of lines) {
            requireTrue(!done, "Trailing backup data.");
            if (/^[a-f0-9]{64}$/.test(line)) {
              requireTrue(
                timingSafeEqual(mac.digest(), Buffer.from(line, "hex")),
                "Backup verification failed.",
              );
              done = true;
              continue;
            }
            mac.update(line + "\n");
            const [id, module, created_at, blob] = JSON.parse(line);
            requireTrue(!find.get(id), "Duplicate backup entry.");
            store(
              decode(
                {
                  id,
                  module,
                  created_at,
                  payload: Buffer.from(blob, "base64"),
                },
                secret,
              ),
              true,
            );
          }
          requireTrue(done, "Backup incomplete.");
          return { path: filename, backupPath: safety.path };
        } finally {
          secret?.fill(0);
          fs.closeSync(fd);
        }
      }
      function execute(b, action, p) {
        const modules = new Set(b.modules);
        modules.delete("retail");
        if (
          b.industry === "Retail" &&
          b.role !== "staff" &&
          ["inventory", "purchasing", "menu", "orders", "billing"].every((m) =>
            modules.has(m),
          )
        )
          modules.add("retail");
        const has = (m) =>
          modules.has(m) &&
          !["settings", "email", "ai"].includes(m) &&
          !(b.role === "staff" && restricted.has(m)) &&
          (!Object.hasOwn(dependencies, m) || dependencies[m].every(has));
        if (action === "records") {
          const rows = [];
          for (const row of db
            .prepare(
              "SELECT * FROM entries ORDER BY created_at DESC,rowid DESC",
            )
            .iterate()) {
            if (has(row.module)) {
              const item = decode(row);
              if (row.module === "inventory") {
                let delta = returned(row.id);
                if (!has("purchasing"))
                  for (const r of incoming.iterate(row.id, "purchasing")) {
                    const d = decode(r).data;
                    if (d.status === "Received") delta += d.quantity;
                  }
                if (!has("orders"))
                  for (const r of incoming.iterate(row.id, "orders"))
                    delta -= decode(r).data.consumption?.[row.id] ?? 0;
                item.stockAdjustment = round(delta);
              }
              rows.push(item);
            }
          }
          return rows;
        }
        if (action === "settings") {
          const existing = find.get("settings");
          const fields = existing ? decode(existing).data : {};
          return b.role === "owner" || has("retail")
            ? { name: b.name, ...fields }
            : {
                name: fields.name || b.name,
                receipt_footer: fields.receipt_footer || "",
              };
        }
        if (
          action === "backup" ||
          action === "restore" ||
          action === "save_settings"
        ) {
          requireTrue(
            b.role === "owner",
            "Only the owner can manage workspace settings or backups.",
          );
          if (action === "backup") return backup(p.path);
          if (action === "restore") return restore(p.path);
          requireTrue(
            text(p.name) && p.name.length <= 100,
            "Enter a workspace name.",
          );
          const data = find.get("settings")
            ? decode(find.get("settings")).data
            : {};
          for (const k of [
            "name",
            "country",
            "city",
            "team_size",
            "legal_name",
            "companySaved",
            "postal_code",
            "billing_email",
            "email",
            "phone",
            "website",
            "address",
            "timezone",
            "receipt_footer",
            "subtitle",
            "tax",
            "paper",
            "invoiceHeading",
            "estimateHeading",
            "autoPrint",
            "fontSize",
            "previousLabel",
            "registration",
            "province",
            "contactPerson",
          ]) {
            if (p[k] != null) {
              requireTrue(
                typeof p[k] === "string" && p[k].length <= 500,
                "Invalid workspace setting.",
              );
              data[k] = p[k].trim();
            }
          }
          store({
            id: "settings",
            module: "settings",
            created_at:
              find.get("settings")?.created_at || new Date().toISOString(),
            data,
          });
          return data;
        }
        requireTrue(
          action === "save" || action === "remove",
          "Unsupported action.",
        );
        if (action==="save" && p.module==="diningSale") {
          requireTrue(b.industry==="Restaurant" && ["owner","manager"].includes(b.role) &&
            ["orders","kitchen","tables","billing"].every(has),"Restaurant manager required.");
          const {qrOrderId,method,...fields}=p.data;
          requireTrue(uuid.test(qrOrderId),"Invalid QR ticket.");
          const prior=find.get(qrOrderId);
          if(prior){
            const existing=decode(prior);
            requireTrue(existing.module==="orders" && existing.data.qrOrderId===qrOrderId && existing.data.status==="Completed","Ticket conflict.");
            return {id:qrOrderId};
          }
          let previous=null;
          for(const status of ["Queued","Preparing","Ready","Completed"]){
            const data={...fields,qrOrderId,status,...(status==="Queued"?{}:{consumption:fields.requirements}),
              ...(status==="Completed"?{payment:"Paid",paidAt:new Date().toISOString(),method}:{})};
            validate("orders",data,previous,{has,get,related,balance});
            previous={id:qrOrderId,module:"orders",data,created_at:new Date().toISOString()};
          }
          store(previous);
          return {id:qrOrderId};
        }
        if (action === "save" && p.module === "retailPurchase") {
          const rows = p.data.rows;
          requireTrue(
            has("retail") &&
              Array.isArray(rows) &&
              rows.length > 0 &&
              rows.length <= 500,
            "Invalid voucher.",
          );
          const voucher = randomUUID();
          const ids = rows.map((row) => {
            requireTrue(
              row.partyId &&
                row.partyId === rows[0].partyId &&
                text(row.invoice) &&
                row.invoice === rows[0].invoice &&
                row.status === rows[0].status &&
                date(row.date) &&
                row.date === rows[0].date,
              "Invalid invoice details.",
            );
            if (p.data.updatePrices && row.menuId) {
              const stock = get(row.stockId, "inventory").data,
                menu = get(row.menuId, "menu").data;
              requireTrue(
                menu.stockId === row.stockId &&
                  money(row.price) &&
                  money(row.wholesalePrice),
                "Check catalog prices.",
              );
              const fields = {
                price: row.price,
                wholesalePrice: row.wholesalePrice,
                cost: row.unitCost,
              };
              execute(b, "save", {
                module: "inventory",
                data: { ...stock, ...fields },
                id: row.stockId,
              });
              execute(b, "save", {
                module: "menu",
                data: { ...menu, ...fields },
                id: row.menuId,
              });
            }
            return execute(b, "save", {
              module: "purchasing",
              data: { ...row, voucher },
            }).id;
          });
          return { id: voucher, ids };
        }
        if (action === "save" && p.module === "retailProduct") {
          requireTrue(has("retail"), "Retail package required.");
          const { inventory, menu, menuId } = p.data;
          requireTrue(
            inventory.name === menu.name &&
              text(inventory.sku) &&
              money(menu.price) &&
              money(menu.cost) &&
              money(menu.wholesalePrice),
            "Check product name, code and prices.",
          );
          const codes = [inventory.sku, inventory.barcode]
            .filter(Boolean)
            .map((k) => k.trim().toLowerCase());
          for (const row of db
            .prepare("SELECT * FROM entries WHERE module='inventory'")
            .iterate()) {
            if (row.id === p.id) continue;
            const d = decode(row).data;
            requireTrue(
              ![d.sku, d.barcode].some(
                (c) => c && codes.includes(c.trim().toLowerCase()),
              ),
              "Code already in use.",
            );
          }
          const { id } = execute(b, "save", {
            module: "inventory",
            data: inventory,
            id: p.id,
          });
          if (menuId)
            requireTrue(
              get(menuId, "menu").data.stockId === id,
              "Product link changed.",
            );
          const catalog = execute(b, "save", {
            module: "menu",
            data: { ...menu, stockId: id },
            id: menuId,
          });
          return { id, menuId: catalog.id };
        }
        const old = p.id !== undefined && p.id !== null ? get(p.id) : null;
        const module = action === "remove" ? old?.module : p.module;
        requireTrue(
          module !== "kitchen" &&
            has(module) &&
            (!old || old.module === module),
          "Module unavailable.",
        );
        if (action === "remove") {
          requireTrue(old && b.role !== "staff", "Removal not permitted.");
          mutable(old, true);
          requireTrue(
            !db.prepare("SELECT 1 FROM refs WHERE target=?").get(old.id),
            "This record is linked to other records.",
          );
          db.prepare("DELETE FROM entries WHERE id=?").run(old.id);
          return { id: old.id };
        }
        requireTrue(
          p.data && typeof p.data === "object" && !Array.isArray(p.data),
        );
        const data = JSON.parse(JSON.stringify(p.data));
        validate(module, data, old, { has, get, related, balance });
        const id = old?.id ?? randomUUID();
        store({
          id,
          module,
          data,
          created_at: old?.created_at || new Date().toISOString(),
        });
        return { id };
      }
      const handle = {
        execute(b, action, p) {
          db.exec(
            ["records", "settings", "backup"].includes(action)
              ? "BEGIN"
              : "BEGIN IMMEDIATE",
          );
          try {
            const result = execute(b, action, p);
            db.exec("COMMIT");
            return result;
          } catch (e) {
            db.exec("ROLLBACK");
            throw e;
          }
        },
        close() {
          key.fill(0);
          indexKey.fill(0);
          db.close();
        },
      };
      handles.set(space, handle);
      return handle;
    } catch (e) {
      db.close();
      throw e;
    }
  }
  return {
    execute(business, action, p = {}) {
      requireTrue(
        safeStorage.isEncryptionAvailable() &&
          safeStorage.getSelectedStorageBackend?.() !== "basic_text",
        "Secure OS storage is unavailable.",
      );
      requireTrue(
        typeof business?.id === "string" &&
          uuid.test(business.id) &&
          (!p.business_id || p.business_id === business.id) &&
          ["owner", "manager", "staff"].includes(business.role) &&
          Array.isArray(business.modules) &&
          business.status === "active" &&
          (!business.access_state || business.access_state === "open") &&
          (business.plan !== "personal" || business.role === "owner") &&
          (!business.trial_ends_at ||
            Date.parse(business.trial_ends_at) > Date.now()),
        "Workspace unavailable. Check your access and subscription.",
      );
      return connect(business.id).execute(business, action, p);
    },
    close() {
      for (const db of handles.values()) db.close();
      handles.clear();
    },
  };
}

function* readLines(fd) {
  const chunk = Buffer.alloc(65536);
  let tail = "";
  for (let n; (n = fs.readSync(fd, chunk)) > 0;) {
    const lines = (tail + chunk.toString("utf8", 0, n)).split("\n");
    tail = lines.pop();
    requireTrue(tail.length < 131072, "Invalid backup.");
    yield* lines;
  }
  requireTrue(!tail, "Backup incomplete.");
}
module.exports = { openStore };

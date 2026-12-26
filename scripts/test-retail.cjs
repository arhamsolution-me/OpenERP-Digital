const assert = require("node:assert/strict");
const { openStore } = require("../desktop/store.cjs");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "erp-retail-check-"));
const db = openStore(folder, {
  isEncryptionAvailable: () => true,
  encryptString: (v) => Buffer.from(v),
  decryptString: (b) => b.toString(),
});
const b = {
  id: randomUUID(),
  role: "owner",
  status: "active",
  industry: "Retail",
  modules: ["inventory", "menu", "orders", "billing", "purchasing"],
};
const save = (module, data) => db.execute(b, "save", { module, data });
const date = "2026-12-21";
try {
  const partyId = save("retail", { kind: "supplier", name: "Supplier" }).id;
  const customer = save("retail", {
    kind: "customer",
    name: "Customer",
    opening: 5,
    creditLimit: 20,
  }).id;
  const menu = {
    sku: "101",
    name: "Sample",
    price: 10,
    wholesalePrice: 9,
    cost: 5,
    category: "Test",
    status: "Available",
  };
  const inventory = { ...menu, unit: "pcs", quantity: 0, threshold: 2 };
  assert.throws(() =>
    save("retailProduct", { inventory, menu: { ...menu, status: "invalid" } }),
  );
  assert.equal(db.execute(b, "records").length, 2);
  const { id: stockId, menuId } = save("retailProduct", { inventory, menu });
  const sourceId = save("purchasing", {
    name: "Received",
    date,
    stockId,
    partyId,
    quantity: 10,
    amount: 50,
    paid: 30,
    unitCost: 5,
    freight: 0,
    discount: 0,
    status: "Received",
  }).id;
  const ret = {
    name: "Return",
    date,
    kind: "purchaseReturn",
    stockId,
    partyId,
    sourceId,
    quantity: 6,
    amount: 30,
    paid: 0,
  };
  save("retail", ret);
  assert.throws(() => save("retail", ret));
  assert.equal(
    db.execute(b, "records").find((r) => r.id === stockId).stockAdjustment,
    -6,
  );
  const sale = {
    name: "Credit",
    date,
    partyId: customer,
    retail: true,
    status: "Ready",
    paid: 0,
    amount: 10,
    total: 10,
    lines: [{ itemId: menuId, name: "Sample", qty: 1, price: 10 }],
    requirements: { [stockId]: 1 },
    consumption: { [stockId]: 1 },
  };
  save("orders", sale);
  assert.throws(() => save("orders", sale), /credit limit/);
  save("retail", {
    kind: "payment",
    name: "CRV",
    date,
    direction: "In",
    partyId: customer,
    amount: 10,
    discount: 0,
  });
  save("orders", sale);
  const purchase = {
    name: "PO",
    invoice: "A1",
    date,
    partyId,
    stockId,
    status: "Received",
    quantity: 1,
    amount: 5,
    paid: 0,
    unitCost: 5,
    discount: 0,
    freight: 0,
  };
  const count = db.execute(b, "records").length;
  assert.throws(() =>
    save("retailPurchase", { rows: [purchase, { ...purchase, amount: 10 }] }),
  );
  assert.equal(db.execute(b, "records").length, count);
  const voucher = save("retailPurchase", {
    rows: [purchase, { ...purchase, amount: 10, quantity: 2 }],
  });
  assert.equal(
    db.execute(b, "records").filter((r) => r.data.voucher === voucher.id)
      .length,
    2,
  );
  const provinceId = save("retail", {
    kind: "province",
    name: "Test province",
    code: "TP",
  }).id;
  const areaId = save("retail", {
    kind: "area",
    name: "Test area",
    provinceId,
    city: "Test city",
  }).id;
  assert.throws(() =>
    save("retail", { kind: "supplier", name: "Wrong province", areaId }),
  );
  assert.throws(() => db.execute(b, "remove", { id: provinceId }));
  const unitId = save("retail", { kind: "unit", name: "Box", symbol: "BX" }).id;
  const categoryId = save("retail", { kind: "category", name: "Beverages" }).id;
  const subcategoryId = save("retail", {
    kind: "subcategory",
    name: "Tea",
    parentId: categoryId,
  }).id;
  const packaged = {
    ...menu,
    name: "Pack",
    sku: "102",
    category: "Beverages",
    categoryId,
    subcategoryId,
    unitId,
    unit: "BX",
  };
  save("retailProduct", {
    inventory: { ...packaged, quantity: 12, threshold: 1 },
    menu: packaged,
  });
  assert.throws(() => db.execute(b, "remove", { id: unitId }));
  const receipt = {
    kind: "payment",
    date,
    name: "CRV1",
    amount: 5,
    discount: 1,
    method: "Cash",
    direction: "In",
    partyId: customer,
  };
  const reversalOf = save("retail", receipt).id;
  const reverse = { ...receipt, name: "CPV1", direction: "Out", reversalOf };
  assert.throws(() => save("retail", { ...reverse, amount: 15 }));
  save("retail", reverse);
  assert.throws(() => save("retail", reverse));
  db.execute(b, "save_settings", {
    name: "Shop",
    paper: "58mm",
    invoiceHeading: "Bill",
    autoPrint: "true",
  });
  assert.equal(db.execute(b, "settings").paper, "58mm");
  console.log(
    "Verified master links, custom units, voucher reversal and receipt settings.",
  );
  for (const other of [
    { ...b, role: "staff" },
    { ...b, industry: "Restaurant" },
    { ...b, modules: b.modules.slice(0, -1) },
  ]) {
    assert(!db.execute(other, "records").some((r) => r.module === "retail"));
    assert.throws(() =>
      db.execute(other, "save", { module: "retail", data: ret }),
    );
  }
  console.log(
    "Passed atomic rollback, linked stock, supplier return cap, customer credit limit, receipt and role/package isolation.",
  );
} finally {
  db.close();
  fs.rmSync(folder, { recursive: true, force: true });
}

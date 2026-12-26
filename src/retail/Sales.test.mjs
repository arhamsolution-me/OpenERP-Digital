import { chromium } from "playwright";
import { createServer } from "vite";
import { openStore } from "../../desktop/store.cjs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "retail-sale-"));
const db = openStore(folder, {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s),
  decryptString: (b) => b.toString(),
});
const b = {
  id: randomUUID(),
  modules: ["menu", "orders", "billing", "inventory", "purchasing"],
  industry: "Retail",
  role: "owner",
  status: "active",
  name: "Retail test",
};
const save = (module, data) => db.execute(b, "save", { module, data }).id;
const rows = () => db.execute(b, "records");
const buyer = save("retail", {
  kind: "customer",
  name: "Demo buyer",
  opening: 0,
  creditLimit: 1000,
});
const stockId = save("inventory", {
  name: "Tea",
  quantity: 12,
  unit: "kg",
  threshold: 1,
});
save("menu", {
  name: "Tea",
  category: "Tea",
  price: 100,
  wholesalePrice: 80,
  status: "Available",
  stockId,
  barcode: "558",
  cost: 38,
});
const server = await createServer({
  envFile: false,
  cacheDir: "node_modules/.vite-retail-sales",
  server: { hmr: false, port: 5223, host: "127.0.0.1" },
  plugins: [
    {
      name: "retail-test",
      resolveId(id) {
        if (id === "/test-react.js") return id;
      },
      load(id) {
        if (id === "/test-react.js")
          return "import React from 'react'; import ReactDOM from 'react-dom/client'; import '@fontsource-variable/manrope'; import '/src/style.css'; import '/src/retail/layout.css'; export const createElement=React.createElement, createRoot=ReactDOM.createRoot";
      },
      configureServer(s) {
        s.middlewares.use("/counter", (_, res) => {
          res.setHeader("Content-Type", "text/html");
          res.end('<main class="nx"></main>');
        });
      },
    },
  ],
});
await server.listen();
const browser = await chromium
  .launch()
  .catch(() => chromium.launch({ channel: "msedge" }));
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(3500);
  await p.exposeFunction("save", save);
  const page = async (tab) => {
    await p.goto(server.resolvedUrls.local[0] + "counter");
    await p.evaluate(
      async ({ b, records, tab }) => {
        const { createElement, createRoot } = await import("/test-react.js");

        const { default: Sales } = await import("/src/retail/Sales.tsx");
        createRoot(document.querySelector("main")).render(
          createElement(Sales, {
            ctx: {
              b,
              records,
              save: window.save,
              settings: {
                paper: "58mm",
                name: "Test shop",
                invoiceHeading: "Sales slip",
                estimateHeading: "Estimate copy",
                footer: "Sample footer",
              },
            },
            tab,
          }),
        );
      },
      { b, records: rows(), tab },
    );
  };
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const submit = async (name) => {
    await click(name);
    await p.locator("dialog,[role=alert]").waitFor();
    assert.equal(
      await p
        .locator("[role=alert]")
        .textContent({ timeout: 200 })
        .catch(() => null),
      null,
    );
  };
  await page("Quotations");
  await click("Wholesale");
  await p.getByLabel("Find product").fill("558");
  await p.getByLabel("Find product").press("Enter");
  await p.getByLabel("Quantity for Tea").fill("2");
  await p.getByLabel("Unit discount for Tea").fill("2");
  await p.locator(".sv-foot input[type=number]").fill("6");
  await submit("Save quotation");
  const q = rows().find((r) => r.data.kind === "quote");
  assert.equal(q.data.total, 150);
  assert.match(await p.locator(".sv-print").textContent(), /Estimate copy/);
  await page("Sales History & Invoices");
  await click("Convert to paid");
  assert.equal(await p.getByLabel("Quantity for Tea").inputValue(), "2");
  await page("Sales");
  await p.getByLabel("Load a quotation").selectOption(q.id);
  await p.getByLabel("Payment mode").selectOption("Split");
  await p.getByLabel("Cash portion").fill("50");
  await submit("Save invoice");
  const sale = rows().find((r) => r.module === "orders");
  assert.equal(sale.data.total, 150);
  assert.equal(sale.data.card, 100);
  assert.match(
    await p.locator('.sv-print[data-paper="58mm"]').textContent(),
    /Sales slip/,
  );
  await page("Sales returns");
  await p.getByLabel("Original invoice").selectOption(sale.id);
  await p.getByLabel("Quantity for Tea").fill("1");
  await submit("Record return");
  const ret = rows().find((r) => r.data.kind === "saleReturn");
  assert.equal(ret.data.amount, 75);
  assert.equal(ret.data.restock[stockId], 1);
  // Three individual returns of a discounted sale must settle to the last paisa.
  await page("Sales");
  await p.getByLabel("Find product").fill("558");
  await p.getByLabel("Find product").press("Enter");
  await p.getByLabel("Quantity for Tea").fill("3");
  await p.locator(".sv-foot input[type=number]").fill("2");
  await submit("Save invoice");
  const discounted = rows().find(r => r.module === "orders" && r.data.total === 298);
  assert.ok(discounted);
  const tea = rows().find(r => r.module==="menu" && r.data.name==="Tea");
  db.execute(b, "save", { module: "menu", id: tea.id, data: {...tea.data,cost:49} });
  for (let i = 0; i < 3; i++) {
    await page("Sales returns");
    await p.getByLabel("Original invoice").selectOption(discounted.id);
    await p.getByLabel("Quantity for Tea").fill("1");
    await submit("Record return");
  }
  const refunds=rows().filter(r=>r.data.kind==="saleReturn"&&r.data.orderId===discounted.id);
  assert.equal(refunds.length, 3);
  assert.equal(refunds.reduce((s,r)=>s+Math.round(r.data.amount*100),0),29800);
  assert.ok(refunds.every(r=>r.data.items[0].cost===38));
  await page("Sales");
  await p.getByLabel("Payment mode").waitFor();
  await p.keyboard.press("F1");
  const catalog = p.getByLabel("Search catalog");
  await catalog.fill("no such item");
  await p.getByText("No matching products",{exact:true}).waitFor();
  await click("Reset");
  await catalog.fill("Tea");
  await catalog.press("ArrowDown");
  await catalog.press("ArrowUp");
  await catalog.press("Shift+Enter");
  await p.getByText(/Tea added · Wholesale/).waitFor();
  await catalog.press("Escape");
  await catalog.waitFor({state:"detached"});
  await p.getByLabel("Quantity for Tea").waitFor();
  p.once("dialog", (d) => d.accept());
  await p.keyboard.press("F2");
  await p.getByLabel("Quantity for Tea").waitFor({ state: "detached" });
  await p.keyboard.press("F1");
  await click("Retail Tea");
  await p.getByLabel("Party / customer").selectOption(buyer);
  await p.getByLabel("Payment mode").selectOption("Credit");
  await p.getByLabel("Cash received").fill("30");
  await click("List");
  await p.keyboard.press("Control+s");
  await p.locator("dialog").waitFor();
  const credit = rows().find(
    (r) => r.module === "orders" && r.data.partyId === buyer,
  );
  assert.equal(credit.data.cashReceived, 30);
  assert.equal(credit.data.status, "Ready");
  assert.equal(credit.data.profitMethod, "List");
  for(const [name,quantity] of [["Coffee",8],["Milk",0]]){
    const stockId=save("inventory",{name,quantity,unit:"pcs",threshold:1});
    save("menu",{name,stockId,price:150,wholesalePrice:120,status:"Available",category:"Drinks"});
  }
  await page("Sales");
  await click("Products (F1)");
  await catalog.waitFor();
  assert(await catalog.evaluate(el=>el===document.activeElement));
  await p.getByLabel("Product category").selectOption("Drinks");
  assert.equal(await p.locator(".f1-scroll tbody tr").count(),2);
  await p.getByLabel("Stock filter").selectOption("available");
  assert.equal(await p.locator(".f1-scroll tbody tr").count(),1);
  await click("Reset");
  await catalog.press("ArrowDown");
  const name=await p.locator(".f1-scroll tr[aria-selected=true] strong").innerText();
  if(process.env.F1_PREVIEW) await p.screenshot({path:".local/f1-preview.png"});
  await catalog.press("Enter");
  await catalog.press("Enter");
  await click("Done");
  assert.equal(await p.getByLabel("Quantity for "+name).inputValue(),"2");
  console.log(
    "Retail quotation, wholesale pricing, scan, discount, checkout, invoice and partial return passed.",
  );
} finally {
  await browser.close();
  await server.close();
  db.close();
  fs.rmSync(folder, { recursive: true, force: true });
}

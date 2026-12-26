import { chromium } from "playwright";
import { createServer } from "vite";
import { openStore } from "../desktop/store.cjs";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "retail-browser-"));
const db = openStore(folder, {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s),
  decryptString: (b) => b.toString(),
});
const b = {
  id: randomUUID(),
  modules: ["menu", "inventory", "purchasing", "billing", "orders"],
  industry: "Retail",
  name: "Test shop",
  role: "owner",
  status: "active",
};
const exec = (op, data) => db.execute(b, op, data);
const save = (module, data) => exec("save", { module, data }).id;
const stockId = save("inventory", {
  name: "Tea",
  unit: "pcs",
  quantity: 2000,
  threshold: 10,
});
save("menu", {
  stockId,
  category: "Tea",
  name: "Tea",
  barcode: "558",
  price: 100,
  wholesalePrice: 80,
  status: "Available",
});
const server = await createServer({
  envFile: false,
  cacheDir: "node_modules/.vite-rt100",
  server: { host: "127.0.0.1", port: 5249, hmr: false },
  plugins: [
    {
      name: "test-ui",
      resolveId(id) {
        if (id === "/fixture.js") return id;
      },
      load(id) {
        if (id === "/fixture.js")
          return "import React from 'react';import DOM from 'react-dom/client';import '@fontsource-variable/manrope';import '/src/style.css';import '/src/popup.css';import Retail from '/src/retail/Retail.tsx';export {React,DOM,Retail}";
      },
      configureServer(s) {
        s.middlewares.use("/retail-test-page", (_, r) => {
          r.setHeader("Content-Type", "text/html");
          r.end(
            '<main class="nx"><div id="ui" class="desk retail-desk"></div></main>',
          );
        });
      },
    },
  ],
});
await server.listen();
const browser = await chromium
  .launch()
  .catch(() => chromium.launch({ channel: "msedge" }));
const p = await browser.newPage({
  viewport: { width: 1366, height: 768 },
  reducedMotion: "reduce",
});
const errors = [];
p.on("pageerror", (e) => errors.push(String(e)));
p.setDefaultTimeout(5500);
const btn = (name) => p.getByRole("button", { name, exact: true });
const f = p.locator("dialog");
const label = (name) => f.getByLabel(name);
const click = async (name) => btn(name).click();
try {
  await p.exposeFunction("runOp", (op, data) => exec(op, data));
  await p.goto(server.resolvedUrls.local[0] + "retail-test-page");
  await p.evaluate(async () => {
    const refresh = (await import("/@react-refresh")).default;
    refresh.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => (type) => type;
    window.__vite_plugin_react_preamble_installed__ = true;
  });
  await p.evaluate(async (b) => {
    const { React, DOM, Retail } = await import("/fixture.js");
    const root = DOM.createRoot(document.querySelector("#ui"));
    let tab = "Parties",
      partyId;
    async function render() {
      const records = await window.runOp("records"),
        settings = await window.runOp("settings");
      const perform = async (op, data) => {
        const v = await window.runOp(op, data);
        await render();
        return v;
      };
      const ctx = {
        b,
        records,
        settings,
        partyId,
        go: window.go,
        save: (module, data, id) => perform("save", { module, data, id }),
        remove: (id) => perform("remove", { id }),
        saveSettings: (data) => perform("save_settings", data),
      };
      root.render(React.createElement(Retail, { tab, ctx }));
    }
    window.go = async (t, id) => {
      tab = t;
      partyId = id;
      await render();
    };
    await render();
  }, b);
  async function fit() {
    await f.waitFor();
    await p.evaluate(() => document.fonts.ready);
    for (const [width, height] of [
      [752, 960],
      [1366, 768],
      [1920, 1080],
    ]) {
      await p.setViewportSize({ width, height });
      const m = await f.evaluate((d) => [
        d.scrollHeight - d.clientHeight,
        d.scrollWidth - d.clientWidth,
        new Set(
          [...d.querySelectorAll("label")].map((l) =>
            Math.round(l.getBoundingClientRect().left),
          ),
        ).size,
      ]);
      console.log(width, height, m);
      assert.deepEqual(m, [0, 0, 2]);
    }
    await p.setViewportSize({ width: 1366, height: 768 });
  }
  await click("Company Info");
  await p.getByRole("table",{name:"Company Info"}).waitFor();
  assert.equal(await f.count(),0);
  await click("Add Info");
  await fit();
  await label("Company name").fill("Workshop");
  await click("Save changes");
  await f.waitFor({ state: "hidden" });
  assert.equal(exec("settings").name, "Workshop");
  await p.getByRole("cell",{name:"Workshop"}).waitFor();
  await click("Edit");
  assert.equal(await label("Company name").inputValue(),"Workshop");
  await p.keyboard.press("Escape");
  await p.locator(".rt-tabs button").filter({hasText:"Party / Vendor"}).click();
  await click("Add Party / Vendor");
  await fit();
  await p.keyboard.press("Escape");
  const count = Number(process.env.CASES || 100);
  const expected = [];
  for (let i = 0; i < count; i++) {
    await click("Add Party / Vendor");
    const name =
      [
        "Shop",
        "خان",
        "A & B",
        "O’Neil",
        "Wholesale",
        "Étoile",
        "North",
        "Store #",
        "East",
        "Retail",
      ][i % 10] +
      " " +
      i;
    await label("Business name").fill(name);
    await label("Code").fill("C" + i);
    await label("Opening balance").fill(String(((i % 3) - 1) * i));
    if (i % 2) await label("Email").fill("qa" + i + "@example.test");
    if (i % 3) await label("Phone").fill("0300" + String(i).padStart(7, "0"));
    if (i % 4 === 0) await label("Credit limit").fill("9000");
    if (i % 5 === 0) await label("City").fill("Lahore");
    await click("Save Party / Vendor");
    await f.waitFor({ state: "hidden" });
    expected.push(name);
    if ((i + 1) % 20 === 0) console.log("Created", i + 1);
  }
  const customers = exec("records").filter((r) => r.data.kind === "customer");
  assert.equal(customers.length, count);
  for (const [i, name] of expected.entries())
    assert.equal(
      customers.find((r) => r.data.code === "C" + i).data.name,
      name,
    );
  if (count > 15) {
    await click("Next");
    await click("Previous");
  }
  await p.getByRole("searchbox").fill("C0");
  assert.equal(await p.locator("tbody tr").count(), 1);
  await click("Actions for Shop 0");
  await click("Edit");
  await label("Address").fill("Street 10");
  await click("Save Party / Vendor");
  await f.waitFor({ state: "hidden" });
  assert.equal(
    exec("records").find((r) => r.data.code === "C0").data.address,
    "Street 10",
  );
  await p.evaluate(() => window.go("Sales"));
  let total = 0;
  for (let i = 0; i < count; i++) {
    const buyer = customers[i];
    await click(i % 2 ? "Retail" : "Wholesale");
    await p.getByLabel("Find product").fill("558");
    await p.getByLabel("Find product").press("Enter");
    await p.getByLabel("Party / customer").selectOption(buyer.id);
    await p.getByLabel("Quantity for Tea").fill(String(1 + (i % 6)));
    const method = ["Cash", "Card", "Bank transfer", "Credit", "Split"][i % 5];
    await p.getByLabel("Payment mode").selectOption(method);
    if (method === "Credit") await p.getByLabel("Cash received").fill("15");
    if (method === "Split") await p.getByLabel("Cash portion").fill("25");
    await click("Save invoice");
    await f.waitFor();
    total += (i % 2 ? 100 : 80) * (1 + (i % 6));
    await p.keyboard.press("Escape");
    await f.waitFor({ state: "hidden" });
    if ((i + 1) % 20 === 0) console.log("Invoiced", i + 1);
  }
  const orders = exec("records").filter((r) => r.module === "orders");
  assert.equal(orders.length, count);
  assert.equal(new Set(orders.map((r) => r.data.partyId)).size, count);
  assert.equal(
    orders.reduce((a, r) => a + r.data.total, 0),
    total,
  );
  const go = (tab) => p.evaluate((t) => window.go(t), tab);
  await go("Claims");
  await p.getByLabel("Claim reference").fill("Claim 01");
  await p.getByLabel("Party").selectOption(customers[0].id);
  await p.getByLabel("Amount").fill("33");
  await click("Add");
  await click("Edit");
  await click("Cancel");
  await click("Edit");
  await p.getByLabel("Status").selectOption("Approved");
  await click("Update");
  await p
    .getByText(/Approved/)
    .filter({ visible: true })
    .last()
    .waitFor();
  p.once("dialog", (d) => d.accept());
  await click("Delete");
  await p.getByText("No entries yet.").waitFor();
  await go("Daily closing");
  await p.getByLabel("Opening cash").fill("50");
  await p.getByLabel("Counted cash").fill("100");
  await click("Record closing");
  await p.locator(".rt-line").waitFor();
  await go("Products");
  await click("Reset");
  const [file] = await Promise.all([
    p.waitForEvent("download"),
    click("Export CSV"),
  ]);
  assert.match(file.suggestedFilename(), /csv$/);
  await go("Thermal Slip & Printer");
  await p.evaluate(
    () =>
      (window.print = () => {
        window.printed = true;
      }),
  );
  for (const t of [
    "A4",
    "58mm",
    "80mm",
    "Show estimate",
    "Show paid invoice",
    "Print sample",
  ])
    await click(t);
  assert.ok(await p.evaluate(() => window.printed));
  await go("Display & Font Size");
  await p.getByLabel("Retail text size").selectOption("15px");
  await click("Save changes");
  await p.getByText("Saved on this computer.").waitFor();
  assert.equal(exec("settings").fontSize, "15px");
  for (const [tab, title] of [
    ["Unit Info", "Unit"],
    ["Province Info", "Province"],
    ["Party Type", "Party Type"],
    ["Product Category", "Category"],
    ["Brands", "Brand"],
  ]) {
    await go(tab);
    await click("Add " + title);
    await label(title + " name").fill(title + " 1");
    if (title === "Unit") await label("Symbol").fill("CT");
    await click("Save " + title);
    await click("Actions for " + title + " 1");
    p.once("dialog", (d) => d.accept());
    await click("Delete");
    await f.waitFor({ state: "hidden" });
    assert(!exec("records").some((r) => r.data.name === title + " 1"));
  }
  console.log(
    "Passed claims, closing, product CSV, print preview, display and directory actions",
  );
  for (const [tab, field] of [
    ["Cash Receipt (CRV)", "Cash received amount"],
    ["Cash Payment (CPV)", "Cash paid amount"],
  ]) {
    await go(tab);
    await click("+ New");
    await click("F1 Search");
    await f.waitFor();
    await click("Close dialog");
    await p.getByLabel("Party", { exact: true }).selectOption(customers[0].id);
    await p.getByLabel(field).fill("120");
    await click("Save Voucher");
    await click("Print slip");
    await click("Print Slip");
    await click("Close");
  }
  await go("Vouchers Register");
  await btn("Reverse").first().click();
  await click("Confirm reversal");
  await f.waitFor({ state: "hidden" });
  assert.equal(exec("records").filter((r) => r.data.reversalOf).length, 1);
  await go("Party Ledger");
  await p.getByLabel("Party", { exact: true }).selectOption(customers[0].id);
  await click("This month");
  await click("All time");
  await go("Products");
  await click("History for Tea");
  await click("Close dialog");
  await go("Purchases");
  await p.locator(".pv-totals").waitFor();
  async function checkFooter(width,height){
    await p.setViewportSize({width,height});
    const gap=await p.locator(".pv-totals").evaluate(el=>innerHeight-el.getBoundingClientRect().bottom);
    console.log("Purchase footer gap",width,gap);
    assert(gap>=0 && gap<=22);
  }
  await checkFooter(1670,1060);
  await checkFooter(1120,768);
  await p.setViewportSize({width:1366,height:768});
  await click("History");
  await click("Close dialog");
  await p.keyboard.press("F1");
  const findProduct=p.getByLabel("Find product",{exact:true});
  await findProduct.waitFor();
  await findProduct.fill("not a product");
  await p.locator(".pv-none").waitFor();
  await p.getByText("In stock only",{exact:true}).click();
  if(process.env.F1_PREVIEW)await p.screenshot({path:".local/purchase-empty.png"});
  await f.getByRole("button",{name:"Reset"}).click();
  await findProduct.press("ArrowDown");
  if(process.env.F1_PREVIEW)await p.screenshot({path:".local/purchase-f1.png"});
  await click("Choose");
  await p.getByLabel("Trade price").fill("45");
  await p.getByLabel("Unit qty").fill("10");
  await p.locator('form button[type="submit"]').click();
  await p.locator(".pv-overflow tbody tr").first().waitFor();
  await checkFooter(1366,768);
  await p.locator(".pv-overflow tbody").evaluate(body=>{
    for(let i=0;i<40;i++) body.append(body.firstElementChild.cloneNode(true));
  });
  await checkFooter(1366,768);
  assert(await p.locator(".pv-overflow").evaluate(el=>el.scrollHeight>el.clientHeight));
  await p.locator(".pv-overflow tbody").evaluate(body=>{while(body.children.length>1)body.lastElementChild.remove()});
  await click("Edit Tea");
  await click("Update item");
  await click("Remove Tea");
  console.log(
    "Passed CRV, CPV, reversal, ledger, stock and purchase line actions.",
  );
  assert.deepEqual(errors, []);
  console.log("PASS", count, "customers and invoices, total", total);
} catch (e) {
  console.log(errors, (await p.locator("body").innerText()).slice(-480));
  throw e;
} finally {
  await browser.close();
  await server.close();
  db.close();
  fs.rmSync(folder, { recursive: true, force: true });
}

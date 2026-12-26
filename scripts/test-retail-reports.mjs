import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";

// Run the actual React component against deterministic local records.
const { outputFiles } = await build({
  bundle: true,
  write: false,
  outdir: "reports-test",
  jsx: "automatic",
  stdin: {
    resolveDir: process.cwd(),
    loader: "jsx",
    contents: `
import {createRoot} from "react-dom/client"
import Accounts from "./src/retail/Accounts.tsx"
import "./src/style.css"
import "./src/retail/retail.css"
const records=["2001-01-01",new Date().toLocaleDateString("sv-SE")].map((date,i)=>({id:String(i),created_at:date,module:"orders",data:{name:i?"Current invoice":"Previous invoice",date,total:25,payment:"Paid",method:"Cash",discount:5,lines:[{name:"Tea",qty:1,price:10,cost:3},{name:"Coffee",qty:2,price:10,cost:4}]}}))
createRoot(document.getElementById("root")).render(<Accounts ctx={{records}} tab="Reports"/>)
`,
  },
});
const browser = await chromium
  .launch()
  .catch(() => chromium.launch({ channel: "msedge" }));
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setContent('<main class="nx retail-work" id="root"></main>');
  await p.addStyleTag({
    content: outputFiles.find((f) => f.path.endsWith(".css")).text,
  });
  await p.addScriptTag({
    content: outputFiles.find((f) => f.path.endsWith(".js")).text,
  });
  const button = (name) => p.getByRole("button", { name, exact: true });
  const groups = [
    "Day register",
    "Bill-wise sales",
    "Stock valuation",
    "Bill-wise purchases",
    "Customer receivables",
    "Profit and loss",
  ];
  const cards = p.getByRole("button", { name: /^Open Report/ });
  await cards.first().waitFor();
  assert.equal(await cards.count(), 6);
  for (const width of [390, 900, 1440]) {
    await p.setViewportSize({ width, height: 850 });
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  const select = p.getByRole("combobox", { name: "Report", exact: true });
  await p.evaluate(() => {
    window.print = () => {
      window.printed = true;
    };
  });
  for (const [i, report] of groups.entries()) {
    await cards.nth(i).click();
    assert.equal(await select.inputValue(), report);
    if (!i) {
      const text = await p.locator("tbody").innerText();
      assert.match(text, /Current invoice/);
      assert.doesNotMatch(text, /Previous invoice/);
      await button("All time").click();
      assert.match(await p.locator("tbody").innerText(), /Previous invoice/);
      await button("Print").click();
      assert.ok(await p.evaluate(() => window.printed));
      const [file] = await Promise.all([
        p.waitForEvent("download"),
        button("CSV").click(),
      ]);
      assert.equal(file.suggestedFilename(), "Day register.csv");
    }
    await button("All reports").click();
  }
  await cards.first().click();
  await button("All time").click();
  await select.selectOption("Item sales");
  assert.match(await p.locator("tbody").innerText(),/Tea.*16\.66/);
  assert.match(await p.locator("tbody").innerText(),/Coffee.*33\.34/);
  const reports = await select.locator("option").allTextContents();
  assert.equal(new Set(reports).size, 22);
  for (const report of reports) {
    await select.selectOption(report);
    await p.getByRole("heading", { name: report, exact: true }).waitFor();
    await p.locator("table").waitFor();
  }
  assert.deepEqual(errors, []);
  console.log(
    "Passed all six report groups, three viewport sizes, date filter, print handler, CSV download and 22 report views.",
  );
} finally {
  await browser.close();
}

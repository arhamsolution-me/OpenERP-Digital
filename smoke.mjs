import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
process.env.NTH_TEST = "1";
const server = await createServer({
  mode: "test",
  envFile: false,
  server: { port: 5179, host: "127.0.0.1", strictPort: true },
});
await server.listen();
const browser = await chromium
  .launch()
  .catch(() => chromium.launch({ channel: "msedge" }));
const page = await browser.newPage({ viewport: { width: 1360, height: 850 } });
const url = "http://127.0.0.1:5179";
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.setDefaultTimeout(20000);
const btn = (name) => page.getByRole("button", { name, exact: true });
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready);
  if (process.env.SHOTS)
    await page.screenshot({ path: ".local/" + name + ".png" });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    name + " overflows",
  );
};
const sign = async (email, reg = true) => {
  await page.goto(url + (reg ? "/register" : "/login"));
  if (reg) await page.locator("input[name=full_name]").fill("Test Member");
  await page.locator("input[type=email]").fill(email);
  await page.locator("input[type=password]").fill("fictional-test-only");
  await btn(reg ? "Create account" : "Log in").click();
};
try {
  await page.goto(url);
  await page.waitForSelector(".np-site");
  await btn("Got it").click();
  await shot("home");
  await sign("owner@example.test");
  await page.getByPlaceholder("e.g. Lahore Coffee Co.").fill("Cafe Jasmine");
  await page.locator(".templates button").first().click();
  await shot("builder");
  await btn("Choose modules").click();
  await page.locator(".module-row").filter({ hasText: "Automation" }).click();
  await page.locator(".module-row").filter({ hasText: "Repairs" }).click();
  await shot("cart");
  await btn("Review plan").click();
  await btn("Start free trial").click();
  await page.waitForSelector(".overview");
  await page.locator(".setup-check progress").waitFor();
  await page.getByText("7-day free trial", { exact: true }).waitFor();
  await btn("Platform admin").click();
  await page.locator(".admin-stats").waitFor();
  await shot("admin-summary");
  await btn("Subscriptions").click();
  await page.getByText("Extend trial", { exact: true }).click();
  await page.locator("[name=reason]").fill("Support test");

  await btn("Confirm extension").click();
  await page.getByText("Trial extended.", { exact: true }).waitFor();
  await btn("Close dialog").click();
  await btn("Audit log").click();
  await page.getByText("Support test", { exact: true }).waitFor();
  await btn("Usage").click();
  await page.locator(".pa-sheet .usage-open").first().click();
  await page.keyboard.press("Escape");
  for (const tab of ["Businesses", "Users"]) {
    await btn(tab).click();
    await page
      .getByLabel("Filter results")
      .fill(tab === "Businesses" ? "Jasmine" : "owner@example.test");
    await page.locator(".ad-directory .ad-open").first().click();
    if (tab === "Businesses") {
      await btn("Edit business").click();
      await page.locator("dialog[open] [name=city]").fill("Lahore");
      await page.locator("dialog[open] [name=reason]").fill("Profile update");
      await btn("Save changes").click();
      await page
        .locator("dialog[open]")
        .getByText("Changes saved for Cafe Jasmine")
        .waitFor();
      for (const label of ["Block business", "Restore business"]) {
        await btn(label).click();
        await page.locator("dialog[open] [name=reason]").fill("Access test");
        await btn("Confirm " + label.toLowerCase()).click();
        await btn(
          label === "Block business" ? "Restore business" : "Block business",
        ).waitFor();
      }
    }
    await shot("admin-" + tab);
    await page.setViewportSize({ width: 360, height: 760 });
    await shot("admin-mobile-" + tab);
    assert(
      await page
        .locator("dialog[open]")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    await btn("Close dialog").click();
    await page.setViewportSize({ width: 1360, height: 850 });
  }
  await page
    .getByLabel("Business", { exact: true })
    .selectOption({ label: "Cafe Jasmine" });
  await btn("Simulate subscription").click();
  await page.waitForSelector(".overview");
  await page.locator(".setup-check progress").waitFor();
  assert.equal(await btn("Simulate subscription").count(), 0);
  await shot("desk");
  await btn("Repairs").click();
  await btn("Add record").click();
  await page.getByText("Serial number").first().waitFor();
  await page.keyboard.press("Escape");
  await page.locator("nav").getByText("Inventory").click();
  await page.waitForSelector(".nx-ops");
  await shot("operations");
  await btn("Team access").click();
  await btn("Invite teammate").click();
  await page.getByPlaceholder("name@company.com").fill("staff@example.test");
  await btn("Add member").click();
  await page.getByText("pending", { exact: true }).waitFor();
  await btn("Platform admin").click();
  await page.getByText("Module pricing").click();
  await page.getByLabel("Find a module").fill("Inventory");
  await page
    .locator(".pa-sheet .line")
    .filter({ hasText: "Inventory" })
    .getByRole("button", { name: "Edit price" })
    .click();
  await page.getByLabel("Inventory", { exact: true }).fill("1200");
  await page
    .locator("form")
    .filter({ hasText: "Inventory" })
    .getByText("Save")
    .click();
  await page.getByRole("status").waitFor();
  await btn("Log out").click();
  await page.waitForURL("**/login");
  await sign("staff@example.test");
  await page.waitForSelector(".overview");
  assert.equal(await btn("Platform admin").count(), 0);
  assert.equal(await btn("Team access").count(), 0);
  await page.setViewportSize({ width: 360, height: 760 });
  await shot("mobile");
  await btn("Open menu").click();
  await btn("Log out").click();
  await page.waitForURL("**/login");
  await sign("owner@example.test", false);
  await page.locator(".admin-stats").waitFor();
  assert.equal(await page.locator(".overview").count(), 0);
  await btn("Open menu").click();
  assert.equal(
    await page.getByLabel("Business", { exact: true }).inputValue(),
    "",
  );
  await page
    .getByLabel("Business", { exact: true })
    .selectOption({ label: "Cafe Jasmine" });
  await page.waitForSelector(".overview");
  await page.goto(url + "/onboarding");
  await page.locator(".templates button").first().click();
  await page.getByPlaceholder("e.g. Lahore Coffee Co.").fill("Second business");
  await shot("setup-mobile");
  await btn("Choose modules").click();
  await shot("cart-mobile");
  await btn("Review plan").click();
  await btn("Simulate payment").click();
  await page.waitForSelector(".overview");
  await btn("Open menu").click();
  assert.equal(await page.locator("aside select option").count(), 2);
  assert.deepEqual(errors, []);
  console.log(
    "Passed registration, checkout, module access, pricing, team roles, login, mobile and multi-business tests.",
  );
} catch (e) {
  console.error(
    errors,
    await page
      .locator("body")
      .innerText()
      .then((s) => s.slice(-550)),
  );
  throw e;
} finally {
  await browser.close();
  await server.close();
}

"use strict";
// Run offline with node --test scripts/test-workspace-permissions.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { openStore } = require("../desktop/store.cjs");

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openerp-permission-"));
  // Simulate OS storage with opaque random handles, never use the host vault.
  const handles = new Map();
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString(value) {
      const handle = randomUUID();
      handles.set(handle, value);
      return Buffer.from(handle);
    },
    decryptString(bytes) {
      const handle = bytes.toString();
      if (!handles.has(handle)) throw Error("Test vault locked");
      return handles.get(handle);
    },
  };
  const owner = {
    id: randomUUID(), industry: "HR", name: "Fixture",
    modules: ["employees", "attendance", "payroll"],
    role: "owner", plan: "business", status: "active", access_state: "open",
  };
  let db = openStore(dir, vault);
  t.after(() => {
    db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  });
  return {
    owner,
    as: (role, changes = {}) => ({...owner, role, ...changes}),
    execute: (...args) => db.execute(...args),
    reopen(overrides = {}) {
      db.close();
      db = openStore(dir, {...vault, ...overrides});
    },
    seed() {
      const name = "Example staff";
      const save = (module, data) => db.execute(owner, "save", {module, data}).id;
      const employeeId = save("employees", {name, salary: 10000});
      save("attendance", {name, employeeId, date: "2026-11-14", status: "Present"});
      save("payroll", {name, employeeId, month: "2026-11", base: 10000,
        bonus: 300, deduction: 100, amount: 10200, status: "Draft"});
    },
  };
}

test("HR read access follows the assigned modules and staff restrictions", t => {
  const {seed, execute, as, owner} = fixture(t);
  seed();
  const visible = user => execute(user, "records").map(row => row.module).sort();
  assert.deepEqual(visible(owner), ["attendance", "employees", "payroll"]);
  assert.deepEqual(visible(as("manager", {modules:["employees","attendance"]})), ["attendance","employees"]);
  assert.deepEqual(visible(as("manager", {modules:["employees"]})), ["employees"]);
  assert.deepEqual(visible(as("staff")), []);
  assert.deepEqual(visible(as("owner", {id:randomUUID()})), []);
  assert.deepEqual(visible(owner), ["attendance", "employees", "payroll"]);
});

test("Only owners can save settings, back up or restore", t => {
  const {owner, as, execute} = fixture(t);
  execute(owner, "save_settings", {name:"Fixture",city:"Lahore"});
  const backup = execute(owner, "backup");
  for (const role of ["staff", "manager"]) {
    const user = as(role);
    assert.equal(execute(user, "settings").city, undefined);
    for (const [action, params] of [["backup", {}], ["restore", backup], ["save_settings", {name:"Other"}]]) {
      assert.throws(() => execute(user,action,params), /Only the owner/);
    }
  }
  assert.equal(execute(owner,"settings").city,"Lahore");
});

test("Personal plans only admit owners, and blocked or expired plans stay closed", t => {
  const {as, execute} = fixture(t);
  assert.deepEqual(execute(as("owner",{plan:"personal"}),"records"), []);
  for (const user of [
    as("staff",{plan:"personal"}), as("manager",{plan:"personal"}),
    as("owner",{access_state:"blocked"}), as("owner",{status:"inactive"}),
    as("owner",{trial_ends_at:"2020-01-01T00:00:00Z"}),
  ]) assert.throws(() => execute(user,"records"), /Workspace unavailable/);
});

test("Locked or unavailable secure storage preserves existing records across restart", t => {
  const {seed, owner, execute, reopen} = fixture(t);
  seed();
  const before = execute(owner,"records");
  for (const config of [
    {isEncryptionAvailable: () => false},
    {getSelectedStorageBackend: () => "basic_text"},
  ]) {
    reopen(config);
    assert.throws(() => execute(owner,"records"), /Secure OS storage is unavailable/);
  }
  reopen({decryptString() { throw Error("Test vault locked"); }});
  assert.throws(() => execute(owner,"records"), /Test vault locked/);
  reopen();
  assert.deepEqual(execute(owner,"records"),before);
});

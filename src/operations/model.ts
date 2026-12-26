export type Data = Record<string, any>;
export type Entry = {
  stockAdjustment?:number;
  id: string;
  module: string;
  data: Data;
  created_at: string;
};
export type Props = {
  moduleId: string;
  modules: string[];
  records: Entry[];
  save: (module: string, data: Data, id?: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  business: string;
};
export type Line = { itemId: string; name: string; price: number; qty: number };
export const money = (n: number) =>
  "Rs " + Number(n).toLocaleString("en-PK", { maximumFractionDigits: 2 });
export const round = (n: number) => Math.round(n * 1e6) / 1e6;
export function netPay(base:number,bonus:number,deduction:number){
  return (Math.round(base*100)+Math.round(bonus*100)-Math.round(deduction*100))/100;
}

// Stock movements live on the source documents. Reprinting or replaying a
// ticket update never appends a second movement for the same order.
export function getStock(item: Entry, records: Entry[]) {
  let balance = Number(item.data.quantity)+Number(item.stockAdjustment??0);
  for (const { module, data } of records) {
    if (module === "orders")
      balance -= Number(data.consumption?.[item.id] ?? 0);
    if (
      module === "purchasing" &&
      data.stockId === item.id &&
      data.status === "Received"
    )
      balance += Number(data.quantity);
  }
  return round(balance);
}

export function unitsFor(unit: string) {
  if (unit === "kg" || unit === "g") return ["kg", "g"];
  if (unit === "L" || unit === "ml") return ["L", "ml"];
  return [unit];
}
function scale(unit: string) {
  return unit === "kg" || unit === "L" ? 1000 : 1;
}

export function requirements(
  lines: Line[],
  records: Entry[],
  recipesEnabled: boolean,
) {
  const needs: Record<string, number> = {};
  for (const line of lines) {
    const item = records.find(
      (r) => r.id === line.itemId && r.module === "menu",
    );
    if (!item) throw new Error("An item has been removed. Start a new order.");
    if (item.data.stockId) {
      const {stockId,portion=1,saleUnit}=item.data;
      const unit=records.find(r=>r.module==="inventory"&&r.id===stockId)?.data.unit;
      const usage=saleUnit?round(portion*(saleUnit==="dozen"?12:scale(saleUnit))/scale(unit)):1;
      needs[stockId]=round((needs[stockId]||0)+line.qty*usage);
    } else if (recipesEnabled) {
      for (const { data } of records.filter(
        (r) => r.module === "recipes" && r.data.itemId === line.itemId,
      )) {
        const stock = records.find((r) => r.id === data.stockId);
        if (!stock)
          throw new Error("Check the ingredients for " + line.name + ".");
        const usage =
          (scale(data.unit) * Number(data.quantity)) / scale(stock.data.unit);
        needs[stock.id] = round((needs[stock.id] || 0) + line.qty * usage);
      }
    }
  }
  return needs;
}

export function checkStock(needs: Record<string, number>, records: Entry[]) {
  for (const [id, qty] of Object.entries(needs)) {
    const item = records.find((r) => r.module === "inventory" && r.id === id);
    if (!item)
      throw new Error("A linked stock item is missing. Check the catalog.");
    const available = getStock(item, records);
    if (available < qty)
      throw new Error(
        "Insufficient " +
          item.data.name +
          ". Need " +
          qty +
          " " +
          item.data.unit +
          ", have " +
          available +
          ". Receive stock or change the order.",
      );
  }
}

export type Field = {
  key: string;
  label: string;
  type?: string;
  options?: string[];
  ref?: string;
  optional?: boolean;
};
type Schema = { noun: string; help: string; fields: Field[] };
const name = (label: string): Field => ({ key: "name", label });
const pick = (key: string, label: string, options: string[]): Field => ({
  key,
  label,
  options,
});
const ref = (
  key: string,
  label: string,
  module: string,
  optional = false,
): Field => ({ key, label, ref: module, optional });
const amount: Field = { key: "amount", label: "Amount (Rs)", type: "money" };
const date: Field = { key: "date", label: "Date", type: "date" };
const due: Field = { key: "due", label: "Due date", type: "date" };
const phone: Field = { key: "phone", label: "Phone", type: "tel" };
const email: Field = { key: "email", label: "Email", type: "email" };
const employee = ref("employeeId", "Employee", "employees");
const stock = ref("stockId", "Stock item", "inventory");
const qty = { key: "quantity", label: "Quantity", type: "positive" };
const state = (...opts: string[]) => pick("status", "Status", opts);

export const schemas: Record<string, Schema> = {
  menu: {
    noun: "item",
    help: "Set categories and selling prices for your catalog.",
    fields: [
      name("Item"),
      { key: "category", label: "Category" },
      { key: "price", label: "Price (Rs)", type: "money" },
      ref("stockId", "Deduct one per sale", "inventory", true),
      state("Available", "Unavailable"),
    ],
  },
  tables: {
    noun: "table",
    help: "Select a free table when taking an order. Closing the ticket frees the table.",
    fields: [
      name("Table"),
      { key: "floor", label: "Floor" },
      { key: "seats", label: "Seats", type: "integer" },
    ],
  },
  inventory: {
    noun: "stock item",
    help: "On hand includes received purchases and stock used for orders.",
    fields: [
      name("Stock item"),
      pick("unit", "Unit", ["pcs", "kg", "g", "L", "ml"]),
      { ...qty, type: "count", label: "Opening quantity" },
      { key: "threshold", label: "Low stock at", type: "count" },
    ],
  },
  recipes: {
    noun: "ingredient",
    help: "Add one row for each ingredient used in a single serving. Quantities convert to the stock unit automatically.",
    fields: [
      ref("itemId", "Menu item", "menu"),
      ref("stockId", "Ingredient", "inventory"),
      { ...qty, label: "Per serving" },
      pick("unit", "Unit", []),
    ],
  },
  purchasing: {
    noun: "purchase",
    help: "Mark a purchase received to increase the stock balance.",
    fields: [
      stock,
      { key: "supplier", label: "Supplier" },
      qty,
      amount,
      state("Ordered", "Received"),
    ],
  },
  employees: {
    noun: "employee",
    help: "Keep staff contact details and basic monthly pay together.",
    fields: [
      name("Employee"),
      {key:"staffCode", label:"Staff ID",optional:true},
      {key:"department",label:"Department",optional:true},
      { key: "role", label: "Job title" },
      phone,
      {key:"workEmail",label:"Work email",type:"email",optional:true},
      {key:"joined",label:"Start date",type:"date",optional:true},
      pick("employment","Employment",["Unspecified","Full-time","Part-time","Contract","Intern"]),
      { key: "salary", label: "Monthly salary (Rs)", type: "money" },
    ],
  },
  attendance: {
    noun: "attendance record",
    help: "Record one attendance entry per employee per date.",
    fields: [employee, date, state("Present", "Absent", "Leave", "Late"),
      {key:"clockIn",label:"Clock in",type:"time",optional:true},
      {key:"clockOut",label:"Clock out",type:"time",optional:true},
      {key:"reason",label:"Leave type or note",optional:true}],
  },
  payroll: {
    noun: "payslip",
    help: "Review monthly salary, allowances and deductions before recording payment.",
    fields: [
      employee,
      { key: "month", label: "Month", type: "month" },
      { key: "base", label: "Base pay (Rs)", type: "money" },
      { key: "bonus", label: "Allowance (Rs)", type: "money" },
      { key: "deduction", label: "Deduction (Rs)", type: "money" },
      state("Draft", "Paid"),
    ],
  },
  students: {
    noun: "student",
    help: "Organize enrollment by class and admission number.",
    fields: [
      name("Student"),
      { key: "code", label: "Admission number" },
      { key: "group", label: "Class" },
      phone,
    ],
  },
  fees: {
    noun: "fee",
    help: "Assign a fee to a student, track due dates and record payments.",
    fields: [
      ref("studentId", "Student", "students"),
      { key: "description", label: "Fee description" },
      due,
      amount,
      state("Pending", "Paid"),
    ],
  },
  crm: {
    noun: "contact",
    help: "Track prospects, customers and their marketing preferences.",
    fields: [
      name("Contact"),
      email,
      phone,
      pick("stage", "Stage", ["Lead", "In discussion", "Customer", "Closed"]),
      pick("consent", "Email marketing", [
        "No consent",
        "Opted in",
        "Opted out",
      ]),
    ],
  },
  marketing: {
    noun: "campaign",
    help: "Plan an email campaign for contacts who opted in. Export the current audience to use in your email service.",
    fields: [
      name("Campaign"),
      pick("audience", "Audience", [
        "All",
        "Lead",
        "In discussion",
        "Customer",
      ]),
      date,
      { key: "message", label: "Email copy", type: "textarea" },
      state("Draft", "Planned", "Sent"),
    ],
  },
  projects: {
    noun: "project",
    help: "Track deadlines, assigned leads and delivery progress.",
    fields: [
      name("Project"),
      { key: "lead", label: "Project lead" },
      due,
      state("Planned", "In progress", "Blocked", "Completed"),
    ],
  },
  appointments: {
    noun: "appointment",
    help: "Schedule visits using local dates and times.",
    fields: [
      name("Client"),
      { key: "service", label: "Service" },
      date,
      { key: "time", label: "Time", type: "time" },
      state("Booked", "Completed", "Cancelled"),
    ],
  },
  expenses: {
    noun: "expense",
    help: "Track spending by category, date and supplier.",
    fields: [
      name("Expense"),
      { key: "category", label: "Category" },
      date,
      amount,
    ],
  },
};

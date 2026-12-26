export const money = (n: number) => "Rs. " + n.toLocaleString("en-PK");
export type Product = {
  id: string;
  name: string;
  price: number;
  description: string;
  category: string;
  requires: string[];
};
const item = (
  id: string,
  name: string,
  price: number,
  description: string,
  category: string,
  ...requires: string[]
): Product => ({ id, name, price, description, category, requires });
export const catalog = [
item("email","Email",300,"Write drafts, message teammates and track outgoing mail.","Clients"),
item("accounting","Accounting",1200,"Post journals and review financial statements.","Finance"),
  item(
    "menu",
    "Menu & products",
    500,
    "List dishes, products and selling prices.",
    "Sales",
  ),
  item(
    "orders",
    "Orders & POS",
    800,
    "Take orders and track each sale.",
    "Sales",
    "menu",
  ),
  item(
    "tables",
    "Tables",
    300,
    "Assign dine-in orders to tables.",
    "Sales",
    "orders",
  ),
  item(
    "kitchen",
    "Kitchen display",
    500,
    "Send tickets to the preparation queue.",
    "Sales",
    "orders",
  ),
  item(
    "billing",
    "Billing & receipts",
    500,
    "Record payments and print receipts.",
    "Finance",
  ),
  item(
    "inventory",
    "Inventory",
    1000,
    "Track quantities, units and low stock.",
    "Stock",
  ),
  item(
    "recipes",
    "Recipes",
    400,
    "Deduct ingredients when food is prepared.",
    "Stock",
    "inventory",
    "orders",
  ),
  item(
    "purchasing",
    "Purchasing",
    500,
    "Order and receive goods from suppliers.",
    "Stock",
    "inventory",
  ),
  item(
    "employees",
    "Employees",
    600,
    "Keep a directory of your team.",
    "People",
  ),
  item(
    "attendance",
    "Attendance",
    300,
    "Record daily attendance by employee.",
    "People",
    "employees",
  ),
  item(
    "payroll",
    "Payroll",
    800,
    "Prepare monthly pay and track payouts.",
    "People",
    "employees",
  ),
  item(
    "students",
    "Students",
    600,
    "Manage student enrollment and classes.",
    "Education",
  ),
  item(
    "fees",
    "Student fees",
    400,
    "Track tuition, due dates and payments.",
    "Education",
    "students",
    "billing",
  ),
  item(
    "crm",
    "Customer CRM",
    500,
    "Organize contacts and sales stages.",
    "Clients",
  ),
  item(
    "marketing",
    "Marketing",
    500,
    "Plan campaigns for your customers.",
    "Clients",
    "crm",
  ),
  item(
    "projects",
    "Projects",
    600,
    "Track work, deadlines and progress.",
    "Clients",
  ),
  item(
    "appointments",
    "Appointments",
    400,
    "Schedule bookings and manage visits.",
    "Clients",
  ),
  item(
    "expenses",
    "Expenses",
    400,
    "Log business costs and spending.",
    "Finance",
  ),
  item(
    "ai",
    "AI assistant",
    1000,
    "Ask questions about your business records.",
    "Tools",
  ),
  item(
    "automation",
    "Automation",
    500,
    "Monitor stock and overdue work.",
    "Tools",
  ),
];
export const templates = [
  {
    name: "Restaurant",
    modules: [
      "menu",
      "orders",
      "tables",
      "kitchen",
      "billing",
      "inventory",
      "recipes",
    ],
  },
  {
    name: "Retail",
    modules: ["menu", "orders", "billing", "inventory", "purchasing"],
  },
  { name: "HR", modules: ["employees", "attendance", "payroll"] },
  { name: "Custom", modules: [] },
];
export function resolve(ids: string[], list = catalog) {
  const out = new Set<string>();
  function visit(id: string) {
    const m = list.find((x) => x.id === id);
    if (!m || out.has(id)) return;
    out.add(id);
    m.requires.forEach(visit);
  }
  ids.forEach(visit);
  return [...out];
}
export const label = (id: string) =>
  catalog.find((m) => m.id === id)?.name ?? id;
export const sum = (ids: string[], list = catalog) =>
  list.reduce((n, m) => (ids.includes(m.id) ? n + m.price : n), 0);

export function issue(ids: string[]) {
  if (
    ids.includes("automation") &&
    !ids.some((id) => ["inventory", "fees", "projects"].includes(id))
  )
    return "Automation requires Inventory, Student fees or Projects.";
  if (
    ids.includes("ai") &&
    !ids.some((id) => !["automation", "ai"].includes(id))
  )
    return "Add a business module to use the AI assistant.";
  return "";
}

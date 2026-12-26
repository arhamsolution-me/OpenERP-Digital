export type Term = {
  plan: "personal" | "business";
  unit: "month" | "year" | "once";
  count: number;
};
export const limits = { month: 36, year: 3, once:1 };
export const standard: Term = { plan: "business", unit: "month", count: 1 };
export function parseTerm(params: URLSearchParams): Term {
  const plan = params.get("plan") === "personal" ? "personal" : "business";
  const u = params.get("unit");
  const unit = u === "year" || u==="once" ? u : "month";
  const n = Number(params.get("count"));
  return {
    plan,
    unit,
    count: Number.isInteger(n) && n >= 1 && n <= limits[unit] ? n : 1,
  };
}
export function months(t:Term){return t.unit==="once"?24:t.count*(t.unit==="year"?12:1)}
export function discount(t:Term){
  const n=months(t);
  return t.unit==="once"?0:n>=36?45:n>=24?40:n>=12?35:n>=6?30:n>=3?25:20;
}
export function charge(price: number, t: Term) {
  return Math.round(price*months(t)*(100-discount(t))*(t.plan==="personal"?90:100)/10000);
}
export function period(t: Term) {
  if(t.unit==="once")return "one-time payment";
  return t.count === 1 ? t.unit : t.count + " " + t.unit + "s";
}

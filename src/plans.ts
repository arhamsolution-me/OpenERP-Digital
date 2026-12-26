import {catalog, label, money, resolve, templates} from "./catalog";
import {charge,period,standard,type Term} from "./term";
export const planTitle=(name:string)=>name==="HR"?"HR & Payroll":name;
const offered=new Set(templates.flatMap(t=>t.modules));
export const available=()=>catalog.filter(m=>offered.has(m.id));
export const selection=(ids:string[])=>resolve(ids,available());
export function quote(ids:string[],term:Term=standard){
 return catalog.filter(m=>ids.includes(m.id)).reduce((n,m)=>n+charge(m.price,term),0);
}
export function paymentLink(industry:string,ids:string[],term:Term,total:number,workspace="",purpose="purchase"){
 const lines=["Hello OpenERP Digital, I would like to "+purpose+" a plan.",
 workspace&&"Workspace: "+workspace,
 "ERP: "+planTitle(industry),
 "Plan: "+(term.plan==="personal"?"Personal":"Business")+" / "+period(term),
 "Modules: "+ids.map(label).join(", "),
 "Quoted total: "+money(total)+" PKR",
 "Please confirm the amount and payment instructions."];
 return "https://wa.me/923030111550?text="+encodeURIComponent(lines.filter(Boolean).join("\n"));
}

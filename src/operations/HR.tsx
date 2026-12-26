import { useState } from "react";
import { UsersRound, CalendarCheck, Wallet, ArrowUpRight } from "lucide-react";
import { money, type Entry } from "./model";
import "./hr.css";

export function localDay(){
  const now=new Date()
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)
}
export function attendanceSummary(records:Entry[],employee:string,month:string){
 const days=records.filter(r=>r.module==="attendance"&&r.data.employeeId===employee&&r.data.date.startsWith(month))
 return ["Present","Late","Leave","Absent"].map(s=>s+" "+days.filter(r=>r.data.status===s).length).join(" · ")
}
export default function HR({rows,modules,go}:{rows:Entry[],modules:string[],go:(id:string)=>void}){
 const [day,setDay]=useState(localDay)
 const month=day.slice(0,7)
 const staff=rows.filter(r=>r.module==="employees")
 const times=new Map(rows.filter(r=>r.module==="attendance"&&r.data.date===day).map(r=>[r.data.employeeId,r.data.status]))
 const slips=new Map(rows.filter(r=>r.module==="payroll"&&r.data.month===month).map(r=>[r.data.employeeId,r.data]))
 const groups=new Map<string,{size:number,here:number,leave:number,absent:number,paid:number,draft:number}>()
 for(const r of staff){
  const started=!r.data.joined || r.data.joined<=day
  const slip=modules.includes("payroll")?slips.get(r.id):undefined
  if(!started&&!slip)continue
  const key=r.data.department||"Unassigned"
  const g=groups.get(key)??{size:0,here:0,leave:0,absent:0,paid:0,draft:0}
  groups.set(key,g)
  if(slip?.status==="Paid")g.paid+=Math.round(slip.amount*100)
  if(slip?.status==="Draft")g.draft+=Math.round(slip.amount*100)
  if(!started)continue
  g.size++
  const status=times.get(r.id)
  if(status==="Late"||status==="Present")g.here++
  if(status==="Leave")g.leave++
  if(status==="Absent")g.absent++
 }
 const totals=(field:"size"|"here"|"paid"|"draft"|"leave")=>Array.from(groups.values()).reduce((n,g)=>n+g[field],0)
 const attendance=modules.includes("attendance"),payroll=modules.includes("payroll")
 return <section className="hr-board">
 <header><h2>Human resources</h2><input aria-label="Report date" type="date" value={day} onChange={e=>{if(e.target.value)setDay(e.target.value)}}/></header>
 <div className="hr-cards">
 <button onClick={()=>go("employees")}><UsersRound/>Employees<ArrowUpRight/><strong>{totals("size")}</strong><small>{groups.size} department groups</small></button>
 {attendance&&<button onClick={()=>go("attendance")}><CalendarCheck/>At work<ArrowUpRight/><strong>{totals("here")} / {totals("size")}</strong><small>Includes late arrivals · {totals("leave")} on leave</small></button>}
 {payroll&&<button onClick={()=>go("payroll")}><Wallet/>Paid payroll · {month}<ArrowUpRight/><strong>{money(totals("paid")/100)}</strong><small>{money(totals("draft")/100)} in drafts</small></button>}
 </div>
 <div className="nx-ops"><div className="op-scroll"><table><thead><tr><th>Department</th><th>Employees</th>{attendance&&<><th>At work</th><th>Absent</th><th>Leave</th><th>Unmarked</th></>}{payroll&&<><th>Draft pay</th><th>Paid</th></>}</tr></thead>
 <tbody>{Array.from(groups,([name,g])=><tr key={name}>
   <td data-label="Department"><b>{name}</b></td>
   <td data-label="Employees">{g.size}</td>
   {attendance&&<>
    <td data-label="At work">{g.here}</td>
    <td data-label="Absent">{g.absent}</td>
    <td data-label="Leave">{g.leave}</td>
    <td data-label="Unmarked">{g.size-g.here-g.leave-g.absent}</td>
   </>}
   {payroll&&<>
    <td data-label="Draft pay">{money(g.draft/100)}</td>
    <td data-label="Paid">{money(g.paid/100)}</td>
   </>}
 </tr>)}</tbody></table>
 {!groups.size&&<p>{staff.length?"No employees had started by this date.":"Open Employees to add your first team member."}</p>}</div></div>
 </section>
}

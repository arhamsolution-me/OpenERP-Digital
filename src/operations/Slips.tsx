import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Printer, Search } from "lucide-react";
import { money, type Entry, type Line } from "./model";
import "./Slips.css";

const serial = (row:Entry) => "#" + row.id.slice(0,8).toUpperCase();
const stamp = (row:Entry) => new Date(row.data.paidAt || row.created_at);
const displayDate = (row:Entry) => stamp(row).toLocaleString("en-GB", {day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
const source = (row:Entry) => row.module==="billing"?"Manual":row.data.qrOrderId?"QR":"Counter";
const status = (row:Entry) => row.data.payment || (row.data.status==="Paid"?"Paid":"Due");
const pageSize=25;

export function SlipRegister({tickets,history,setHistory,begin,busy,print,refund}:{
  tickets:Entry[];history:boolean;setHistory:(value:boolean)=>void;begin:(row:Entry|"manual")=>void;
  busy:boolean;print:(row:Entry)=>void;refund:(row:Entry)=>void
}){
  const [search,setSearch]=useState("");
  const [day,setDay]=useState("");
  const [kind,setKind]=useState("");
  const [page,setPage]=useState(0);
  const clear=()=>{setSearch("");setDay("");setKind("");setPage(0)};
  const results=tickets.filter(row=>{
    const local=stamp(row);
    if(day && new Date(local.getTime()-local.getTimezoneOffset()*60000).toISOString().slice(0,10)!==day)return false;
    if(kind && source(row)!==kind)return false;
    const d=row.data;
    return [serial(row),d.name,d.customer,d.table,d.method,status(row),...(d.lines||[]).map((l:Line)=>l.name)].join(" ").toLowerCase().includes(search.trim().toLowerCase());
  }).sort((a,b)=>(history?-1:1)*(+stamp(a)- +stamp(b)));
  const current=Math.min(page,Math.max(0,Math.ceil(results.length/pageSize)-1));
  const start=current*pageSize;
  return <section className="slips">
    <div className="op-row op-between">
      <div className="op-row">
        <button aria-pressed={!history} onClick={()=>{clear();setHistory(false)}}>To collect</button>
        <button aria-pressed={history} onClick={()=>{clear();setHistory(true)}}>Receipts</button>
      </div>
      <button className="op-primary" disabled={busy} onClick={()=>{clear();begin("manual")}}><Plus/>New receipt</button>
    </div>
    <div className="op-row slip-filters">
      <label className="op-search"><Search/><input type="search" placeholder="Slip, guest, table or dish" aria-label="Search slips" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/></label>
      <input type="date" aria-label="Slip date" value={day} onChange={e=>{setDay(e.target.value);setPage(0)}}/>
      <select aria-label="Slip source" value={kind} onChange={e=>{setKind(e.target.value);setPage(0)}}>
        <option value="">All sources</option><option>Counter</option><option>QR</option><option>Manual</option>
      </select>
      <button onClick={clear}>Reset</button>
      <small role="status">{results.length} {results.length===1?"slip":"slips"}</small>
    </div>
    <div className="op-scroll">
      <table aria-label="Restaurant slips">
        <thead><tr>{["Slip #","Date & time","Source","Table","Guest / description","Method","Status","Amount","Actions"].map(s=><th key={s} scope="col">{s}</th>)}</tr></thead>
        <tbody>{results.slice(start,start+pageSize).map(row=>{
          const d=row.data;
          return <tr key={row.id}>
            <td data-label="Slip #">{serial(row)}</td><td data-label="Date & time">{displayDate(row)}</td>
            <td data-label="Source">{source(row)}</td><td data-label="Table">{d.table||"—"}</td>
            <td data-label="Guest / description">{d.customer||d.name}</td><td data-label="Method">{d.method||"—"}</td>
            <td data-label="Status"><b data-payment={status(row)}>{status(row)}</b></td>
            <td data-label="Amount"><strong>{money(d.total??d.amount)}</strong></td>
            <td data-label="Actions"><div className="op-row">
              {!history&&<button className="op-primary" disabled={busy} onClick={()=>{clear();begin(row)}}>Record payment</button>}
              <button onClick={()=>print(row)}><Printer/>Print</button>
              {history && d.payment==="Paid"&&row.module!=="fees"&&<button disabled={busy} className="slip-refund" onClick={()=>refund(row)}>Refund</button>}
            </div></td>
          </tr>
        })}</tbody>
      </table>
      {!results.length&&<p>{tickets.length?"No matches. Reset the filters.":history?"No receipts yet.":"No payments due."}</p>}
    </div>
    {results.length>pageSize&&<div className="op-row op-between">
      <button disabled={!current} onClick={()=>setPage(current-1)}>Previous</button>
      <small>{current+1} / {Math.ceil(results.length/pageSize)}</small>
      <button disabled={start+pageSize>=results.length} onClick={()=>setPage(current+1)}>Next</button>
    </div>}
  </section>;
}

const formats=["80 mm","58 mm","A4"] as const;
type Format=typeof formats[number];
const key="restaurant-slip-size";
function savedSize():Format{
  try{return formats.find(size=>size===localStorage.getItem(key))||"80 mm"}catch{return "80 mm"}
}
export function SlipPreview({row,business,footer}:{row:Entry;business:string;footer?:string}){
  const [format,setFormat]=useState<Format>(savedSize);
  const [length,setLength]=useState(200);
  const paper=useRef<HTMLDivElement>(null);
  const thermal=format!=="A4";
  const width=format==="58 mm"?58:80;
  useLayoutEffect(()=>{
    const element=paper.current!;
    // Printing hides the preview. Keep the last visible roll height during print layout.
    const measure=()=>{
      if(element.scrollHeight)setLength(Math.max(50,Math.ceil(element.scrollHeight*25.4/96)+4));
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    return ()=>observer.disconnect();
  },[format]);
  const d=row.data;
  const lines:Line[]=d.lines?.length?d.lines:[{name:d.name,qty:1,price:d.total??d.amount,itemId:row.id}];
  const receipt=<div className="slip-paper" data-size={format}>
    <div className="slip-brand">{business}</div>
    <div className="slip-kind">{status(row)==="Refunded"?"Refund record":status(row)==="Paid"?"Receipt":"Bill"} {serial(row)}</div>
    <div className="slip-pair"><span>{displayDate(row)}</span><b>{source(row)}</b></div>
    {d.table&&<div className="slip-pair"><span>Table</span><b>{d.table}</b></div>}
    {d.customer&&<div className="slip-pair"><span>Guest</span><b>{d.customer}</b></div>}
    <div className="slip-line slip-head"><span>Item</span>{!thermal&&<><span>Qty</span><span>Unit rate</span></>}<span>Amount</span></div>
    {lines.map((l,i)=><div key={i} className="slip-line">
      <span>{l.name}{thermal&&<span className="slip-rate">{l.qty} × {money(l.price)}</span>}</span>
      {!thermal&&<><span>{l.qty}</span><span>{money(l.price)}</span></>}
      <b>{money(Math.round(l.qty*l.price*100)/100)}</b>
    </div>)}
    <div className="slip-summary">
      <div className="slip-pair"><b>Total</b><b>{money(d.total??d.amount)}</b></div>
      <div className="slip-pair"><span>{status(row)}</span><span>{d.method}</span></div>
      {d.refundedAt&&<div>Refund recorded {new Date(d.refundedAt).toLocaleString()}</div>}
      {footer&&<div className="slip-footer">{footer}</div>}
    </div>
  </div>;
  return <>
    <style>{'@media print { @page { size: '+(thermal?width+'mm '+length+'mm; margin:0':'A4 portrait; margin:14mm')+'; } }'}</style>
    <div className="op-row op-between slip-controls">
      <div className="op-row">{formats.map(size=><button key={size} aria-pressed={format===size} onClick={()=>{
        setFormat(size);try{localStorage.setItem(key,size)}catch{/* Private storage may be unavailable. */}
      }}>{size==="A4"?size:"Thermal "+size}</button>)}</div>
      <button className="op-primary" onClick={()=>window.print()}><Printer/>Print</button>
    </div>
    <div className="slip-stage"><div ref={paper}>{receipt}</div></div>
    {createPortal(<div className="slip-print" aria-hidden="true">{receipt}</div>,document.body)}
  </>;
}

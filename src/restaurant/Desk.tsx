import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChefHat, Clock, Copy, Printer, QrCode, RefreshCw, Search, Users, Wallet, Utensils } from "lucide-react";
import QRCode from "qrcode";
import { api, message, openWeb, type Business, type Entry } from "../api";
import { money } from "../operations/model";
import { dining, publish, settle, menuUrl, ticket, counter, moveLocal } from "./service";
import { Popup } from "../Popup";
import "./Desk.css";

type Props = { b:Business; rows:Entry[]; view:string; go:(t:string)=>void; refresh:()=>Promise<void> };
type Table = {id:string;name:string;token:string;guest?:string|null;until?:string|null};
type Ticket = {
  counter?:boolean;
  refunded?:boolean;
  id:string;status:string;eta:number;created_at:string;paid:boolean;name:string;table:string;tableId?:string;
  total:number;payment:string;notes:string;items:{id:string;name:string;qty:number;price:number}[];
};
type Board = { company:string; online:string; chefs:string[]; tables:Table[]; orders:Ticket[] };
type Run = (fn:()=>Promise<unknown>, success:string)=>Promise<boolean>;
const active=(o:Ticket)=>!["Completed","Cancelled"].includes(o.status);
const clock=(date:string)=>new Date(date).toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit"});
const stage:Record<string,string>={Queued:"Preparing",Preparing:"Ready",Ready:"Served"};
const labels:Record<string,string>={Queued:"Start cooking",Preparing:"Mark ready",Ready:"Mark served",Served:"Take payment"};

export default function Desk(p:Props) {
  return <Restaurant key={p.b.id+":"+p.view+":"+p.b.role} {...p}/>;
}

function Restaurant({b,rows,view,go,refresh}:Props) {
  const [board,setBoard]=useState<Board>();
  const [issue,setIssue]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const history=view==="history";
  const [filter,setFilter]=useState(history?"History":"Active");
  const [query,setQuery]=useState("");
  const [confirm,setConfirm]=useState<{order:Ticket;cancel:boolean}>();
  const [now,setNow]=useState(Date.now);
  const seq=useRef(0),lock=useRef(false);
  const load=useCallback(async()=>{
    const n=++seq.current;
    try {
      const next=await dining("board",{workspace:b.id});
      if(b.role==="chef")next.orders.push(...await counter(b.id,"list"));
      if(n===seq.current){setBoard(next);setIssue("");setNow(Date.now())}
    } catch(e){ if(n===seq.current)setIssue(message(e)) }
  },[b.id,b.role]);
  useEffect(()=>{
    let stopped=false,timer:number;
    async function poll(){
      await load();
      if(!stopped) timer=window.setTimeout(poll,view==="qr"?15000:5000);
    }
    void poll();
    return ()=>{stopped=true;seq.current++;clearTimeout(timer)};
  },[load,view]);
  const run:Run=async(fn,success)=>{
    if(lock.current)return false;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{
      await fn();setNotice(success);await load();return true;
    }catch(e){setError(message(e));await load();return false}
    finally{lock.current=false;setBusy(false)}
  };
  const chef=b.role==="chef", kitchen=chef||view==="kitchen";
  const owner=b.role==="owner";
  const manager=owner||b.role==="manager";
  const refundedQR=new Set(rows.filter(r=>r.module==="orders"&&r.data.qrOrderId&&r.data.payment==="Refunded").map(r=>r.data.qrOrderId));
  const remote=(board?.orders||[]).map(o=>refundedQR.has(o.id)?{...o,paid:false,refunded:true}:o);
  const remoteIds=new Set(remote.map(o=>o.id));
  const localTickets:Ticket[]=!chef&&(history||kitchen)?rows.filter(r=>r.module==="orders"&&
    (!r.data.qrOrderId||history&&!remoteIds.has(r.data.qrOrderId)))
    .map(r=>({...ticket(r),counter:!r.data.qrOrderId,eta:0,total:r.data.total,payment:r.data.method||"",paid:r.data.payment==="Paid",refunded:r.data.payment==="Refunded"})):[];
  const orders=[...remote,...localTickets].sort((a,z)=>Date.parse(a.created_at)-Date.parse(z.created_at));
  const queue=orders.filter(active);
  const today=(s:string)=>new Date(s).toDateString()===new Date(now).toDateString();
  const day=chef?[]:orders.filter(o=>today(o.created_at)&&o.status!=="Cancelled");
  const local=rows.filter(r=>r.module==="orders"&&!r.data.qrOrderId&&today(r.created_at)&&r.data.status!=="Cancelled");
  const sales=day.reduce((sum,o)=>sum+(o.paid?Number(o.total):0),0)+
    local.reduce((sum,r)=>sum+(r.data.payment==="Paid"?Number(r.data.total):0),0);
  const visible=(filter==="History"?orders.filter(o=>!active(o)).reverse():queue)
    .filter(o=>!kitchen||o.status!=="Served")
    .filter(o=>["Active","History",o.status].includes(filter))
    .filter(o=>[o.name,o.table,o.id,...o.items.map(i=>i.name)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const status=(o:Ticket,status:string,eta=o.eta)=>run(()=>dining("status",{workspace:b.id,id:o.id,status,eta}),o.table+" · "+status);
  const disabled=busy||!!issue;
  const overview=view==="overview";
  const room=[...(board?.tables||[])];
  if(overview)for(const r of rows)if(r.module==="tables"&&!room.some(t=>t.id===r.id))room.push({id:r.id,name:[r.data.name,r.data.floor].filter(Boolean).join(" · "),token:""});
  return <div className={overview?"dining-desk dining-summary":"dining-desk"}>
    {!kitchen&&<header className="dn-bar">
      <h2>{history?"Completed & cancelled orders":view==="qr"?"Menu & table codes":b.name}{overview&&<small>{new Date(now).toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long"})}</small>}</h2>
      <div className="dn-actions">
        {owner&&view==="overview"&&<><button className="plain" onClick={()=>go("settings")}>Settings</button><button className="plain" onClick={()=>go("storage")}>Local data</button>{b.modules.includes("recipes")&&<button className="plain" onClick={()=>go("recipes")}>Recipes</button>}</>}
        {owner&&view!=="qr"&&<button className="plain" onClick={()=>go("qr")}><QrCode size={16}/>Table codes</button>}
        {overview&&<button className="plain" onClick={()=>go("orders")}>+ New order</button>}
        {!kitchen&&<button onClick={()=>go("kitchen")}><ChefHat size={17}/>Kitchen</button>}
        <button className="plain" aria-label="Refresh dining board" onClick={load} disabled={busy}><RefreshCw size={16}/></button>
      </div>
    </header>}
    {issue&&<p role="alert">Cannot refresh orders. {issue}</p>}
    {error&&!confirm&&<p role="alert">{error}</p>}
    {notice&&!kitchen&&<p role="status">{notice}</p>}
    {kitchen?<KitchenQueue orders={queue.filter(o=>o.status!=="Served")} {...{now,busy,manager,issue,load,notice}} loading={!board&&!issue}
      advance={(o,eta)=>o.counter?void run(async()=>{
        if(chef)await counter(b.id,"advance",{id:o.id,status:o.status});
        else {await moveLocal(b.id,rows.find(r=>r.id===o.id)!);await refresh()}
      },o.table+" · "+stage[o.status]):void status(o,stage[o.status],eta)}/>:
    <>
    {!board&&!history&&!kitchen?!issue&&<p>Loading restaurant…</p>:view==="qr"&&!chef&&board?
      owner?<Settings {...{b,board,rows,go,run,disabled}}/>:<p>Only the workspace owner can manage QR settings.</p>:
      <>
        {!kitchen&&!history&&board&&<>
          <div className="dn-metrics">
            <div><Wallet/>Sales today<strong>{money(sales)}</strong><small>Paid QR and counter orders</small></div>
            <div><Users/>Orders today<strong>{day.length+local.length}</strong><small>{day.length} QR · {local.length} counter</small></div>
            <div><Utensils/>Open QR orders<strong>{queue.length}</strong><small>{queue.filter(o=>o.status==="Ready").length} ready to serve</small></div>
            <div><Clock/>Awaiting payment<strong>{money(queue.filter(o=>o.status==="Served"&&!o.paid).reduce((n,o)=>n+Number(o.total),0))}</strong><small>Served QR orders</small></div>
          </div>
          <div className="dn-insights">
          <TradeChart {...{now,orders,rows}}/>
          <section className="dn-panel dn-floor">
            <div className="dn-bar"><h3>Dining room</h3><button className="plain" onClick={()=>go("tables")}>Manage tables</button></div>
            {!room.length?<p>Add a table to see its status here.</p>:
            <div className="dn-room">{room.map(t=>{
              const order=queue.find(o=>o.tableId?o.tableId===t.id:o.table===t.name);
              const walkIn=rows.find(r=>r.module==="orders"&&r.data.tableId===t.id&&!["Cancelled","Completed"].includes(r.data.status));
              const held=t.guest&&t.until&&Date.parse(t.until)>now;
              return <div key={t.id} data-busy={!!order||!!held||!!walkIn}>
                <strong>{t.name}</strong>
                <small>{order?order.name+" · "+order.status:held?t.guest+" · Held until "+clock(t.until!):walkIn?"Counter · "+walkIn.data.status:"Available"}</small>
              </div>
            })}</div>}
          </section>
          </div>
          <div className="dn-bar"><h3>QR orders</h3><button className="plain" onClick={()=>go("history")}>View history →</button></div>
        </>}
        <div className="dn-bar">
          <div className="dn-actions">{history?<strong>{visible.length} records</strong>:["Active","Queued","Preparing","Ready",...(kitchen?[]:["Served"])].map(s=>
            <button key={s} className={filter===s?"":"plain"} aria-pressed={filter===s} onClick={()=>setFilter(s)}>
              {s}{s!=="History"&&" "+queue.filter(o=>(!kitchen||o.status!=="Served")&&(s==="Active"||s===o.status)).length}
            </button>)}</div>
          <label className="dn-search"><Search size={16}/><input type="search" aria-label="Find order" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Table, guest or dish"/></label>
        </div>
        {!visible.length?<p className="dn-panel">{query?"No matching orders.":filter==="Active"?"No active orders. New orders appear here automatically.":"No orders in this view."}</p>:
        <div className="dn-order-list"><table className="dn-orders">
          <thead><tr><th>Table & guest</th><th>Order</th><th>Items & instructions</th><th>Status</th>{!kitchen&&<th>Payment</th>}<th>Actions</th></tr></thead>
          <tbody>{visible.map(o=>
          <TicketCard key={o.id+o.status} {...{o,now,kitchen,manager}} disabled={o.counter?busy:disabled}
            advance={eta=>o.status==="Served"?setConfirm({order:o,cancel:false}):void status(o,stage[o.status],eta)}
            cancel={()=>setConfirm({order:o,cancel:true})}/>)}</tbody></table></div>}
      </>}
    </>}
    {confirm&&<Popup title={confirm.cancel?"Cancel order":"Confirm payment"} busy={busy} close={()=>{setError("");setConfirm(undefined)}}>
      <p>{confirm.order.table} · {confirm.order.name} · {money(confirm.order.total)}</p>
      <p>{confirm.cancel?"This will cancel the ticket and release the table. Check any online payment separately.":confirm.order.payment==="online"?"Verify the payment in your payment provider before marking this order paid.":"Confirm you have received the full amount in cash."}</p>
      {error&&<p role="alert">{error}</p>}
      <button disabled={disabled} onClick={async()=>{
        const o=confirm.order;
        const ok=confirm.cancel?await status(o,"Cancelled"):await run(async()=>{await settle(b,o,rows);await refresh()},o.table+" · Payment recorded");
        if(ok)setConfirm(undefined);
      }}>{confirm.cancel?"Cancel order":"Confirm receipt of "+money(confirm.order.total)}</button>
    </Popup>}
  </div>;
}

function TicketCard({o,now,kitchen,manager,disabled,advance,cancel}:{
  o:Ticket;now:number;kitchen:boolean;manager:boolean;disabled:boolean;advance:(eta:number)=>void;cancel:()=>void
}){
  const [minutes,setMinutes]=useState(String(o.eta||15));
  const elapsed=Math.max(0,Math.floor((now-Date.parse(o.created_at))/60000));
  const left=o.eta-elapsed;
  const working=["Preparing","Queued"].includes(o.status);
  return <tr className="dn-ticket" data-state={o.status}>
    <td><strong>{o.table}</strong><small>{o.name}</small></td>
    <td><strong>{o.counter?"POS":"QR"} #{o.id.slice(0,6).toUpperCase()}</strong><small>{new Date(o.created_at).toLocaleDateString()} · {clock(o.created_at)}</small></td>
    <td>
    <ul>{o.items.map((i,n)=><li key={n}><b>{i.qty} ×</b> {i.name}</li>)}</ul>
    {o.notes&&<p className="dn-note">{o.notes}</p>}
    </td>
    <td><b className="dn-stage">{o.status}</b>
    {working&&<small className={!o.counter&&left<0?"dn-late":""}>{elapsed} min elapsed {!o.counter&&(left<0?-left+" min overdue":left+" min left")}</small>}</td>
    {!kitchen&&<td><strong>{money(o.total)}</strong><small>{o.payment||"—"} · {o.refunded?"Refunded":o.paid?"Paid":o.status==="Cancelled"?"Cancelled":"Unpaid"}</small></td>}
    <td>
    {active(o)&&<div className="dn-actions">
      {!o.counter&&o.status==="Queued"&&<label>Prep (min)<input type="number" min="1" max="180" value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>}
      {manager&&!kitchen&&o.status!=="Served"&&<button className="plain" disabled={disabled} onClick={cancel}>Cancel</button>}
      {(manager&&!o.counter||working)&&labels[o.status]&&<button disabled={disabled||(o.status==="Queued"&&(!Number.isInteger(+minutes)||+minutes<1||+minutes>180))} onClick={()=>advance(o.status==="Queued"?elapsed+Number(minutes):o.eta)}>{labels[o.status]}</button>}
    </div>}
    {!active(o)||(!manager&&!working)?"—":null}</td>
  </tr>;
}

function Settings({b,board,rows,go,run,disabled}:Pick<Props,"b"|"rows"|"go">&{board:Board;run:Run;disabled:boolean}){
  const [company,setCompany]=useState(board.company||b.name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""));
  const [online,setOnline]=useState(board.online||"");
  const [email,setEmail]=useState("");
  const [codes,setCodes]=useState<Record<string,string>>({});
  const [issue,setIssue]=useState("");
  const [copied,setCopied]=useState("");
  const tables=rows.filter(r=>r.module==="tables").length;
  const preview=/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(menuUrl(board.company||"preview",""));
  const items=rows.filter(r=>r.module==="menu"&&r.data.status==="Available").length;
  const codeList=JSON.stringify(board.tables.map(t=>[t.id,menuUrl(board.company,t.token)]));
  useEffect(()=>{
    let ignore=false;
    setCodes({});setIssue("");
    const pairs:[string,string][]=JSON.parse(codeList);
    Promise.all(pairs.map(async([id,url])=>[id,await QRCode.toDataURL(url,{width:500,margin:4,errorCorrectionLevel:"M"})]))
      .then(result=>{if(!ignore)setCodes(Object.fromEntries(result))})
      .catch(()=>{if(!ignore)setIssue("Could not generate table codes.")});
    return ()=>{ignore=true};
  },[codeList]);
  const assign=(email:string,remove:boolean)=>run(()=>remove?dining("chef",{workspace:b.id,email,remove}):api("chef-invite",{workspace:b.id,email}),remove?"Kitchen access removed.":"Temporary password sent to "+email+".");
  return <>
    <div className="dn-settings">
      <form className="dn-panel" onSubmit={async e=>{
        e.preventDefault();
        await run(()=>publish(b,rows,company,online.trim()),"Menu and tables published.");
      }}>
        <h3>Online menu</h3>
        <div className="dn-actions">
          <button type="button" className="plain" onClick={()=>go("menu")}>{items} available items →</button>
          <button type="button" className="plain" onClick={()=>go("tables")}>{tables} tables →</button>
        </div>
        <label>Company URL name<input required readOnly={!!board.company} minLength={1} maxLength={63} pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Use lowercase letters and numbers separated by hyphens" value={board.company||company} onChange={e=>setCompany(e.target.value.toLowerCase())}/></label>
        <small>{menuUrl(company,"").split("?")[0]}</small>
        <small>The address is fixed after publishing so printed codes stay valid.</small>
        <label>Online payment link (optional)<input type="url" pattern="https://.+" placeholder="https://" value={online} onChange={e=>setOnline(e.target.value)}/></label>
        <small>Leave blank for cash only. Staff must verify online payments before closing a bill.</small>
        <p>Publishing syncs your menu, portion availability and tables. QR orders and guest names are stored online. Keep the owner desktop connected for stock updates.</p>
        <button disabled={disabled||!tables}>{board.company?"Update menu & tables":"Publish menu & tables"}</button>
      </form>
      <section className="dn-panel">
        <h3>Kitchen access</h3>
        <p>Use a new email. The chef receives a temporary password and must change it at first login.</p>
        <form onSubmit={async e=>{e.preventDefault();if(await assign(email.trim().toLowerCase(),false))setEmail("")}}>
          <label>Chef email<input type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} placeholder="chef@example.com"/></label>
          <button disabled={disabled||!board.company||b.plan==="personal"}><ChefHat size={16}/>Assign chef</button>
          {b.plan==="personal"?<small>Chef access requires a Business plan.</small>:!board.company&&<small>Publish the menu before assigning a chef.</small>}
        </form>
        {board.chefs.map(address=><div key={address} className="dn-bar"><strong>{address}</strong>
          <button className="plain" disabled={disabled} onClick={()=>{if(window.confirm("Remove kitchen access for "+address+"?"))void assign(address,true)}}>Remove</button>
        </div>)}
      </section>
    </div>
    <div className="dn-bar"><h3>Table codes · {board.tables.length}</h3>
      <button disabled={preview||!board.tables.length||Object.keys(codes).length!==board.tables.length} onClick={()=>window.print()}><Printer size={16}/>Print table codes</button>
    </div>
    {preview&&<p className="dn-panel">Local preview only. These links work on this computer. Configure the public menu domain before printing codes for guests.</p>}
    {issue&&<p role="alert">{issue}</p>}
    {!tables&&<p>Add tables before publishing your menu.</p>}
    <div className="dn-codes">{board.tables.map(t=>
      <section className="dn-panel" key={t.id}>
        <small>{b.name}</small><h3>{t.name}</h3>
        {codes[t.id]&&<img src={codes[t.id]} alt={"Menu QR for "+t.name}/>}
        <strong>Scan to order</strong>
        <button className="plain" onClick={()=>openWeb("/"+board.company+"/menu?table="+t.token)}>Open menu</button>
        <button className="plain" onClick={async()=>{
          try{await navigator.clipboard.writeText(menuUrl(board.company,t.token));setCopied(t.id);setIssue("")}
          catch{setIssue("Clipboard unavailable. Select the menu link below to copy it.")}
        }}>{copied===t.id?<><Check size={16}/>Copied</>:<><Copy size={16}/>Copy link</>}</button>
        {issue&&<input aria-label={t.name+" menu link"} readOnly onFocus={e=>e.target.select()} value={menuUrl(board.company,t.token)}/>}
      </section>)}</div>
  </>;
}

type QueueProps={orders:Ticket[];now:number;busy:boolean;manager:boolean;issue:string;notice:string;loading:boolean;load:()=>void;advance:(o:Ticket,eta:number)=>void};
const sourceOf=(o:Ticket)=>o.counter?"POS":"QR";
const ageOf=(o:Ticket,now:number)=>Math.max(0,Math.floor((now-Date.parse(o.created_at))/60000));
const late=(o:Ticket,now:number)=>!o.counter&&o.status!=="Ready"&&ageOf(o,now)>o.eta;
function KitchenQueue(p:QueueProps){
  const [status,setStatus]=useState("Active"),[source,setSource]=useState(""),[table,setTable]=useState("");
  const [query,setQuery]=useState(""),[sort,setSort]=useState("Oldest first"),[dish,setDish]=useState("");
  const [timing,setTiming]=useState("");
  function reset(){setStatus("Active");setSource("");setTable("");setDish("");setTiming("");setQuery("");setSort("Oldest first")}
  const options=(values:string[])=>Array.from(new Set(values)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(v=><option key={v}>{v}</option>);
  const filtered=p.orders.filter(o=>(!source||sourceOf(o)===source)&&(!table||o.table===table)&&
    (!dish||o.items.some(i=>i.name===dish))&&(!timing||(timing==="Overdue"?late(o,p.now):ageOf(o,p.now)>=Number(timing)))&&
    [o.id,o.name,o.table,o.notes,sourceOf(o),...o.items.map(i=>i.name)].join(" ").toLowerCase().includes(query.trim().toLowerCase().replace(/^#/,"")));
  const visible=filtered.filter(o=>status==="Active"||o.status===status);
  if(sort==="Newest first")visible.reverse();
  if(sort==="Table order")visible.sort((a,b)=>a.table.localeCompare(b.table,undefined,{numeric:true}));
  return <section className="kq">
    <div className="kq-top">
      {["Active","Queued","Preparing","Ready"].map(s=><button key={s} aria-pressed={s===status} onClick={()=>setStatus(s)}>{s} <b>{s==="Active"?filtered.length:filtered.filter(o=>o.status===s).length}</b></button>)}
      <span role="status">{p.notice}</span>
      <button className="plain" disabled={p.busy} onClick={p.load} aria-label="Refresh kitchen"><RefreshCw size={15}/> Refresh</button>
    </div>
    <div className="kq-tools">
      <label className="dn-search"><Search size={16}/><input type="search" aria-label="Find order" placeholder="Order, guest or notes" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label="Source" value={source} onChange={e=>setSource(e.target.value)}><option value="">All sources</option><option>QR</option><option>POS</option></select>
      <select aria-label="Table" value={table} onChange={e=>setTable(e.target.value)}><option value="">All tables</option>{options([...p.orders.map(o=>o.table),...(table?[table]:[])])}</select>
      <select aria-label="Dish" value={dish} onChange={e=>setDish(e.target.value)}><option value="">All dishes</option>{options([...p.orders.flatMap(o=>o.items.map(i=>i.name)),...(dish?[dish]:[])])}</select>
      <select aria-label="Wait time" value={timing} onChange={e=>setTiming(e.target.value)}><option value="">Any wait</option><option value="10">10+ min</option><option value="20">20+ min</option><option>Overdue</option></select>
      <select aria-label="Sort orders" value={sort} onChange={e=>setSort(e.target.value)}>{["Oldest first","Newest first","Table order"].map(v=><option key={v}>{v}</option>)}</select>
      <button className="plain" onClick={reset}>Reset</button>
    </div>
    <div className="kq-scroll"><table aria-label="Kitchen orders">
      <thead><tr>{["Order","Source","Table","Floor","Guest","Date","Time","Dish","Qty","Instructions","Elapsed","Prep (min)","Status","Action"].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
      {visible.map(o=><KitchenRows key={o.id+o.status} o={o} p={p}/>)}
    </table></div>
    {!visible.length&&<p>{p.loading?"Loading orders…":p.issue?"Refresh to check the latest orders.":p.orders.length?"No orders match these filters. Try Reset.":"Kitchen is clear. New QR and counter orders will appear here."}</p>}
    <footer>Showing {visible.length} of {p.orders.length} active orders</footer>
  </section>
}
function KitchenRows({o,p}:{o:Ticket;p:QueueProps}){
  const [minutes,setMinutes]=useState(String(o.eta||15));
  const [table,floor]=o.table.split(" · ");
  const span=o.items.length,age=ageOf(o,p.now),ready=o.status==="Ready",edit=!o.counter&&o.status==="Queued";
  const action=!ready||(!o.counter&&p.manager);
  const date=new Date(o.created_at);
  return <tbody className="dn-ticket" data-state={o.status}>{o.items.map((item,i)=><tr key={i}>
    {!i&&<>
      <td rowSpan={span}><strong>#{o.id.slice(0,6).toUpperCase()}</strong></td><td rowSpan={span}>{sourceOf(o)}</td>
      <td rowSpan={span}><strong>{table}</strong></td><td rowSpan={span}>{floor||"—"}</td><td rowSpan={span}>{o.counter?"—":o.name}</td>
      <td rowSpan={span}>{date.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"2-digit"})}</td><td rowSpan={span}>{clock(o.created_at)}</td>
    </>}
    <td><strong>{item.name}</strong></td><td className="kq-num">{item.qty}</td>
    {!i&&<>
      <td rowSpan={span}>{o.notes||"—"}</td>
      <td rowSpan={span} className={late(o,p.now)?"dn-late":""}>{age} min{late(o,p.now)&&<small>{age-o.eta} min late</small>}</td>
      <td rowSpan={span}>{edit?<input type="number" aria-label="Prep (min)" min="1" max="180" value={minutes} onChange={e=>setMinutes(e.target.value)}/>:o.counter?"—":o.eta}</td>
      <td rowSpan={span}><b className="dn-stage">{o.status}</b></td>
      <td rowSpan={span} className="kq-end">{action?<button disabled={p.busy||(!o.counter&&!!p.issue)||(edit&&(!Number.isInteger(+minutes)||+minutes<1||+minutes>180))} onClick={()=>p.advance(o,edit?age+Number(minutes):o.eta)}>{labels[o.status]}</button>:"—"}</td>
    </>}
  </tr>)}</tbody>
}

function TradeChart({now,orders,rows}:{now:number;orders:Ticket[];rows:Entry[]}){
  const [metric,setMetric]=useState("Sales");
  const days=Array.from({length:7},(_,i)=>{
    const date=new Date(now);
    date.setDate(date.getDate()-6+i);
    return {date,qr:0,pos:0};
  });
  const lookup=new Map(days.map(d=>[d.date.toDateString(),d]));
  function add(date:string,source:"qr"|"pos",amount:number,paid:boolean){
    const day=lookup.get(new Date(date).toDateString());
    if(day)day[source]+=metric==="Sales"?(paid?Number(amount):0):1;
  }
  for(const o of orders)if(o.status!=="Cancelled")add(o.created_at,"qr",o.total,o.paid);
  for(const r of rows)if(r.module==="orders"&&!r.data.qrOrderId&&r.data.status!=="Cancelled")add(r.created_at,"pos",r.data.total,r.data.payment==="Paid");
  const peak=Math.max(1,...days.map(d=>d.qr+d.pos));
  const format=(n:number)=>metric==="Sales"?money(n):String(n);
  return <section className="dn-panel dn-trade">
    <div className="dn-bar">
      <h3>Last 7 days</h3>
      <div>{["Sales","Orders"].map(v=><button key={v} className={metric===v?"":"plain"} aria-pressed={metric===v} onClick={()=>setMetric(v)}>{v}</button>)}</div>
    </div>
    <div className="dn-key"><strong>{format(days.reduce((n,d)=>n+d.qr+d.pos,0))}</strong><span>QR</span><span>Counter</span></div>
    <div className="dn-plot">{days.map(({date,qr,pos},i)=>{
      const label=date.toLocaleDateString("en-GB",{day:"numeric",month:"short"});
      const summary=label+" · QR "+format(qr)+" · Counter "+format(pos);
      return <div key={label} title={summary} aria-label={summary} tabIndex={0}>
        <b>{format(qr+pos)}</b>
        <i style={{height:pos/peak*65+"%"}}/><i style={{height:qr/peak*65+"%"}}/>
        <small>{i===6?"Today":label}</small>
        <span>{summary}</span>
      </div>
    })}</div>
  </section>
}

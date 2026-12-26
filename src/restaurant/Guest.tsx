import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, ArrowRight, Clock3, Coffee, Croissant, ExternalLink,
  Grape, IceCreamBowl, Minus, Plus, Search, ShoppingBag, Utensils,
} from "lucide-react";
import { money } from "../operations/model";
import { dining, photos } from "./service";
import "./Guest.css";

type Dish = {id:string; name:string; category:string; price:number; available:boolean;photo?:string};
type Menu = {name:string; table:string; items:Dish[]; online:string; busy:boolean; orderId?:string};
type Draft = {
  request:string; name:string; until:string; cart:Record<string,number>;
  payment:"cash"|"online"; notes:string; id?:string;
};
type Order = {
  id:string; name:string; table:string; payment:string; paid:boolean; online?:string;
  status:string; total:number; created_at:string; eta:number;
  items:{name:string;qty:number;price:number}[];
};
function newDraft():Draft {
  // LAN previews can run outside a secure context, where randomUUID is unavailable.
  const request=typeof crypto.randomUUID==="function"?crypto.randomUUID():
    "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{
      const n=crypto.getRandomValues(new Uint8Array(1))[0]&15;
      return (c==="x"?n:(n&3)|8).toString(16);
    });
  return {request,name:"",until:"",cart:{},payment:"cash",notes:""};
}
function restore(key:string):Draft {
  try {
    const draft=JSON.parse(sessionStorage.getItem(key)||"null");
    if(draft?.request && (draft.id || Date.parse(draft.until)>Date.now())) return draft;
  } catch { /* Private browsing may disable browser storage. */ }
  return newDraft();
}
function explain(e:unknown) {
  return e instanceof Error ? e.message : "Could not reach the restaurant. Please try again.";
}
function minutes(ms:number) {
  return Math.max(0,Math.ceil(ms/60000));
}
function onlineLink(link?:string){
  try {
    const url=new URL(link||"");
    if(url.protocol==="https:" && !url.username && !url.password) return url.href;
  } catch { /* Only use a valid restaurant payment URL. */ }
}

export default function Guest(){
  const {company=""}=useParams();
  const [params]=useSearchParams();
  const token=params.get("table")||"";
  return <Visit key={company+":"+token} company={company} token={token}/>;
}

function Visit({company,token}:{company:string;token:string}){
  const key="dining:"+company+":"+token;
  const [draft,setDraft]=useState(()=>restore(key));
  const [menu,setMenu]=useState<Menu>();
  const [order,setOrder]=useState<Order>();
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [checkout,setCheckout]=useState(false);
  const [category,setCategory]=useState("");
  const [query,setQuery]=useState("");
  const [refresh,reload]=useState(0);
  const [now,tick]=useState(Date.now);
  const lock=useRef(false);
  const {request,id}=draft;
  const held=!id && Date.parse(draft.until)>now;
  const paymentURL=onlineLink(order?.online||menu?.online);
  const invalid=!company || !token;
  const ended=order?.status==="Completed"||order?.status==="Cancelled";
  const patch=(data:Partial<Draft>)=>setDraft(old=>({...old,...data}));
  useEffect(()=>{
    try { sessionStorage.setItem(key,JSON.stringify(draft)); } catch { /* Keep in memory. */ }
  },[draft,key]);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),5000);
    return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    if(invalid || ended) return;
    let alive=true;
    let timer:number;
    const run=async()=>{
      try{
        if(id){
          const tracked=await dining("track",{token,id});
          if(!alive) return;
          setOrder(tracked);
        } else {
          const result:Menu=await dining("menu",{company,token,request});
          if(!alive) return;
          setMenu(result);
          if(result.orderId){
            setError("");
            patch({id:result.orderId,name:"",until:"",cart:{},notes:""});
          }
        }
        setNotice("");
      }catch(e){if(alive) setNotice(explain(e))}
      if(alive)timer=window.setTimeout(run,id?5000:20000);
    };
    if(id) dining("menu",{company,token,request}).then((m:Menu)=>{
      if(alive)setMenu(prev=>({...m,online:m.online||prev?.online||""}));
    }).catch(()=>{});
    void run();
    return ()=>{alive=false;clearTimeout(timer)};
  },[company,token,id,request,refresh,invalid,ended,held]);
  useEffect(()=>{window.scrollTo(0,0)},[checkout,id,held]);
  useEffect(()=>{
    if(!menu)return;
    const previous=document.title;
    document.title=menu.name+" · "+(id?"Your order":"Menu");
    return ()=>{document.title=previous};
  },[menu?.name,id]);
  const dishes=menu?.items||[];
  const [pictures,setPictures]=useState<Record<string,string>>({});
  const images=dishes.filter(d=>d.photo&&!pictures[d.photo]).map(d=>({id:d.id,key:d.photo!}));
  useEffect(()=>{
    if(!held||!images.length)return;
    let active=true;
    const batch=images.slice(0,12);
    photos("view",{token,ids:batch.map(d=>d.id)}).then(result=>{
      if(active)setPictures(prev=>({...prev,...Object.fromEntries(batch.map(d=>[d.key,result[d.id]||""]))}));
    }).catch(()=>{});
    return ()=>{active=false};
  },[menu,held,token,images.length]);
  const items=dishes.filter(d=>draft.cart[d.id]>0).map(d=>({...d,qty:draft.cart[d.id]}));
  const count=items.reduce((sum,d)=>sum+d.qty,0);
  const total=items.reduce((sum,d)=>sum+d.price*d.qty,0);
  const blocked=items.some(d=>!d.available)||Object.keys(draft.cart).length!==items.length;
  const categories=Array.from(new Set(dishes.map(d=>d.category||"Other")));
  const visible=dishes.filter(d=>(!category||(d.category||"Other")===category)
    && d.name.toLowerCase().includes(query.trim().toLowerCase()));
  function quantity(d:Dish,change:number){
    const cart={...draft.cart};
    cart[d.id]=(cart[d.id]||0)+change;
    if(cart[d.id]<=0)delete cart[d.id];
    patch({cart});
  }
  async function submit(action:"book"|"place"){
    if(lock.current)return;
    lock.current=true;
    setBusy(true);
    setError("");
    try{
      const params={company,token,name:draft.name.trim(),request};
      if(action==="book"){
        const {until}=await dining("book",params);
        patch({until});
        reload(n=>n+1);
      }else{
        const result:Order=await dining("place",{
          ...params,items:items.map(({id,qty})=>({id,qty})),
          payment:draft.payment,notes:draft.notes.trim(),
        });
        setOrder(result);
        patch({id:result.id,name:"",cart:{},notes:"",until:""});
      }
    }catch(e){setError(explain(e));reload(n=>n+1)}
    finally{lock.current=false;setBusy(false)}
  }
  function startOver(){
    setDraft(newDraft());setOrder(undefined);setMenu(undefined);
    setCheckout(false);setCategory("");setQuery("");setError("");setNotice("");
  }
  const line=(dish:Dish)=>{
    const qty=draft.cart[dish.id]||0;
    return <div className="dish-row" key={dish.id}>
      <div>{dish.photo&&pictures[dish.photo]&&<img className="dish-thumb" src={pictures[dish.photo]} loading="lazy" alt=""/>}<strong>{dish.name}</strong>
        <small>{dish.available?money(dish.price):"Sold out"}</small>
      </div>
      {checkout && <b>{money(qty*dish.price)}</b>}
      <div className="dish-qty">
        {qty>0 && <><button type="button" aria-label={"Remove one "+dish.name} onClick={()=>quantity(dish,-1)}><Minus/></button>{qty}</>}
        <button type="button" disabled={!dish.available||qty>=20||(!qty&&items.length>=50)} aria-label={"Add "+dish.name} onClick={()=>quantity(dish,1)}><Plus/></button>
      </div>
    </div>;
  };
  const retry=<button onClick={()=>reload(n=>n+1)}>Retry</button>;
  return <main className="dining">
    <header><div><Utensils/><strong>{menu?.name||"Table service"}</strong>
      {(menu||order)&&<span>{menu?.table||order?.table}</span>}
    </div></header>
    <article>
      {notice && <div role="alert">{notice} {retry}</div>}
      {invalid ? <><h1>Scan your table code</h1><p>This address has no table number. Scan the QR code on your table or ask your server for the table link.</p></>
      : id ? order ? <Tracker order={order} now={now} url={paymentURL} reset={startOver}/>
      : <p role="status">Checking your order…</p>
      : !menu ? !notice && <p role="status">Opening the menu…</p>
      : menu.busy ? <><h1>This table is in use</h1><p>Please ask your server for help if you have just arrived.</p>{retry}</>
      : !held ? <dialog className="dining-arrival" aria-label="Table check-in" ref={el=>{if(el&&!el.open)el.showModal()}} onCancel={e=>e.preventDefault()}>
        <form className="dining-welcome" onSubmit={e=>{e.preventDefault();void submit("book")}}>
          <strong>{menu.table}</strong>
          <h1>Welcome to {menu.name}</h1>
          <p>{draft.until?"Your table hold expired. Confirm your name to continue.":"We’ll hold your table for 10 minutes while you choose."}</p>
          <label>Your name<input autoFocus autoComplete="given-name" required maxLength={60} value={draft.name}
            onChange={e=>patch({name:e.target.value})} placeholder="First name"/></label>
          <button className="dining-primary" disabled={!draft.name.trim()||busy}>{busy?"Reserving…":"Reserve table & view menu"} <ArrowRight/></button>
          {(error||notice)&&<div role="alert">{error||notice}</div>}
        </form></dialog>
      : checkout ? <form onSubmit={e=>{e.preventDefault();void submit("place")}}>
          <button type="button" onClick={()=>{setCheckout(false);setError("")}}><ArrowLeft/> Menu</button>
          <h1>Review your order</h1>
          <p>{draft.name} · {menu.table}</p>
          <fieldset disabled={busy}>
            {items.map(line)}
            {blocked&&<div role="alert">An item is no longer available. <button type="button" onClick={()=>patch({cart:Object.fromEntries(items.filter(d=>d.available).map(d=>[d.id,d.qty]))})}>Remove unavailable items</button></div>}
            {!count&&<p>Add items from the menu to place an order.</p>}
            <label>Notes for the kitchen (optional)<textarea rows={2} maxLength={200} value={draft.notes} onChange={e=>patch({notes:e.target.value})}/></label>
            <h2>Payment method</h2>
            <label className="dining-radio"><input type="radio" name="payment" checked={draft.payment==="cash"} onChange={()=>patch({payment:"cash"})}/> Cash at the restaurant</label>
            {paymentURL && <label className="dining-radio"><input type="radio" name="payment" checked={draft.payment==="online"} onChange={()=>patch({payment:"online"})}/> Online after ordering</label>}
            <button className="dining-primary" disabled={blocked||!count||busy||(!paymentURL&&draft.payment==="online")}>
              {busy?"Sending…":"Place order"} <span>{money(total)}</span>
            </button>
          </fieldset>
        </form>
      : <>
          <div className="dining-heading"><h1>Menu</h1><span><Clock3/> Hold · {minutes(Date.parse(draft.until)-now)} min left</span></div>
          <div className="dining-search"><Search/><input aria-label="Search dishes" type="search" placeholder="Search dishes" value={query} onChange={e=>setQuery(e.target.value)}/></div>
          <nav aria-label="Menu categories">{["",...categories].map(c=>
            <button key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c||"All"}</button>)}</nav>
          {categories.map(c=>{
            const list=visible.filter(d=>(d.category||"Other")===c);
            return list.length?<section key={c}><h2>{c}</h2>{list.map(line)}</section>:null;
          })}
          {!visible.length&&<p>{dishes.length?"No dishes match your search.":"There are no dishes available right now."}</p>}
          {count>0&&<div className="dining-bottom"><button className="dining-primary" onClick={()=>setCheckout(true)}><ShoppingBag/> Review order ({count}) <span>{money(total)}</span></button></div>}
        </>}
      {error&&<div role="alert">{error}</div>}
    </article>
  </main>;
}

function Tracker({order:o,now,url,reset}:{order:Order;now:number;url?:string;reset:()=>void}){
  const stages=["Queued","Preparing","Ready","Served","Completed"];
  const step=stages.indexOf(o.status);
  const remaining=minutes(Date.parse(o.created_at)+o.eta*60000-now);
  return <>
    <small>Order {o.id.slice(0,8).toUpperCase()} · {o.name}</small>
    <div role="status">
      <h1>{["Order received","In the kitchen","Your food is ready","Enjoy your meal","Thank you"][step]||"Order cancelled"}</h1>
      {step>=0 && step<2&&<p>{remaining?"Estimated wait · "+remaining+" min":"The kitchen is still working on your order."}</p>}
      {step>=0&&<ol>{stages.map((name,i)=><li key={name} className={i<=step?"reached":""} aria-current={i===step?"step":undefined}>{name}</li>)}</ol>}
    </div>
    {o.items.map((d,i)=><div className="dish-row" key={i}><span>{d.qty} × {d.name}</span><b>{money(d.price*d.qty)}</b></div>)}
    <div className="dish-row"><strong>Total</strong><strong>{money(o.total)}</strong></div>
    {step>=0&&<p>{o.paid?"Payment received":o.payment==="cash"?"Pay your server in cash.":"Online payment awaits staff confirmation."}</p>}
    {!o.paid&&o.payment==="online"&&step>=0&&url&&<a className="dining-primary" href={url} target="_blank" rel="noopener noreferrer">Pay online <ExternalLink/></a>}
    {step>=0&&step<2&&<Memory/>}
    {(step===4||step===-1)&&<button onClick={reset}>Return to menu <ArrowRight/></button>}
  </>;
}

const cards=[Coffee,Croissant,Grape,IceCreamBowl];
function deck(){
  const list=[0,1,2,3,0,1,2,3];
  for(let i=7;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [list[i],list[j]]=[list[j],list[i]];
  }
  return list;
}
function Memory(){
  const [tiles,setTiles]=useState(deck);
  const [flips,flip]=useState<number[]>([]);
  const [solved,solve]=useState<number[]>([]);
  useEffect(()=>{
    if(flips.length!==2)return;
    const timer=setTimeout(()=>{
      if(tiles[flips[0]]===tiles[flips[1]])solve(old=>[...old,...flips]);
      flip([]);
    },600);
    return ()=>clearTimeout(timer);
  },[flips,tiles]);
  return <details><summary>While you wait · Match the pairs</summary>
    <p>{solved.length===8?"All four pairs found!":"Tap two tiles to find matching treats."}</p>
    <div className="dining-tiles">
      {tiles.map((v,i)=>{
        const Icon=cards[v];
        const shown=solved.includes(i)||flips.includes(i);
        return <button key={i} aria-label={shown?["Coffee","Croissant","Grapes","Ice cream"][v]:"Tile "+(i+1)}
          disabled={shown||flips.length===2} onClick={()=>flip([...flips,i])}>{shown?<Icon/>:"?"}</button>;
      })}
    </div>
    {solved.length===8&&<button onClick={()=>{setTiles(deck());solve([])}}>Play again</button>}
  </details>;
}

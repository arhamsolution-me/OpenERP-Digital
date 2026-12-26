import {api,desktop,sb,type Business,type Entry} from "../api";
import {requirements,getStock} from "../operations/model";

export async function dining(action:string,p:object){
  if(!sb) throw Error("Online ordering is not configured.");
  const {data,error}=await sb.rpc("dining",{action,p});
  if(error) throw Error(error.message);
  return data;
}
export function menuUrl(company:string,token:string){
  const origin=desktop?import.meta.env.VITE_MENU_ORIGIN||"http://127.0.0.1:5182":location.origin;
  return origin+"/"+encodeURIComponent(company)+"/menu?table="+encodeURIComponent(token);
}

function snapshot(b:Business,rows:Entry[]){
  const occupied=new Set(rows.filter(r=>r.module==="orders"&&!["Cancelled","Completed"].includes(r.data.status)).map(r=>r.data.tableId));
  const tables=rows.filter(r=>r.module==="tables").map(({id,data})=>({id,name:data.name+(data.floor?" · "+data.floor:""),occupied:occupied.has(id)}));
  const stock=new Map(rows.filter(r=>r.module==="inventory").map(r=>[r.id,getStock(r,rows)]));
  const items=rows.filter(r=>r.module==="menu"&&r.data.status==="Available").map(({id,data})=>{
    const needs=requirements([{itemId:id,name:data.name,price:data.price,qty:1}],rows,b.modules.includes("recipes"));
    // Inventory is stored to six decimal places. Count whole portions in
    // millionths so 0.3 L divided into 100 ml cups yields three, not two.
    const capacity=Math.max(0,Math.min(1000000,...Object.entries(needs).map(([key,n])=>{
      const available=Math.round((stock.get(key)||0)*1e6);
      const serving=Math.round(n*1e6);
      return serving>0?Math.floor(available/serving):0;
    })));
    // Per-portion fractions let concurrent tickets reserve shared ingredients
    // without publishing inventory names, costs or raw stock counts.
    const portions=Object.fromEntries(Object.entries(needs).map(([key,n])=>[key,n/Math.max(stock.get(key)||0,0.000001)]));
    return {id,name:data.name,category:data.category||"Other",price:Number(data.price),available:capacity>0,capacity,portions,
      photo:data.photo?.shared?data.photo.revision:undefined};
  });
  return {workspace:b.id,items,tables};
}
export async function photos(action:string,p:object){
  if(!sb)throw Error("Photo sync unavailable.");
  const {data,error}=await sb.rpc("dining_photos",{action,p});
  if(error)throw Error(error.message);
  return data;
}
async function syncPhotos(workspace:string,rows:Entry[]){
  const saved=await photos("list",{workspace});
  const pending=rows.filter(r=>r.module==="menu"&&r.data.status==="Available"&&r.data.photo?.shared&&saved[r.id]!==r.data.photo.revision)
    .map(r=>({id:r.id,revision:r.data.photo.revision,photo:r.data.photo.src}));
  for(let i=0;i<pending.length;i+=10)await photos("save",{workspace,photos:pending.slice(i,i+10)});
}
export async function publish(b:Business,rows:Entry[],company:string,online:string){
  await dining("publish",{...snapshot(b,rows),company,online});
  await syncPhotos(b.id,rows);
}
export async function syncMenu(b:Business,rows:Entry[]){
  if(!await dining("published",{workspace:b.id}))return;
  if(!rows.some(r=>r.module==="menu"||r.module==="tables"))
    throw Error("This computer has no menu or tables. Sync paused to protect the published restaurant. Check the original Windows profile.");
  await dining("sync",snapshot(b,rows));
  await syncPhotos(b.id,rows);
}
type Ticket={id:string;tableId?:string;table:string;name:string;notes:string;payment:string;total:number;items:{id:string;name:string;qty:number;price:number}[]};
export async function settle(b:Business,order:Ticket,rows:Entry[]){
  const lines=order.items.map(({id,name,qty,price})=>({itemId:id,name,qty,price}));
  if(!rows.some(r=>r.module==="orders"&&r.data.qrOrderId===order.id)){
    await api("save",{business_id:b.id,module:"diningSale",data:{
      qrOrderId:order.id,name:"QR "+order.id.slice(0,8).toUpperCase(),customer:order.name,table:order.table,tableId:order.tableId,
      lines,total:order.total,note:order.notes,method:order.payment==="cash"?"Cash":"Bank transfer",
      requirements:requirements(lines,rows,b.modules.includes("recipes"))
    }});
  }
  await dining("status",{workspace:b.id,id:order.id,status:"Completed"});
}

export async function counter(w:string,op:string,p:unknown={}){
  if(!sb)throw Error("Kitchen connection unavailable");
  const {data,error}=await sb.rpc("counter_kitchen",{w,op,p});
  if(error)throw Error(error.message);
  return data;
}
export function ticket(r:Entry){
  const d=r.data;
  return {counter:true,id:r.id,status:String(d.status),created_at:r.created_at,table:String(d.table||"Counter"),
    name:String(d.name),notes:[d.priority,d.kitchen_station,d.note].filter(Boolean).join(" · "),
    items:(d.lines||[]).map(({name,qty}:{name:string;qty:number})=>({name,qty}))};
}
export async function moveLocal(w:string,row:Entry){
  const data={...row.data};
  if(data.status==="Queued"){data.status="Preparing";data.consumption=data.requirements}
  else if(data.status==="Preparing")data.status="Ready";
  else return;
  await api("save",{business_id:w,module:"orders",id:row.id,data});
}
export async function syncCounter(w:string,rows:Entry[]){
  const orders=rows.filter(r=>r.module==="orders"&&!r.data.qrOrderId);
  const payload=orders.flatMap(r=>["Queued","Preparing","Ready"].includes(r.data.status)?[ticket(r)]:
    Date.parse(r.created_at)>Date.now()-86400000?[{id:r.id,status:"Closed"}]:[]);
  const result=await counter(w,"sync",payload);
  const stages=["Queued","Preparing","Ready"];
  let changed=false;
  for(const remote of result){
    const row=orders.find(r=>r.id===remote.id);
    if(row&&stages.includes(row.data.status)&&stages.indexOf(row.data.status)<stages.indexOf(remote.status)){
      await moveLocal(w,row);
      changed=true;
    }
  }
  return changed;
}

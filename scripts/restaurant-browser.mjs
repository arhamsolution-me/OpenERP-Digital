import {build} from "esbuild"
import {chromium} from "playwright"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {openStore} from "../desktop/store.cjs"

const dir=fs.mkdtempSync(path.join(os.tmpdir(),"restaurant-qa-"))
const store=openStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()})
const business={name:"Local QA",id:crypto.randomUUID(),industry:"Restaurant",modules:["orders","kitchen","billing","inventory","menu","tables","recipes"],role:"owner",status:"active"}
const save=(module,data)=>store.execute(business,"save",{module,data}).id
const records=()=>store.execute(business,"records",{})
const orders=()=>records().filter(r=>r.module==="orders").map(r=>r.data)
let browser
try{
const table=save("tables",{name:"T1",floor:"Main",seats:4})
const juice=save("inventory",{name:"Juice",unit:"L",quantity:1,threshold:.25})
const flour=save("inventory",{name:"Flour",unit:"kg",quantity:1,threshold:.2})
save("menu",{name:"Juice cup",saleUnit:"ml",portion:250,category:"Cold",price:55.55,status:"Available",stockId:juice})
const bread=save("menu",{name:"Bread",category:"Food",price:130.15,status:"Available"})
save("recipes",{name:"Bread flour",itemId:bread,stockId:flour,unit:"g",quantity:80})
const {outputFiles}=await build({
  stdin:{contents:`
    import {useState} from "react"
    import {createRoot} from "react-dom/client"
    import {Operations,getStock} from "./src/operations/Operations"
    import Desk from "./src/restaurant/Desk"
    import {publish} from "./src/restaurant/service"
    function App(){
      const [rows,setRows]=useState(window.initial),[view,go]=useState("orders")
      const b=window.business
      const refresh=async()=>setRows(await window.call("records",{}))
      const save=async(module,data,id)=>{await window.call("save",{module,data,id});await refresh()}
      window.stock=id=>getStock(rows.find(r=>r.id===id),rows)
      window.publish=()=>publish(b,rows,"qa","")
      return <><nav>{["orders","kitchen","billing","overview","history"].map(x=><button key={x} onClick={()=>go(x)}>View {x}</button>)}</nav>
      {["overview","kitchen","history"].includes(view)?<Desk {...{b,rows,go,refresh,view}}/>:<Operations business={b.name} moduleId={view} records={rows} modules={b.modules} save={save} restaurantMenu={true}/>}</>
    }
    createRoot(document.getElementById("root")).render(<App/>)
  `,loader:"tsx",resolveDir:process.cwd()},
  plugins:[{name:"offline",setup(b){
    b.onResolve({filter:/\/api$/},()=>({path:"api",namespace:"qa"}))
    b.onLoad({filter:/.*/,namespace:"qa"},()=>({contents:`
      export const desktop=true,message=e=>e.message,api=window.call,openWeb=()=>{}
      export const sb={rpc:async(name,{action,p})=>{
        if(action==="publish"){window.snapshot=p;return {data:true}}
        if(action==="list")return {data:{}}
        if(action==="board")return {data:{company:"qa",online:"",chefs:[],orders:[],tables:[]}}
        throw Error("Unexpected RPC "+action)
      }}`}))
  }}],bundle:true,write:false,jsx:"automatic",outdir:dir,define:{"import.meta.env":"{}"}
})
browser=await chromium.launch().catch(()=>chromium.launch({channel:"msedge"}))
const p=await browser.newPage({viewport:{width:1366,height:768}})
p.setDefaultTimeout(2500)
const errors=[]
p.on("pageerror",e=>errors.push(e.message))
p.on("dialog",d=>d.accept())
await p.route("**/*",r=>r.request().url()==="http://localhost/"?r.fulfill({contentType:"text/html",body:'<div id="root"></div>'}):r.abort())
await p.goto("http://localhost/")
await p.exposeFunction("call",(action,payload)=>store.execute(business,action,payload))
await p.evaluate(data=>Object.assign(window,data),{initial:records(),business})
for(const f of outputFiles)if(f.path.endsWith(".css"))await p.addStyleTag({content:f.text})
for(const f of outputFiles)if(f.path.endsWith(".js"))await p.addScriptTag({content:f.text})
const button=name=>p.getByRole("button",{name,exact:typeof name==="string"})
const click=name=>button(name).click()
const read=()=>p.locator("body").innerText()
const stock=id=>p.evaluate(id=>window.stock(id),id)
try{
await click(/Cold Juice cup/)
await click(/Cold Juice cup/)
await click(/Bread/)
await p.getByLabel("Table",{exact:true}).selectOption(table)
await p.getByLabel("Order note").fill("No ice")
assert.match(await read(),/241\.25/)
await click("Send to kitchen")

await button("Cancel").waitFor()
assert.equal(orders().length,1)
assert.equal(orders()[0].total,241.25)
assert.equal(orders()[0].status,"Queued")
assert.equal(await stock(juice),1)
assert.equal(await p.getByLabel("Table",{exact:true}).locator("option").count(),1)
await click("View kitchen")
assert.match(await read(),/No ice/)
await click("Start cooking")
await button("Mark ready").waitFor()
assert.equal(await stock(juice),.5)
assert.equal(await stock(flour),.92)
await click("Mark ready")
await p.locator(".dn-stage").filter({hasText:"Ready"}).waitFor()
await click("View billing")
await click("Record payment")
await p.locator("select[name=method]").selectOption("Card")
await click("Confirm payment")
await button("Refund").waitFor()
assert.equal(orders()[0].payment,"Paid")
assert.equal(orders()[0].method,"Card")
assert.equal(await stock(juice),.5)
await click("Print")
await click("A4")
await click(/Thermal 80/)
assert.match(await read(),/241\.25/)
await click("Close")
await click("View overview")
await p.getByText("Sales today",{exact:false}).first().waitFor()
assert.match(await read(),/Rs 241\.25/)
await click("View billing")
await click("Receipts")
await click("Refund")
await p.getByText("Refunded",{exact:true}).first().waitFor()
assert.equal(orders()[0].payment,"Refunded")
assert.equal(await stock(juice),.5)
await click("View history")
assert.match(await read(),/Refunded/)
await click("View orders")
assert.equal(await p.getByLabel("Table",{exact:true}).locator("option").count(),2)
await click(/Cold Juice cup/)
await click(/Cold Juice cup/)
await click(/Cold Juice cup/)
await click("Send to kitchen")
await p.getByRole("alert").waitFor()
assert.match(await read(),/Insufficient Juice/)
assert.equal(orders().length,1)
await click("Remove one Juice cup")
await click("Send to kitchen")
await click("Cancel")
await p.getByText("No open orders.").waitFor()
assert.equal(await stock(juice),.5)
assert.equal(orders().filter(o=>o.status==="Cancelled").length,1)
await click(/Cold Juice cup/)
await click("Send to kitchen")
await button("Cancel").waitFor()
await click("View kitchen")
await click("Start cooking")
await button("Mark ready").waitFor()
await click("View orders")
await click("Cancel")
await p.getByText("No open orders.").waitFor()
assert.equal(await stock(juice),.25)
const milk=save("inventory",{name:"Milk",unit:"L",quantity:.3,threshold:.1})
save("menu",{name:"Milk 100",category:"Cold",stockId:milk,status:"Available",saleUnit:"ml",portion:100,price:4})
await p.reload()
await p.evaluate(data=>Object.assign(window,data),{initial:records(),business})
for(const f of outputFiles)if(f.path.endsWith(".js"))await p.addScriptTag({content:f.text})
await button(/Milk 100/).waitFor()
const capacity=await p.evaluate(async()=>{await window.publish();return window.snapshot.items.find(i=>i.name==="Milk 100").capacity})
assert.equal(capacity,3)
assert.deepEqual(errors,[])
console.log("Passed counter, kitchen, table release, recipe and direct stock, billing, thermal and A4 preview, refund, history, shortage, cancellations and QR capacity.")
}catch(e){console.log((await read()).slice(-1200),errors);throw e}
}finally{
 await browser?.close()
 store.close()
 fs.rmSync(dir,{recursive:true,force:true})
}




import {createServer} from "vite"
import {chromium} from "playwright"
import assert from "node:assert/strict"
const s=await createServer({envFile:false,server:{host:"127.0.0.1",hmr:false},plugins:[{name:"fixture",enforce:"pre",resolveId(id,from){
if(id==="/check.js")return id
if(id==="./api"&&from?.endsWith("SetupStatus.tsx")) return "/mock.js"
},load(id){
if(id==="/mock.js")return "export const desktop=true,api=async()=>({}),sb=null,local=false,message=String,openWeb=url=>window.clicked=url"
if(id==="/check.js")return "import React from 'react';import DOM from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';import '@fontsource-variable/manrope';import '/src/style.css';import Overview from '/src/retail/Overview.tsx';import {SetupStatus} from '/src/SetupStatus.tsx';import '/src/retail/layout.css';export {React,DOM,MemoryRouter,Overview,SetupStatus}"
},configureServer(server){server.middlewares.use("/check-page",(_,r)=>{r.setHeader("Content-Type","text/html");r.end('<main class="nx"><div id="ui" class="desk retail-desk"></div></main>')})}}]})
await s.listen()
const browser=await chromium.launch().catch(()=>chromium.launch({channel:"msedge"}))
try{
const p=await browser.newPage({reducedMotion:"reduce"})
p.setDefaultTimeout(5000)
p.on("pageerror",console.error)
await p.goto(s.resolvedUrls.local[0]+"check-page")
await p.evaluate(async()=>{
const refresh=(await import("/@react-refresh")).default
refresh.injectIntoGlobalHook(window)
window.$RefreshReg$=()=>{}
window.$RefreshSig$=()=>t=>t
window.__vite_plugin_react_preamble_installed__=true
const {React,DOM,MemoryRouter,Overview,SetupStatus}=await import("/check.js")
const h=React.createElement,root=DOM.createRoot(document.querySelector("#ui"))
const b={name:"Retail Workspace",industry:"Retail",role:"owner",trial_ends_at:new Date(Date.now()+604800000).toISOString(),billing_count:1,billing_unit:"month",modules:["orders","menu"],plan:"business",cycle_total:3300}
const rows=Array.from({length:7},(_,i)=>({id:String(i),created_at:new Date(Date.now()-86400000*i).toISOString(),module:"orders",data:{name:"INV-00"+(7-i),payment:"Paid",total:[5000,8700,3500,6000,2500,3200,1200][i],status:"Completed"}}))
rows.push({id:"tea",module:"inventory",created_at:new Date().toISOString(),data:{name:"Tea",quantity:20,threshold:3}})
window.render=full=>root.render(h(MemoryRouter,null,h(Overview,{b,rows:full?rows:[],go:t=>window.dest=t}),h(SetupStatus,{b})))
window.render(false)
})
for(const full of [false,true]){
await p.evaluate(v=>window.render(v),full)
await p.locator(full?".ro-plot":".ro-empty").waitFor()
await p.locator("progress").waitFor()
for(const width of [1650,1100,752,390]){
await p.setViewportSize({width,height:1000})
await p.screenshot({path:".local/cards-"+full+"-"+width+".png",fullPage:true})
assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),String(width))
}
}
await p.getByLabel("Smooth curve").click()
await p.locator(".ro-head select").selectOption("30")
await p.getByText("Pay via WhatsApp").click()
const url=new URL(await p.evaluate(()=>window.clicked));assert.equal(url.origin+url.pathname,"https://wa.me/923030111550");assert.match(url.searchParams.get("text"),/3,300/)
console.log("Dashboard passed")
}finally{await browser.close();await s.close()}

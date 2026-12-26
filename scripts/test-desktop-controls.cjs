"use strict";
// Offline integration tests for desktop controls. No Electron, real profile,
// project configuration, network, or actual Windows credential store required.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const vm=require("node:vm");
const crypto=require("node:crypto");
const source=fs.readFileSync(path.join(__dirname,"../desktop/main.cjs"),"utf8");
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"erp-controls-"));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(path.join(dir,"web"));
 fs.writeFileSync(path.join(dir,"web","index.html"),"<main>QA</main>");
 const handlers={},events={},calls=[],vault=new Map(),links=[];
 const b={id:crypto.randomUUID(),user_id:crypto.randomUUID(),industry:"Retail",modules:["inventory"],role:"owner",storage_mode:"desktop",status:"active",access_state:"open"};
 const state={b,handlers,events,calls,links,dir,online:true,available:true,now:Date.now(),checks:0};
 const frame={url:"openerp://desktop/login"};
 const sender={mainFrame:frame,setWindowOpenHandler:fn=>events.popup=fn,on:(k,fn)=>events[k]=fn};
 const event={sender,senderFrame:frame};
 const electron={
  app:{requestSingleInstanceLock:()=>true,isPackaged:true,on(){},whenReady:()=>Promise.resolve(),getPath:()=>dir,quit(){}},
  BrowserWindow:class{constructor(opts){state.prefs=opts.webPreferences;this.webContents=sender}on(){}loadURL(url){state.url=url}},
  protocol:{registerSchemesAsPrivileged(){},handle:(_,fn)=>state.page=fn},
  session:{defaultSession:{setPermissionCheckHandler:f=>events.check=f,setPermissionRequestHandler:f=>events.ask=f}},
  dialog:{showErrorBox:(_,e)=>state.error=e,showSaveDialog:async()=>({canceled:true}),showOpenDialog:async()=>({canceled:false,filePaths:[path.join(dir,"qa.erpbackup")]}),showMessageBox:async (_win,opts)=>{state.confirm=opts;return {response:0}}},
  shell:{openExternal:url=>links.push(url)},
  ipcMain:{handle:(k,fn)=>handlers[k]=fn},
  safeStorage:{isAsyncEncryptionAvailable:async()=>state.available,
   async encryptStringAsync(v){const id=crypto.randomUUID();vault.set(id,v);return Buffer.from(id)},
   async decryptStringAsync(buf){if(!state.available)throw Object.assign(Error("unavailable"),{isTemporarilyUnavailable:true});return {result:vault.get(buf.toString())}}}
 };
 const modules={electron,"./guest.cjs":{current:()=>"",start:()=>true,stop(){}},
 "./connection.json":{url:"https://fixture.invalid",web:"https://example.invalid",key:"test-only"},
 "./store.cjs":{openStore:()=>({execute:(user,action)=>calls.push([user.role,action])})},
 "node:fs/promises":fs.promises,"node:path":path,"node:crypto":crypto};
 vm.runInNewContext(source,{__dirname:dir,process:{platform:"win32"},Buffer,URL,Response,AbortSignal,
 Date:class extends Date{static now(){return state.now}},
 require:id=>{assert.ok(Object.hasOwn(modules,id));return modules[id]},
 fetch:async(url,options)=>{
  state.checks++;assert.equal(options.redirect,"error");assert.equal(url,"https://fixture.invalid/rest/v1/rpc/desktop_entitlement");
  if(!state.online)throw Error("offline");
  return {ok:!state.revoked,json:async()=>({...b})}
 }});
 await new Promise(r=>setImmediate(r));
 assert.equal(state.error,undefined);
 state.invoke=(key,...args)=>handlers[key](event,...args);
 state.work=(action,params={})=>state.invoke("workspace","fixture-session",action,{business_id:b.id,...params});
 state.session=(action,value)=>state.invoke("saved-session",action,value);
 return state;
}
test("Packaged desktop isolation, origin, webview and permission defaults",async t=>{
 const s=await fixture(t);
 assert.equal(s.url,"openerp://desktop/login");
 for(const key of ["sandbox","contextIsolation","webSecurity"])assert.equal(s.prefs[key],true);
 for(const key of ["nodeIntegration","devTools"])assert.equal(s.prefs[key],false);
 assert.equal(s.events.popup().action,"deny");
 for(const e of ["will-navigate","will-attach-webview"]){let stopped=false;s.events[e]({preventDefault(){stopped=true}});assert.ok(stopped)}
 for(const permission of ["media","geolocation","notifications"]){
 assert.equal(s.events.check(null,permission),false);
 let answer;s.events.ask(null,permission,v=>answer=v);assert.equal(answer,false)}
 const response=await s.page({url:s.url,method:"GET"});
 assert.equal(response.status,200);assert.equal(response.headers.get("x-content-type-options"),"nosniff");
 const rules=response.headers.get("content-security-policy").split(";").map(x=>x.trim());
 for(const rule of ["default-src 'self'","script-src 'self'","object-src 'none'","frame-ancestors 'none'","connect-src https://fixture.invalid"])assert.ok(rules.includes(rule));
});
test("Each workspace action rechecks membership and stops on offline, paused or revoked access",async t=>{
 const s=await fixture(t);
 await s.work("records");
 s.online=false;await assert.rejects(s.work("records"),/Connect/);
 s.online=true;s.revoked=true;await assert.rejects(s.work("records"),/verify/);
 s.revoked=false;s.b.access_state="blocked";await assert.rejects(s.work("records"),/unavailable/);
 s.b.access_state="open";await s.work("records");
 assert.equal(s.checks,5);assert.equal(s.calls.length,2)
});
test("Backup and restore require ownership and explicit confirmation",async t=>{
 const s=await fixture(t);
 for(const action of ["backup","restore"]){
 s.b.role="manager";await assert.rejects(s.work(action),/Owner access/);
 s.b.role="owner";assert.equal(await s.work(action),null)}
 assert.equal(s.confirm.defaultId,0);assert.equal(s.confirm.cancelId,0);assert.equal(s.calls.length,0)
});
test("Retail PIN lock, timeout and owner-only management",async t=>{
 const s=await fixture(t),pin=(mode,p={})=>s.work("screen_pin",{mode,...p});
 s.b.role="staff";await assert.rejects(pin("status"),/owner/);
 s.b.role="owner";await pin("set",{next:"630215"});await pin("lock");
 await assert.rejects(s.work("records"),/Unlock/);
 for(let i=0;i<5;i++)await assert.rejects(pin("unlock",{current:"123456"}),/Incorrect/);
 await assert.rejects(pin("unlock",{current:"630215"}),/30 seconds/);
 s.now+=31000;await pin("unlock",{current:"630215"});await s.work("records");
 assert.equal(s.calls.length,1);
 await pin("clear",{current:"630215"});assert.equal((await pin("status")).configured,false)
});
test("Remembered session uses vault, preserves temporary lock, clears on sign-out",async t=>{
 const s=await fixture(t),value=JSON.stringify({access_token:"fixture-access",refresh_token:"fixture-refresh"});
 assert.equal(await s.session("read"),null);
 await assert.rejects(s.session("write",JSON.stringify({...JSON.parse(value),password:"never-store"})),/Invalid session/);
 await s.session("write",value);
 const file=path.join(s.dir,"login.v1");
 assert.ok(!fs.readFileSync(file,"utf8").includes("fixture-"));
 assert.equal(await s.session("read"),value);
 s.available=false;await assert.rejects(s.session("read"),/Unlock Windows/);
 await assert.rejects(s.session("write",value),/unavailable/);
 s.available=true;assert.equal(await s.session("read"),value);
 await Promise.all([s.session("write",value),s.session("clear")]);
 assert.equal(await s.session("read"),null);assert.ok(!fs.existsSync(file));assert.ok(!fs.existsSync(file+".tmp"))
});
test("Guest menu requires restaurant owner and external links use approved destinations",async t=>{
 const s=await fixture(t);
 const start=()=>s.invoke("guest-menu",true,"fixture-session",s.b.id);
 await assert.rejects(start(),/owner required/);
 s.b.industry="Restaurant";s.b.role="manager";await assert.rejects(start(),/owner required/);
 s.b.role="owner";assert.equal(await start(),true);
 s.invoke("web","/app");s.invoke("web","https://wa.me/923030111550?text=Retail");
 assert.throws(()=>s.invoke("web","https://example.invalid/unlisted"),/Unknown page/);
 assert.deepEqual(s.links,["https://example.invalid/app","https://wa.me/923030111550?text=Retail"])
});


"use strict";
// Run with node scripts/test-windows-vault.cjs. Only synthetic fixtures are used.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),assert=require("node:assert/strict"),crypto=require("node:crypto")
if(!process.versions.electron){
 const {spawnSync}=require("node:child_process")
 if(process.platform!=="win32")throw Error("Windows required")
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"openerp-vault-qa-"))
 const id=crypto.randomUUID()
 try{
  for(const stage of ["create","reopen","verify"]){
   const run=spawnSync(require("electron"),["--user-data-dir="+dir,__filename,dir,id,stage],{windowsHide:true,timeout:30000,stdio:"pipe"})
   assert.equal(run.status,0,"Electron QA failed in "+stage+" "+(fs.existsSync(path.join(dir,"failure"))?fs.readFileSync(path.join(dir,"failure"),"utf8"):String(run.error||run.status)))
   assert.ok(fs.existsSync(path.join(dir,stage+".pass")))
   console.log("Windows vault "+stage+" passed")
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300})}
}else{
 const {app,safeStorage}=require("electron")
 const [dir,id,stage]=process.argv.slice(-3)
 assert.equal(path.dirname(dir),path.resolve(os.tmpdir()))
 assert.ok(path.basename(dir).startsWith("openerp-vault-qa-"))
 app.setPath("userData",dir)
 app.disableHardwareAcceleration()
 app.whenReady().then(async()=>{
  const {openStore}=require("../desktop/store.cjs")
  const folder=path.join(dir,"workspaces"),backup=path.join(dir,"staff.erpbackup"),login=path.join(dir,"fixture.bin")
  const b={id,industry:"HR",role:"owner",status:"active",access_state:"open",modules:["employees","payroll","attendance"]}
  const marker="Private QA record "+id
  assert.equal(safeStorage.isEncryptionAvailable(),true)
  assert.equal(await safeStorage.isAsyncEncryptionAvailable(),true)
  const store=openStore(folder,safeStorage)
  const run=(a,p)=>store.execute(b,a,p)
  try{
   if(stage==="create"){
    fs.writeFileSync(login,await safeStorage.encryptStringAsync(marker))
    const employeeId=run("save",{module:"employees",data:{name:marker,staffCode:"HR12",salary:62000}}).id
    run("save",{module:"attendance",data:{name:marker,employeeId,date:"2026-01-01",status:"Present"}})
    run("save",{module:"payroll",data:{name:marker,employeeId,month:"2026-01",base:62000,bonus:1500,deduction:500,amount:63000,status:"Draft"}})
    run("backup",{path:backup})
    assert.throws(()=>run("backup",{path:backup}))
    run("save",{module:"employees",data:{name:"Second QA",salary:0}})
   }else{
    assert.equal((await safeStorage.decryptStringAsync(fs.readFileSync(login))).result,marker)
    if(stage==="reopen"){
     const before=run("records");assert.equal(before.length,4)
     assert.throws(()=>store.execute({...b,id:crypto.randomUUID()},"restore",{path:backup}),/different workspace/)
     assert.deepEqual(run("records"),before)
     const safety=run("restore",{path:backup}).backupPath
     assert.equal(run("records").length,3)
     run("restore",{path:safety})
     assert.deepEqual(run("records"),before)
     run("restore",{path:backup})
    }
    assert.equal(run("records").length,3)
    assert.equal(run("records").find(r=>r.module==="payroll").data.amount,63000)
   }
   for(const f of [login,backup,...fs.readdirSync(folder).map(n=>path.join(folder,n))]){
    if(fs.statSync(f).isFile())assert.ok(!fs.readFileSync(f).includes(marker))
   }
  }finally{store.close()}
  fs.writeFileSync(path.join(dir,stage+".pass"),"ok")
  app.quit()
 }).catch(e=>{fs.writeFileSync(path.join(dir,"failure"),e.message.slice(0,180));app.exit(1)})
}

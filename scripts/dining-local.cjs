const {openStore}=require("../desktop/store.cjs")
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict")
const folder=fs.mkdtempSync(path.join(os.tmpdir(),"dining-sale-"))
const store=openStore(folder,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()})
const b={id:crypto.randomUUID(),industry:"Restaurant",modules:["orders","kitchen","tables","billing","menu","inventory","recipes"],role:"owner",status:"active"}
const save=(module,data)=>store.execute(b,"save",{module,data}).id
try{
const tableId=save("tables",{name:"T1",floor:"Main",seats:4})
const stockId=save("inventory",{name:"Juice",quantity:4,unit:"pcs",threshold:1})
const itemId=save("menu",{name:"Juice",stockId,category:"Drinks",status:"Available",price:50})
const ticket={qrOrderId:crypto.randomUUID(),name:"QR 123",tableId,table:"T1",customer:"Test",lines:[{itemId,name:"Juice",qty:3,price:50}],requirements:{[stockId]:3},total:150,method:"Cash"}
assert.equal(save("diningSale",ticket),ticket.qrOrderId)
assert.equal(save("diningSale",ticket),ticket.qrOrderId)
assert.throws(()=>save("diningSale",{...ticket,qrOrderId:crypto.randomUUID()}),/Insufficient stock/)
const orders=store.execute(b,"records",{}).filter(r=>r.module==="orders")
assert.equal(orders.length,1)
assert.equal(orders[0].data.consumption[stockId],3)
assert.equal(orders[0].data.payment,"Paid")
console.log("Passed local dining payment, stock, replay and rollback")
}finally{store.close();fs.rmSync(folder,{recursive:true,force:true})}

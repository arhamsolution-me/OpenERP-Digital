import assert from "node:assert/strict"
import {build} from "esbuild"
const {outputFiles}=await build({stdin:{contents:'export * from "./src/plans";export * from "./src/catalog";export {netPay} from "./src/operations/model"',resolveDir:process.cwd()},write:false,bundle:true,format:'esm'})
const {quote,paymentLink,selection,templates,available,netPay}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"))
const products=available()
assert.deepEqual(selection(['payroll','attendance','employees']).sort(),['attendance','employees','payroll'])
let checks=0
for(const pkg of templates){
 const ids=selection(pkg.modules.length?pkg.modules:['orders','payroll','inventory'])
 for(const plan of ['personal','business']){
  for(const unit of ['month','year','once']){
   for(let count=1;count<=({month:36,year:3,once:1})[unit];count++){
    const term={plan,unit,count}
    const n=unit==='once'?24:unit==='year'?12*count:count
    const pct=unit==='once'?100:n<3?80:n<6?75:n<12?70:n<24?65:n<36?60:55
    const expected=products.filter(m=>ids.includes(m.id)).reduce((s,m)=>s+Number((BigInt(m.price*n*pct*(plan==='personal'?9:10))+500n)/1000n),0)
    assert.equal(quote(ids,term),expected)
    const u=new URL(paymentLink(pkg.name,ids,term,expected,'A & B #1'))
    assert.equal(u.origin+u.pathname,'https://wa.me/923030111550')
    assert.equal(u.searchParams.size,1)
    assert.ok(u.searchParams.get('text').includes('A & B #1'))
    assert.ok(u.searchParams.get('text').includes(expected.toLocaleString('en-PK')))
    checks++
   }
  }
 }
}
console.log(checks,'term and WhatsApp combinations passed')
for(let i=0;i<10000;i++){
 const salary=(i*37+5020099),bonus=i*47%13000,cut=i*79%103400
 assert.equal(netPay(salary/100,bonus/100,cut/100),(salary+bonus-cut)/100)
}
console.log('10,000 net pay comparisons passed')

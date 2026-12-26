import {build} from 'esbuild'
import {chromium} from 'playwright'
import {openStore} from '../desktop/store.cjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hr-review-'))
const config={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
let store=openStore(dir,config),browser
const b={id:crypto.randomUUID(),industry:'HR',role:'owner',status:'active',modules:['employees','attendance','payroll']}
const exec=(a,p)=>store.execute(b,a,p)
try{
 const bundle=await build({stdin:{contents:`
 import {createRoot} from 'react-dom/client'
 import {useState} from 'react'
 import {Operations} from './src/operations/Operations'
 import HR from './src/operations/HR'
 import './src/style.css'
 function App(){
 const [rows,set]=useState([]),[view,go]=useState('employees')
 const modules=['employees','attendance','payroll']
 const save=async(module,data,id)=>set(await window.run('save',{module,data,id}))
 const remove=async id=>set(await window.run('remove',{id}))
 return <div className="nx">{['overview',...modules].map(m=><button key={m} onClick={()=>go(m)}>{m}</button>)}
 {view==='overview'?<HR rows={rows} modules={modules} go={go}/>:<Operations moduleId={view} modules={modules} business="QA" save={save} remove={remove} records={rows}/>}</div>
 }
 createRoot(document.querySelector('#app')).render(<App/>)
 `,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:dir,jsx:'automatic',define:{__ERP_TEST__:'false','import.meta.env':'{}'},loader:{'.woff2':'empty','.svg':'empty'},external:['/*.png','/*.svg']})
 browser=await chromium.launch().catch(()=>chromium.launch({channel:'msedge'}))
 const p=await browser.newPage()
 p.setDefaultTimeout(2300)
 p.on('pageerror',e=>console.log(e.message))
 p.on('dialog',d=>d.accept())
 await p.route('**/*',r=>r.request().url()==='http://localhost/'?r.fulfill({contentType:'text/html',body:'<div id="app"></div>'}):r.abort())
 await p.goto('http://localhost/')
 await p.exposeFunction('run',(a,p)=>{exec(a,p);return exec('records')})
 for(const file of bundle.outputFiles)if(file.path.endsWith('.css'))await p.addStyleTag({content:file.text});else if(file.path.endsWith('.js'))await p.addScriptTag({content:file.text})
 const btn=name=>p.getByRole('button',{name,exact:true})
 const click=name=>btn(name).click()
 const dlg=p.locator('dialog')
 const field=name=>dlg.getByLabel(name,{exact:false}).first()
 const fill=async obj=>{for(const [key,value] of Object.entries(obj))await field(key).fill(value)}
 const save=async(noun,error)=>{await click('Save '+noun);if(error)await dlg.getByText(error,{exact:false}).first().waitFor();else await dlg.waitFor({state:'hidden'})}
 try{
 for(let i=1;i<=3;i++){
 await click('Add employee')
 await fill({Employee:'Staff '+i,'Staff ID':'QA-'+i,Department:i===3?'Kitchen':'Sales','Job title':'Manager',Phone:'03000000000'+i,'Start date':'2026-01-01','Monthly salary':'50000.15'})
 await save('employee')
 }
 await click('Edit Staff 2')
 await fill({'Staff ID':'qa-1'})
 await save('employee','Staff ID already exists')
 await click('Close')
 await p.getByLabel('Department filter').selectOption('Sales')
 assert.equal(await p.locator('tbody tr').count(),2)
 await click('Reset')
 await click('Delete Staff 3')
 await p.getByText('2 records').waitFor()
 console.log('Directory, duplicate ID, filters and delete passed')
 await click('attendance')
 const id=exec('records').find(r=>r.data.name==='Staff 1').id
 for(const [i,status] of ['Present','Late','Leave','Absent'].entries()){
 await click('Add attendance record')
 await field('Employee').selectOption(id)
 await field('Date').fill('2026-02-0'+(i+1))
 await field('Status').selectOption(status)
 if(!i){await fill({'Clock in':'09:00','Clock out':'08:00'});await save('attendance record','same-day shift');await field('Clock out').fill('18:00')}
 await save('attendance record')
 }
 await click('Add attendance record')
 await field('Employee').selectOption(id)
 await field('Date').fill('2026-02-01')
 await save('attendance record','already exists')
 await click('Close')
 console.log('Four attendance states, clock validation and duplicate day passed')
 await click('payroll')
 await click('Add payslip')
 await field('Employee').selectOption(id)
 await dlg.locator('input[type=month]').fill('2026-02')
 assert.equal(await field('Base pay').inputValue(),'50000.15')
 await dlg.getByText('Present 1 · Late 1 · Leave 1 · Absent 1',{exact:false}).waitFor()
 await fill({Allowance:'1200.35',Deduction:'60000'})
 await save('payslip','Deductions exceed')
 await field('Deduction').fill('100.23')
 await save('payslip')
 await click('Edit Staff 1')
 await field('Status').selectOption('Paid')
 await save('payslip')
 assert.equal(await btn('Edit Staff 1').count(),0)
 await click('Print Staff 1')
 await dlg.getByText('Rs 51,100.27',{exact:true}).waitFor()
 await click('Close')
 await click('overview')
 await p.getByLabel('Report date').fill('2026-02-01')
 await p.locator('.hr-cards').getByText('Rs 51,100.27').waitFor()
 await p.setViewportSize({width:390,height:820})
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 assert.equal(await p.locator('td[data-label="Paid"]').first().innerText(),'Rs 51,100.27')
 await p.setViewportSize({width:1280,height:820})
 await click('employees')
 await click('Add employee')
 await fill({Employee:'Midmonth','Staff ID':'QA-4',Department:'Sales','Job title':'Manager',Phone:'03000000004','Start date':'2026-02-14','Monthly salary':'1000'})
 await save('employee')
 await click('payroll')
 await click('Add payslip')
 await field('Employee').selectOption(exec('records').find(r=>r.data.name==='Midmonth').id)
 await dlg.locator('input[type=month]').fill('2026-01')
 await save('payslip','before the employee')
 await dlg.locator('input[type=month]').fill('2026-02')
 await save('payslip')
 await click('overview')
 await p.getByLabel('Report date').fill('2026-02-01')
 await p.locator('.hr-cards').getByText('Rs 1,000 in drafts').waitFor()
 assert.equal(await p.locator('td[data-label="Employees"]').innerText(),'2')
 await p.getByLabel('Report date').fill('2026-02-14')
 assert.equal(await p.locator('td[data-label="Employees"]').innerText(),'3')
 console.log('Salary, net pay, paid lock, print preview and overview passed')
 store.close();store=openStore(dir,config)
 assert.equal(exec('records').length,9)
 console.log('Reopen passed')
 }catch(e){console.log((await p.locator('body').innerText()).slice(-650));throw e}
}finally{await browser?.close();store.close();fs.rmSync(dir,{recursive:true,force:true})}


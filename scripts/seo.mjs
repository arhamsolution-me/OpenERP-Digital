import { readFile,writeFile,copyFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { origin,pages } from '../src/seo.ts'

const dir=resolve(process.argv[2]||'dist')
const save=(file,data)=>writeFile(resolve(dir,file),data)
const shell=await readFile(resolve(dir,'index.html'),'utf8')
const server=await preview({build:{outDir:dir},preview:{host:'127.0.0.1',port:4291,strictPort:true}})
const browser=await chromium.launch().catch(()=>chromium.launch({channel:'msedge'}))
try {
 const p=await browser.newPage({reducedMotion:'reduce',viewport:{width:1200,height:630}})
 const routes=Object.keys(pages)
 const output=[]
 for(const path of routes){
   await p.goto('http://127.0.0.1:4291'+path)
   await p.locator('.np-site main h1').waitFor({timeout:15000})
   await p.waitForFunction(()=>!document.body.innerText.includes('Loading industry pricing'))
   await p.evaluate(()=>document.fonts.ready)
   const {head,body}=await p.evaluate(()=>{
     const site=document.querySelector('.np-site').cloneNode(true)
     site.querySelectorAll('.reveal').forEach(x=>x.classList.remove('reveal','from-left','from-right','seen'))
     return {head:[...document.head.querySelectorAll('title,[data-seo]')].map(x=>x.outerHTML).join('\n'),body:site.outerHTML}
   })
   if(!head.includes(origin+path)||!head.includes('application/ld+json')||!body.includes('<h1'))throw Error(path)
   output.push([path==='/'?'index.html':path.slice(1)+'.html',shell.replace(/<title>.*?<\/title>/,()=>head).replace('<div id="root"></div>',()=>'<div id="root">'+body+'</div>')])
   console.log(path,await p.title())
 }
 // Render the existing vector logo at native icon and search sizes.
 await p.goto('http://127.0.0.1:4291/')
 await p.locator('.modular-hero').waitFor()
 await p.evaluate(()=>document.fonts.ready)
 await p.addStyleTag({content:`body>*:not(#root),#root>*:not(.np-site),.np-site> :not(main),.page-home> :not(.modular-hero),.hero-actions{display:none!important}.modular-hero .np-bound{height:630px!important}.modular-copy:before{content:"OpenERP Digital";display:block;padding-left:55px;background:url(/mark.svg) left center/42px no-repeat;color:white;font-weight:700;font-size:32px;margin-bottom:30px}`})
 await p.locator('.modular-hero').screenshot({path:resolve(dir,'social-preview.png')})
 for(const [size,name] of [[512,'openerp-logo'],[96,'favicon']]){
   await p.setContent('<body style="margin:0;background:#faf9f3"><img alt="OpenERP Digital" style="width:84%;margin:8%" src="http://127.0.0.1:4291/mark.svg"></body>')
   await p.setViewportSize({width:size,height:size})
   await p.locator('img').evaluate(img=>img.decode())
   await p.screenshot({path:resolve(dir,name+'.png')})
 }
 const privateShell=shell.replace('</head>','<meta data-seo name="robots" content="noindex,nofollow"></head>')
 await save('workspace.html',privateShell)
 await save('404.html','<!doctype html><html lang="en"><title>Page not found | OpenERP Digital</title><meta name="robots" content="noindex"><body><h1>Page not found</h1><a href="/">OpenERP Digital home</a></body></html>')
 await save('robots.txt','User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n')
 await save('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+routes.map(path=>'<url><loc>'+origin+path+'</loc></url>').join('\n')+'\n</urlset>')
 for(const [name,html] of output)await save(name,html)
 await copyFile('vercel.json',resolve(dir,'vercel.json'))
}finally{await browser.close();server.httpServer.close()}

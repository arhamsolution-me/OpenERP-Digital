export const origin = "https://openerpdigital.site"
export const solutions = {
  "retail-pos": ["Retail", "Retail POS & Inventory Software", "Scan barcodes, track stock, process returns and print receipts. Review customer balances and supplier purchases in one Windows workspace.", [
    ["Stock and purchasing","Record a supplier delivery in packs or units. Set retail and wholesale prices, then check low stock before placing your next order."],
    ["Counter sales","Find a product by barcode, choose the rate and apply a discount. Save an estimate or confirm the sale and print a receipt."],
    ["Returns and accounts","Look up an invoice to record a return. Use the party ledger to review payments and outstanding balances."]
  ]],
  "restaurant-management": ["Restaurant", "Restaurant POS & Kitchen Management", "Connect QR table ordering, kitchen tickets, recipes and billing. Manage dine-in and takeaway orders with OpenERP Digital for Windows.", [
    ["Table ordering","Print a QR code for each table. Guests open the published menu on their phone and place an order linked to their table."],
    ["Kitchen queue","Follow each ticket from queued to preparing, ready and served. Kitchen staff can see quantities and instructions together."],
    ["Stock and billing","Link ingredients to menu items with recipes. Review the bill, record payment and print a slip for the guest."]
  ]],
  "hr-payroll": ["HR", "HR & Payroll Software for Windows", "Manage employee records, shifts and attendance. Review salaries, allowances and deductions before printing monthly payslips.", [
    ["Employee records","Create an employee profile with department and salary details. Use it across attendance and payroll."],
    ["Attendance","Record shifts and leave. Review the selected month before preparing pay for each employee."],
    ["Payslips","Check base salary, allowances and deductions together. Review net pay, record payment and print the payslip."]
  ]]
} as const
export const pages:Record<string,readonly string[]> = {
  "/":["OpenERP Digital | Retail POS, Restaurant & HR Software","Choose retail POS, restaurant management or HR and payroll software for Windows. Build your own plan in PKR and try OpenERP Digital free for 7 days."],
  "/industries":["Compare ERP Solutions | OpenERP Digital","Compare retail, restaurant and HR workflows. See how each team uses its modules and choose a starting setup for your business."],
  "/modules":["ERP Modules & Dependencies | OpenERP Digital","Explore inventory, billing, kitchen, attendance and payroll tools. Check required modules and monthly prices in Pakistani rupees."],
  "/pricing":["ERP Pricing in Pakistan | OpenERP Digital","Calculate your ERP price in PKR. Compare Personal and Business plans, select modules and review monthly, yearly or one-time Mega pricing."],
  "/offers":["ERP Discounts & Mega Plan | OpenERP Digital","Compare savings across billing periods for retail, restaurant and payroll software. See the cost of a one-time Mega plan for your selected modules."],
  "/about":["About OpenERP Digital | Devnexes Digital Solutions","Learn how OpenERP Digital combines online subscription management with a Windows desktop app and a local business database."],
  "/help":["OpenERP Digital Help Center | Setup & Billing","Find answers about choosing modules, starting a trial, setting up the Windows app and managing your OpenERP Digital subscription."],
  ...Object.fromEntries(Object.entries(solutions).map(([slug,[,title,description]])=>["/"+slug,[title+" | OpenERP Digital",description]]))
}
export function updateSeo(path:string){
  document.head.querySelectorAll("[data-seo]").forEach(node=>node.remove())
  const page=pages[path]
  function add(tag:string,attrs:Record<string,string>,text=""){
    const node=document.createElement(tag)
    node.dataset.seo=""
    for(const [name,value] of Object.entries(attrs))node.setAttribute(name,value)
    node.textContent=text
    document.head.append(node)
  }
  const meta=(name:string,content:string)=>add("meta",{[name.startsWith("og:")?"property":"name"]:name,content})
  meta("robots",page?"index,follow,max-image-preview:large":"noindex,nofollow")
  if(!page){document.title=(path.slice(1).replace(/^./,c=>c.toUpperCase())||"Account")+" | OpenERP Digital";return}
  const [title,description]=page,url=origin+path,logo=origin+"/openerp-logo.png",image=origin+"/social-preview.png"
  document.title=title
  add("link",{rel:"canonical",href:url})
  meta("description",description)
  for(const prefix of ["og:","twitter:"]){
    meta(prefix+"title",title);meta(prefix+"description",description);meta(prefix+"image",image)
    meta(prefix+"image:alt","OpenERP Digital — Retail, Restaurant and HR & Payroll")
  }
  meta("og:url",url);meta("og:type","website");meta("og:site_name","OpenERP Digital")
  meta("og:image:width","1200");meta("og:image:height","630");meta("twitter:card","summary_large_image")
  const org=origin+"/#organization",site=origin+"/#website"
  const graph:object[]=[
    {"@type":"Organization","@id":org,name:"OpenERP Digital",url:origin+"/",logo:{"@type":"ImageObject",url:logo,width:512,height:512}},
    {"@type":"WebSite","@id":site,url:origin+"/",name:"OpenERP Digital",publisher:{"@id":org}},
    {"@type":"WebPage",url,name:title,description,inLanguage:"en",isPartOf:{"@id":site}}
  ]
  if(path!=="/")graph.push({"@type":"BreadcrumbList",itemListElement:["Home",title.split(" | ")[0]].map((name,i)=>({"@type":"ListItem",position:i+1,name,item:i?url:origin+"/"}))})
  add("script",{type:"application/ld+json"},JSON.stringify({"@context":"https://schema.org","@graph":graph}))
}

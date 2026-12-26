"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"..");
const headers=Object.fromEntries(require("../vercel.json").headers.find(r=>r.source==="/(.*)").headers.map(({key,value})=>[key.toLowerCase(),value]));
test("Website deployment config denies framing, MIME guessing, device permissions and referrer sharing",()=>{
 assert.equal(headers["x-frame-options"],"DENY");
 assert.equal(headers["x-content-type-options"],"nosniff");
 assert.equal(headers["referrer-policy"],"no-referrer");
 for(const k of ["camera","microphone","geolocation"])assert.ok(headers["permissions-policy"].includes(k+"=()"))
});
test("Website content policy limits scripts, form submission and connections",()=>{
 const rules=headers["content-security-policy"].split(";").map(r=>r.trim());
 for(const rule of ["default-src 'self'","script-src 'self'","object-src 'none'","base-uri 'none'","frame-ancestors 'none'","form-action 'self'"])assert.ok(rules.includes(rule));
 assert.match(rules.find(r=>r.startsWith("connect-src "))||"",/^connect-src 'self' https:\/\/[a-z0-9]+\.supabase\.co$/);
});
test("Published web text assets omit server-only configuration and private files",()=>{
 const dir=path.join(root,".local","qa-security-build");
 const files=fs.readdirSync(dir,{recursive:true});
 assert.ok(files.includes("index.html")&&files.some(f=>f.endsWith(".js")));
 for(const f of files){
  assert.doesNotMatch(f,/(^|[\\/])\.env|\.(map|sqlite|erpbackup|dump|pem|key|log)$/i);
  if(!/\.(html|js|css|json|svg)$/.test(f))continue;
  const data=fs.readFileSync(path.join(dir,f),"utf8");
  const forbidden=["SUPABASE_SERVICE_ROLE_KEY","STRIPE_SECRET_KEY","GROQ_API_KEY","SMTP_PASSWORD","-----BEGIN PRIVATE KEY-----","sb_secret_"];
  assert.ok(!forbidden.some(marker=>data.includes(marker)),"Server-only marker present");
  for(const m of data.matchAll(/eyJ[\w-]+\.([\w-]+)\.[\w-]+/g)){
   let claims;try{claims=JSON.parse(Buffer.from(m[1],"base64url").toString())}catch{continue}
   assert.ok(claims?.role!=="service_role","Privileged credential included")
  }
 }
});

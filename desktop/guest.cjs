const http=require("node:http"), os=require("node:os"),path=require("node:path"),fs=require("node:fs/promises");
let server,origin;
function stop(){
  server?.close();
  server?.closeAllConnections();
  server=null;origin="";
}
async function start(url){
  if(server?.listening)return origin;
  const addresses=Object.entries(os.networkInterfaces()).flatMap(([name,list])=>list.map(i=>({...i,name})))
    .filter(i=>!i.internal&&i.family==="IPv4"&&/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address))
    .sort((a,b)=>Number(/wi-?fi/i.test(b.name))-Number(/wi-?fi/i.test(a.name)));
  const nic=addresses[0];
  if(!nic)throw Error("Connect this computer to the same Wi-Fi as the phone.");
  const host=nic.address+":5193";
  const candidate=http.createServer(async (req,res)=>{
    const fail=()=>{res.writeHead(404);res.end()};
    try{
      if(req.method!=="GET"||req.headers.host!==host||!req.socket.remoteAddress||nic.netmask.split(".").some((n,i)=>(req.socket.remoteAddress.split(".")[i]&n)!==(nic.address.split(".")[i]&n)))return fail();
      const pathname=req.url.split("?")[0];
      const file=/^\/[a-z0-9-]{1,63}\/menu\/?$/.test(pathname)?"guest.html":/^\/assets\/[a-zA-Z0-9_-]+\.(js|css)$/.test(pathname)?pathname.slice(1):null;
      if(!file)return fail();
      const body=await fs.readFile(path.join(__dirname,"guest",file));
      res.writeHead(200,{"Content-Type":file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":"text/html; charset=utf-8",
      "Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff",
      "Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src "+url+"; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
      res.end(body);
    }catch{fail()}
  });
  await new Promise((resolve,reject)=>{candidate.once("error",reject);candidate.listen(5193,nic.address,resolve)});
  server=candidate;origin="http://"+host;
  return origin;
}
module.exports={start,stop,current:()=>origin||""};

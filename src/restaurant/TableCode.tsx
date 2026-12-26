import {useState,useEffect} from "react";
import QRCode from "qrcode";
import {openWeb,sb,message,type Business,type Entry} from "../api";
import {dining,publish,syncMenu,menuUrl} from "./service";
import "./TableCode.css";

export default function TableCode({b,table,rows}:{b:Business;table:Entry;rows:Entry[]}){
  const [slug,setSlug]=useState(b.name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,63));
  const [path,setPath]=useState(""),[code,setCode]=useState(""),[lan,setLan]=useState("");
  const [busy,setBusy]=useState(true),[error,setError]=useState(""),[copied,setCopied]=useState(false);
  const preview=menuUrl("test","").startsWith("http://127.");
  const url=path&&(lan?lan+path:menuUrl(slug,path.split("=")[1]));
  const count=rows.filter(r=>r.module==="menu"&&r.data.status==="Available").length;
  async function load(create=false){
    setBusy(true);setError("");
    try{
      if(preview)setLan(await window.openERPDesktop!.guestMenu(null));
      let board=await dining("board",{workspace:b.id});
      if(!board.company&&!create)return;
      if(!board.company)await publish(b,rows,slug,"");
      else if(!board.tables.some((t:Entry)=>t.id===table.id))await syncMenu(b,rows);
      board=await dining("board",{workspace:b.id});
      const seat=board.tables.find((t:Entry)=>t.id===table.id);
      if(!seat?.token)throw Error("Refresh your tables and try again.");
      setSlug(board.company);setPath("/"+board.company+"/menu?table="+seat.token);
    }catch(e){setError(message(e))}
    finally{setBusy(false)}
  }
  useEffect(()=>{void load()},[]);
  useEffect(()=>{
    let live=true;
    setCode("");setCopied(false);
    if(url)QRCode.toDataURL(url,{width:480,margin:4,errorCorrectionLevel:"M"}).then(src=>{if(live)setCode(src)}).catch(e=>setError(message(e)));
    return ()=>{live=false};
  },[url]);
  async function toggle(){
    setBusy(true);setError("");
    try{
      const token=(await sb?.auth.getSession())?.data.session?.access_token;
      setLan(await window.openERPDesktop!.guestMenu(!lan,token,b.id));
    }catch(e){setError(message(e))}
    finally{setBusy(false)}
  }
  return <div className="table-code">
    {busy&&<p>Preparing table code…</p>}
    {!count&&<p>Add an available dish in Menu &amp; products before taking orders.</p>}
    {!path&&!busy&&<form onSubmit={e=>{e.preventDefault();void load(true)}}>
      <label>Company URL name<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={63} value={slug} onChange={e=>setSlug(e.target.value.toLowerCase())}/></label>
      <p>Publish your menu and tables once to activate QR ordering. This address stays fixed for printed codes.</p>
      <button className="op-primary" disabled={!count}>Publish menu &amp; generate QR</button>
    </form>}
    {path&&<>
      <div className="op-document"><strong>{b.name}</strong>
        <b>{table.data.name} · {table.data.floor}</b>
        {code&&<img alt="Table menu QR" src={code}/>}
        <span>{preview&&!lan?"Computer preview only":"Scan to order"}</span>
      </div>
      {preview&&<><p>{lan?"Connect the phone to the same Wi-Fi. Keep this app open. This test link uses HTTP and may change when you reconnect.":"For phone testing, enable the guest page on a trusted private Wi-Fi network. Only the menu page is served from this PC."}</p>
      <button disabled={busy} onClick={toggle}>{lan?"Stop Wi-Fi preview":"Enable Wi-Fi preview"}</button></>}
      <input aria-label="Table menu link" readOnly value={url} onFocus={e=>e.target.select()}/>
      <div className="op-row">
        <button className="op-primary" onClick={()=>openWeb(path)}>Open menu</button>
        <button onClick={()=>navigator.clipboard.writeText(url).then(()=>setCopied(true)).catch(()=>setError("Select and copy the link above."))}>{copied?"Copied":"Copy link"}</button>
        {!preview&&<button disabled={!code} onClick={()=>window.print()}>Print QR</button>}
      </div>
    </>}
    {error&&<p role="alert">{error}</p>}
  </div>
}

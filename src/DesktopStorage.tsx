import {useState} from 'react'
import {api,message,type Business} from './api'
import {HardDrive, Download, ArchiveRestore} from 'lucide-react'

export function DesktopStorage({b}:{b:Business}){
 const [busy,setBusy]=useState(false),[note,setNote]=useState(""),[error,setError]=useState("")
 async function run(action:"backup"|"restore"){
 setBusy(true);setNote("");setError("")
 try{
 const result=await api(action,{business_id:b.id})
 if(!result)return
 if(action==="restore"){window.location.reload();return}
 setNote("Encrypted backup saved to "+result.path)
 }catch(e){setError(message(e))}finally{setBusy(false)}
 }
 return <section className="panel"><HardDrive size={26}/><h2>{b.name}</h2>
 <p>Records and company settings are stored on this computer. Other computers and Windows accounts have separate data. The web portal manages your subscription, team and email.</p>
 <h3>Backup and recovery</h3>
 <p>Save an encrypted copy before changing your plan or restoring a previous version. A backup requires this Windows account and workspace to reopen. It cannot recover a lost Windows encryption key.</p>
 <div className="line"><button disabled={busy} onClick={()=>run("backup")}><Download size={18}/>Save backup</button><button className="plain" disabled={busy} onClick={()=>run("restore")}><ArchiveRestore size={18}/>Restore backup</button></div>
 {note&&<p role="status">{note}</p>}{error&&<p role="alert">{error}</p>}
 </section>
}

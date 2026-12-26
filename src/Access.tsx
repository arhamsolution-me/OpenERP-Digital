import {useEffect,useState} from "react";
import {UserPlus} from "lucide-react";
import {api,message,type Business} from "./api";
import {catalog} from "./catalog";
import {Popup} from "./Popup";
import "./access.css";

type Member={email:string;role:string;status:string;modules:string[]};
const staffLimits=["employees","attendance","payroll","expenses","accounting","automation"];
export default function Access({b}:{b:Business}){
 const [people,setPeople]=useState<Member[]>([]),[edit,setEdit]=useState<Member>(),[error,setError]=useState(""),[q,setQ]=useState(""),[busy,setBusy]=useState(false);
 const tools=catalog.filter(m=>b.modules.includes(m.id)&&!["email","ai","retail"].includes(m.id));
 const available=(role:string)=>tools.filter(m=>role!=="staff"||!staffLimits.includes(m.id));
 const load=()=>api("team_modules",{business_id:b.id}).then(setPeople);
 useEffect(()=>{load().catch(e=>setError(message(e)))},[b.id]);
 function open(m:Member){
   setError("");setEdit({...m,modules:available(m.role).filter(t=>m.modules.includes(t.id)).map(t=>t.id)});
 }
 function toggle(id:string){
   if(!edit)return;
   const next=new Set(edit.modules);
   function add(key:string){if(next.has(key))return;next.add(key);tools.find(m=>m.id===key)?.requires.forEach(add)}
   function drop(key:string){if(!next.delete(key))return;tools.filter(m=>m.requires.includes(key)).forEach(m=>drop(m.id))}
   if(next.has(id))drop(id);else add(id);
   setEdit({...edit,modules:[...next]});
 }
 async function save(remove=false){
   if(!edit||busy||(remove&&!confirm("Remove workspace access for "+edit.email+"?")))return;
   setBusy(true);setError("");
   try{
     await api("assign_modules",{business_id:b.id,...edit,role:remove?"remove":edit.role});
     await load();setEdit(undefined);
   }catch(e){setError(message(e))}finally{setBusy(false)}
 }
 const list=people.filter(m=>(m.email+" "+m.role).toLowerCase().includes(q.trim().toLowerCase()));
 return <section className="team-access">
   <div className="ta-tools"><input type="search" placeholder="Search email or role" aria-label="Search team" value={q} onChange={e=>setQ(e.target.value)}/>
   <button onClick={()=>open({email:"",role:"staff",modules:[],status:"new"})}><UserPlus size={16}/> Invite teammate</button></div>
   {error&&!edit&&<p role="alert">{error}</p>}
   <div className="ta-table"><table><thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Desktop modules</th><th>Access</th></tr></thead>
   <tbody>{list.map(m=><tr key={m.email}><td>{m.email}</td><td>{m.role}</td><td>{m.status}</td><td>{m.role==="owner"?"All":available(m.role).filter(t=>m.modules.includes(t.id)).map(t=>t.name).join(", ")}</td><td>{m.role==="owner"?"Full access":<button className="plain" onClick={()=>open(m)}>Edit</button>}</td></tr>)}</tbody></table></div>
   <small>Invited users join after signing in with their verified email.</small>
   {edit&&<Popup title={edit.status==="new"?"Invite teammate":"Edit access"} busy={busy} close={()=>{setEdit(undefined);setError("")}}>
   <form className="ta-form" onSubmit={e=>{e.preventDefault();void save()}}>
    <label>Email<input required type="email" readOnly={edit.status!=="new"} value={edit.email} onChange={e=>setEdit({...edit,email:e.target.value})}/></label>
    <label>Role<select value={edit.role} onChange={e=>open({...edit,role:e.target.value})}><option value="staff">Staff</option><option value="manager">Manager</option></select></label>
    <strong>Desktop modules · {edit.modules.length} selected</strong>
    <div className="ta-options">{available(edit.role).map(m=><button type="button" key={m.id} role="switch" aria-checked={edit.modules.includes(m.id)} onClick={()=>toggle(m.id)}>{m.name}<i/></button>)}</div>
    <small>Required modules switch on together. Turning one off also removes dependent modules.</small>
    {error&&<p role="alert">{error}</p>}
    <div className="ta-tools">{edit.status!=="new"&&<button type="button" className="plain" disabled={busy} onClick={()=>void save(true)}>Remove access</button>}<button disabled={busy||!edit.modules.length}>Save access</button></div>
   </form></Popup>}
 </section>
}

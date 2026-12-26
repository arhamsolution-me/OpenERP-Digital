import {useState,useRef} from "react";
import {ImagePlus,Trash2} from "lucide-react";
import "./Photo.css";

export type DishPhoto={src:string;revision:string;shared:boolean};

async function resize(file:File){
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>10*1024*1024)
    throw Error("Choose a JPG, PNG or WebP up to 10 MB.");
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement("canvas");
    const ctx=canvas.getContext("2d")!;
    for(const size of [640,480,320,200]){
      const scale=Math.min(1,size/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const src=canvas.toDataURL("image/webp",.8);
      if(src.startsWith("data:image/webp;base64,")&&src.length<=90000)return src;
    }
    throw Error("Choose a smaller photo.");
  }finally{bitmap.close()}
}

export function Photo({value,change,pending}:{value?:DishPhoto;change:(v?:DishPhoto)=>void;pending:(v:boolean)=>void}){
  const input=useRef<HTMLInputElement>(null);
  const [loading,setLoading]=useState(false),[error,setError]=useState("");
  async function choose(file:File){
    setLoading(true);pending(true);setError("");
    try{change({src:await resize(file),revision:crypto.randomUUID(),shared:false})}
    catch(e){setError(e instanceof DOMException?"Cannot read this image. Choose another photo.":(e as Error).message)}
    finally{setLoading(false);pending(false)}
  }
  return <div className="dish-photo">
    {value?<img src={value.src} alt="Dish preview"/>:<ImagePlus size={32}/>}
    <div><strong>Dish photo</strong>
      <input hidden ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Dish photo" onChange={e=>{
        const file=e.target.files?.[0];e.target.value="";if(file)void choose(file)
      }}/>
      <div className="op-row"><button type="button" disabled={loading} onClick={()=>input.current?.click()}>{loading?"Preparing…":value?"Replace photo":"Choose photo"}</button>
      {value&&<button type="button" disabled={loading} aria-label="Remove photo" onClick={()=>change()}><Trash2 size={16}/></button>}</div>
      <small>Saved on this computer · JPG, PNG or WebP up to 10 MB</small>
    </div>
    {value&&<label><input type="checkbox" disabled={loading} checked={value.shared} onChange={e=>change({...value,shared:e.target.checked})}/>Publish a compressed copy on the QR menu</label>}
    {error&&<p role="alert">{error}</p>}
  </div>
}

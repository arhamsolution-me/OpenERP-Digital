import {useEffect,useRef} from 'react'

type V = [number,number,number]
const axes:V[]=[[1,0,0],[0,1,0],[0,0,1]]
// Quarter turns of real layers. Reverse the scramble to recover the exact home pose.
const moves:V[]=[[1,1,1],[0,1,-1],[2,1,1],[1,-1,-1],[0,-1,1],[1,1,-1]]
const ease=(n:number)=>{const t=Math.min(1,Math.max(0,n));return t*t*(3-2*t)}
function rotate(v:V,k:number,a:number):V{
 const r:V=[...v], i=(k+1)%3,j=(k+2)%3
 r[i]=v[i]*Math.cos(a)-v[j]*Math.sin(a)
 r[j]=v[j]*Math.cos(a)+v[i]*Math.sin(a)
 return r
}
function project([x,y,z]:V):V{
 const d=.66*x+.7513*z
 return [.7513*x-.66*z,.37*d-.929*y,.929*d+.37*y]
}
// Cache the two glass finishes in each of four lighting orientations.
function makeFace(index:number){
 const m=Math.floor(index/4),gx=index&2?.41:-.41,gy=index&1?.41:-.41
 const tile=document.createElement('canvas')
 tile.width=tile.height=192
 const c=tile.getContext('2d')!
 c.setTransform(192,0,0,192,96,96)
   const g=c.createLinearGradient(-.48,-.48,.48,.48)
   const colors=m?['#fffac6','#bd8d34','#f0c963','#916023','#ffe99c']:['#178053','#033824','#005634','#01291d','#12bc72']
   colors.forEach((color,j)=>g.addColorStop([0,.16,.53,.82,1][j],color))
   c.beginPath();c.roundRect(-.49,-.49,.98,.98,.065)
   c.fillStyle=g;c.fill()
   c.strokeStyle=m?'#fff2b4':'#58bd83';c.lineWidth=.014;c.stroke()
   c.clip()
   // Place the transmitted light near the lowest corner even during a turn.
   const glow=c.createRadialGradient(gx,gy,0,gx,gy,.68)
   glow.addColorStop(0,m?'#ffffe9ed':'#60ffbd')
   glow.addColorStop(.28,m?'#fff6bd70':'#00ff9185')
   glow.addColorStop(1,'transparent')
   c.fillStyle=glow;c.fillRect(-.5,-.5,1,1)
   if(!m){
    c.strokeStyle='#58ffa368';c.lineWidth=.012;c.strokeRect(-.39,-.39,.78,.78)
   }
   const offset=.10*gx
   const shine=c.createLinearGradient(-.5+offset,-.18,.5+offset,.18)
   shine.addColorStop(0,'#ffffee00')
   shine.addColorStop(.36,'#ffffee00')
   shine.addColorStop(.54,m?'#fffddc66':'#c1ffdf25')
   shine.addColorStop(.58,m?'#fffddc38':'#c1ffdf0a')
   shine.addColorStop(1,'#ffffee00')
   c.fillStyle=shine;c.fillRect(-.5,-.5,1,1)
   c.strokeStyle=m?'#fff6bb52':'#60ffb638';c.lineWidth=.075;c.stroke()
   const edge=c.createLinearGradient(-.48,0,.48,0)
   edge.addColorStop(0,'#fff8c7');edge.addColorStop(.4,'#ffffff44');edge.addColorStop(1,'#ffffdc')
   c.strokeStyle=edge;c.lineWidth=.031;c.stroke()
   const glint=c.createRadialGradient(-gx,-gy,0,-gx,-gy,.23)
   glint.addColorStop(0,'#fffff6');glint.addColorStop(.27,'#ffe58a90');glint.addColorStop(1,'#ffe58a00')
   c.fillStyle=glint;c.fillRect(-gx-.23,-gy-.23,.46,.46)

 return tile
}
function draw(c:CanvasRenderingContext2D,seconds:number,faces:HTMLCanvasElement[]){
 const time=seconds%16
 const spread=1-ease(time/1.8)+ease((time-14)/2)
 const scramble=6-Math.min(6,Math.max(0,(time-2)/.78))+Math.min(6,Math.max(0,(time-9)/.78))
 const pieces=[]
 for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
  let pos:V=[x,y,z],basis=axes
  moves.forEach(([k,l,s],i)=>{
   if(scramble<=i||Math.round(pos[k])!==l)return
   const angle=s*Math.PI/2*ease(scramble-i)
   pos=rotate(pos,k,angle)
   basis=basis.map(v=>rotate(v,k,angle))
  })
  const gap=spread*(pos[1]>.9&&pos[2]<-.9?.49:.14)
  const [u,v,d]=project(pos.map(n=>n*(1+gap)) as V)
  const material=Math.abs(x)+Math.abs(y)+Math.abs(z)===1?1:0
  pieces.push({u,v,d,material,b:basis.map(project),home:[x,y,z],basis})
 }
 const scale=c.canvas.width/900
 c.setTransform(scale,0,0,scale,0,0)
 const turn=moves[Math.floor(scramble)]
 c.clearRect(0,0,900,900)
 c.save()
 c.translate(450,437)
 c.scale(146,146)
 for(const {u,v,b,material:m,home,basis} of pieces.sort((a,b)=>a.d-b.d)){
  b.forEach(([nx,ny,nz],i)=>{
   if(Math.abs(nz)<.01)return
   const [ax,ay]=b[(i+1)%3],[bx,by]=b[(i+2)%3],s=Math.sign(nz)
   // Only exterior faces and the exposed slice interface can be seen when assembled.
   if(!spread && home[i]!==s && (!turn || Math.abs(basis[i][turn[0]])<.999))return
   c.save()
   c.transform(ax,ay,bx,by,u+.49*s*nx,v+.49*s*ny)
   const index=m*4+(ay>=0?2:0)+(by>=0?1:0)
   c.drawImage(faces[index],-.5,-.5,1,1)
   // Crossfade the glint as a turning edge passes horizontal.
   const distance=Math.min(Math.abs(ay),Math.abs(by))
   if(distance<.15){
    c.globalAlpha=.5*(1-ease(distance/.15))
    c.drawImage(faces[index ^ (Math.abs(ay)<Math.abs(by)?2:1)],-.5,-.5,1,1)
   }
   c.restore()
  })
 }
 c.restore()

}
export function GlassCube(){
 const ref=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
  const el=ref.current!,ctx=el.getContext('2d')
  if(!ctx)return
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  const faces=Array.from({length:8},(_,i)=>makeFace(i))
  let id=0,t=0,last=0,visible=false
  function frame(now:number){
   if(last)t+=Math.min(50,now-last)/1000
   last=now
   draw(ctx!,t,faces)
   id=requestAnimationFrame(frame)
  }
  function sync(){
   cancelAnimationFrame(id)
   last=0
   if(motion.matches)draw(ctx!,8,faces)
   else if(visible)id=requestAnimationFrame(frame)
  }
  const resize=new ResizeObserver(()=>{
   const size=Math.min(900,Math.ceil(el.clientHeight*devicePixelRatio))
   if(size && size!==el.width){el.width=el.height=size; sync()}
  })
  resize.observe(el)
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()})
  observer.observe(el);motion.addEventListener('change',sync)
  return ()=>{resize.disconnect();observer.disconnect();cancelAnimationFrame(id);motion.removeEventListener('change',sync)}
 },[])
 return <div className="cube-stage" aria-hidden="true"><canvas width="900" height="900" ref={ref}/></div>
}

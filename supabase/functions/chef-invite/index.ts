import { env, serveUser, RequestError } from '../_shared/api.ts'
import nodemailer from 'npm:nodemailer@7.0.13'

serveUser(async ({body,user,db,scoped})=>{
  const workspace=body.workspace
  const email=typeof body.email==='string'?body.email.trim().toLowerCase():''
  if(typeof workspace!=='string'||!user.email_confirmed_at||email.length>254||
     !/^[a-z0-9._%+~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email))throw new RequestError('Use a valid email address.')
  const {data:b}=await scoped.rpc('desktop_entitlement',{workspace})
  if(b?.role!=='owner'||b.plan!=='business'||b.industry!=='Restaurant'||!b.modules.includes('kitchen'))
    throw new RequestError('Active restaurant owner required.',403)
  const {data:published}=await scoped.rpc('dining',{action:'published',p:{workspace}})
  if(!published)throw new RequestError('Publish the menu first.')
  const {data:available,error}=await db.rpc('chef_address_available',{address:email})
  if(error)throw new RequestError('Could not check the chef email.',503)
  if(!available)throw new RequestError('Use an email that is not registered or assigned.',409)
  const from=env('MAIL_FROM')
  const transport=nodemailer.createTransport({
    host:'smtp.gmail.com',port:465,secure:true,auth:{user:from,pass:env('MAIL_PASSWORD')},
    connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,
    disableFileAccess:true,disableUrlAccess:true
  })
  const password=crypto.randomUUID().replaceAll('-','')+'Az7!'
  try{
    const {data,error:problem}=await db.auth.admin.createUser({email,password,email_confirm:true,
      app_metadata:{chef_workspace:workspace,chef_owner:user.id}})
    if(problem||!data.user)throw new RequestError('Invitation unavailable. Check the email and invitation limit.',409)
    try{
      const result=await transport.sendMail({from:{name:'OpenERP Digital',address:from},
        to:{name:'',address:email},envelope:{from,to:[email]},subject:'OpenERP Digital kitchen access',
        text:['You have been invited to the kitchen in OpenERP Digital.','',
        'Open the desktop app and log in with this email.','Temporary password: '+password,
        'Set a new password to open Kitchen. Do not share this message.',
        'If you were not expecting this invitation, ignore it.'].join('\n')})
      if(!result.accepted.length)throw Error()
    }catch{
      throw new RequestError('Account created, but delivery was not confirmed. Ask the chef to use Forgot password.',502)
    }
    return {sent:true}
  }finally{transport.close()}
},true)

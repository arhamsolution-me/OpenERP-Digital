import { serveUser, RequestError } from '../_shared/api.ts'
import nodemailer from 'npm:nodemailer@7.0.13'

serveUser(async ({body, user, db, scoped}) => {
  const id = body.id
  if (typeof id !== 'string') throw new RequestError('Message required')
  const {data:row} = await scoped.from('mail').select('*')
    .eq('author',user.id).eq('id',id).eq('status','queued').single()
  if (!row) throw new RequestError('Message unavailable',404)
  const from = Deno.env.get('MAIL_FROM')
  const password = Deno.env.get('MAIL_PASSWORD')
  if (!from || !password) return {id,status:'queued'}
  const {data:role} = await scoped.rpc('business_role',{workspace:row.business_id})
  // Sandbox signups must never gain access to the shared sender.
  const {data:approved} = await scoped.rpc('can_send_external',{workspace:row.business_id})
  const allowed = user.email_confirmed_at && approved && role === 'owner'
  const {data:lock} = await db.from('mail').update({status:allowed?'sending':'failed'})
    .eq('id',id).eq('status','queued').select('id').maybeSingle()
  if (!lock) throw new RequestError('Already processing',409)
  if (!allowed) return {id,status:'failed',reason:'External email requires an approved workspace owner.'}
  let status='failed'
  const transport=nodemailer.createTransport({
    host:'smtp.gmail.com',port:465,secure:true,auth:{user:from,pass:password},
    connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,
    disableFileAccess:true,disableUrlAccess:true
  })
  try {
    await transport.sendMail({
      from:{name:'OpenERP Digital',address:from},
      to:{name:'',address:row.recipient},replyTo:user.email,
      envelope:{from,to:[row.recipient]},subject:row.subject,text:row.body
    })
    status='sent'
  } catch (err) {
    console.error('SMTP delivery failed',err instanceof Error ? err.name : 'SMTP')
  } finally {
    transport.close()
    const {error}=await db.from('mail').update({status}).eq('id',id)
    if(error) throw new Error('Could not update mail')
  }
  return {id,status}
})

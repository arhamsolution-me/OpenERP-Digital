import { scheduleChange } from './renewal.ts'
import { env, RequestError, serveUser } from '../_shared/api.ts'
import { stripe } from '../_shared/stripe.ts'

serveUser(async ({ user, body, db, scoped }) => {
  const { name, industry, modules, total, trial = false, business_id = null, details = {} } = body
  if (typeof trial !== 'boolean' ||
      (business_id !== null && (trial || typeof business_id !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(business_id)))) {
    throw new RequestError('Invalid checkout request.')
  }
  // serveUser validates the session, suspension state and any enrolled factors.
  // A new user can try the product before setting up a payment authenticator.
  if (!trial) {
    const { data: verified, error: verificationError } = await scoped.rpc('checkout_verified')
    if (verificationError || !verified) {
      throw new RequestError('Verify your authenticator before continuing to checkout.', 403)
    }
  }
  const term = (body.term ?? {plan:'business',unit:'month',count:1}) as {plan:string,unit:'month'|'year'|'once',count:number}
  if (!['business','personal'].includes(term.plan) || !['month','year','once'].includes(term.unit) || !Number.isSafeInteger(term.count)) throw new RequestError('Invalid billing cycle')
  if (term.unit==='once') {
    if (term.count!==1 || trial || business_id!==null || 'change_plan' in body || typeof total!=='number' || total<1)
      throw new RequestError('Mega is a one-time purchase for a new desktop workspace.')
    if (!Deno.env.get('STRIPE_WEBHOOK_SECRET') || !/^sk_(live|test)_/.test(env('STRIPE_SECRET_KEY')))
      throw new RequestError('One-time payments unavailable.',503)
  }
  if (typeof name !== 'string' || typeof industry !== 'string' ||
      !Array.isArray(modules) || !modules.every((m) => typeof m === 'string') ||
      (total !== undefined && !Number.isSafeInteger(total))) {
    throw new RequestError('Check your workspace details.')
  }
  if (modules.includes('ai')) throw new RequestError('AI is currently unavailable.', 409)
  if ('change_plan' in body) {
    if (term.unit==='once' || body.change_plan !== true || trial || !business_id || typeof total !== 'number')
      throw new RequestError('Check your requested plan.')
    return await scheduleChange(db, {
      buyer: user.id, workspace: business_id, selection: modules, cycle: term.unit,
      periods: term.count, expected: total, chosen_plan: term.plan,
    })
  }
  const { data: quote, error } = await db.rpc(term.unit==='once'?'begin_mega_checkout':'begin_checkout', {
    buyer: user.id,
    workspace_name: name.trim(),
    sector: industry.trim(),
    selection: modules,
    expected: total ?? null, chosen_plan:term.plan, details,
    ...(term.unit==='once'?{}:{cycle:term.unit,periods:term.count,starting_trial:trial,conversion:business_id}),
  })
  if (error?.code === 'P0001') throw new RequestError(error.message, 409)
  if (error || !quote) throw new Error('Checkout unavailable')
  if (trial) return quote

  if (quote.session_id) {
    const previous = await stripe.checkout.sessions.retrieve(quote.session_id)
    if (previous.mode !== (term.unit==='once'?'payment':'subscription')) throw new Error('Invalid payment mode')
    if (previous.status === 'open' && previous.url) return { url: previous.url }
    if (previous.status !== 'expired') {
      throw new RequestError('Payment is processing. Refresh your workspace shortly.', 409)
    }
  }

  const origin = new URL(env('APP_URL')).origin
  const session = await stripe.checkout.sessions.create({
    mode: term.unit==='once'?'payment':'subscription',
    payment_method_types: ['card'],
    client_reference_id: quote.id,
    ...(term.unit==='once'
      ? {metadata:{erp_mega_id:quote.id}}
      : {subscription_data: { metadata: { erp_quote_id: quote.id } }}),
    line_items: [{
      price_data: {
        currency: 'pkr',
        unit_amount: quote.due * 100,
        ...(term.unit==='once'?{}:{recurring:{interval:term.unit,interval_count:term.count}}),
        product_data: {
          name: quote.name + ' — ' + term.plan + (term.unit==='once'?' Mega (one-time)':''),
          description: quote.modules.join(', '),
        },
      },
      quantity: 1,
    }],
    success_url: origin + '/app?checkout=success',
    cancel_url: origin + (business_id ? '/app' : '/onboarding?checkout=cancelled'),
  }, { idempotencyKey: 'erp-checkout-' + quote.id + (quote.session_id ?? '') })
  const { data: bound, error: bindError } = await db.rpc('bind_checkout', {
    quote_id: quote.id, previous: quote.session_id, current_session_id: session.id,
  })
  if (!bound || bindError || !session.url) throw new RequestError('Check your workspace before retrying payment.', 409)
  return { url: session.url }
})

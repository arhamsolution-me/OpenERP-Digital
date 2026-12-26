import { env, privilegedClient } from '../_shared/api.ts'
import { cryptoProvider, stripe } from '../_shared/stripe.ts'

export async function handleWebhook(req: Request) {
  if (req.method !== 'POST') return new Response('Expected POST', { status: 405 })
  let event
  try {
    event = await stripe.webhooks.constructEventAsync(
      await req.text(), req.headers.get('stripe-signature') ?? '',
      env('STRIPE_WEBHOOK_SECRET'), undefined, cryptoProvider,
    )
  } catch {
    return new Response('Invalid signature', { status: 400 })
  }
  const ok = () => Response.json({ received: true })
  try {
    let id: string | null = null
    switch (event.type) {
      case 'checkout.session.async_payment_succeeded':
      case 'checkout.session.completed': {
        const session = event.data.object
        const mega = session.metadata?.erp_mega_id
        if (mega && session.mode==='payment') {
          if (session.payment_status!=='paid') return ok()
          if (session.client_reference_id!==mega || session.status!=='complete' || session.subscription ||
              !session.payment_intent || session.currency!=='pkr' || !session.amount_total ||
              session.amount_total<100 || session.amount_total%100!==0) throw new Error('Invalid one-time checkout')
          const {error} = await privilegedClient().rpc('activate_mega',{
            quote_id:mega, session_id:session.id, event_id:event.id, paid_total:session.amount_total/100,
          })
          if(error)throw new Error('One-time activation failed')
          return ok()
        }
        const subscription = event.data.object.subscription
        id = typeof subscription === 'string' ? subscription : subscription?.id ?? null
        break
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
      case 'customer.subscription.paused':
      case 'customer.subscription.resumed':
        id = event.data.object.id
        break
      case 'invoice.paid':
      case 'invoice.payment_failed': {
        const subscription = event.data.object.parent?.subscription_details?.subscription
        id = typeof subscription === 'string' ? subscription : subscription?.id ?? null
        break
      }
      default:
        return ok()
    }
    if (!id) return ok()
    // Events can be reordered. Use the current subscription and invoice state.
    const sub = await stripe.subscriptions.retrieve(id, { expand: ['latest_invoice'] })
    const quoteId = sub.metadata.erp_quote_id
    if (!quoteId) return ok()
    const invoice = sub.latest_invoice
    const item = sub.items.data[0]
    const cents = item?.price.unit_amount ?? 0
    const enabled = sub.status === 'active' && !sub.pause_collection &&
      sub.items.data.length === 1 && item.quantity === 1 &&
      item.price.currency === 'pkr' && ['week','month','year'].includes(item.price.recurring?.interval ?? '') &&
      cents > 0 && cents % 100 === 0 &&
      !!invoice && typeof invoice !== 'string' && invoice.status === 'paid' &&
      invoice.currency === 'pkr' && invoice.amount_paid === cents
    // A phase change can emit a subscription update before its invoice is
    // collected. Only admit the new price after the matching invoice is paid.
    const change = item?.price.metadata?.erp_change_id
    const line = invoice && typeof invoice !== 'string' ? invoice.lines?.data[0] : null
    const confirmed = !change || !!(line && line.pricing?.price_details?.price === item.price.id &&
      line.period.start === item.current_period_start)
    const { error } = await privilegedClient().rpc('sync_renewal', {
      change_id: change ?? null, period_start: line?.period.start ?? null,
      quote_id: quoteId, stripe_subscription: sub.id, event_id: event.id,
      event_time: event.created, paid_unit:item?.price.recurring?.interval, paid_count:item?.price.recurring?.interval_count, paid_monthly: enabled && confirmed ? cents / 100 : null, enabled: enabled && confirmed,
    })
    if (error) throw new Error('Sync failed')
    return ok()
  } catch {
    console.error('Subscription sync failed', event.id)
    return new Response('Retry later', { status: 500 })
  }
}


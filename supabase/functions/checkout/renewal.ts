import { RequestError } from '../_shared/api.ts'
import { stripe } from '../_shared/stripe.ts'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.95.3'

type Request = {
  buyer: string
  workspace: string
  selection: string[]
  chosen_plan: string
  cycle: 'month' | 'year'
  periods: number
  expected: number
}

// Only handle standard subscriptions created by this application. A schedule
// created outside OpenERP may contain discounts or future terms we must retain.
export async function scheduleChange(db: SupabaseClient, request: Request) {
  async function prepare(effective?: number) {
    const { data, error } = await db.rpc('prepare_renewal', { ...request, effective })
    if (error?.code === 'P0001') throw new RequestError(error.message, 409)
    if (!data || error) throw new Error('Plan validation failed')
    return data
  }

  const original = await prepare()
  const sub = await stripe.subscriptions.retrieve(original.subscription)
  const item = sub.items.data[0]
  if (
    sub.metadata.erp_quote_id !== original.quote_id || sub.status !== 'active' ||
    sub.pause_collection || sub.cancel_at || sub.cancel_at_period_end || sub.pending_update ||
    sub.items.data.length !== 1 || sub.items.has_more || item.quantity !== 1 ||
    item.price.currency !== 'pkr' || item.price.unit_amount !== original.current_amount * 100 ||
    item.price.recurring?.interval !== original.current_unit ||
    item.price.recurring?.interval_count !== original.current_count ||
    sub.collection_method !== 'charge_automatically' || sub.automatic_tax.enabled ||
    sub.default_tax_rates?.length || sub.discounts.length || item.discounts.length || item.tax_rates?.length
  ) throw new RequestError('This subscription needs a billing review before changing plans.', 409)

  const attached = typeof sub.schedule === 'string' ? sub.schedule : sub.schedule?.id
  let schedule = attached ? await stripe.subscriptionSchedules.retrieve(attached) : null
  if (schedule && schedule.metadata?.erp_quote_id !== original.quote_id && !original.change) {
    throw new RequestError('This subscription already has an external schedule.', 409)
  }

  const end = item.current_period_end
  const prepared = await prepare(end)
  const id = prepared.change.id
  async function confirm(scheduled: boolean) {
    const { data, error } = await db.rpc('confirm_renewal', {
      workspace: request.workspace, change_id: id, scheduled,
    })
    if (error) throw new RequestError('Refresh the dashboard and verify the plan change.', 409)
    return data
  }
  if (schedule?.metadata?.erp_change_id === id) return await confirm(true)
  try {
    if (!schedule || schedule.metadata?.erp_quote_id !== original.quote_id) {
      // from_subscription must be a separate API call. On a transport retry,
      // Stripe returns the previously created schedule for the same request.
      schedule = await stripe.subscriptionSchedules.create(
        { from_subscription: sub.id },
        { idempotencyKey: 'erp-attach-' + id },
      )
    }
    const current = schedule.current_phase
    if (!current || schedule.status !== 'active' || current.end_date !== end ||
      schedule.phases.some((phase) => phase.start_date >= end)) {
      throw new RequestError('The billing schedule changed. Please contact support.', 409)
    }
    const price = await stripe.prices.create({
      currency: 'pkr',
      unit_amount: request.expected * 100,
      recurring: { interval: request.cycle, interval_count: request.periods },
      product_data: { name: 'OpenERP Digital — ' + request.chosen_plan },
      metadata: { erp_change_id: id },
    }, { idempotencyKey: 'erp-price-' + id })
    const metadata = { erp_quote_id: original.quote_id, erp_change_id: id }
    await stripe.subscriptionSchedules.update(schedule.id, {
      end_behavior: 'release',
      proration_behavior: 'none',
      metadata,
      phases: [{
        items: [{ price: item.price.id, quantity: 1 }],
        start_date: current.start_date,
        end_date: end,
        proration_behavior: 'none',
      }, {
        items: [{ price: price.id, quantity: 1 }],
        start_date: end,
        duration: { interval: request.cycle, interval_count: request.periods },
        proration_behavior: 'none',
        metadata,
      }],
    }, { idempotencyKey: 'erp-schedule-' + id })
  } catch (error) {
    // Do not discard the reserved change if a timeout obscures the outcome.
    // A retry reuses the exact change ID and checks Stripe before any write.
    if (error instanceof RequestError || (error as {type?:string})?.type === 'StripeInvalidRequestError') {
      await confirm(false)
      if (error instanceof RequestError) throw error
      throw new RequestError('Stripe declined the schedule. Current access is unchanged. Contact billing support.', 409)
    }
    throw new RequestError('Refresh your dashboard, then retry the same change to confirm scheduling.', 503)
  }
  return await confirm(true)
}

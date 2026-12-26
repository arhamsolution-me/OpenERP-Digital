import { strict as assert } from 'node:assert'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.95.3'

// Mock Stripe at the HTTP boundary to verify Stripe SDK serialization too.
Deno.test('existing subscription is scheduled at renewal, and a retry never creates a second price or schedule', async () => {
  const previous = Deno.env.get('STRIPE_SECRET_KEY')
  const fetch = globalThis.fetch
  let scheduled = false, writes = 0, confirmations = 0
  const params = {
    buyer: 'owner', workspace: 'workspace', selection: ['employees'], chosen_plan: 'personal',
    cycle: 'year' as const, periods: 1, expected: 6480,
  }
  try {
    Deno.env.set('STRIPE_SECRET_KEY', 'sk_test_fixture')
    const { scheduleChange } = await import('../functions/checkout/renewal.ts')
    const db = {
      rpc: (name: string, args: Record<string, unknown>) => {
        if (name === 'prepare_renewal') {
          if (args.effective) assert.equal(args.effective, 200)
          return { data: {
            quote_id: 'quote_fixture', subscription: 'sub_fixture', current_amount: 600, current_unit: 'month', current_count: 1,
            change: scheduled || args.effective ? {id:'change_fixture'} : null,
          } }
        }
        assert.equal(name, 'confirm_renewal')
        assert.equal(args.scheduled, true)
        confirmations++
        return { data: {effective_at: 'time'} }
      },
    } as unknown as SupabaseClient
    globalThis.fetch = async (input, init) => {
      const r = new Request(input, init)
      const url = new URL(r.url)
      assert.equal(url.hostname, 'api.stripe.com')
      if (r.method === 'GET') {
        if (url.pathname === '/v1/subscriptions/sub_fixture') {
          return Response.json({
            id:'sub_fixture', metadata:{erp_quote_id:'quote_fixture'}, status:'active', collection_method:'charge_automatically',
            automatic_tax:{enabled:false}, discounts:[], schedule:scheduled?'sub_sched_fixture':null,
            items:{ data:[{quantity:1,price:{id:'price_fixture',currency:'pkr',unit_amount:60000,recurring:{interval:'month',interval_count:1}},
              discounts:[],current_period_end:200}]},
          })
        }
        assert.equal(url.pathname, '/v1/subscription_schedules/sub_sched_fixture')
        return Response.json({metadata:{erp_quote_id:'quote_fixture',erp_change_id:'change_fixture'}})
      }
      writes++
      assert.ok(r.headers.get('idempotency-key')?.endsWith('change_fixture'))
      const form = new URLSearchParams(await r.text())
      if (url.pathname === '/v1/subscription_schedules') {
        assert.equal(form.get('from_subscription'),'sub_fixture')
        return Response.json({id:'sub_sched_fixture', status:'active',current_phase:{start_date:100,end_date:200},phases:[{start_date:100}]})
      }
      if (url.pathname === '/v1/prices') {
        assert.equal(form.get('unit_amount'),'648000')
        assert.equal(form.get('recurring[interval]'),'year')
        assert.equal(form.get('metadata[erp_change_id]'),'change_fixture')
        return Response.json({id:'price_next'})
      }
      assert.equal(url.pathname, '/v1/subscription_schedules/sub_sched_fixture')
      assert.equal(form.get('proration_behavior'),'none')
      assert.equal(form.get('phases[0][end_date]'),'200')
      assert.equal(form.get('phases[0][items][0][price]'),'price_fixture')
      assert.equal(form.get('phases[1][start_date]'),'200')
      assert.equal(form.get('phases[1][items][0][price]'),'price_next')
      assert.equal(form.get('phases[1][duration][interval]'),'year')
      assert.equal(form.get('end_behavior'),'release')
      scheduled = true
      return Response.json({id:'sub_sched_fixture'})
    }
    await scheduleChange(db, params)
    await scheduleChange(db, params)
    assert.equal(writes, 3)
    assert.equal(confirmations, 2)
  } finally {
    globalThis.fetch = fetch
    if (previous === undefined) Deno.env.delete('STRIPE_SECRET_KEY')
    else Deno.env.set('STRIPE_SECRET_KEY', previous)
  }
})

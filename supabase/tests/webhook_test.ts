// Run the handler with Stripe's test signing helper and a fake HTTP transport.
// Deno test needs environment access only, never network permission.
import { strict as assert } from 'node:assert'

Deno.test('webhook verifies the signature and reads the paid subscription before granting access', async () => {
  const settings: Record<string, string> = {
    SUPABASE_URL: 'https://example.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    STRIPE_SECRET_KEY: 'sk_test_fixture',
    STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
  }
  const saved = new Map(Object.keys(settings).map((key) => [key, Deno.env.get(key)]))
  const original = globalThis.fetch
  const calls: Record<string, unknown>[] = []
  let paid = true, changed = false, matching = false
  try {
    for (const [key, value] of Object.entries(settings)) Deno.env.set(key, value)
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init)
      const url = new URL(request.url)
      if (url.host === 'api.stripe.com' && url.pathname === '/v1/subscriptions/sub_fixture') {
        return Response.json({
          id: 'sub_fixture',
          status: 'active',
          metadata: { erp_quote_id: 'quote_fixture' },
          items: { data: [{ quantity: 1, current_period_start: 80, price: {
            id: "price_current", metadata: changed ? {erp_change_id:"change_fixture"} : {},
            unit_amount: 50000, currency: 'pkr', recurring: { interval: 'month', interval_count: 1 },
          } }] },
          latest_invoice: { lines:{ data:[{pricing:{price_details:{price:matching?'price_current':'price_old'}},period:{start:80}}]}, currency: 'pkr', status: paid ? 'paid' : 'open', amount_paid: paid ? 50000 : 0 },
        })
      }
      assert.equal(request.url, 'https://example.invalid/rest/v1/rpc/sync_renewal')
      calls.push(await request.json())
      return new Response(null, { status: 204 })
    }
    const { stripe, cryptoProvider } = await import('../functions/_shared/stripe.ts')
    const { handleWebhook } = await import('../functions/stripe-webhook/handler.ts')
    const payload = JSON.stringify({
      id: 'evt_fixture', created: 100, type: 'checkout.session.completed',
      data: { object: { subscription: 'sub_fixture' } },
    })
    const signature = await stripe.webhooks.generateTestHeaderStringAsync({
      payload, secret: settings.STRIPE_WEBHOOK_SECRET, cryptoProvider,
    })
    const trigger = (body: string) => handleWebhook(new Request('https://example.invalid', {
      method: 'POST', headers: { 'stripe-signature': signature }, body,
    }))
    assert.equal((await trigger(payload + ' ')).status, 400)
    assert.equal(calls.length, 0)
    assert.equal((await trigger(payload)).status, 200)
    assert.equal(calls[0].enabled, true)
    assert.equal(calls[0].paid_monthly, 500)
    paid = false
    assert.equal((await trigger(payload)).status, 200)
    assert.equal(calls[1].enabled, false)
    changed = paid = true
    assert.equal((await trigger(payload)).status, 200)
    assert.equal(calls[2].enabled, false)
    matching = true
    assert.equal((await trigger(payload)).status, 200)
    assert.equal(calls[3].enabled, true)
    assert.equal(calls[3].change_id, "change_fixture")
    assert.equal(calls[3].period_start, 80)
  } finally {
    globalThis.fetch = original
    for (const [key, value] of saved) {
      if (value === undefined) Deno.env.delete(key)
      else Deno.env.set(key, value)
    }
  }
})

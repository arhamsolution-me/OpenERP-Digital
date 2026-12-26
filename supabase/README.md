# OpenERP Digital backend

## Staging setup

Use a new Supabase project. Keep email confirmation enabled because a verified address claims invitations. Configure the Auth site URL for your app origin and allow the exact `/app` redirect. Keep `erp_private` outside the exposed schemas.

1. Set the browser's `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to this project's public values. The frontend needs SPA fallback routing for `/app` and `/onboarding`.
2. From the repository root, link the intended staging project with the Supabase CLI, review `supabase db push --dry-run`, then apply `supabase db push`. The four migrations install the catalog, access policies, billing, metrics and record validation.
3. In the Supabase Edge Function secrets dashboard set `APP_URL` to the exact app origin (including scheme), `STRIPE_SECRET_KEY` to a **test** key and `STRIPE_WEBHOOK_SECRET` to the signing secret for the endpoint below. For AI, set `OPENAI_API_KEY` and optionally `OPENAI_MODEL`. The default is `gpt-4.1-mini`. Never put privileged keys in Vite. Edge runtime variables `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are required.
4. Deploy with `supabase functions deploy checkout`, `supabase functions deploy assistant` and `supabase functions deploy stripe-webhook --no-verify-jwt`. Only the Stripe endpoint permits requests without a Supabase token. It requires a valid Stripe signature.
5. Register the HTTPS endpoint `https://PROJECT_REF.supabase.co/functions/v1/stripe-webhook` in Stripe test mode. Use a Basil-compatible event format such as `2025-08-27.basil` with these events.

   - `checkout.session.completed`
   - `invoice.paid`, `invoice.payment_failed`
   - `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`

6. Register and verify the intended platform administrator. Use the trusted SQL editor once, replacing the UUID with the verified account ID. The first production signup has no special privileges.

```sql
insert into erp_private.admins(user_id)
select id from auth.users
where id = 'REPLACE_WITH_VERIFIED_ACCOUNT_UUID'::uuid
  and email_confirmed_at is not null;
```

## Functional checks

- Verify the account, build a workspace and complete a Stripe **test** checkout. Confirm exactly one business appears after webhook delivery. Replaying the event must leave the business count unchanged. Test cancellation and renewal before considering live payments.
- Confirm the merchant account can accept recurring PKR card payments for your location and price range. Each workspace has one subscription. Only a paid, active monthly subscription matching the quote enables access. This release assumes the full quoted amount, without discounts, prorations or additional tax lines. Existing subscriptions keep their agreed price. Cancellation and billing changes need operator handling through Stripe.
- Invite a verified test teammate by email and have them sign in. An invitation expires after seven days and no outbound invitation email is sent. Staff cannot delete or see employee, attendance, payroll, expense, AI or automation records. Managers can change records, while only owners assign roles. A platform admin can see workspace metadata and manage prices without direct access to unrelated company records.
- The assistant sends the user's question and aggregate figures to the configured model. Warn users against entering secrets. It cannot edit records. The per-workspace cap is 100 requests per rolling 24 hours. Automation alerts run within the open app.
- Stock calculations rely on the order or purchase document. A refund preserves actual ingredient consumption. Reprinting a receipt makes no stock or payment changes. Recording a POS receipt does not charge a card.

## Local verification

Use an isolated local database. Run `psql -v ON_ERROR_STOP=1 -f supabase/tests/platform.sql` against a development Supabase instance after migrations. This fixture uses test users, role changes and a final rollback.

For the offline webhook test, use Deno 2 from a directory outside the frontend npm workspace, supplying the full file path if needed.

```sh
deno test --no-config --node-modules-dir=none --no-lock --allow-env supabase/tests/webhook_test.ts
deno check --no-config --node-modules-dir=none --no-lock supabase/functions/checkout/index.ts supabase/functions/stripe-webhook/index.ts supabase/functions/assistant/index.ts
```

The offline webhook test uses generated fixture signatures and mocked HTTP. It never makes a charge. Before production, perform a real staging deployment and test email confirmation, Stripe test webhook delivery, account recovery, model access, backup restore and permission boundaries. This schema has no end-to-end encrypted vault, branch-specific roles or automatic reconciliation of missed webhooks.

See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [function authorization](https://supabase.com/docs/guides/functions/auth), [Stripe webhook signatures](https://docs.stripe.com/webhooks/signature) and [subscription events](https://docs.stripe.com/billing/subscriptions/webhooks).

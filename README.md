# OpenERP Digital

English modular ERP by Devnexes Digital Solutions. See [Supabase setup](supabase/README.md) and [longer-term roadmap](ERP-PLAN.md).

## Connected development

Run npm ci and npm run dev with Node 22.17 or later. Configure the project URL and anon key in .env.staging.local. Development uses Supabase. Only automated tests use an isolated in-memory database.

1. Choose a template on Pricing or start with Create account.
2. Register, name the business and adjust modules. Required modules lock until you remove the features that require them.
3. Review monthly pricing in PKR and choose Simulate payment. No money changes hands.
4. Open Team access to add staff or managers. Share the signup link manually. Platform admin lists businesses, modules, registered users and prices for new subscriptions.
5. For restaurants, create menu items and stock, map recipes, then open Orders & POS. Prepare an order in Kitchen display and record payment in Billing.

## Verification and scope

Run npm test with Playwright Chromium or Edge installed for an in-memory test on port 5179. Run npm run build for type checking and production compilation. Provide the two public Supabase variables at build time for deployed registration and workspace access.

The 22 modules cover sales, stock, finance, people, clients, education and tools. Automation checks low stock, tuition and project deadlines in the open workspace. Local assistant responses use rule-based summaries. The Supabase assistant requires a provider key and uses aggregate metrics. Verify payment webhooks, account redirects, access controls and provider behavior in staging before production.

Changing existing paid subscriptions, proration, custom roles, branch access, advanced accounting, provider-backed external messaging, end-to-end encrypted storage and additional industry templates remain future work.

## OpenERP Digital staging

Run npm run staging for the new Supabase project koslcdoqbnojavhoyhdu. Local configuration is in the ignored .env.staging.local file. The SQL migrations through 20261223001300 were applied to the staging database. Do not replay them. Reconcile CLI migration history before using db push. Checkout, Stripe webhook, assistant and send-mail functions are deployed. Checkout uses the Stripe sandbox. Supabase Auth and the send-mail function use Gmail SMTP. A platform administrator with verified MFA can grant or revoke outbound delivery under Platform admin > Businesses. Team inbox delivery works independently of SMTP. Google OAuth requires its own client credentials.

The Pricing page provides estimates. Business owners review and select modules during onboarding before checkout. To add a basic record module in Supabase, insert a public.modules row with a unique lowercase ID, name, category, description, integer price in PKR, requires array and optional fields JSON such as [{"key":"serial","label":"Serial number"}]. Name and Notes are included. Refresh the application to load the catalog. Workflow-specific behavior and sensitive permissions still require implementation and tests.


## Backup and capacity

Run ./Backup.ps1 from this Windows profile to create a timestamped PostgreSQL 17 custom archive in %LOCALAPPDATA%/NthBusinessSuite/Backups. It uses this machine's ignored .local/connect.ps1 and DPAPI-protected password for the new project. It checks the archive by reading all SQL through pg_restore. These files contain sensitive data. Protect the folder and keep encrypted offsite copies. No retention job is enabled.

The archive covers public and erp_private only. Supabase Auth identities, uploaded objects and Edge secrets need separate recovery procedures. Restore into an isolated compatible project with matching Auth IDs before relying on it. Never restore over the live project for a test.

Record pages use indexed cursors. The browser still aggregates all pages. Large installations require server-side summaries, bounded per-screen queries and representative concurrency and recovery tests.


Run npm run test:modules for the browser walkthrough of all 22 modules. The Supabase staging test uses temporary fixtures and a staging service-role key held only in the shell. It checks MFA, tenant access, session revocation, mail, and recovery tokens. It can create and expire a Stripe test checkout without submitting payment.

The loopback simulator uses an HttpOnly SameSite=Strict cookie. The Supabase SPA keeps tokens in tab-scoped storage. Production hosting should use the supplied HTTPS security headers. Supabase validates sessions and MFA on REST requests, and requires verified authenticator MFA before issuing a checkout session.


## Windows workspaces

New customers register, select modules and manage subscriptions on the web. Download the Windows x64 installer from the workspace dashboard. Sign in to the desktop app with the same account. Refresh the app after a plan change.

Supabase holds accounts, membership, workspace name, industry, module entitlements and billing. Team management and email use the web. Windows stores operational record payloads in encrypted form in a workspace SQLite database under the app's user data directory. Identifiers and indexing metadata remain local. Login and entitlement checks require a connection, including when using the local database. No multi-PC sync is provided. Use a single Windows profile per dataset.

Owners can use Local data to export a backup before changing records or reinstalling. Keep a separate copy. Restore requires the same workspace and Windows encryption credentials. A lost Windows profile can make even an exported backup unusable. The Supabase backup cannot restore desktop records.

### Packaging

Run npm ci and npm run test:store, then npm run desktop:build on Windows with the staging Vite configuration. Set ERP_WEB_ORIGIN to the hosted HTTPS portal origin before packaging for other machines. It defaults to http://127.0.0.1:5182 for local testing. Serve public/downloads/OpenERP-Digital-Setup.exe at the matching path on the portal. Build the website after packaging to include the installer. The installer is unsigned and must be signed before general distribution. No automatic publishing or updates are enabled.

## Retail desktop workflow

Choose the Retail industry with all five bundled modules (Menu & products, Orders & POS, Billing & receipts, Inventory and Purchasing). Owners and managers see the integrated Retail screens in the desktop application. Staff retain the existing role-limited module screens. Custom industry selections keep the standard screens.

1. Use General info to create suppliers and customer accounts. A positive opening balance means a receivable. A negative balance means a payable. A zero credit limit leaves credit uncapped.
2. Under Inventory, create products with codes, units, opening stock, reorder levels and selling prices. Purchases can include multiple products. Paid amounts are allocated in line order. Ordered stock becomes available on receipt. Return items against a received line.
3. In Sale, scan products or load a quotation. Check per-unit and invoice discounts. Split divides a payment into cash and card. Credit sales require a customer. Record later collections against the customer ledger. Sales returns use paid invoices.
4. Use Accounts for vouchers, expenses and drawer reconciliation. Daily closing is a snapshot and does not lock subsequent transactions. Claims are tracked separately and do not post payments. Reports include estimates using available item costs.

Run node scripts/test-retail.cjs and node src/retail/Sales.test.mjs to test the local storage rules and browser checkout. These tests use temporary records. The retail workspace does not import existing ST business data or connect to the ST backend.

### Retail tabs and controls

Open General Info → Company Info for local business details. Define provinces, areas and party types before assigning them under Party / Vendor. A vendor can be selected on a purchase, a customer on a sale. Open the row action menu to jump to the party ledger.

Under Inventory, define units and category relationships before adding products in Product Info. Use Purchase to post multiple stock lines. Optional price updates are committed with the purchase. Use a return to correct received quantities. A payment voucher reversal creates a linked opposite posting and preserves the original.

In Sale, F1 searches products, F2 starts a fresh bill and Ctrl+S submits. An estimate can be loaded into a sale. Use Accounts for cash receipts, cash payments, statements and the vouchers register.

The workspace owner can customize print headings, A4 and thermal layouts, auto-print and display size under Settings & Preferences. Printing goes through the Windows print dialog. The optional six-digit screen PIN applies to the running app session and requires internet for unlock. Closing the app clears it. Supabase sign-in remains required on the next launch.

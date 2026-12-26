# Local verification

Run ./scripts/Benchmark.ps1 under PowerShell 7 with PostgreSQL 17 tools on PATH. The initial application dump from this workstation is the default. Supply -Backup with an equivalent trusted initial catalog dump if needed. The script creates a disposable password-protected PostgreSQL instance on loopback, restores the public and erp_private schemas into it, mocks Auth, skips original ownership and grants, strips the Supabase-specific pg_attver setting, and checks application row access as an authenticated owner.

The measured local PostgreSQL 17.11 run restored 20 modules. It then generated one million synthetic CRM records, split 900,000 and 100,000 across two tenants. Owner isolation assertions passed. Total table and index size was 542 MB. The first 500-row read took 82.336 ms. A deep cursor filtered out 806,040 rows and took 329.469 ms. Adding an explicit created_at upper bound reduced the deep read to 78.338 ms. These are single local SQL measurements. Bulk seeding bypasses triggers. No production writes, concurrent tests, Auth restore or full application performance are covered.

## Scheduled backups

On this Windows profile, ./scripts/ScheduledBackup.ps1 -Install registers an interactive Windows task at 02:30 local time with missed-run catch-up. It runs only under the signed-in owner profile with access to the existing DPAPI secret, stable script paths, pg_dump, pg_restore and the database. Its wrapper invokes Backup.ps1 for the new project, checks the SHA-256 result, logs each attempt and rotates only its own checksummed archives after 30 successful snapshots. Logs and dumps are in %LOCALAPPDATA%/NthBusinessSuite/Backups. The first on-demand scheduled run completed successfully. Keep this folder private. Offsite copies, Auth and files require separate backup arrangements.

## Application

Run node scripts/all-modules.mjs with Playwright Chromium or Edge. This suite uses a disposable in-memory development database, loopback-only browser requests and simulated payment.

[CmdletBinding()]
param([string]$Backup = "$env:LOCALAPPDATA/NthBusinessSuite/Backups/nth-20261224-032715.dump")
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/..").Path
$work=Join-Path $root ('.local\bench-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$cluster=Join-Path $work 'cluster'
$port=Get-Random -Minimum 51000 -Maximum 64000
$oldPass=$env:PGPASSWORD
$env:PGPASSWORD=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:PGPASSWORD | Set-Content "$work/password" -Encoding ascii
function Run-LocalSql([string]$sql) {
  $sql | psql -X -w -h 127.0.0.1 -p $port -U postgres -d postgres -v ON_ERROR_STOP=1
  if ($LASTEXITCODE) {throw 'Local verification SQL failed'}
}
$started=$false
try {
  initdb -U postgres -A scram-sha-256 --pwfile="$work/password" --locale=C -E UTF8 -D $cluster | Out-Null
  if ($LASTEXITCODE) {throw 'Could not initialize local cluster'}
  Remove-Item -LiteralPath "$work/password"
  pg_ctl -D $cluster -l "$work/pg.log" -o "-h 127.0.0.1 -p $port -c shared_buffers=128MB -c max_wal_size=2GB" -w start
  if ($LASTEXITCODE) {throw 'Could not start local cluster'}
  $started=$true
  Run-LocalSql @'
create role authenticated;
create role anon;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key, email text, created_at timestamptz default now(),email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon,service_role;
drop schema public;
'@
  pg_restore --no-owner --no-acl -f "$work/restore.sql" $Backup
  if ($LASTEXITCODE){throw 'Archive restore failed. This test requires an empty-business baseline and mocked Auth identities.'}
  # Supabase column tracking option is unavailable in upstream PostgreSQL.
  Run-LocalSql ((Get-Content "$work/restore.sql" -Raw) -replace '(?m)^ALTER TABLE ONLY .* SET \(pg_attver=\d+\);\r?$','') | Out-Null
  Run-LocalSql @'
select count(*) as restored_modules from public.modules;
do $$begin
if (select count(*) from public.modules)<20 or exists(select from public.businesses) then raise exception 'Use a clean baseline containing the initial catalog and no customer data'; end if;
end$$;
grant usage on schema public to authenticated;
grant select on public.records,public.businesses to authenticated;
'@
  Run-LocalSql (Get-Content "$PSScriptRoot/bench.sql" -Raw)
} finally {
  $env:PGPASSWORD=$oldPass
  if ($started) {pg_ctl -D $cluster -m fast -w stop; if($LASTEXITCODE){throw 'Local cluster failed to stop'}}
  $actual=(Resolve-Path -LiteralPath $work).Path
  if ($actual -eq $work -and $actual.StartsWith((Join-Path $root '.local\bench-')) -and (Split-Path $actual -Leaf) -match '^bench-[0-9a-f]{32}$'){
    Remove-Item -LiteralPath $actual -Recurse -Force
  }
}



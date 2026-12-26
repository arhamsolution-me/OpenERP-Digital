$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/..").Path
$work=Join-Path $root ('.local\permissions-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$cluster=Join-Path $work 'cluster'
$port=Get-Random -Minimum 51000 -Maximum 64000
$oldOptions=$env:PGOPTIONS; $oldPass=$env:PGPASSWORD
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
create role authenticator; create role authenticated;
create role anon;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key,email text,created_at timestamptz default now(),last_sign_in_at timestamptz,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text);
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz default now());
create table auth.mfa_factors(id uuid primary key default gen_random_uuid(),user_id uuid,status text,factor_type text);
create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
grant usage on schema auth to authenticated,anon,service_role;
'@
  $env:PGOPTIONS='-c client_min_messages=warning'
  $files=Get-ChildItem "$root/supabase/migrations/*.sql"|Sort-Object Name
  $migration=($files|ForEach-Object {Get-Content -Raw $_.FullName}) -join "`n"
  Run-LocalSql $migration | Out-Null
  Write-Output "Loaded $($files.Count) local migrations."
  Run-LocalSql "insert into auth.users(id,email,email_confirmed_at) select gen_random_uuid(),'qa'||i||'@example.test',now() from generate_series(1,4) i; insert into erp_private.admins(user_id) select id from auth.users where email='qa4@example.test';" | Out-Null
  $failed=@()
  foreach($file in @('supabase/tests/admin_insights.sql','scripts/session-policy-test.sql','supabase/tests/admin_access.sql','scripts/offers-test.sql','scripts/access-test.sql','scripts/admin-read-test.sql','scripts/dining-test.sql','supabase/tests/platform_management.sql','supabase/tests/archive_account.sql','supabase/tests/desktop_plans.sql','supabase/tests/trials.sql')){
    try {
      $sql=Get-Content -Raw "$root/$file"
      if($file -eq 'scripts/access-test.sql'){$sql="begin;`n$sql`nrollback;"}
      Run-LocalSql $sql | Out-Null
      Write-Output "PASS $file"
    }catch{$failed+=$file;Write-Output "FAIL $file"}
  }
  if($failed.Count){throw "Failed checks: $failed"}
}finally{
  if($started){pg_ctl -D $cluster -m fast -w stop |Out-Null}
  $env:PGPASSWORD=$oldPass
  $env:PGOPTIONS=$oldOptions
  $full=(Resolve-Path -LiteralPath $work).Path
  if((Split-Path $full -Parent) -eq (Join-Path $root '.local') -and (Split-Path $full -Leaf) -match '^permissions-[a-f0-9]{32}$' -and !(Test-Path "$cluster/postmaster.pid")){Remove-Item -LiteralPath $full -Recurse -Force}
}





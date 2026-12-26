$ErrorActionPreference='Stop'
. "$PSScriptRoot/.local/connect.ps1"
$dir=Join-Path $env:LOCALAPPDATA 'NthBusinessSuite/Backups'
New-Item -ItemType Directory -Force $dir | Out-Null
$file=Join-Path $dir ("nth-"+(Get-Date -Format yyyyMMdd-HHmmss)+".dump")
$partial="$file.partial"
try {
pg_dump -w -Fc -n public -n erp_private --no-owner -f $partial
if($LASTEXITCODE){throw 'Backup failed'}
pg_restore -f NUL $partial
if($LASTEXITCODE){throw 'Archive read failed'}
Move-Item -LiteralPath $partial -Destination $file
Get-FileHash $file | Select-Object Path,Hash
}finally{Remove-Item -LiteralPath $partial -ErrorAction SilentlyContinue; Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}

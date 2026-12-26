[CmdletBinding()]
param([switch]$Install)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/..").Path
$identity=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$task='Nth Business Suite - Daily backup'
if($Install){
 $engine=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
 $action=New-ScheduledTaskAction -Execute $engine -WorkingDirectory $root -Argument ('-NoProfile -NonInteractive -File "'+$PSCommandPath+'"')
 $settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
 $trigger=New-ScheduledTaskTrigger -Daily -At '02:30'
 $principal=New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
 Register-ScheduledTask -TaskName $task -Description 'Back up Nth Business Suite public and erp_private schemas on this PC. Retain 30 verified scheduled archives.' -Action $action -Trigger $trigger -Settings $settings -Principal $principal
 return
}
$dir=Join-Path $env:LOCALAPPDATA 'NthBusinessSuite/Backups'
New-Item -ItemType Directory -Force $dir | Out-Null
$log=Join-Path $dir 'scheduled.log'
try{
 if(!(Select-String -LiteralPath "$root/.local/connect.ps1" -Pattern "^\`$env:PGUSER='postgres\.koslcdoqbnojavhoyhdu'$" -Quiet)){throw 'Unexpected project'}
 Add-Content -LiteralPath $log -Value ("{0:o} started" -f (Get-Date))
 $backup=& "$root/Backup.ps1"
 $item=Get-Item -LiteralPath $backup.Path
 if($item.DirectoryName -ne $dir -or $item.Name -notmatch '^nth-\d{8}-\d{6}\.dump$' -or (Get-FileHash -LiteralPath $item.FullName).Hash -ne $backup.Hash){throw 'Unexpected file or checksum'}
 Set-Content -LiteralPath ($item.FullName+'.scheduled.sha256') -Value $backup.Hash
 Add-Content -LiteralPath $log -Value ("{0:o} verified {1} {2} bytes {3}" -f (Get-Date),$item.Name,$item.Length,$backup.Hash)
 # Rotate only archives written by this task. Leave manual snapshots untouched.
 $markers=Get-ChildItem -LiteralPath $dir -File -Filter '*.scheduled.sha256' | Where-Object {$_.Name -match '^nth-\d{8}-\d{6}\.dump\.scheduled\.sha256$' -and !$_.LinkType} | Sort-Object Name -Descending
 foreach($marker in ($markers | Select-Object -Skip 30)){
   $archive=Join-Path $dir ($marker.Name -replace '\.scheduled\.sha256$','')
   if((Test-Path -LiteralPath $archive -PathType Leaf) -and !(Get-Item -LiteralPath $archive).LinkType -and (Get-FileHash -LiteralPath $archive).Hash -eq (Get-Content -LiteralPath $marker.FullName -Raw).Trim()){
     Remove-Item -LiteralPath $archive
     Remove-Item -LiteralPath $marker.FullName
   }
 }
} catch {
 Add-Content -LiteralPath $log -Value ("{0:o} failed at line {1} ({2})" -f (Get-Date),$_.InvocationInfo.ScriptLineNumber,$_.Exception.GetType().Name)
 exit 1
}

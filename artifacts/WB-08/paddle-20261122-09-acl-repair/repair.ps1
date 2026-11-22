$r=[ordered]@{status='FAIL';utc=[DateTime]::UtcNow.ToString('o');install=$install;expectedOwner=$account}
$step='context'
try {
 $r.network=Assert-OfflineIdle
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 if(!([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'REPAIR_NOT_ELEVATED'}
 if(([Security.Principal.NTAccount]::new($account)).Translate([Security.Principal.SecurityIdentifier]).Value -cne $sid){throw 'SID_IDENTITY'}
 $item=Get-Item -LiteralPath $install -Force
 if(!$item.PSIsContainer -or $item.FullName -cne $install){throw 'INSTALL_ROOT'}
 $ancestor=$item
 while($ancestor){
  if($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'INSTALL_REPARSE'}
  $ancestor=$ancestor.Parent
 }
 $step='before'
 $r.before=Get-ReleasePins
 $r.beforeOwner=(Get-Acl -LiteralPath $install).Owner
 $r.parentBeforeOwner=(Get-Acl -LiteralPath $item.Parent.FullName).Owner
 $walk=[Collections.Generic.Stack[string]]::new()
 $walk.Push($install);$r.entries=1
 while($walk.Count){
  foreach($path in [IO.Directory]::EnumerateFileSystemEntries($walk.Pop())){
   $attributes=[IO.File]::GetAttributes($path)
   if($attributes -band [IO.FileAttributes]::ReparsePoint){throw 'INSTALL_REPARSE'}
   if($attributes -band [IO.FileAttributes]::Directory){$walk.Push($path)}
   $r.entries++
  }
 }
 $step='set-owner'
 $timer=[Diagnostics.Stopwatch]::StartNew()
 $command=Join-Path $env:SystemRoot 'System32\icacls.exe'
 & $command $install /setowner ('*'+$sid) /T /L /Q | Out-Null
 $r.ownerChange=[ordered]@{exitCode=$LASTEXITCODE;elapsedMs=$timer.ElapsedMilliseconds}
 if($LASTEXITCODE -ne 0){throw 'SET_OWNER_FAILED'}
 $step='after'
 $r.afterOwner=(Get-Acl -LiteralPath $install).Owner
 $r.parentAfterOwner=(Get-Acl -LiteralPath $item.Parent.FullName).Owner
 if($r.afterOwner -cne $account -or $r.parentAfterOwner -cne $r.parentBeforeOwner){throw 'OWNER_BINDING'}
 $r.after=Get-ReleasePins
 $r.status='PASS'
}catch{
 $r.failure=[ordered]@{stage=$step;code=$_.FullyQualifiedErrorId;type=$_.Exception.GetType().Name}
}
Write-Receipt $r

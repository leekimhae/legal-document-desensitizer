param([string]$Library,[string]$SpecPath,[string]$Mode='synthetic')
$ErrorActionPreference='Stop'
. $Library
$spec=Get-Content -LiteralPath $SpecPath -Raw -Encoding UTF8|ConvertFrom-Json
$script:queries=0;$script:rootsHeld=$false;$script:rootsReleased=$false;$script:rootBinding=$null;$script:heldChecks=0
$provider=@{
 BindRoots={param($Roots)$script:rootsHeld=$true;[pscustomobject]@{roots=@($Roots)}}
 ReleaseRoots={param($Binding)$script:rootsHeld=$false;$script:rootsReleased=$true}
 GetUserSid={if(!$script:rootsHeld){throw 'SYNTHETIC_ROOT_NOT_HELD'};'S-1-5-21-1-2-3-1001'}
 ProfileRegistered={param($Sid,$ExpectedUserSid)$false}
 ProbePath={param($Path,$Binding)$script:queries++;if(!$script:rootsHeld){throw 'SYNTHETIC_ROOT_NOT_HELD'};if($Mode -eq 'unknown'){return $null};if($Mode -eq 'denied'){throw 'SYNTHETIC_ACCESS_DENIED'};return $false}
 ReadAcl={param($Path,$Binding)@{identity='12345678:0000000000000001';sddl='O:SYG:SYD:PAI(A;;FA;;;SY)'}}
}
function Test-BindingClosed {
 if($null -eq $script:rootBinding){return $false}
 try{$null=$script:rootBinding.Probe($script:boundProbe);return $false}catch{return $_.Exception.Message.Contains('B09_ROOT_UNBOUND')}
}
try{
 if($Mode -like 'native*'){
  $provider=New-B09WindowsProvider
  $spec.accountSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $script:boundProbe=$spec.roots[0]+'\missing-bound-child'
  $script:nativeBind=$provider.BindRoots;$script:nativeRelease=$provider.ReleaseRoots
  $provider.BindRoots={param($Roots)$script:rootBinding=& $script:nativeBind $Roots;$script:rootBinding}
  $provider.ReleaseRoots={param($Binding)& $script:nativeRelease $Binding;$script:rootsReleased=$true}
  if($Mode -eq 'native-wrong-sid'){$spec.accountSid='S-1-5-21-1-2-3-9999'}
  if($Mode -eq 'native-final-mismatch'){[B09PinnedStateV4]::CheckFinalPath($spec.aclPaths[0],($spec.aclPaths[0]+'-foreign'),0)}
  if($Mode -eq 'native-missing-root'){$spec.roots+=@($spec.roots[0]+'\missing-frozen-root')}
  if($Mode -eq 'native-file-root'){$spec.roots+=@($SpecPath)}
  if($Mode -in @('native-missing-drive','native-unbound-probe')){
   $mounted=@([Environment]::GetLogicalDrives());$drive=$null
   foreach($letter in [char[]]'ZYXWVUTSRQPONMLKJIHGFED'){$candidate=[string]$letter+':\';if($candidate -notin $mounted){$drive=$candidate;break}}
   if(!$drive){throw 'NO_UNMOUNTED_DRIVE_FOR_TEST'}
   $script:unmountedProbe=$drive+'B09-Synthetic\profile'
   if($Mode -eq 'native-missing-drive'){
    # Replace the entire synthetic plan: failure occurs on its FIRST root/drive,
    # with no earlier frozen root admitted, not merely on an unused extra root.
    $oldRoot=ConvertTo-Json -InputObject $spec.roots[0] -Compress
    $newRoot=ConvertTo-Json -InputObject ($drive+'B09-Synthetic') -Compress
    $json=ConvertTo-Json -InputObject $spec -Depth 40 -Compress
    $spec=$json.Replace($oldRoot.Substring(1,$oldRoot.Length-2),$newRoot.Substring(1,$newRoot.Length-2))|ConvertFrom-Json
    $spec.jobs[0].profilePath=$script:unmountedProbe
   }
   else{$provider.ProfileRegistered={param($Sid,$ExpectedUserSid)$script:rootBinding.Probe($script:unmountedProbe)}}
  }
  if($Mode -eq 'native-no-binding'){$null=& $provider.ProbePath $spec.jobs[0].profilePath $null;throw 'UNBOUND_PROBE_ACCEPTED'}
  if($Mode -eq 'native-release'){
   $script:nativeUser=$provider.GetUserSid
   $provider.GetUserSid={if($script:rootBinding.Probe($script:boundProbe)){throw 'SYNTHETIC_CHILD_PRESENT'};$script:heldChecks++;& $script:nativeUser}
  }
  if($Mode -eq 'native-fail-release'){$provider.ProfileRegistered={param($Sid,$ExpectedUserSid)throw 'SYNTHETIC_NATIVE_PROFILE_FAILURE'}}
 }
 if($Mode -eq 'sid-mismatch'){$provider.GetUserSid={'S-1-5-21-1-2-3-9999'}}
 if($Mode -eq 'sid-drift'){$script:userQueries=0;$provider.GetUserSid={$script:userQueries++;if($script:userQueries -eq 1){'S-1-5-21-1-2-3-1001'}else{'S-1-5-21-1-2-3-9999'}}}
 if($Mode -eq 'spoof-time'){$null=Get-B09BoundSnapshot -Spec $spec -Provider $provider -Utc '2000-01-01T00:00:00Z';throw 'SPOOF_TIME_ACCEPTED'}
 $result=Get-B09BoundSnapshot -Spec $spec -Provider $provider
 [ordered]@{status='OBSERVED';snapshot=$result;queries=$script:queries;rootsReleased=$script:rootsReleased;bindingClosed=(Test-BindingClosed);heldChecks=$script:heldChecks}|ConvertTo-Json -Depth 15 -Compress
}catch{
 [ordered]@{status='FAILED';code=$_.Exception.Message;queries=$script:queries;rootsReleased=$script:rootsReleased;bindingClosed=(Test-BindingClosed)}|ConvertTo-Json -Compress
 exit 1
}

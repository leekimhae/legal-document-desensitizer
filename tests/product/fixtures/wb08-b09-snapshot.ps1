param([string]$Library,[string]$SpecPath,[string]$Mode='synthetic')
$ErrorActionPreference='Stop'
. $Library
$spec=Get-Content -LiteralPath $SpecPath -Raw -Encoding UTF8|ConvertFrom-Json
$script:queries=0
$provider=@{
 GetUserSid={'S-1-5-21-1-2-3-1001'}
 ProfileRegistered={param($Sid,$ExpectedUserSid)$false}
 ProbePath={param($Path)$script:queries++;if($Mode -eq 'unknown'){return $null};if($Mode -eq 'denied'){throw 'SYNTHETIC_ACCESS_DENIED'};return $false}
 ReadAcl={param($Path)@{identity='12345678:0000000000000001';sddl='O:SYG:SYD:PAI(A;;FA;;;SY)'}}
}
try{
 if($Mode -like 'native*'){
  $provider=New-B09WindowsProvider
  $spec.accountSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if($Mode -eq 'native-wrong-sid'){$spec.accountSid='S-1-5-21-1-2-3-9999'}
  if($Mode -eq 'native-final-mismatch'){[B09PinnedStateV2]::CheckFinalPath($spec.aclPaths[0],($spec.aclPaths[0]+'-foreign'),0)}
 }
 if($Mode -eq 'sid-mismatch'){$provider.GetUserSid={'S-1-5-21-1-2-3-9999'}}
 if($Mode -eq 'sid-drift'){$script:userQueries=0;$provider.GetUserSid={$script:userQueries++;if($script:userQueries -eq 1){'S-1-5-21-1-2-3-1001'}else{'S-1-5-21-1-2-3-9999'}}}
 if($Mode -eq 'spoof-time'){$null=Get-B09BoundSnapshot -Spec $spec -Provider $provider -Utc '2000-01-01T00:00:00Z';throw 'SPOOF_TIME_ACCEPTED'}
 $result=Get-B09BoundSnapshot -Spec $spec -Provider $provider
 [ordered]@{status='OBSERVED';snapshot=$result;queries=$script:queries}|ConvertTo-Json -Depth 15 -Compress
}catch{
 [ordered]@{status='FAILED';code=$_.Exception.Message;queries=$script:queries}|ConvertTo-Json -Compress
 exit 1
}

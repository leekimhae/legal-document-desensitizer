param([string]$Library,[string]$SpecPath,[string]$Mode='synthetic')
$ErrorActionPreference='Stop'
. $Library
$spec=Get-Content -LiteralPath $SpecPath -Raw -Encoding UTF8|ConvertFrom-Json
$script:queries=0
$provider=@{
 ValidateAncestors={param($Path)$script:queries++}
 ProfileRegistered={param($Sid)$false}
 ProbePath={param($Path)if($Mode -eq 'unknown'){return $null};if($Mode -eq 'denied'){throw 'SYNTHETIC_ACCESS_DENIED'};return $false}
 ReadAcl={param($Path)@{identity='12345678:0000000000000001';sddl='O:SYG:SYD:PAI(A;;FA;;;SY)'}}
}
try{
 if($Mode -eq 'native'){$provider=New-B09WindowsProvider}
 $result=Get-B09BoundSnapshot $spec $provider '2026-11-24T12:00:02Z'
 [ordered]@{status='OBSERVED';snapshot=$result;queries=$script:queries}|ConvertTo-Json -Depth 15 -Compress
}catch{
 [ordered]@{status='FAILED';code=$_.Exception.Message;queries=$script:queries}|ConvertTo-Json -Compress
 exit 1
}

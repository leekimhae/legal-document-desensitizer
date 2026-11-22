$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$install='C:\PaddleCandidate-09\CaseRedactor-Paddle'
$account='DESKTOP-NTBK127\小李'
$sid='S-1-5-21-2495684262-3924623351-999977332-1001'
$manifestSha='2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03'
$candidates=@('.','.runtime','.runtime\python','.runtime\python\python.exe','.runtime\markitdown-0.1.7',
 '.runtime\markitdown-0.1.7\markitdown\__init__.py',
 'python-core','python-core\desensitizer_core','python-core\desensitizer_core\sidecar_worker.py',
 'references','references\runtime','references\runtime\python-3.12.10-embed-amd64.files.json',
 'references\markitdown','references\markitdown\runtime-lock.json','out\native\SidecarHost.exe','便携清单.json')
$shaOf={param($p) (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
function Assert-OfflineIdle {
 $net=@(Get-NetAdapter|Select-Object Name,@{n='status';e={[string]$_.Status}})
 if(@($net|Where-Object Name -ceq 'Ethernet0').Count -ne 1 -or @($net|Where-Object status -cne 'Disconnected').Count){throw 'OFFLINE'}
 $active=@(Get-CimInstance Win32_Process | Where-Object {$_.ExecutablePath -match '(?i)^C:\\PaddleCandidate-[^\\]+\\'})
 if($active.Count){throw 'CANDIDATE_ACTIVE'}
 return ,$net
}
function Get-ReleasePins {
 if((& $shaOf (Join-Path $guest 'candidate.json')) -cne $candidateJsonSha){throw 'CANDIDATE_CONFIG'}
 $c=[IO.File]::ReadAllText((Join-Path $guest 'candidate.json'))|ConvertFrom-Json
 if($c.install -cne $install -or $c.pins.Count -ne 15 -or $c.payloadManifestSha256 -cne $manifestSha){throw 'CANDIDATE_BINDING'}
 $manifest=Join-Path $install '便携清单.json'
 if((& $shaOf $manifest) -cne $manifestSha){throw 'MANIFEST_SHA'}
 $pins=@(foreach($pin in $c.pins){
  $f=Get-Item -LiteralPath (Join-Path $install $pin.path) -Force
  if($f.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'PIN_REPARSE'}
  $sha=& $shaOf $f.FullName
  if($sha -cne $pin.sha256 -or $f.Length -ne $pin.bytes){throw 'FILE_PIN'}
  [ordered]@{path=$pin.path;bytes=$f.Length;sha256=$sha}
 })
 [ordered]@{manifestSha256=$manifestSha;pins=$pins}
}
function Write-Receipt($row) {
 [IO.File]::WriteAllText($receipt+'.partial',($row|ConvertTo-Json -Depth 18),[Text.UTF8Encoding]::new($false))
 [IO.File]::Move($receipt+'.partial',$receipt)
}

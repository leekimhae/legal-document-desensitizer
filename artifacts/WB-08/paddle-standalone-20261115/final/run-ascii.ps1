$ErrorActionPreference='Stop'
$root='C:\PaddleTest\ascii-model-path'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-standalone-20261115-ascii'
$failed=$true
function Status($stage,$details){
  [ordered]@{stage=$stage;time=(Get-Date -Format o);details=$details}|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $mirror 'test-status.json') -Encoding UTF8
}
try{
  if($env:COMPUTERNAME -cne 'DESKTOP-NTBK127'){throw 'WRONG_VM'}
  $prior=Get-Content -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results\paddle-standalone-20261115\test-status.json' -Raw|ConvertFrom-Json
  if($prior.stage -cne 'FAILED' -or $prior.details.message -cne 'OCR_EXIT_1'){throw 'INITIAL_FAILURE_NOT_BOUND'}
  if(Test-Path -LiteralPath (Join-Path $root 'ocr-started.json')){throw 'ALREADY_STARTED'}
  $models=Get-Content -LiteralPath 'C:\PaddleTest\models.json' -Raw -Encoding UTF8|ConvertFrom-Json
  if(Test-Path -LiteralPath 'C:\PaddleTest\models'){throw 'ASCII_MODEL_ROOT_EXISTS'}
  New-Item -ItemType Directory -Path 'C:\PaddleTest\models'|Out-Null
  foreach($model in $models){
    $source=$model.directory
    $target='C:\PaddleTest\models\'+$model.kind
    if(Test-Path -LiteralPath $target){throw 'ASCII_MODEL_TARGET_EXISTS'}
    Copy-Item -LiteralPath $source -Destination $target -Recurse
    foreach($entry in $model.files.PSObject.Properties){
      if((Get-FileHash -LiteralPath (Join-Path $target $entry.Name) -Algorithm SHA256).Hash.ToLowerInvariant() -cne $entry.Value){throw 'COPIED_MODEL_SHA'}
    }
    $model.directory=$target
  }
  $models|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $root 'models.json') -Encoding UTF8
  Status 'OCR_RUNNING' @{modelPath='C:\PaddleTest\models';originalsUnchanged=$true}
  $python='C:\PaddleTest\venv\Scripts\python.exe'
  $watch=[Diagnostics.Stopwatch]::StartNew()
  $env:PYTHONUTF8='1'
  $p=Start-Process -FilePath $python -ArgumentList @('-u','C:\PaddleTest\ascii-model-path\run_paddle.py') -RedirectStandardOutput (Join-Path $root 'ocr.log') -RedirectStandardError (Join-Path $root 'ocr.stderr.log') -WindowStyle Hidden -Wait -PassThru
  $watch.Stop()
  [ordered]@{processWallSeconds=$watch.Elapsed.TotalSeconds;exitCode=$p.ExitCode;executable=$python;arguments=@('-u','C:\PaddleTest\ascii-model-path\run_paddle.py');machine=$env:COMPUTERNAME;user=[Security.Principal.WindowsIdentity]::GetCurrent().Name}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $root 'process.json') -Encoding UTF8
  if($p.ExitCode -ne 0){throw ('OCR_EXIT_'+$p.ExitCode)}
  if(-not(Test-Path -LiteralPath (Join-Path $root 'ocr.json'))){throw 'OCR_RESULT_MISSING'}
  Status 'SUCCESS' @{exitCode=$p.ExitCode}
  $failed=$false
}catch{
  Status 'FAILED' @{message=$_.Exception.Message;stack=$_.ScriptStackTrace}
}finally{
  foreach($file in (Get-ChildItem -LiteralPath $root -File)){Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $mirror $file.Name)}
  Compress-Archive -Path (Join-Path $mirror '*') -DestinationPath (Join-Path $mirror 'evidence.zip')
}
if($failed){exit 1}

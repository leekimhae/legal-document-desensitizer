$ErrorActionPreference='Stop'
$root='C:\PaddleTest'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-standalone-20261115'
function Status($stage,$details){
  [ordered]@{stage=$stage;time=(Get-Date -Format o);details=$details}|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $mirror 'test-status.json') -Encoding UTF8
}
try{
  if($env:COMPUTERNAME -cne 'DESKTOP-NTBK127'){throw 'WRONG_VM'}
  $setup=Get-Content -LiteralPath (Join-Path $mirror 'setup-status.json') -Raw|ConvertFrom-Json
  if($setup.stage -cne 'READY'){throw 'SETUP_NOT_READY'}
  $python=Join-Path $root 'venv\Scripts\python.exe'
  Status 'PREPARING_MODELS' $null
  $p=Start-Process -FilePath $python -ArgumentList @('-u','C:\PaddleTest\prepare_models.py') -RedirectStandardOutput (Join-Path $root 'model-download.log') -RedirectStandardError (Join-Path $root 'model-download.stderr.log') -WindowStyle Hidden -Wait -PassThru
  if($p.ExitCode -ne 0){throw ('MODEL_PREPARATION_EXIT_'+$p.ExitCode)}
  Status 'OCR_RUNNING' @{python=$python}
  $watch=[Diagnostics.Stopwatch]::StartNew()
  $p=Start-Process -FilePath $python -ArgumentList @('-u','C:\PaddleTest\run_paddle.py') -RedirectStandardOutput (Join-Path $root 'ocr.log') -RedirectStandardError (Join-Path $root 'ocr.stderr.log') -WindowStyle Hidden -Wait -PassThru
  $watch.Stop()
  [ordered]@{processWallSeconds=$watch.Elapsed.TotalSeconds;exitCode=$p.ExitCode;executable=$python;arguments=@('-u','C:\PaddleTest\run_paddle.py');machine=$env:COMPUTERNAME;user=[Security.Principal.WindowsIdentity]::GetCurrent().Name}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $root 'process.json') -Encoding UTF8
  if($p.ExitCode -ne 0){throw ('OCR_EXIT_'+$p.ExitCode)}
  if(-not(Test-Path -LiteralPath (Join-Path $root 'ocr.json'))){throw 'OCR_RESULT_MISSING'}
  Status 'SUCCESS' @{exitCode=$p.ExitCode}
}catch{
  Status 'FAILED' @{message=$_.Exception.Message;stack=$_.ScriptStackTrace}
}finally{
  $names=@('ocr.json','ocr.partial.json','ocr-started.json','ocr.txt','ocr.log','ocr.stderr.log','process.json','page-1.png','page-2.png','models.json','model-download.log','model-download.stderr.log','setup.log','packages.txt','run_paddle.py','prepare_models.py','run.ps1')
  foreach($name in $names){$source=Join-Path $root $name;if(Test-Path -LiteralPath $source){Copy-Item -LiteralPath $source -Destination (Join-Path $mirror $name)}}
  Compress-Archive -Path (Join-Path $mirror '*') -DestinationPath (Join-Path $mirror 'evidence.zip')
}

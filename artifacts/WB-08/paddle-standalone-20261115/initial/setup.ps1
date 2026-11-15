$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$root='C:\PaddleTest'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-standalone-20261115'
if($env:COMPUTERNAME -cne 'DESKTOP-NTBK127'){throw 'WRONG_VM'}
if(Test-Path -LiteralPath $root){throw 'TEST_ROOT_ALREADY_EXISTS'}
New-Item -ItemType Directory -Path $root,$mirror | Out-Null
$log=Join-Path $root 'setup.log'
function Record($stage,$details){
  $r=[ordered]@{stage=$stage;time=(Get-Date -Format o);machine=$env:COMPUTERNAME;user=[Security.Principal.WindowsIdentity]::GetCurrent().Name;details=$details}
  $r|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $mirror 'setup-status.json') -Encoding UTF8
  Add-Content -LiteralPath $log -Value ($r|ConvertTo-Json -Depth 8 -Compress) -Encoding UTF8
}
try{
  Record 'DOWNLOADING_PYTHON' $null
  $installer=Join-Path $root 'python-3.10.11-amd64.exe'
  Invoke-WebRequest -UseBasicParsing -Uri 'https://www.python.org/ftp/python/3.10.11/python-3.10.11-amd64.exe' -OutFile $installer -TimeoutSec 120
  $sig=Get-AuthenticodeSignature -LiteralPath $installer
  if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Python Software Foundation'){throw 'PYTHON_INSTALLER_SIGNATURE'}
  Record 'INSTALLING_PYTHON' @{sha256=(Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash;signer=$sig.SignerCertificate.Subject}
  $p=Start-Process -FilePath $installer -ArgumentList @('/quiet','InstallAllUsers=0','TargetDir=C:\PaddleTest\Python310','PrependPath=0','Include_launcher=0','AssociateFiles=0','Shortcuts=0','Include_test=0','/log','C:\PaddleTest\python-install.log') -WindowStyle Hidden -Wait -PassThru
  if($p.ExitCode -ne 0){throw ('PYTHON_INSTALL_EXIT_'+$p.ExitCode)}
  $python=Join-Path $root 'Python310\python.exe'
  & $python -V >> $log 2>&1
  if($LASTEXITCODE -ne 0){throw 'PYTHON_VERSION_FAILED'}
  & $python -m venv (Join-Path $root 'venv') >> $log 2>&1
  if($LASTEXITCODE -ne 0){throw 'VENV_FAILED'}
  $python=Join-Path $root 'venv\Scripts\python.exe'
  Record 'INSTALLING_PACKAGES' $null
  & $python -m pip install --disable-pip-version-check 'numpy==1.26.4' 'opencv-python<4.12' 'opencv-contrib-python<4.12' 'paddlepaddle==2.6.2' 'paddleocr==2.8.1' PyMuPDF >> $log 2>&1
  if($LASTEXITCODE -ne 0){throw ('PIP_INSTALL_EXIT_'+$LASTEXITCODE)}
  & $python -m pip check >> $log 2>&1
  if($LASTEXITCODE -ne 0){throw 'PIP_CHECK_FAILED'}
  & $python -m pip freeze | Set-Content -LiteralPath (Join-Path $root 'packages.txt') -Encoding UTF8
  Record 'READY' @{python=$python}
}catch{
  Record 'FAILED' @{message=$_.Exception.Message;stack=$_.ScriptStackTrace}
  exit 1
}finally{
  Copy-Item -LiteralPath $log -Destination (Join-Path $mirror 'setup.log')
  if(Test-Path -LiteralPath (Join-Path $root 'packages.txt')){Copy-Item -LiteralPath (Join-Path $root 'packages.txt') -Destination (Join-Path $mirror 'packages.txt')}
}

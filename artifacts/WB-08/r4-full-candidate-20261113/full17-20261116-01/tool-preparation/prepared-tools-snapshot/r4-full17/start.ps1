. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'run-context.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'directory-identity.ps1'))))
$packagePath=Join-Path $Install 'package.json'
if((Get-FileHash -LiteralPath $packagePath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $R17Config.packageIdentitySha256){throw 'DELIVERED_PACKAGE_IDENTITY_SHA_DIFFERS'}
$packageIdentity=[IO.File]::ReadAllText($packagePath)|ConvertFrom-Json
foreach($field in @('name','version','productName','main')){if($packageIdentity.$field -cne $R17Config.packageIdentity.$field){throw ('DELIVERED_PACKAGE_IDENTITY_DIFFERS '+$field)}}
function Save-R17StartEvidence([string]$Name,$Data){
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Data|ConvertTo-Json -Depth 15))
 $stream=[IO.File]::Open((Join-Path $RunDir $Name),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
$digests=@(foreach($pin in $R17Config.digests.PSObject.Properties){
 $hash=(Get-FileHash -LiteralPath (Join-Path $Install $pin.Name) -Algorithm SHA256).Hash.ToLowerInvariant()
 if($hash -cne $pin.Value){throw ('DEPLOYED_VERSION_CHANGED '+$pin.Name)}
 [ordered]@{path=$pin.Name;sha256=$hash}
})
$exe=Join-Path $Install 'runtime\electron\electron.exe'
$windows=@(Get-Process -Name electron -ErrorAction SilentlyContinue|Where-Object {$_.Path -ieq $exe -and $_.MainWindowTitle})
if($windows.Count){throw 'EXISTING_PRODUCT_WINDOW_OBSERVE_WITHOUT_RELAUNCH'}
$frozen=@(Get-R17FrozenDirectories)
Save-R17StartEvidence 'frozen-directories-before.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');directories=$frozen;rule='No move, rename or archive of any release or case directory'})
$output=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) $R17Config.outputName
if(Test-Path -LiteralPath (Join-Path $output '正例\02_Agent脱敏材料')){throw 'ROUND13_PUBLISHED_CASE_ALREADY_EXISTS_OBSERVE_ONLY'}
[void][IO.Directory]::CreateDirectory($output)
$parents=@(foreach($name in @('正例','负例')){$path=Join-Path $output $name;[void][IO.Directory]::CreateDirectory($path);[ordered]@{path=$path;id=[R17DirectoryId]::Read($path)}})
$intent=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');run=$R17Config.run;entry=(Join-Path $Install 'start-portable.cmd');launcher=(Join-Path $env:SystemRoot 'System32\cmd.exe');parameters='/d /c start-portable.cmd';digests=$digests;outputRoot=$output;newParents=$parents;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;expectedApplicationName='法律文书脱敏助手'}
Save-R17StartEvidence 'product-launch.intent.json' $intent
foreach($name in @('ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','T011_SMOKE','NODE_OPTIONS','CASE_REDACTOR_INSTALL_ROOT')){[Environment]::SetEnvironmentVariable($name,$null,'Process')}
$p=Start-Process -FilePath "$env:SystemRoot\System32\cmd.exe" -WorkingDirectory $Install -ArgumentList '/d /c start-portable.cmd' -WindowStyle Hidden -RedirectStandardOutput (Join-Path $RunDir 'start.stdout.txt') -RedirectStandardError (Join-Path $RunDir 'start.stderr.txt') -PassThru
$timer=[Diagnostics.Stopwatch]::StartNew()
do{$windows=@(Get-Process -Name electron -ErrorAction SilentlyContinue|Where-Object {$_.Path -ieq $exe -and $_.MainWindowTitle});if($windows.Count){break};Start-Sleep -Milliseconds 350}while($timer.Elapsed.TotalSeconds -lt 30)
[ordered]@{intent=$intent;launcherPid=$p.Id;windows=@($windows|Select-Object Id,MainWindowTitle,SessionId,@{Name='startedUtc';Expression={$_.StartTime.ToUniversalTime().ToString('o')}});frozenDirectories=$frozen}

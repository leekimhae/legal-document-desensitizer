param([string]$Root,[string]$Task)
$ErrorActionPreference='Stop'
$utf8=[Text.UTF8Encoding]::new($false)
$config=[IO.File]::ReadAllText((Join-Path $Root 'runtime.json'),$utf8)|ConvertFrom-Json
function Save-New([string]$Name,[string]$Data) {
    $path=Join-Path $Root $Name
    $stream=[IO.File]::Open($path+'.partial','CreateNew','Write','None')
    try {$bytes=$utf8.GetBytes($Data);$stream.Write($bytes,0,$bytes.Length)} finally {$stream.Dispose()}
    [IO.File]::Move($path+'.partial',$path)
}
$row=[ordered]@{run='c01-b07-guest-v10-20261126';task=$Task;machine=$env:COMPUTERNAME;status='UNVERIFIED';startedUtc=[DateTime]::UtcNow.ToString('o');formalStarts=0}
$stage='CONTEXT'
try {
    $user=[Security.Principal.WindowsIdentity]::GetCurrent()
    $row.account=$user.Name
    $row.elevated=([Security.Principal.WindowsPrincipal]$user).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    $row.session=(Get-Process -Id $PID).SessionId
    $rid=@([regex]::Matches(((& (Join-Path $env:SystemRoot 'System32\whoami.exe') /groups /fo csv /nh) -join "`n"),'S-1-16-(\d+)')|
        ForEach-Object {[int]$_.Groups[1].Value}|Select-Object -Unique)
    if ($env:COMPUTERNAME -cne $config.machine -or $row.account -cne $config.account -or $row.elevated -or
        $row.session -ne $config.session -or $rid.Count -ne 1 -or $rid[0] -ne 8192) {throw 'ORDINARY_CONTEXT'}
    $row.integrityRid=$rid[0]
    $stage='FIXTURE'
    $fixtureDir=Join-Path $Root 'fixture'
    $pdf=Get-Item -LiteralPath (Join-Path $fixtureDir 'synthetic-small-scan.pdf')
    $pdfSha=(Get-FileHash -LiteralPath $pdf.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if (($pdf.Attributes-band[IO.FileAttributes]::ReparsePoint) -or $pdf.Length -ne 46383 -or
        $pdfSha -cne '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828') {throw 'FIXTURE_PDF_PIN'}
    $original='case.v10.'+[Guid]::NewGuid().ToString('N')+'@example.test'
    $safeV1='【合成复核邮箱'+(Get-Random -Minimum 100 -Maximum 200)+'】'
    $safeV2='【合成复核邮箱'+(Get-Random -Minimum 200 -Maximum 300)+'】'
    $fixture=[ordered]@{original=$original;safeV1=$safeV1;safeV2=$safeV2}
    Save-New 'fixture\fixture.json' ($fixture|ConvertTo-Json -Compress)
    Save-New 'fixture\single.txt' ($original+[Environment]::NewLine)
    $row.fixture=[ordered]@{fields=@($fixture.Keys);encoding='UTF-8';bom=$false;importCount=2;files=@()}
    foreach ($name in 'fixture.json','single.txt','synthetic-small-scan.pdf') {
        $file=Get-Item -LiteralPath (Join-Path $fixtureDir $name)
        if ($name -ne 'synthetic-small-scan.pdf') {
            $raw=[IO.File]::ReadAllBytes($file.FullName)
            if ($raw.Length -lt 3 -or ($raw[0] -eq 239 -and $raw[1] -eq 187 -and $raw[2] -eq 191)) {throw 'FIXTURE_ENCODING'}
        }
        $row.fixture.files+=@([ordered]@{name=$name;bytes=$file.Length;sha256=(Get-FileHash -LiteralPath $file.FullName).Hash.ToLowerInvariant()})
    }
    $stage='BOOTSTRAP'
    $binding=[IO.File]::ReadAllText((Join-Path $Root 'artifacts\WB-08\paddle-20261122-09\candidate.json'),$utf8)|ConvertFrom-Json
    $zip=Get-Item -LiteralPath $config.archive
    $sha=(Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if (($zip.Attributes-band[IO.FileAttributes]::ReparsePoint) -or $zip.Length-ne$binding.bytes -or
        $sha -cne '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30' -or $sha -cne $binding.sha256) {throw 'ZIP_BINDING'}
    $bootstrap=Join-Path $Root 'bootstrap'
    if(Test-Path -LiteralPath $bootstrap) {throw 'BOOTSTRAP_EXISTS'}
    $null=New-Item -ItemType Directory -Path $bootstrap
    & (Join-Path $env:SystemRoot 'System32\tar.exe') -xf $zip.FullName -C $bootstrap 'CaseRedactor-Paddle/runtime/electron'
    if($LASTEXITCODE-ne0) {throw 'BOOTSTRAP_UNPACK'}
    $row.electronVersion = [Diagnostics.FileVersionInfo]::GetVersionInfo($config.electron).ProductVersion
    if ($row.electronVersion -cne '44.1.1') { throw 'ELECTRON_VERSION' }
    $row.electronSha256=(Get-FileHash -LiteralPath $config.electron -Algorithm SHA256).Hash.ToLowerInvariant()
    $row.zip=[ordered]@{bytes=$zip.Length;sha256=$sha}
    $pin=@($binding.pins|Where-Object path -ceq 'runtime/electron/electron.exe')
    if ($pin.Count -ne 1 -or $row.electronSha256 -cne $pin[0].sha256 -or
        (Get-Item -LiteralPath $config.electron).Length -ne $pin[0].bytes) {throw 'ELECTRON_PIN'}
    $row.electronBytes=$pin[0].bytes
    $stage='FIXTURE_VALIDATOR'
    $validatorHash=(Get-FileHash -LiteralPath $config.fixtureValidator -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($validatorHash -cne $config.fixtureValidatorSha256) {throw 'FIXTURE_VALIDATOR_PIN'}
    $info=[Diagnostics.ProcessStartInfo]::new()
    $info.FileName=$config.electron
    $info.Arguments='"'+$config.fixtureValidator+'" "'+(Join-Path $fixtureDir 'fixture.json')+'"'
    $info.WorkingDirectory=$Root
    $info.EnvironmentVariables['ELECTRON_RUN_AS_NODE']='1'
    $info.EnvironmentVariables.Remove('NODE_OPTIONS')
    $info.UseShellExecute=$false
    $info.CreateNoWindow=$true
    $info.RedirectStandardOutput=$true
    $info.RedirectStandardError=$true
    $validator=[Diagnostics.Process]::Start($info)
    try {
        $out=$validator.StandardOutput.ReadToEndAsync()
        $err=$validator.StandardError.ReadToEndAsync()
        if (!$validator.WaitForExit(900000)) { $validator.Kill(); $validator.WaitForExit(); throw 'FIXTURE_VALIDATOR_TIMEOUT' }
        if ($validator.ExitCode -ne 0 -or $out.GetAwaiter().GetResult() -or $err.GetAwaiter().GetResult()) {throw 'FIXTURE_VALIDATOR_FAILED'}
        $row.fixtureValidator=[ordered]@{status='PASS';sha256=$validatorHash;exitCode=$validator.ExitCode;
            checkedUtc=[DateTime]::UtcNow.ToString('o')}
    } finally {$validator.Dispose()}
    $stage='AUTOMATED_RUN'
    $row.formalStarts=1
    $row.command='run.mjs --run (signal mode); non-invasive DOM UI driver; loopback Main inspector'
    $info=[Diagnostics.ProcessStartInfo]::new()
    $info.FileName=$config.electron
    $info.Arguments='"'+(Join-Path $Root 'ui-driver.mjs')+'"'
    $info.WorkingDirectory=$Root
    $info.EnvironmentVariables['ELECTRON_RUN_AS_NODE']='1'
    $info.EnvironmentVariables.Remove('NODE_OPTIONS')
    $info.UseShellExecute=$false
    $info.CreateNoWindow=$true
    $process=[Diagnostics.Process]::Start($info)
    try {$process.WaitForExit();$row.driverExitCode=$process.ExitCode} finally {$process.Dispose()}
    $row.files=[ordered]@{}
    foreach($name in 'result.json','stderr.log','exit-code.txt'){
        $file=Get-Item -LiteralPath (Join-Path $Root $name)
        $row.files[$name]=[ordered]@{bytes=$file.Length;sha256=(Get-FileHash -LiteralPath $file.FullName).Hash.ToLowerInvariant()}
    }
    $row.probeExitCode=[int][IO.File]::ReadAllText((Join-Path $Root 'exit-code.txt'),$utf8).Trim()
    $row.status='OBSERVED'
} catch {
    $row.stage=$stage
    $msg=$_.Exception.Message
    $row.code=if($msg -cmatch '^[A-Z][A-Z0-9_]+$'){$msg}else{$_.Exception.GetType().Name}
    $row.line=$_.InvocationInfo.ScriptLineNumber
} finally {
    $row.finishedUtc=[DateTime]::UtcNow.ToString('o')
    Save-New 'ordinary-result.json' ($row|ConvertTo-Json -Depth 10)
}
if ($row.status -cne 'OBSERVED') {exit 1}

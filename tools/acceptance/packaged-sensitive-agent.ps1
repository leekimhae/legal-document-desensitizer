[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$PackageRoot,[Parameter(Mandatory=$true)][string]$OwnedRoot)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
[Console]::InputEncoding=New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
$qaRepo=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$owned=[IO.Path]::GetFullPath($OwnedRoot)
if ((Split-Path $owned -Leaf) -notmatch '^wb04a-packaged-ui-[A-Za-z0-9]+$' -or
    (Split-Path $owned -Parent) -ne [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')) {throw 'Owned QA root required'}
$package=[IO.Path]::GetFullPath($PackageRoot)
if (-not $package.StartsWith($owned+'\package\',[StringComparison]::OrdinalIgnoreCase)) {throw 'Package outside owned root'}
Add-Type -Path (Join-Path $qaRepo 'tools/windows/AppContainerHarness.cs')
$flags=[Reflection.BindingFlags]'NonPublic,Static'
function Invoke-Qa([string]$method,[object[]]$arguments){
    $info=[T011.AppContainerHarness].GetMethod($method,$flags)
    $parameters=$info.GetParameters();$nativeArgs=[object[]]::new($arguments.Length)
    for($i=0;$i -lt $arguments.Length;$i++){$nativeArgs[$i]=[System.Management.Automation.LanguagePrimitives]::ConvertTo($arguments[$i],$parameters[$i].ParameterType)}
    return $info.Invoke($null,$nativeArgs)
}
$name='WB04B-'+[guid]::NewGuid().ToString('N');$sid=$null;$leases=[Collections.Generic.List[object]]::new()
try{
    $sid=Invoke-Qa 'CreateUniqueProfile' @($name)
    $python=Join-Path $package '.runtime/python'
    $probe=Join-Path $PSScriptRoot 'packaged-sensitive-agent-probe.py'
    $leases.Add((Invoke-Qa 'GrantReadExecute' @($python,$sid)))
    $leases.Add((Invoke-Qa 'GrantReadExecute' @($probe,$sid)))
    [Console]::WriteLine((@{ok=$true;sid=$sid.Value}|ConvertTo-Json -Compress))
    while($null -ne ($line=[Console]::ReadLine())){
        $request=$line|ConvertFrom-Json
        if($request.op -eq 'close'){break}
        if($request.op -ne 'probe'){throw 'Unexpected QA operation'}
        $paths=@($request.paths|ForEach-Object{[IO.Path]::GetFullPath([string]$_)})
        if($paths.Length -ne 2){throw 'Two probe paths required'}
        foreach($path in $paths){if(-not $path.StartsWith($owned+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Probe outside owned root'}}
        $arguments=[string[]](@('-I','-S','-B',$probe)+$paths)
        $profile=Invoke-Qa 'GetProfileDirectory' @($sid)
        $process=Invoke-Qa 'LaunchAppContainer' @((Join-Path $python 'python.exe'),$arguments,$profile,$sid)
        if($process.ExitCode -ne 0 -or $process.Stderr.Length -ne 0){throw 'Actual AppContainer probe failed'}
        [Console]::WriteLine((@{ok=$true;exitCode=$process.ExitCode;result=($process.Stdout|ConvertFrom-Json)}|ConvertTo-Json -Compress))
    }
}finally{
    $cleanupFailures=[Collections.Generic.List[string]]::new()
    foreach($lease in $leases){try{$lease.Dispose();if(-not $lease.GetType().GetMethod('IsRestored',[Reflection.BindingFlags]'NonPublic,Instance').Invoke($lease,@())){throw 'QA runtime ACL restore failed'}}catch{$cleanupFailures.Add($_.Exception.Message)}}
    if($null -ne $sid){try{Invoke-Qa 'DeleteProfile' @($name)|Out-Null;if(Invoke-Qa 'ProfileStillExists' @($name)){throw 'QA profile remains'}}catch{$cleanupFailures.Add($_.Exception.Message)}}
    if($cleanupFailures.Count -gt 0){throw ($cleanupFailures -join '; ')}
}

& {
param([Parameter(Mandatory)][string]$EvidencePath,[Parameter(Mandatory)][string]$PinsBase64)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
function Get-Environment {
    [pscustomobject]@{
        adapters=@(Get-NetAdapter|Sort-Object Name|ForEach-Object{[pscustomobject]@{name=$_.Name;status=$_.Status.ToString()}})
        processes=@(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath -like 'C:\PaddleCandidate-05\CaseRedactor-Paddle\*' -or $_.Name -in @('electron.exe','法律文书脱敏助手.exe','CaseRedactor.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|ForEach-Object{[pscustomobject]@{pid=$_.ProcessId;name=$_.Name;path=$_.ExecutablePath;session=$_.SessionId}})
    }
}
$record=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');inspectionOnly=$true;productStarted=$false;businessCalls=0;businessRunCreated=$false;outputCreated=$false;success=$false}
try {
    $self=Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
    $record.context=[pscustomobject]@{machine=$env:COMPUTERNAME;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);session=(Get-Process -Id $PID).SessionId;executablePath=$self.ExecutablePath;commandLine=$self.CommandLine;psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();policyList=@(Get-ExecutionPolicy -List|ForEach-Object{[pscustomobject]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}});processPolicy=$env:PSExecutionPolicyPreference}
    $record.environmentBefore=Get-Environment
    if($record.context.machine -cne 'DESKTOP-NTBK127' -or $record.context.identity -cne 'DESKTOP-NTBK127\小李' -or $record.context.elevated -or $record.context.session -ne 1){throw 'ORDINARY_CONTEXT_DIFFERS'}
    if($record.environmentBefore.processes.Count -ne 0 -or @($record.environmentBefore.adapters|Where-Object status -ne 'Disconnected').Count -ne 0){throw 'ENVIRONMENT_NOT_IDLE_AND_DISCONNECTED'}
    Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class R14ReadOnlyPath {
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string p,uint a,uint s,IntPtr q,uint c,uint f,IntPtr t);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandle(SafeFileHandle h,StringBuilder p,uint n,uint f);
 public static string Read(string p){using(var h=CreateFile(p,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)){if(h.IsInvalid)throw new System.ComponentModel.Win32Exception();var b=new StringBuilder(32768);var n=GetFinalPathNameByHandle(h,b,32768,0);if(n==0||n>=32768)throw new System.ComponentModel.Win32Exception();return b.ToString();}}
}
'@
    function Get-ReadOnlyPath([string]$Path,[string]$Kind){
        $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
        [pscustomobject]@{kind=$Kind;path=$item.FullName;finalPath=[R14ReadOnlyPath]::Read($item.FullName);isDirectory=$item.PSIsContainer;reparse=!!($item.Attributes-band[IO.FileAttributes]::ReparsePoint)}
    }
    $desktop=[Environment]::GetFolderPath('DesktopDirectory')
    $caseParent=Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces'
    $install='C:\PaddleCandidate-05\CaseRedactor-Paddle'
    $bundle='C:\WB08独立验收-R4-20261113\WB08终测-20261112'
    $output=Join-Path $desktop 'WB08虚拟机输出-R4-20261113-第14次'
    $record.desktop=Get-ReadOnlyPath $desktop 'desktop'
    $record.caseParent=Get-ReadOnlyPath $caseParent 'workspace-parent'
    $record.install=Get-ReadOnlyPath $install 'install'
    $record.bundle=Get-ReadOnlyPath $bundle 'source-bundle'
    $record.newOutput=[pscustomobject]@{path=$output;exists=(Test-Path -LiteralPath $output)}
    $record.businessRun=[pscustomobject]@{path='C:\Users\Public\Documents\WB08-Acceptance\results\full14-20261116-01';exists=(Test-Path -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results\full14-20261116-01')}
    $cases=@(Get-ChildItem -LiteralPath $caseParent -Directory|Where-Object Name -match '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'|Sort-Object Name|ForEach-Object{Get-ReadOnlyPath $_.FullName 'existing-case'})
    $publish=@(foreach($parent in @(Get-ChildItem -LiteralPath $desktop -Directory|Where-Object Name -like 'WB08虚拟机输出-R4-20261113*'|Sort-Object Name)){
        Get-ReadOnlyPath $parent.FullName 'existing-output'
        foreach($name in @('正例','负例')){
            $child=Join-Path $parent.FullName $name
            if(Test-Path -LiteralPath $child -PathType Container){Get-ReadOnlyPath $child 'existing-publish-parent';$agent=Join-Path $child '02_Agent脱敏材料';if(Test-Path -LiteralPath $agent -PathType Container){Get-ReadOnlyPath $agent 'existing-publish-root'}}
        }
    })
    $record.existingCases=$cases
    $record.existingPublishDirectories=$publish
    $pins=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($PinsBase64))|ConvertFrom-Json
    $record.reference=[pscustomobject]@{run=$pins.run;packageSha256=$pins.packageSha256;source='latest R13 preflight-binding.json criticalPins'}
    $record.criticalPins=@(foreach($pin in $pins.criticalPins){$file=Join-Path $install $pin.path;$info=Get-Item -LiteralPath $file -Force;$actual=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant();[pscustomobject]@{path=$pin.path;bytes=$info.Length;expectedBytes=$pin.bytes;sha256=$actual;expectedSha256=$pin.sha256;matches=($info.Length-eq$pin.bytes-and$actual-ceq$pin.sha256)}})
    if($record.newOutput.exists -or $record.businessRun.exists){throw 'NEW_R14_PATH_ALREADY_EXISTS'}
    if(@($record.criticalPins|Where-Object{-not$_.matches}).Count -ne 0){throw 'C5_R13_CRITICAL_PINS_DIFFER'}
    if(@(@($record.desktop,$record.caseParent,$record.install,$record.bundle)+$cases+$publish|Where-Object reparse).Count-ne0){throw 'PATH_REPARSE_REQUIRES_REVIEW'}
    $record.success=$true
} catch {
    $record.error=[ordered]@{message=$_.Exception.Message;type=$_.Exception.GetType().FullName;id=$_.FullyQualifiedErrorId;position=$_.InvocationInfo.PositionMessage;stack=$_.ScriptStackTrace}
} finally {
    $record.environmentAfter=Get-Environment
    $record.finished=[DateTime]::UtcNow.ToString('o')
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 18))
    $stream=[IO.File]::Open($EvidencePath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}

} -EvidencePath 'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-execution-20261116\7feffa14-bae8-4c9c-b2be-3f3a37e716df-r14-readonly-context.json' -PinsBase64 'eyJydW4iOiJmdWxsMTMtMjAyNjExMTUtMDEiLCJwYWNrYWdlU2hhMjU2IjoiMDVjNzE2YzljZTc4Mjg2MjAzYzc2M2ExNTc2ZTkwNTE5NDNhOTMzZTMzYmUyMzhmNzExODFlYzc0NzUwYzE0NyIsImNyaXRpY2FsUGlucyI6W3sicGF0aCI6Im91dC9tYWluL2luZGV4LmpzIiwic2hhMjU2IjoiMDBiNDAyMmUyMzk1NGI3NWI5MDMxOTM3MTJhZTFhNDY0ZGYwMjFmYTkxZTgzZmYyMzJjNzBiMDM1NTExM2U0MSIsImJ5dGVzIjo2MDIzMjl9LHsicGF0aCI6Im91dC9uYXRpdmUvTWluZXJ1SG9zdC5leGUiLCJzaGEyNTYiOiI5ZjZmZmEwM2YxZTRjZGY0YjgyZjBhYmE0YmVmM2Q2ZmQ5M2VkMzczMThjMWM4ZmI4MzBmNTcyYjYyN2ExMjJmIiwiYnl0ZXMiOjcxNjgwfSx7InBhdGgiOiJvdXQvbmF0aXZlL1NpZGVjYXJIb3N0LmV4ZSIsInNoYTI1NiI6IjY1ZWRlZmI5ZWE4YmE3NDQwNWE0MDdjYzI2ZTMwN2U2NGJjMzk0OTc5OTYwMzc3ZDA0NGY5MmFkYmFkMjNiOTEiLCJieXRlcyI6ODM5Njh9LHsicGF0aCI6Im91dC9wcmVsb2FkL2luZGV4LmpzIiwic2hhMjU2IjoiMjg4YTkzMzBlMDllZmMyNTQ2MDZiMDkyZjAwMjQwZjhjYzA1YTMwZGUzNmY1YjE4NTVmM2NkYWU1YWUyMTNhNSIsImJ5dGVzIjo1NTA1MDZ9LHsicGF0aCI6InBhY2thZ2UuanNvbiIsInNoYTI1NiI6IjBkZDFiMDMyOGQzZmM4ZDdkOGQzMTI1MTQ4NGRlNzdiZjBiYThjOWRlMDgwMmEyZGRjY2Y5YmU5YjRkMDRmNzUiLCJieXRlcyI6MTgzfV19'

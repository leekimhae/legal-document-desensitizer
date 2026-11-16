& {
param(
    [Parameter(Mandatory)][string]$GuestRoot,
    [Parameter(Mandatory)][string]$Label,
    [Parameter(Mandatory)][string]$BootstrapBase64
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Write-NewJson([string]$Path, $Value) {
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($Value | ConvertTo-Json -Depth 24))
    $stream = [IO.File]::Open($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
    try { $stream.Write($bytes, 0, $bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
}
function Get-Context {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $PID"
    $policy = @(Get-ExecutionPolicy -List | ForEach-Object { [pscustomobject]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()} })
    [pscustomobject][ordered]@{
        identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
        elevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
        session = (Get-Process -Id $PID).SessionId
        pid = $PID
        parentPid = $process.ParentProcessId
        executablePath = $process.ExecutablePath
        commandLine = $process.CommandLine
        psVersion = $PSVersionTable.PSVersion.ToString()
        psEdition = $PSVersionTable.PSEdition
        apartmentState = [Threading.Thread]::CurrentThread.GetApartmentState().ToString()
        hostName = $Host.Name
        profile = [string]$PROFILE
        languageMode = $ExecutionContext.SessionState.LanguageMode.ToString()
        executionPolicyList = $policy
        effectiveExecutionPolicy = (Get-ExecutionPolicy).ToString()
        processExecutionPolicyPreference = $env:PSExecutionPolicyPreference
    }
}
function Get-EnvironmentSnapshot {
    $product = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like 'C:\PaddleCandidate-05\CaseRedactor-Paddle\*' -or $_.Name -in @('Electron.exe', '法律文书脱敏助手.exe', 'CaseRedactor.exe', 'MineruHost.exe', 'SidecarHost.exe') } | ForEach-Object { [pscustomobject]@{pid=$_.ProcessId;name=$_.Name;executablePath=$_.ExecutablePath} })
    $net = @(Get-NetAdapter | Sort-Object Name | ForEach-Object { [pscustomobject]@{name=$_.Name;status=$_.Status.ToString()} })
    $r14 = @()
    foreach ($check in @(
        @{root='C:\Users\Public\Documents\WB08-Acceptance\results';filter='full14*'},
        @{root='C:\Users\小李\Desktop';filter='*第14次*'},
        @{root='C:\WB08独立验收-R4-20261113';filter='*第14次*'}
    )) {
        if (Test-Path -LiteralPath $check.root -PathType Container) {
            $r14 += @(Get-ChildItem -LiteralPath $check.root -Directory -Filter $check.filter | ForEach-Object { $_.FullName })
        }
    }
    [pscustomobject]@{productProcesses=$product;networkAdapters=$net;round14Directories=$r14}
}
$receiptPath = Join-Path $GuestRoot ("receipt-$Label.json")
$claimPath = Join-Path $GuestRoot ("claim-$Label.json")
if ([IO.File]::Exists($receiptPath) -or [IO.File]::Exists($claimPath)) { throw 'EXISTS_READ_RESULT_ONLY' }
Write-NewJson $claimPath ([ordered]@{label=$Label;claimedBeforeAction=$true;utc=[DateTime]::UtcNow.ToString('o');businessStarted=$false;round14Started=$false})
$record = [ordered]@{label=$Label;started=[DateTime]::UtcNow.ToString('o');businessStarted=$false;round14Started=$false;success=$false}
try {
    if ($env:COMPUTERNAME -cne 'DESKTOP-NTBK127') { throw 'MACHINE' }
    $record.before = Get-Context
    $record.environmentBefore = Get-EnvironmentSnapshot
    if ($record.before.identity -cne 'DESKTOP-NTBK127\小李' -or $record.before.elevated -or $record.before.session -ne 1) { throw 'TOKEN_OR_SESSION_DIFFERS' }
    if ($record.before.executablePath -ine 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -or $record.before.apartmentState -cne 'STA' -or -not $record.before.psVersion.StartsWith('5.1.')) { throw 'POWERSHELL_CONTEXT_DIFFERS' }
    if ($record.environmentBefore.productProcesses.Count -ne 0 -or $record.environmentBefore.round14Directories.Count -ne 0 -or @($record.environmentBefore.networkAdapters | Where-Object status -ne 'Disconnected').Count -ne 0) { throw 'ENVIRONMENT_NOT_TOOL_ONLY_OFFLINE' }
    $bootstrap = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($BootstrapBase64))
    $record.output = @(& ([scriptblock]::Create($bootstrap)))
    $record.success = $true
} catch {
    $record.error = [ordered]@{
        message=$_.Exception.Message
        exceptionType=$_.Exception.GetType().FullName
        fullyQualifiedErrorId=$_.FullyQualifiedErrorId
        category=$_.CategoryInfo.Category.ToString()
        categoryInfo=$_.CategoryInfo.ToString()
        position=$_.InvocationInfo.PositionMessage
        scriptStackTrace=$_.ScriptStackTrace
        errorRecord=($_ | Out-String)
    }
} finally {
    try { $record.after = Get-Context; $record.environmentAfter = Get-EnvironmentSnapshot } catch { $record.captureError=$_.Exception.Message }
    $entryPath = Join-Path (Join-Path $GuestRoot $Label) 'entry-reached.json'
    $record.entryReachedExists = [IO.File]::Exists($entryPath)
    if ($record.entryReachedExists) { $record.entryReceipt = [IO.File]::ReadAllText($entryPath) | ConvertFrom-Json }
    $record.finished = [DateTime]::UtcNow.ToString('o')
    Write-NewJson $receiptPath $record
}

} -GuestRoot 'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-execution-20261116' -Label 'baseline-02' -BootstrapBase64 'JEVycm9yQWN0aW9uUHJlZmVyZW5jZT0nU3RvcCc7JHA9J0M6XFVzZXJzXFB1YmxpY1xEb2N1bWVudHNcV0IwOC1BY2NlcHRhbmNlXHRvb2wtY2hlY2tzXHN0ZXAwMy1leGVjdXRpb24tMjAyNjExMTZcYmFzZWxpbmUtMDJcaW52b2tlLWNoZWNrZWQtc3RlcDAzLnBzMSc7aWYoW0lPLkZpbGVdOjpHZXRBdHRyaWJ1dGVzKCRwKS1iYW5kW0lPLkZpbGVBdHRyaWJ1dGVzXTo6UmVwYXJzZVBvaW50KXt0aHJvdyAnQ0hFQ0tFRF9XUkFQUEVSX1JFUEFSU0UnfTskYj1bSU8uRmlsZV06OlJlYWRBbGxCeXRlcygkcCk7JGg9W1NlY3VyaXR5LkNyeXB0b2dyYXBoeS5TSEEyNTZdOjpDcmVhdGUoKTt0cnl7JGFjdHVhbD0oW0JpdENvbnZlcnRlcl06OlRvU3RyaW5nKCRoLkNvbXB1dGVIYXNoKCRiKSkpLlJlcGxhY2UoJy0nLCcnKS5Ub0xvd2VySW52YXJpYW50KCl9ZmluYWxseXskaC5EaXNwb3NlKCl9O2lmKCRhY3R1YWwtY25lJzhmNDExODVlNmNlM2Y4MmYyNThmOTBiMWNjYmUxODM4ZGFkOTg2NzM0NjkwOGJiMGU2YzMyNzQ1NDg5N2IzNWUnKXt0aHJvdyAnQ0hFQ0tFRF9XUkFQUEVSX1NIQTI1Nl9ESUZGRVJTJ307JiAoW3NjcmlwdGJsb2NrXTo6Q3JlYXRlKFtUZXh0LkVuY29kaW5nXTo6VVRGOC5HZXRTdHJpbmcoJGIpLlRyaW1TdGFydChbY2hhcl0weGZlZmYpKSkgLVRvb2xSb290ICdDOlxVc2Vyc1xQdWJsaWNcRG9jdW1lbnRzXFdCMDgtQWNjZXB0YW5jZVx0b29sLWNoZWNrc1xzdGVwMDMtZXhlY3V0aW9uLTIwMjYxMTE2XGJhc2VsaW5lLTAyJyAtTWFuaWZlc3RQYXRoICdDOlxVc2Vyc1xQdWJsaWNcRG9jdW1lbnRzXFdCMDgtQWNjZXB0YW5jZVx0b29sLWNoZWNrc1xzdGVwMDMtZXhlY3V0aW9uLTIwMjYxMTE2XGJhc2VsaW5lLTAyXG1hbmlmZXN0Lmpzb24nIC1NYW5pZmVzdFNoYTI1NiAnNzQ5YmMwNTkzNDM1ZjU1NGE5MzE5MDZkYmQ2MGY5ZDBlMzU0YTI4ZDc0ZTQyNTRiYWRhZDc3MDllNzM1NWYxZCcgLUVudHJ5RmlsZSAnZXhlY3V0aW9uLXByb2JlLnBzMScgLVJ1bkRpciAnQzpcVXNlcnNcUHVibGljXERvY3VtZW50c1xXQjA4LUFjY2VwdGFuY2VcdG9vbC1jaGVja3Ncc3RlcDAzLWV4ZWN1dGlvbi0yMDI2MTExNlxiYXNlbGluZS0wMicgLUluc3RhbGwgJ0M6XFBhZGRsZUNhbmRpZGF0ZS0wNVxDYXNlUmVkYWN0b3ItUGFkZGxlJw=='

$entryReceipt = Join-Path $RunDir 'entry-reached.json'
$entryRecord = [ordered]@{
    status = 'TOOL_ONLY_ENTRY_REACHED'
    identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    session = (Get-Process -Id $PID).SessionId
    utc = [DateTime]::UtcNow.ToString('o')
    uiInvocations = 0
    businessInvocations = 0
    helperScriptsExecuted = 0
}
$entryBytes = [Text.UTF8Encoding]::new($false).GetBytes(($entryRecord | ConvertTo-Json -Depth 8))
$entryStream = [IO.File]::Open($entryReceipt, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
try { $entryStream.Write($entryBytes, 0, $entryBytes.Length); $entryStream.Flush($true) } finally { $entryStream.Dispose() }
[pscustomobject]$entryRecord

try {
$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03'
[IO.Directory]::CreateDirectory($mirror)|Out-Null
$proof=@(
@{path='C:\Users\Public\Documents\WB08-Acceptance\paddle-vm-evidence-final-20261115.zip';sha='9b9b81ef38cce4abe88fe6958ae9cc4182e2d1e0a77f859259319ca5924ff3e8'},
@{path='C:\Users\Public\Documents\PaddleProductTest-20261115-42e1e6eced0c\single\report.json';sha='4eff1eb15ae16b617c2b97b73299e7c1f7c684b5b1cad0fde5afc00849bc58e3'},
@{path='C:\Users\Public\Documents\PaddleProductTest-20261115-42e1e6eced0c\single\workspaces\.mineru-diagnostics\03fbbc79-62f9-416f-8738-cf87a6697b9a\9dea4908-022a-42cc-b839-d43a612bf03f.jsonl';sha='b17f8cc3ce4157e12e996371dbdfab70ddb7c56aa81b505f89b7999c7a3f9800'})
foreach($p in $proof){if((Get-FileHash -LiteralPath $p.path).Hash.ToLowerInvariant() -cne $p.sha){throw 'PRESERVED_EVIDENCE_SHA_MISMATCH'}}
$before=@(Get-CimInstance Win32_Process -Filter 'ProcessId=3984 OR ProcessId=7792'|Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine,CreationDate)
foreach($p in $before){
 if($p.ProcessId -eq 3984){if($p.ParentProcessId -ne 9720 -or $p.ExecutablePath -cne 'C:\PaddleCandidate-02\CaseRedactor-Paddle\runtime\electron\electron.exe' -or $p.CommandLine -notlike '*paddle-smoke.js single 42e1e6eced0c*'){throw 'PID3984_BINDING_CHANGED'}}
 elseif($p.ProcessId -eq 7792){if($p.ParentProcessId -ne 3984 -or $p.ExecutablePath -cne 'C:\PaddleCandidate-02\CaseRedactor-Paddle\out\native\PathBroker.exe'){throw 'PID7792_BINDING_CHANGED'}}
 if($p.CreationDate.ToUniversalTime() -lt [DateTimeOffset]::Parse('2026-11-15T06:00:30Z').UtcDateTime -or $p.CreationDate.ToUniversalTime() -gt [DateTimeOffset]::Parse('2026-11-15T06:01:49Z').UtcDateTime){throw 'PID_CREATION_CHANGED'}
}
$stopped=@()
foreach($id in @(3984,7792)){$p=Get-Process -Id $id -ErrorAction SilentlyContinue;if($p){$record=$before|Where-Object ProcessId -eq $id;if(-not $record -or [Math]::Abs($p.StartTime.ToUniversalTime().Ticks-$record.CreationDate.ToUniversalTime().Ticks) -gt 9){throw 'PID_REUSED'};Stop-Process -InputObject $p -ErrorAction Stop;$p.WaitForExit(5000)|Out-Null;$stopped+=$id}}
$after=@(Get-CimInstance Win32_Process -Filter 'ProcessId=3984 OR ProcessId=7792'|Select-Object ProcessId,ParentProcessId,ExecutablePath)
foreach($p in $proof){if((Get-FileHash -LiteralPath $p.path).Hash.ToLowerInvariant() -cne $p.sha){throw 'EVIDENCE_CHANGED_AFTER_STOP'}}
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');authorization='User explicitly approved only Electron PID3984 and child PathBroker PID7792';evidenceVerified=$proof;before=$before;stopped=$stopped;after=$after;bothExited=($after.Count -eq 0);network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState);directoriesCleaned=$false;caseEvidenceDeleted=$false}|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $mirror 'authorized-process-closeout.json') -Encoding UTF8
} catch { [ordered]@{error=$_.Exception.Message;detail=($_|Out-String);stack=$_.ScriptStackTrace}|ConvertTo-Json|Set-Content -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03\cleanup-error-03.json' -Encoding UTF8;exit 1 }
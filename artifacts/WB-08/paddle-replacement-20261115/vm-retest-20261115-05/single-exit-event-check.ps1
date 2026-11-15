$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
$rows=@();$errorCode=$null
try{
 $events=Get-WinEvent -FilterHashtable @{LogName='Security';Id=4689;StartTime=[DateTimeOffset]::Parse('2026-11-15T08:46:00Z').LocalDateTime;EndTime=[DateTimeOffset]::Parse('2026-11-15T08:49:00Z').LocalDateTime} -MaxEvents 200 -ErrorAction Stop
 $rows=@(foreach($event in $events){
  $xml=[xml]$event.ToXml();$data=@{}
  foreach($item in $xml.Event.EventData.Data){$data[[string]$item.Name]=[string]$item.'#text'}
  $pidText=$data.ProcessId
  if($pidText -and [Convert]::ToInt64($pidText.Replace('0x',''),16) -eq 6888){[ordered]@{recordId=$event.RecordId;utc=$event.TimeCreated.ToUniversalTime().ToString('o');processId=$pidText;processName=$data.ProcessName;status=$data.Status}}
 })
}catch{$errorCode=$_.FullyQualifiedErrorId}
@{utc=[DateTime]::UtcNow.ToString('o');targetPid=6888;matchingExitEvents=$rows;errorCode=$errorCode;noRerun=$true;remaining=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)}|ConvertTo-Json -Depth 7|Set-Content -LiteralPath (Join-Path $mirror 'single-exit-event-check.json') -Encoding UTF8

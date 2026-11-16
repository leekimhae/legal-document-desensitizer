. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$bound=Read-StepJson (Join-Path $RunDir 'positive-case.json')
$tree=Get-R17Tree -Limit 1300
$traceRoot=Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces\.mineru-diagnostics') $bound.workspaceId
$errors=@()
$traces=@(if(Test-Path -LiteralPath $traceRoot){foreach($file in (Get-ChildItem -LiteralPath $traceRoot -File -Filter '*.jsonl')){
 try {
  $stream=[IO.File]::Open($file.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
  try{$reader=New-Object IO.StreamReader($stream,[Text.Encoding]::UTF8);$text=$reader.ReadToEnd()}finally{$reader.Dispose()}
  $rows=@(foreach($line in ($text -split "`n")){if($line.Trim()){try{$line|ConvertFrom-Json}catch{}}})
  [ordered]@{jobId=$file.BaseName;count=$rows.Count;last=@($rows|Select-Object -Last 2);started=@($rows|Where-Object {$_.source -eq 'main' -and $_.phase -eq 'started'});exited=@($rows|Where-Object {$_.source -eq 'main' -and $_.phase -eq 'exited'})}
 }catch{$errors+=@([ordered]@{path=$file.FullName;message=$_.Exception.Message})}
}})
$av=@($traces|ForEach-Object {$_.exited}|Where-Object {$_.exitCode -eq -1073741819})
$stopped=$false
if($av.Count -and !(Test-Path -LiteralPath (Join-Path $RunDir 'av-stop-intent.json'))){
 Save-StepEvidence 'av-stop-intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$bound.workspaceId;exited=$av})
 $stop=@($tree.elements|Where-Object {$_.type -eq 'Button' -and $_.name -eq '停止本批解析' -and $_.enabled})
 if($stop.Count -eq 1){$button=Find-R17Element (Get-R17Main) '^停止本批解析$' Button;Invoke-StepElement $button;$stopped=$true}
}
[ordered]@{utc=$tree.utc;workspaceId=$bound.workspaceId;status=@($tree.elements|Where-Object {$_.type -eq 'Text' -and $_.name -match '^本批|^正在批量解析|^正在停止'}|ForEach-Object {$_.name});materials=@($tree.elements|Where-Object {$_.type -eq 'ListItem' -and $_.name -match '^0[1-6]-'}|ForEach-Object {$_.name});diagnostics=$traces;accessViolation=($av.Count -gt 0);stopClicked=$stopped;dumps=@(Get-ChildItem -LiteralPath (Join-Path $RunDir 'dumps') -File|Select-Object Name,Length,LastWriteTimeUtc);readErrors=$errors}

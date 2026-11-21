$case=Read-P3Json (Join-Path $RunDir 'positive-case.json')
$group=@{a1='A1';a2='A2';'a3-ready'='A3_PREPARE';a3='A3'}[$stage.id]
if(!$group){throw 'R18_STEP_ORDER'}
$files=@(Get-ChildItem -LiteralPath (Join-Path $Root 'access\reports') -File -Filter 'probe-*.json')
if($files.Count -gt 1){throw 'R18_REQUEST_BINDING'}
if(!$files.Count){return @{status='PROBE_PENDING'}}
$record=Read-P3Json $files[0].FullName
if($record.scope -ceq 'PROBE_STARTUP' -or !$record.noBodiesOrPasswords -or @($record.events|Where-Object {$_.workspaceId -cne $case.workspaceId}).Count){throw 'R18_STEP_RESULT_BLOCKED'}
$all=@($record.tests|Where-Object group -ceq $group)
if(!$all.Count){return @{status='PROBE_PENDING'}}
$expected=if($group -ceq 'A3_PREPARE'){'READY'}else{'PASS'}
if($all.Count -ne 1 -or $all[0].verdict -cne $expected){throw 'R18_STEP_RESULT_BLOCKED'}
[ordered]@{status='PROBE_VERIFIED';workspaceId=$case.workspaceId;group=$group;proof=$record}


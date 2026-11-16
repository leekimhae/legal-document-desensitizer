# Never output recovered values, ciphertext bodies, passphrases or raw mapping JSON.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Assert-R17NoSecretPrompt
$scope=Get-R17LaterScope
$root=Join-Path $scope.caseRoot '04_审计与恢复'
$files=@(if(Test-Path -LiteralPath $root){Get-ChildItem -LiteralPath $root -File|ForEach-Object {[ordered]@{name=$_.Name;bytes=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}}})
$recovered=Join-Path $root 'recovered-mapping.json'
$shape=$null
if([IO.File]::Exists($recovered)){
 $value=[IO.File]::ReadAllText($recovered)|ConvertFrom-Json
 $records=@($value.records)
 $shape=[ordered]@{topLevelFields=@($value.PSObject.Properties.Name);recordCount=$records.Count;totalValues=@($records|ForEach-Object {$_.values}).Count;recordFields=@($records|ForEach-Object {$_.PSObject.Properties.Name}|Sort-Object -Unique);rawValuesEmitted=$false}
}
[ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;auditRoot=$root;files=$files;recoveredShape=$shape;limits=@('Hashes, field names and counts only. Root must compare real warning/recovery/audit counts; this metadata read does not prove integrity or successful password entry.')}

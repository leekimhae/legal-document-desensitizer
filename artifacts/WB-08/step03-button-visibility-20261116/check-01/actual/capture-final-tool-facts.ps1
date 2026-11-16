$tr=Join-Path $RunDir 'step03-tools'
$manifest=Join-Path $tr 'manifest.json';$checker=Join-Path $tr 'verify-dependencies.ps1'
if((Get-FileHash -LiteralPath $manifest -Algorithm SHA256).Hash.ToLowerInvariant()-cne'd4e5703b8bc844f54a6f0ac574af25e299e9ac9b5863761f1a55718f4d15349f'){throw 'MANIFEST_PIN_DIFFERS'}
$b=[IO.File]::ReadAllBytes($checker);$h=[Security.Cryptography.SHA256]::Create()
try{$sha=([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
if($sha-cne'8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'CHECKER_PIN_DIFFERS'}
$report=& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b).TrimStart([char]0xfeff))) -ToolRoot $tr -ManifestPath $manifest -EntryFile 'load-policy.ps1'
[ordered]@{status='REMOTE_TWO_ENTRY_POST_ACTION_FACTS';postActionSnapshot=$true;report=$report;fileFacts=@((Get-Content -LiteralPath $manifest -Raw -Encoding UTF8|ConvertFrom-Json).files|ForEach-Object{$p=Join-Path $tr $_.name;[ordered]@{name=$_.name;bytes=(Get-Item -LiteralPath $p).Length;sha256=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}});noBusinessCalled=$true}

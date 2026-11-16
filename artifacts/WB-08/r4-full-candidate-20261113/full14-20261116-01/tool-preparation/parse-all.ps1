param([Parameter(Mandatory)][string]$ManifestPath,[Parameter(Mandatory)][string]$OutputPath)
$ErrorActionPreference='Stop';$manifest=[IO.File]::ReadAllText($ManifestPath)|ConvertFrom-Json
$rows=@(foreach($path in $manifest.paths){$tokens=$null;$problems=$null;$null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($path),[ref]$tokens,[ref]$problems);[ordered]@{path=$path;errors=@($problems|ForEach-Object {$_.Message})}})
$failed=@($rows|Where-Object {$_.errors.Count -gt 0})
$report=[ordered]@{status=$(if($failed.Count){'FAIL'}else{'PASS'});version=$PSVersionTable.PSVersion.ToString();scripts=$rows.Count;failed=$failed.Count;rows=$rows;executedScripts=0;businessStarted=$false}
$b=[Text.UTF8Encoding]::new($false).GetBytes(($report|ConvertTo-Json -Depth 8));$s=[IO.File]::Open($OutputPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$s.Write($b,0,$b.Length)}finally{$s.Dispose()}
if($failed.Count){throw 'POWERSHELL_PARSE_FAILED'}
[ordered]@{status=$report.status;scripts=$report.scripts;failed=$report.failed;version=$report.version;executedScripts=0}|ConvertTo-Json -Compress

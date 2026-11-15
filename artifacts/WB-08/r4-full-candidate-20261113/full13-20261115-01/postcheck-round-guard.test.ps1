param([Parameter(Mandatory)][ValidateSet('Original','New')][string]$Phase)
$ErrorActionPreference='Stop'
$repo=Get-Location
$roundRoot=Join-Path $repo 'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01'
$source=if($Phase -ceq 'Original'){Join-Path $repo '.task-work/r13-control/postcheck.ps1'}else{Join-Path $roundRoot 'postcheck-after-first-error.ps1'}
$tokens=$null;$problems=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($source),[ref]$tokens,[ref]$problems)
if($problems.Count){throw 'SOURCE_SYNTAX_INVALID'}
$require=$ast.Find({param($n)$n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Require'},$true)
$guards=@($ast.FindAll({param($n)$n -is [Management.Automation.Language.CommandAst] -and $n.GetCommandName() -ceq 'Require' -and $n.CommandElements[-1].Extent.Text -ceq "'R13_CONFIG_REQUIRED'"},$true))
if(!$require -or $guards.Count -ne 1){throw 'EXACT_REAL_REQUIRE_AND_GUARD_REQUIRED'}
$rows=@()
foreach($case in @(@{name='round13 accepted';run='full13-20261115-01';round=13;expected=$true},@{name='round12 rejected';run='full13-20261115-01';round=12;expected=$false},@{name='wrong run rejected';run='full12-20261115-01';round=13;expected=$false})){
 $config=[pscustomobject]@{run=$case.run;round=$case.round};$accepted=$false;$refusal=$null
 # Evaluate only the two actual AST slices. No other script statement, native
 # helper, path reader, process inventory, UI or business action is loaded.
 . ([scriptblock]::Create($require.Extent.Text))
 try{& ([scriptblock]::Create($guards[0].Extent.Text));$accepted=$true}catch{$refusal=$_.Exception.Message;if($refusal -cne 'R13_CONFIG_REQUIRED'){throw}}
 $rows+=@{name=$case.name;run=$case.run;round=$case.round;expectedAccepted=$case.expected;actualAccepted=$accepted;refusal=$refusal;pass=($accepted -eq $case.expected)}
}
$failures=@($rows|Where-Object {!$_.pass}).Count
$report=@{phase=$Phase;source=$source;sourceSha256=(Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant();actualRequire=$require.Extent.Text;actualGuard=$guards[0].Extent.Text;tests=$rows.Count;failures=$failures;rows=$rows;nativeCalls=0;vmCalls=0;uiCalls=0;businessCalls=0}
$out=Join-Path $roundRoot ('postcheck-guard-'+$Phase.ToLowerInvariant()+'.json')
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($report|ConvertTo-Json -Depth 9));$stream=[IO.File]::Open($out,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
$report|ConvertTo-Json -Depth 9
if($failures){throw ('REAL_ROUND_GUARD_ASSERTIONS_FAILED '+$failures)}

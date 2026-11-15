. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
if(Test-Path -LiteralPath (Join-Path $RunDir 'create-intent.json')){throw 'CREATE_ALREADY_SUBMITTED_OBSERVE_ONLY'}
$clock=[Diagnostics.Stopwatch]::StartNew()
do{$field=Get-R13CaseField (Get-R13Main);if($field -and $field.Current.IsEnabled -and !$field.Current.IsOffscreen){break};Start-Sleep -Milliseconds 100}while($clock.Elapsed.TotalSeconds -lt 8)
if(!$field -or !$field.Current.IsEnabled -or $field.Current.IsOffscreen){throw 'CASE_FORM_NOT_SETTLED_READ_ONLY'}
& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'action-create-positive.ps1'))))

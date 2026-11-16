. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'),[Text.Encoding]::UTF8)))
$product=Get-StepProcess;$main=Get-R4Main;$handle=[intptr]$main.Current.NativeWindowHandle
[void][R4Ui.Native]::SetForegroundWindow($handle)
if([R4Ui.Native]::GetForegroundWindow()-ne$handle){throw 'SPECIAL_INITIAL_FOREGROUND_NOT_CONFIRMED'}
$tree=Get-R4Tree -Limit 1800
$field=Get-R4CaseField $main
$entry=@($tree.elements|Where-Object{$_.type-ceq'Button'-and$_.name-match'^案件与工作区'-and$_.enabled-and-not$_.offscreen})
[ordered]@{status='INITIAL_UIA_TREE_OBSERVED_NOT_BUSINESS_ACCEPTANCE';product=$product;foregroundHandle=$handle.ToInt64();treeCount=$tree.count;caseFieldFound=!!$field;caseFieldEnabled=$(if($field){$field.Current.IsEnabled}else{$null});caseFieldOffscreen=$(if($field){$field.Current.IsOffscreen}else{$null});caseEntryCount=$entry.Count;caseControlsReady=($entry.Count-eq1-or($field-and$field.Current.IsEnabled-and-not$field.Current.IsOffscreen));tree=$tree;clicked=$false;navigated=$false;caseCreated=$false;startReplayed=$false}

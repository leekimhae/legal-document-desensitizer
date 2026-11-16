. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$product=Get-StepProcess;$main=Get-R15Main
[void][R15Ui.Native]::SetForegroundWindow([intptr]$main.Current.NativeWindowHandle)
$field=Get-R15CaseField $main
$tree=Get-R15Tree -Limit 1500
$errors=@($tree.elements|Where-Object{$_.name-match'[（(][A-Z][A-Z0-9_]{2,}[）)]|已阻止继续处理'}|ForEach-Object{$_.name})
$ready=($field-and$field.Current.IsEnabled-and-not$field.Current.IsOffscreen-and$errors.Count-eq0)
[ordered]@{status=$(if($errors.Count){'PRODUCT_ERROR'}elseif($ready){'CASE_FORM_READY'}else{'INITIAL_UI_PENDING'});utc=$tree.utc;product=$product;fieldFound=!!$field;fieldEnabled=$(if($field){$field.Current.IsEnabled}else{$null});fieldOffscreen=$(if($field){$field.Current.IsOffscreen}else{$null});treeCount=$tree.count;errors=$errors;tree=$tree;clicked=$false;caseCreated=$false;startReplayed=$false}

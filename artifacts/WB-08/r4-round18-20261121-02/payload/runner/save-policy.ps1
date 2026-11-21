. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
$scope=Assert-R18ActiveCase
Assert-R18PolicyState (Get-R18View) $scope @(Get-R18PolicyChoices) $false
$dir=Join-Path $env:LOCALAPPDATA ('CaseRedactor\workspaces\'+$scope.workspaceId+'\04_审计与恢复\state-v2\policy\successors')
if([IO.Directory]::Exists($dir) -and @(Get-ChildItem -LiteralPath $dir -File -Filter 'next-*.json').Count){throw 'R18_STEP_ORDER'}
foreach($revision in 1,2){
 $null=Assert-R18ActiveCase
 $expected=if($revision -eq 1){'On'}else{'Off'}
 $group=Get-R18Area '选择类别并查看识别建议'
 $boxes=@($group.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object{
  !$_.Current.IsPassword -and $_.Current.ControlType.ProgrammaticName -ceq 'ControlType.CheckBox' -and $_.Current.Name -cmatch '^车牌号\s'
 })
 if($boxes.Count -ne 1 -or !$boxes[0].Current.IsEnabled){throw 'R18_STEP_RESULT_BLOCKED'}
 $toggle=$boxes[0].GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern)
 if($toggle.Current.ToggleState.ToString() -cne $expected){throw 'R18_STEP_RESULT_BLOCKED'}
 $toggle.Toggle()
 $intent=Invoke-R18Button '^保存类别选择$' ('step02-save-categories-'+$revision) -ExpectedPage '02'
 if($intent.status -cin 'BLOCKED','SUBMISSION_UNKNOWN'){throw 'R18_STEP_RESULT_BLOCKED'}
 $watch=[Diagnostics.Stopwatch]::StartNew()
 do{
  $view=Get-R18View;Assert-R18NoViewErrors $view
  $rows=@($view.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '运行本案识别' -and $_.enabled})
  $count=if([IO.Directory]::Exists($dir)){@(Get-ChildItem -LiteralPath $dir -File -Filter 'next-*.json').Count}else{0}
  if($count -gt $revision){throw 'R18_STEP_ORDER'}
  if($count -eq $revision -and $rows.Count -eq 1){break}
  if($watch.Elapsed.TotalSeconds -ge 45){throw 'R18_REQUEST_TIMEOUT'}
  Start-Sleep -Milliseconds 250
 }while($true)
}
Assert-R18PolicyState (Get-R18View) $scope @(Get-R18PolicyChoices) $false
$policy=Read-R18ActiveResource policy
[ordered]@{status='POLICY_SAVED';workspaceId=$scope.workspaceId;sha256=$policy.sha256;revisions=2}


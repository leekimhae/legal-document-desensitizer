# Step 02 has just submitted one batch. Navigate only, never resubmit.
$signal=Wait-Label '正在批量解析；切换页面后任务仍会继续。'
if(!$signal){throw 'R18_PARSE_LIVE_STATE_REQUIRED'}
$observed=[DateTime]::UtcNow.ToString('o')
$positiveId='工作区编号：'+$case.workspaceId
Invoke-StepElement (Find-R18Element (Get-R18Main) '^添加材料' Hyperlink)
$null=Wait-StepControl '^选择文件$' Button
if(!(Read-Label $positiveId)){throw 'R18_PRODUCT_BINDING'}
$left=[DateTime]::UtcNow.ToString('o')
Invoke-StepElement (Find-R18Element (Get-R18Main) '^自动解析' Hyperlink)
if(!(Wait-Label '批量解析案件材料') -or !(Read-Label $positiveId)){throw 'R18_PRODUCT_BINDING'}
$nav=[ordered]@{activation=$event;status='RETURNED_TO_02';liveUtc=$observed;observedOn01=$left;returnedAt=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId}
Save-StepEvidence 'step02-navigation.json' $nav
$nav


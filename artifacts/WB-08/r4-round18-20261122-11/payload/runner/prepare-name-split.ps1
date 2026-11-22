. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$null=Wait-R18Control '^读取本案复核数据$'
$expanded=Expand-R18Summary '^调整跨文件分组（按需操作）$'
if($expanded.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$expanded;return}
$choice=Set-R18Choice '待编辑类别' '姓名' '逐项核对替换建议'
if($choice.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$choice;return}
$plan=Get-R18NameSplitPlan
$before=@(Get-R18GroupFields)
if($before.Count -ne $plan.rows.Count){throw 'R18_NAME_FIELDS_DIFFER_FROM_ACTUAL_RESOLVE'}
$expected=[ordered]@{}
foreach($field in $before){
 $rows=@($plan.rows|Where-Object {$_.mentionId -ceq $field.mentionId})
 if($rows.Count -ne 1){throw 'R18_NAME_FIELD_NOT_BOUND_TO_RESOLVE'}
 $row=$rows[0]
 $value=switch($row.role){'buyer'{'王同名-采购方'}'buyer-reference'{'王同名-采购方'}'supplier'{'王同名-供货方'}default{$field.value}}
 $expected[$field.mentionId]=$value
 if($field.value -cne $value){$null=Set-R18Edit ('^'+[regex]::Escape($field.mentionId)+' 分组$') $value '逐项核对替换建议'}
}
$after=@(Get-R18GroupFields)
if($after.Count -ne $expected.Count){throw 'R18_NAME_SPLIT_AFTER_COUNT_DIFFERS'}
foreach($field in $after){if(!$expected.Contains($field.mentionId) -or $field.value -cne $expected[$field.mentionId]){throw 'R18_NAME_SPLIT_AFTER_VALUE_DIFFERS'}}
$record=[ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$plan.workspaceId;resolveSha256=$plan.resolveSha256;contextPlan=$plan;expected=$expected;before=$before;after=$after}
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 20))
$stream=[IO.File]::Open((Join-Path $RunDir 'name-split-prepared.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
[ordered]@{status='PREPARED_NOT_SUBMITTED';plan=$record;view=Get-R18View}

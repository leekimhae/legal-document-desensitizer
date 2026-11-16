# Generated dependency gate: runs before any UI/helper/business script loads.
$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'
if(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}
$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)
$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()
try{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}
if($R4DependencyCheckerSha -cne '8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}
$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile 'prepare-name-split.ps1')
if($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# Original tool follows only after the complete dependency check.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$null=Wait-R17Control '^读取本案复核数据$'
$expanded=Expand-R17Summary '^调整跨文件分组（按需操作）$'
if($expanded.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$expanded;return}
$choice=Set-R17Choice '待编辑类别' '姓名' '逐项核对替换建议'
if($choice.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$choice;return}
$plan=Get-R17NameSplitPlan
$before=@(Get-R17GroupFields)
if($before.Count -ne $plan.rows.Count){throw 'R17_NAME_FIELDS_DIFFER_FROM_ACTUAL_RESOLVE'}
$expected=[ordered]@{}
foreach($field in $before){
 $rows=@($plan.rows|Where-Object {$_.mentionId -ceq $field.mentionId})
 if($rows.Count -ne 1){throw 'R17_NAME_FIELD_NOT_BOUND_TO_RESOLVE'}
 $row=$rows[0]
 $value=switch($row.role){'buyer'{'王同名-采购方'}'buyer-reference'{'王同名-采购方'}'supplier'{'王同名-供货方'}default{$field.value}}
 $expected[$field.mentionId]=$value
 if($field.value -cne $value){$null=Set-R17Edit ('^'+[regex]::Escape($field.mentionId)+' 分组$') $value '逐项核对替换建议'}
}
$after=@(Get-R17GroupFields)
if($after.Count -ne $expected.Count){throw 'R17_NAME_SPLIT_AFTER_COUNT_DIFFERS'}
foreach($field in $after){if(!$expected.Contains($field.mentionId) -or $field.value -cne $expected[$field.mentionId]){throw 'R17_NAME_SPLIT_AFTER_VALUE_DIFFERS'}}
$record=[ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$plan.workspaceId;resolveSha256=$plan.resolveSha256;contextPlan=$plan;expected=$expected;before=$before;after=$after}
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 20))
$stream=[IO.File]::Open((Join-Path $RunDir 'name-split-prepared.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
[ordered]@{status='PREPARED_NOT_SUBMITTED';plan=$record;view=Get-R17View}

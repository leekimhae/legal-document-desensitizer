# Pure assertions plus append-only evidence. Loading defines no UI/business action.
function Assert-R18ViewScope($View,$Scope){
 if(!$View -or !$Scope -or $View.workspaceId -cne $Scope.workspaceId){throw 'R18_FLOW_ERROR_WORKSPACE_BINDING'}
}
function Assert-R18UniqueButton($View,$Scope,[string]$Name,[bool]$Enabled=$true,[bool]$RequireVisible=$true){
 Assert-R18ViewScope $View $Scope
 $rows=@($View.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq $Name})
 if($rows.Count -ne 1){throw ('R18_FLOW_ERROR_CONTROL_COUNT_'+$rows.Count+' '+$Name+'; expected unique control on 02')}
 if($rows[0].enabled -isnot [bool] -or $rows[0].enabled -ne $Enabled -or ($RequireVisible -and ($rows[0].offscreen -isnot [bool] -or $rows[0].offscreen))){throw ('R18_FLOW_ERROR_CONTROL_STATE '+$Name)}
 $rows[0]
}
function Assert-R18NoViewErrors($View){if(@($View.errors).Count){throw ('R18_STEP03_PRODUCT_ERROR '+($View.errors -join ' | '))}}
function Assert-R18PolicyState($View,$Scope,$Choices,[bool]$RequireRunAvailability=$true){
 Assert-R18ViewScope $View $Scope
 # The opt-in visibility caller performs a stronger, fresh raw UIA check
 # immediately before its intent. Other callers retain the strict default.
 if($RequireRunAvailability){$null=Assert-R18UniqueButton $View $Scope '运行本案识别' $true}
 # This control is a passive saved-policy observation, not an action target.
 $null=Assert-R18UniqueButton $View $Scope '保存类别选择' $false $false
 Assert-R18NoViewErrors $View
 if(@($Choices).Count -ne 12 -or @($Choices.label|Select-Object -Unique).Count -ne 12 -or @($Choices|Where-Object {$_.state -cne 'On' -or $_.enabled -ne $true}).Count){throw 'R18_FLOW_ERROR_POLICY_CHOICES_NOT_ALL12_SAVED_ON'}
}
function Assert-R18CurrentScanProof($Proof,$Scope,[string]$ActiveScanSha256){
 if(!$Proof -or $Proof.run -cne 'r18-step03-single-20261121-08' -or $Proof.status -cne 'CURRENT_SCAN_VALID' -or $Proof.valid -isnot [bool] -or !$Proof.valid -or $Proof.workspaceId -cne $Scope.workspaceId){throw 'R18_FLOW_ERROR_CURRENT_SCAN_PROOF_BINDING'}
 if($Proof.scanContainerSha256 -cnotmatch '^[a-f0-9]{64}$' -or $Proof.scanContainerSha256 -cne $ActiveScanSha256){throw 'R18_FLOW_ERROR_CURRENT_SCAN_HEAD_CHANGED'}
 $bindings=@($Proof.sourceBindings);$ids=@($Scope.materials.materialId|Sort-Object)
 if($bindings.Count -ne 1 -or $ids.Count -ne 1 -or @($bindings.documentId|Select-Object -Unique).Count -ne 1 -or (($bindings.documentId|Sort-Object)-join '|') -cne ($ids-join '|')){throw 'R18_FLOW_ERROR_CURRENT_SCAN_DOCUMENTS'}
 foreach($binding in $bindings){if($binding.textSha256 -cnotmatch '^[a-f0-9]{64}$' -or ($binding.textLength -isnot [int] -and $binding.textLength -isnot [long]) -or $binding.textLength -lt 0 -or $binding.textLength -gt 1000000){throw 'R18_FLOW_ERROR_CURRENT_SCAN_TEXT_BINDING'}}
}


function Save-R18GuardEvidence([string]$Phase,$Data){
 $path=Join-Path $RunDir ($Phase+'-'+[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffffffZ')+'.json')
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Data|ConvertTo-Json -Depth 32))
 $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
 $path
}

. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'group-preparation.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-diagnostics.ps1'))))

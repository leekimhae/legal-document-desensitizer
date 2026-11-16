# R16-bound preparation only. Entering 03 also mounts the product's automatic
# snapshot reader; keep its diagnostics without claiming a usable snapshot.
$phase='dependencies'
try {
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))

    $phase='before03'
    $scope=Assert-R16ActiveCase
    $proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
    if(![IO.File]::Exists($proofPath)){throw 'CURRENT_SCAN_PROOF_REQUIRED_BEFORE03'}
    $proof=[IO.File]::ReadAllText($proofPath)|ConvertFrom-Json
    $active=Read-R16ActiveResource scan
    Assert-R16CurrentScanProof $proof $scope $active.sha256
    $preparedPath=Join-Path $RunDir 'step03-group-preparation.json'
    if([IO.File]::Exists($preparedPath) -or [IO.File]::Exists((Join-Path $RunDir 'step03-review-data-read.intent.json'))){throw 'PREPARATION_ALREADY_ATTEMPTED_OBSERVE_ONLY'}
    $beforeEvidence=Save-R16GuardEvidence 'step03-before03' @{workspaceId=$scope.workspaceId;proofPath=$proofPath;proof=$proof;activeScanSha256=$active.sha256}

    $phase='enter03'
    $navigation=Invoke-R16Page '复核结果'
    if($navigation.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$navigation;return}
    $phase='read-review-data'
    $readView=Get-R16ViewUntil {param($v) @($v.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '读取本案复核数据'}).Count -gt 0}
    $readEvidence=Save-R16GuardEvidence 'step03-before-review-data-read' @{workspaceId=$scope.workspaceId;view=$readView;allOriginalDiagnostics=$readView.errors}
    $intent=Invoke-R16Button '^读取本案复核数据$' 'step03-review-data-read' '逐项核对替换建议'
    if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}

    $phase='group-preparation'
    $view=Get-R16ViewUntil {param($v)
        @($v.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '生成初始跨文件分组'}).Count -gt 0 -and
        @($v.rows|Where-Object {$_.type -ceq 'Text' -and $_.name -ceq '识别已有结果，尚无可读取的分组回执。'}).Count -gt 0
    }
    $afterEvidence=Save-R16GuardEvidence 'step03-group-preparation-view' @{workspaceId=$scope.workspaceId;view=$view;allOriginalDiagnostics=$view.errors}
    if(@($view.rows|Where-Object {$_.type -ceq 'Text' -and $_.name -ceq '识别已有结果，尚无可读取的分组回执。'}).Count -eq 0){throw 'EXACT_GROUP_PREPARATION_STATE_REQUIRED'}
    $groupPosition=Resolve-R16VisibleButton '^生成初始跨文件分组$' -FindTarget {
        param($Main,$NamePattern)
        $areaRoot=Get-R16Area '逐项核对替换建议' $Main
        @($areaRoot.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {try{!$_.Current.IsPassword -and $_.Current.ControlType.ProgrammaticName -ceq 'ControlType.Button' -and $_.Current.Name -match $NamePattern}catch{$false}})
    }
    $groupPositionEvidence=Save-R16GuardEvidence 'step03-group-position' @{workspaceId=$scope.workspaceId;position=$groupPosition.diagnostic;groupSubmitted=$false}
    if(!$groupPosition.canInvoke){[ordered]@{status='BLOCKED';phase='group-preparation';workspaceId=$scope.workspaceId;target='生成初始跨文件分组';reason=$groupPosition.diagnostic.reason;diagnosticPath=$groupPositionEvidence;diagnostic=$groupPosition.diagnostic;submitted=$false;step3Pass=$false;snapshotValidated=$false;readIntent=$intent};return}
    $scope=Assert-R16ActiveCase
    $current=Read-R16ActiveResource scan
    Assert-R16CurrentScanProof $proof $scope $current.sha256
    $rawDiagnostics=@(@($readView.errors)+@($view.errors)|Select-Object -Unique)
    $prepared=[ordered]@{
        phase='group-preparation';source='load-review.ps1';status='GROUP_PREPARATION_VIEW_ONLY';utc=[DateTime]::UtcNow.ToString('o')
        workspaceId=$scope.workspaceId;scanContainerSha256=$current.sha256;scanProofPath=$proofPath;readIntent=$intent
        navigation=$navigation;view=$view;rawDiagnostics=$rawDiagnostics;beforeEvidence=$beforeEvidence;readEvidence=$readEvidence;afterEvidence=$afterEvidence;groupPositionEvidence=$groupPositionEvidence
        step3Pass=$false;snapshotValidated=$false;resolveValidated=$false;requiresResolveAudit=$true;requiresSnapshotDiagnosisReview=$true
    }
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($prepared|ConvertTo-Json -Depth 32))
    $stream=[IO.File]::Open($preparedPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
    [ordered]@{status=$prepared.status;phase=$prepared.phase;source=$prepared.source;workspaceId=$scope.workspaceId;preparedEvidence=$preparedPath;rawDiagnostics=$rawDiagnostics;view=$view;step3Pass=$false;snapshotValidated=$false;requiresResolveAudit=$true}
} catch {
    throw ('R4_TOOL_FLOW_ERROR phase='+$phase+' source=load-review.ps1 cause='+$_.Exception.Message)
}

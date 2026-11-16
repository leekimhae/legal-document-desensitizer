# Generated dependency gate: runs before any UI/helper/business script loads.
$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'
if(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}
$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)
$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()
try{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}
if($R4DependencyCheckerSha -cne '8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}
$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile 'load-review.ps1')
if($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# Original tool follows only after the complete dependency check.
# R13-bound preparation only. Entering 03 also mounts the product's automatic
# snapshot reader; keep its diagnostics without claiming a usable snapshot.
$phase='dependencies'
try {
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))

    function Assert-R13PreparationButton($View,$Scope,[string]$Name) {
        Assert-R13ViewScope $View $Scope
        $rows=@($View.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq $Name})
        if($rows.Count -ne 1){throw ('CONTROL_COUNT '+$Name+' count='+$rows.Count)}
        if($rows[0].enabled -isnot [bool] -or !$rows[0].enabled -or $rows[0].offscreen -isnot [bool] -or $rows[0].offscreen){throw ('CONTROL_NOT_AVAILABLE '+$Name)}
    }

    $phase='before03'
    $scope=Assert-R13ActiveCase
    $proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
    if(![IO.File]::Exists($proofPath)){throw 'CURRENT_SCAN_PROOF_REQUIRED_BEFORE03'}
    $proof=[IO.File]::ReadAllText($proofPath)|ConvertFrom-Json
    $active=Read-R13ActiveResource scan
    Assert-R13CurrentScanProof $proof $scope $active.sha256
    $preparedPath=Join-Path $RunDir 'step03-group-preparation.json'
    if([IO.File]::Exists($preparedPath) -or [IO.File]::Exists((Join-Path $RunDir 'step03-review-data-read.intent.json'))){throw 'PREPARATION_ALREADY_ATTEMPTED_OBSERVE_ONLY'}
    $beforeEvidence=Save-R13GuardEvidence 'step03-before03' @{workspaceId=$scope.workspaceId;proofPath=$proofPath;proof=$proof;activeScanSha256=$active.sha256}

    $phase='enter03'
    $navigation=Invoke-R13Page '复核结果'
    $phase='read-review-data'
    $readView=Get-R13ViewUntil {param($v) @($v.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '读取本案复核数据' -and $_.enabled -and !$_.offscreen}).Count -eq 1}
    $readEvidence=Save-R13GuardEvidence 'step03-before-review-data-read' @{workspaceId=$scope.workspaceId;view=$readView;allOriginalDiagnostics=$readView.errors}
    Assert-R13PreparationButton $readView $scope '读取本案复核数据'
    $intent=Invoke-R13Button '^读取本案复核数据$' 'step03-review-data-read' '逐项核对替换建议'

    $phase='group-preparation'
    $view=Get-R13ViewUntil {param($v)
        @($v.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '生成初始跨文件分组' -and $_.enabled -and !$_.offscreen}).Count -eq 1 -and
        @($v.rows|Where-Object {$_.type -ceq 'Text' -and $_.name -ceq '识别已有结果，尚无可读取的分组回执。' -and !$_.offscreen}).Count -gt 0
    }
    $afterEvidence=Save-R13GuardEvidence 'step03-group-preparation-view' @{workspaceId=$scope.workspaceId;view=$view;allOriginalDiagnostics=$view.errors}
    Assert-R13PreparationButton $view $scope '生成初始跨文件分组'
    if(@($view.rows|Where-Object {$_.type -ceq 'Text' -and $_.name -ceq '识别已有结果，尚无可读取的分组回执。' -and $_.offscreen -is [bool] -and !$_.offscreen}).Count -eq 0){throw 'EXACT_GROUP_PREPARATION_STATE_REQUIRED'}
    $current=Read-R13ActiveResource scan
    Assert-R13CurrentScanProof $proof $scope $current.sha256
    $rawDiagnostics=@(@($readView.errors)+@($view.errors)|Select-Object -Unique)
    $prepared=[ordered]@{
        phase='group-preparation';source='load-review.ps1';status='GROUP_PREPARATION_VIEW_ONLY';utc=[DateTime]::UtcNow.ToString('o')
        workspaceId=$scope.workspaceId;scanContainerSha256=$current.sha256;scanProofPath=$proofPath;readIntent=$intent
        navigation=$navigation;view=$view;rawDiagnostics=$rawDiagnostics;beforeEvidence=$beforeEvidence;readEvidence=$readEvidence;afterEvidence=$afterEvidence
        step3Pass=$false;snapshotValidated=$false;resolveValidated=$false;requiresResolveAudit=$true;requiresSnapshotDiagnosisReview=$true
    }
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($prepared|ConvertTo-Json -Depth 32))
    $stream=[IO.File]::Open($preparedPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
    [ordered]@{status=$prepared.status;phase=$prepared.phase;source=$prepared.source;workspaceId=$scope.workspaceId;preparedEvidence=$preparedPath;rawDiagnostics=$rawDiagnostics;view=$view;step3Pass=$false;snapshotValidated=$false;requiresResolveAudit=$true}
} catch {
    throw ('R4_TOOL_FLOW_ERROR phase='+$phase+' source=load-review.ps1 cause='+$_.Exception.Message)
}

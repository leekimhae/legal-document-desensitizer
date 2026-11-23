. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Get-R18Scope
$view=Get-R18ViewUntil {param($v) $v.hasScanReceipt -or $v.errors.Count -gt 0} 40
$status=if($view.errors.Count){'PRODUCT_ERROR'}elseif(!$view.hasScanReceipt){'PENDING'}elseif($view.documents -ne $scope.materials.Count){'COUNT_DIFFERS'}else{'RECEIPT_OBSERVED'}
[ordered]@{status=$status;workspaceId=$scope.workspaceId;view=$view}

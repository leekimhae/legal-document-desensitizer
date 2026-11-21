. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Assert-R18ActiveCase
$initial=[IO.File]::ReadAllText((Join-Path $RunDir 'initial-resolve-proof.json'))|ConvertFrom-Json
if($initial.workspaceId -cne $scope.workspaceId -or $initial.run -cne $config.run -or $initial.sha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'R18_REQUEST_BINDING'}
$resolve=Read-R18ActiveResource resolve
$status=if($initial.sha256 -ceq $resolve.sha256){'SPLIT_PENDING'}else{'SPLIT_OBSERVED'}
[ordered]@{workspaceId=$scope.workspaceId;status=$status;sha256=$resolve.sha256}


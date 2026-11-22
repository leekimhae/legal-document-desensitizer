Assert-PlainDirectory ([IO.Path]::GetDirectoryName($stage))
if (Test-Path -LiteralPath $stage) {
    Assert-PlainDirectory $stage
    $initial = Get-FileHash -LiteralPath (Join-Path $stage 'preflight.json') -Algorithm SHA256
    if ($initial.Hash.ToLowerInvariant() -cne '75dc0334e74e8235567ffd44d552807027edd6d9644a86037c8c47e6d8a07fa7') { throw 'STAGING_COLLISION' }
} else { $null = New-Item -ItemType Directory -Path $stage -ErrorAction Stop }
$row = [ordered]@{id=$candidateId;phase='preflight';utc=[DateTime]::UtcNow.ToString('o');status='FAIL'}
try {
    $row.context = Get-DeploymentContext
    Assert-OfflineAndIdle $row.context
    $row.parentExisted = Test-Path -LiteralPath $parent
    if ($row.parentExisted) { Assert-PlainDirectory $parent }
    $row.install = $install
    $row.installExisted = Test-Path -LiteralPath $install
    if ($row.installExisted) { throw 'INSTALL_COLLISION' }
    if (Test-Path -LiteralPath (Join-Path $stage 'PaddleOCR-offline-20261122-09.zip')) { throw 'ZIP_COLLISION' }
    if ($row.context.freeBytes -lt (553912983L + 1393752351L)) { throw 'SPACE' }
    $row.status = 'PASS'
} catch { $row.error = $_.Exception.Message }
Save-Receipt 'preflight-verified.json' $row

param([ValidateRange(0,35)][int]$MaxWaitSeconds=30)
# Recover only a previously blocked group-preparation observation. The original
# read must be proven INVOKED by its preserved bridge receipt and raw intent.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'group-preparation.ps1'))))
Complete-R12GroupPreparation -PreparationSource 'prepare-groups-only.ps1' -MaxWaitSeconds $MaxWaitSeconds

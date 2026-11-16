. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'probe-review-common.ps1'),[Text.Encoding]::UTF8)))
Invoke-SpecialReviewPosition 'observe'

. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'preview-ui.ps1'))))
$status='PENDING'
try{$null=Wait-R12Control '^重算最终遮挡计划$' 'Button' 50;$status='IDLE'}catch{if($_.Exception.Message -notmatch '^R12_CONTROL_PENDING '){throw}}
[ordered]@{status=$status;view=Get-R12PreviewView;criterion='Actual existing plan button re-enabled; read only. PENDING requires readback only.'}

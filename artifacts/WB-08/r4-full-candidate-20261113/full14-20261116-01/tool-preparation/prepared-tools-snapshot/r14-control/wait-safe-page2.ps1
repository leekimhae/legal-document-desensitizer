. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'preview-ui.ps1'))))
$null=Wait-R14Control '^第 2 页已核验的安全衍生图片$' 'Image' 50
Scroll-R14SafePageIntoView 2

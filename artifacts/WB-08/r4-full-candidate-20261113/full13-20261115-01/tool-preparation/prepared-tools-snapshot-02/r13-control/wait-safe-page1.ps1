. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'preview-ui.ps1'))))
$null=Wait-R13Control '^第 1 页已核验的安全衍生图片$' 'Image' 50
Scroll-R13SafePageIntoView 1

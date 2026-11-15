. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$control=Find-R13Element (Get-R13Main) '调整跨文件分组' Button
[ordered]@{name=$control.Current.Name;patterns=@($control.GetSupportedPatterns()|ForEach-Object {$_.ProgrammaticName});focusable=$control.Current.IsKeyboardFocusable;bounds=$control.Current.BoundingRectangle;tree=Get-R13View}

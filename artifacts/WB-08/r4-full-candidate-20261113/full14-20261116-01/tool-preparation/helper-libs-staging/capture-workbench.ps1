. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
Add-Type -AssemblyName System.Drawing
$secret=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty,'CaseRedactorSecretPrompt')
if([Windows.Automation.AutomationElement]::RootElement.FindFirst([Windows.Automation.TreeScope]::Children,$secret)){throw 'SECRET_PROMPT_NO_CAPTURE'}
$main=Get-R14Main
$rect=$main.Current.BoundingRectangle
if($rect.Width -le 0 -or $rect.Height -le 0 -or $main.Current.IsOffscreen){throw 'WORKBENCH_NOT_VISIBLE'}
$path=Join-Path $RunDir ('workbench-'+[guid]::NewGuid().ToString('N')+'.png')
$bitmap=New-Object Drawing.Bitmap ([int]$rect.Width),([int]$rect.Height)
$graphics=[Drawing.Graphics]::FromImage($bitmap)
try{$graphics.CopyFromScreen([int]$rect.X,[int]$rect.Y,0,0,$bitmap.Size);$bitmap.Save($path,[Drawing.Imaging.ImageFormat]::Png)}finally{$graphics.Dispose();$bitmap.Dispose()}
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');path=$path;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant();pid=$main.Current.ProcessId;title=$main.Current.Name;businessAction=$false;nativeSecretPromptChecked=$true}

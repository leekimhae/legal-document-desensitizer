. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
Add-Type -AssemblyName System.Drawing
$main=Get-R14Main
$rect=$main.Current.BoundingRectangle
[void][R14Ui.Native]::SetForegroundWindow([intptr]$main.Current.NativeWindowHandle)
$image=New-Object Drawing.Bitmap ([int]$rect.Width),([int]$rect.Height)
$g=[Drawing.Graphics]::FromImage($image)
try{$g.CopyFromScreen([int]$rect.X,[int]$rect.Y,0,0,$image.Size);$file=Join-Path $RunDir ('workbench-'+[DateTime]::UtcNow.ToString('HHmmss')+'.png');$image.Save($file,[Drawing.Imaging.ImageFormat]::Png);[ordered]@{capture=$file;width=$image.Width;height=$image.Height;pid=$main.Current.ProcessId}}finally{$g.Dispose();$image.Dispose()}

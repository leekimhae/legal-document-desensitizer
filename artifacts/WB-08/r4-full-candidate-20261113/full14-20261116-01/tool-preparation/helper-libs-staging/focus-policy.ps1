# UI position only: no click, navigation, submission, or business IPC.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Assert-R14ActiveCase
$main=Get-R14Main
$name='读取类别与本案识别状态'
$button=Find-R14Element $main ('^'+[regex]::Escape($name)+'$') Button
$before=[ordered]@{name=$button.Current.Name;enabled=$button.Current.IsEnabled;offscreen=$button.Current.IsOffscreen}
$scroll=[object]$null;$scrolled=$false
if($button.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scroll)){$scroll.ScrollIntoView();$scrolled=$true}
$button.SetFocus()
Start-Sleep -Milliseconds 200
$current=Find-R14Element (Get-R14Main) ('^'+[regex]::Escape($name)+'$') Button
$r=$current.Current.BoundingRectangle
[ordered]@{status='POSITION_OBSERVED_ONLY';workspaceId=$scope.workspaceId;control=$name;before=$before;after=@{enabled=$current.Current.IsEnabled;offscreen=$current.Current.IsOffscreen;rectangle=@{x=$r.X;y=$r.Y;width=$r.Width;height=$r.Height}};scrollItemSupported=$scrolled;businessCalls=0;navigationPerformed=$false;submitted=$false}

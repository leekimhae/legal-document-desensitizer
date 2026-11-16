. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'),[Text.Encoding]::UTF8)))
function Invoke-SpecialReviewPosition([ValidateSet('observe','top','bottom')][string]$Operation='observe'){
 $scope=Assert-R16ActiveCase;$main=Get-R16Main
 if($main.Current.ProcessId-ne$scope.product.mainPid){throw 'SPECIAL_PROBE_PID_DIFFERS'}
 $condition=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty,'读取本案复核数据')
 $found=$main.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)
 $buttons=@(foreach($element in $found){if($element.Current.ControlType.ProgrammaticName-ceq'ControlType.Button'){$element}})
 if($buttons.Count-ne1){throw ('SPECIAL_REVIEW_READ_BUTTON_COUNT '+$buttons.Count)}
 $button=$buttons[0];$parents=@();$walker=[Windows.Automation.TreeWalker]::RawViewWalker;$cursor=$button;$scroll=$null
 for($i=0;$i-lt30-and$cursor;$i++){
  $pattern=$null;$canScroll=$cursor.TryGetCurrentPattern([Windows.Automation.ScrollPattern]::Pattern,[ref]$pattern)
  $parents+=@([ordered]@{name=$cursor.Current.Name;type=$cursor.Current.ControlType.ProgrammaticName;scrollPattern=$canScroll;verticalScrollable=$(if($canScroll){$pattern.Current.VerticallyScrollable}else{$false});verticalPercent=$(if($canScroll){$pattern.Current.VerticalScrollPercent}else{$null})})
  if($canScroll-and$pattern.Current.VerticallyScrollable-and!$scroll){$scroll=$pattern}
  $cursor=$walker.GetParent($cursor)
 }
 $before=[ordered]@{name=$button.Current.Name;enabled=$button.Current.IsEnabled;offscreen=$button.Current.IsOffscreen;rectangle=$button.Current.BoundingRectangle;pid=$button.Current.ProcessId}
 if($Operation-cne'observe'){
  if(!$scroll){throw 'SPECIAL_POSITION_SCROLL_PROVIDER_MISSING'}
  $horizontal=if($scroll.Current.HorizontallyScrollable){$scroll.Current.HorizontalScrollPercent}else{[Windows.Automation.ScrollPattern]::NoScroll}
  $scroll.SetScrollPercent($horizontal,$(if($Operation-ceq'top'){0.0}else{100.0}));Start-Sleep -Milliseconds 150
 }
 $afterMain=Get-R16Main;if($afterMain.Current.ProcessId-ne$scope.product.mainPid){throw 'SPECIAL_POSITION_PID_CHANGED'}
 $fresh=$afterMain.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)
 $after=@(foreach($element in $fresh){if($element.Current.ControlType.ProgrammaticName-ceq'ControlType.Button'){[ordered]@{name=$element.Current.Name;enabled=$element.Current.IsEnabled;offscreen=$element.Current.IsOffscreen;rectangle=$element.Current.BoundingRectangle;pid=$element.Current.ProcessId}}})
 [ordered]@{status='OBSERVED';run='step03-chain-20261116-01';workspaceId=$scope.workspaceId;product=$scope.product;operation=$Operation;before=$before;after=$after;parents=$parents;view=Get-R16View;positionOnly=($Operation-cne'observe');buttonInvoked=$false;businessAction=$false;intentWritten=$false}
}

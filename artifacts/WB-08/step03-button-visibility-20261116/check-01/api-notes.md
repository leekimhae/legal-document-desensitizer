# UIAutomation 定位语义

ScrollItemPattern.ScrollIntoView用于将元素带入容器可见区域，但不指定它在视口内的精确位置，且可能抛InvalidOperationException。来源：[Microsoft API](https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.scrollitempattern.scrollintoview?view=netframework-4.8)。

SetFocus行为取决于provider，不保证前台或可见；元素失效可抛ElementNotAvailableException。因此定位动作之后要重新获取实际控件，再读取焦点、offscreen、启用与几何，不能把方法返回当作成功。来源：[Microsoft API](https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.automationelement.setfocus?view=netframework-4.8)。

本工具只调用provider实际支持的ScrollItemPattern及AutomationElement.SetFocus，不臆造AutomationElement.BringIntoView。视口及百分比取不到时明确unavailable，合法NoScroll=-1保留；几何坐标与百分比的可用性独立。

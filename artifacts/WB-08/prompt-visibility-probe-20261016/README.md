# WB-08 原生口令窗口可见性诊断（2026-10-16）

只在开发机运行两个隔离子进程，不访问案件、不输入口令、不改产品源码或二进制、不截桌面图。

固定 `out/native/SecretPrompt.exe` 的 SHA256 为 `6816ba24db9aaafc1ee2e6a0206ff021a3a44bf65650661442057525c39095fb`，运行前后相同。两次启动均使用生产相同的四管道；仅改变 `windowsHide`。

| 启动设置 | 提示窗口存在 | 初始 IsWindowVisible | 正常关闭 | 退出 |
| --- | --- | --- | --- | --- |
| windowsHide:true | 是 | false | 自有 PID 窗口 WM_CLOSE | 3 / CANCELLED |
| windowsHide:false | 是 | true | 自有 PID 窗口 WM_CLOSE | 3 / CANCELLED |

两次均无强制终止，fd3 计数为 0，子进程退出后 PID 均不存在，二进制未变。`visibilityContrastObserved=true`：开发机在生产启动设置下复现“进程与窗口存在、窗口隐藏”，启动设置对照可见。

第一轮另有一次外部观察程序调用 ShowWindow 的干预，结果仍不可见。观察程序自身也以 windowsHide:true 启动，因此这次外部首调用不能模拟目标程序内部的第二次 ShowWindow。保留原始观察和原严格 `hypothesisSupported=false`，不将其解释为内部二次显示已验证。

Microsoft 的 [ShowWindow 文档](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-showwindow) 说明，启动者提供启动信息时，首次 ShowWindow 的参数可能由该启动信息取代。此解释与上述对照相容。

这份结果仅为开发机定点诊断，不证明 T 当前请求已经启动 SecretPrompt.exe，也不替代 T 进程／窗口实证、补丁复验或 WB-08 验收。没有运行第三个口令进程或任何案件验收。

检查：诊断脚本语法检查退出 0；两次诊断整体退出 0，结果见 `result.json`。后续增加的解释字段来自原始两轮数据，未追加原生执行。

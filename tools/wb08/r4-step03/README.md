# WB08 第3步依赖与执行门禁

2026-11-16 全按钮修订：共享 `Invoke-R12Button` 默认执行定位门禁，保留旧 `EnsureVisible` 参数但没有裸调用分支；同时支持02、03及在当前主窗下重新取得 Area。本次单材料专项有独立授权，不启动第17次完整R4，也不改产品或旧R12/R16证据。

Button 必须在本次定位中实际成功返回 `ScrollIntoView`，再成功聚焦、重新取元素，最终验证同一正整数PID、可见、启用、焦点、前景和实际可测视口后才写 intent/Invoke。unsupported、滚动/聚焦异常、预算耗尽、Area缺失/重复及UIA失效均不生成新的 intent 或点击；业务来源/当前scan等断言错误仍硬拒绝。Hyperlink 可显式记录 ScrollItem unsupported 后聚焦，但仍须通过全部最终实测条件，不能记为滚动成功。

`source-map.json` 当前明确17个入口，优先读取 canonical scripts，未覆盖的旧叶子从只读冻结源取字节。`prepare-tools.mjs` 追踪实际 `ReadAllText(Join-Path $RunDir '...ps1')` 加载边，包括文件末尾和条件分支。新增其他加载写法应先使生成器支持或拒绝，不能默认闭包成立。当前真实源为UTF8，未支持混入UTF16入口。

当前生成器平铺24文件和 `manifest.json`，记录每件大小、SHA及依赖。17个生成入口自身都加上前置门禁：先核检查器SHA，再核整套清单，成功后才加载原始入口或helper。清单同时保留原始与生成后入口SHA。历史R12/R16的15入口、21文件清单仍为原冻结记录，不改计数或原件。

`verify-dependencies.ps1` 只读取字节并用 `ReadAllText→ParseInput` 解析，不执行受检脚本。缺件、大小/SHA/语法错误或路径异常都会汇总并停止。UTF8无BOM按真实入口的读取语义处理，不用PS5默认ANSI的ParseFile误判。

`stage-and-check.ps1` 只允许新 `WB08-Acceptance\tool-checks\step03-dependencies-*` 目录，完整传送后执行检查器，记录网卡/产品进程/13目录状态。它不调用业务入口。已有目录或证据文件拒绝覆盖。

经批准的后续业务必须使用 `checked-bootstrap.mjs` 生成短启动脚本，不能再直接使用历史bridge的裸入口路径。该生成器外部钉住wrapper/manifest SHA；远端先核wrapper再加载 `invoke-checked-step03.ps1`，后者强制RunDir=ToolRoot并重新核全清单后才执行被选入口。生成脚本本身不执行业务。

## 业务顺序与数据

02加载类别/默认策略→只提交一次识别→独立验证同案当前scan及正文绑定→才导航03→读取本案复核数据→实际可用分组准备控件→只生成一次→验证当前resolve→才验证复核快照可用。定位未就绪返回 `BLOCKED`；写入intent后的执行异常返回 `SUBMISSION_UNKNOWN` 并禁止自动重放。所有叶子传播这两个终态，不继续填字段、写prepared或标记提交；SUBMITTED、IDLE和准备态都不是业务PASS。

`refresh-review-only.ps1` 使用独立默认 ActionId `step03-review-refresh-after-resolve`，在当前scan/resolve再次绑定后仅点击“读取本案复核数据”。它不复用原读取 intent，不覆盖 `step03-group-preparation.json`，也不声称快照已通过；快照必须另行真实审计。导航、summary展开/折叠和撤销按钮同样委托共享门禁，手动分组等未在本次专项实际调用的动作只有宿主回归范围。

`group-preparation.ps1` 在读取成功后等待唯一、启用且无busy的分组状态，再执行严格定位及最终复核。若读取已成功、准备被BLOCKED，`prepare-groups-only.ps1` 只恢复准备：核原成功Invoke回执/intent原字节、current scan与resolve NONE，CreateNew诚实schema2准备记录；不重读、不导航、不识别、不分组。新generate consumer在入口及BeforeInvoke再次核恢复来源与当前状态，只有实际统一门禁通过才写唯一group intent。恢复绑定是运行后事实，禁止预造。

产品进入03会自动尝试snapshot，这是产品原有effect。本次保留它的原始诊断，resolve前不把快照当作应当可用的结果。

`step01-materials.json`、`step03-current-scan-valid.json`、`step03-group-preparation.json`、`name-split-prepared.json`、当前案V2对象/激活链和操作intent是各阶段生成的数据，不是应预造的依赖文件。依赖齐全或按钮门禁通过都不替代当前scan、resolve及快照的业务审计。

## 本次验证边界

本修订的宿主fixture、PS5.1纯解析与新闭包准备不冒充真实客机操作。客机专项结论由本轮普通小李、原入口/PS5.1/STA/无Bypass/断网的真实原件另记；不得据此提升R16或正式门禁。

历史2026-11-15仅在两个独立tool-checks目录运行检查器，未加载业务脚本、未启动产品/13；原结果仍见 `artifacts/WB-08/r4-step03-tool-dependencies-20261115/check-02`。历史2026-11-16检查器改为同一份字节核SHA后UTF8 ScriptBlock加载的客机验证见[执行方式修复记录](../../../docs/verification/WB08-第3步门禁执行方式修复-20261116.md)。新run须重新绑定、生成和核清单，不能沿用历史案数据或输出。

相关测试为 `tests/product/wb08-r4-{transfer-manifest,dependency-gate,checked-entry,checked-bootstrap,step03-order,step03-visibility,step03-all-buttons}.test.mjs`；junction拒绝用例需要常规Windows宿主权限，测试数据只在自建临时目录。

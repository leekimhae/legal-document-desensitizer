# WB08 第3步依赖与执行门禁

2026-11-16：检查器改为同一份字节核SHA后以UTF8 ScriptBlock加载；完整/缺件已在原客机账号及启动参数、无Bypass、策略未改的断网上下文验证。见[执行方式修复记录](../../../docs/verification/WB08-第3步门禁执行方式修复-20261116.md)。第14次尚未授权；下文2026-11-15记录保留其原验证边界。

本工具只修测试编排，不改产品。当前来源仍是第12次冻结工具及两个最小入口修正，**不构成第13次业务运行授权或就绪证明**。第12次证据原样保留。

`source-map.json` 明确15个入口；`prepare-tools.mjs` 追踪实际 `ReadAllText(Join-Path $RunDir '...ps1')` 加载边，包括文件末尾和条件分支。新增其他加载写法应先使生成器支持或拒绝，不能默认闭包成立。当前真实源为UTF8，未支持混入UTF16入口。

生成器平铺21文件和 `manifest.json`，记录每件大小、SHA及依赖。15个生成入口自身都加上前置门禁：先核检查器SHA，再核整套清单，成功后才加载原始入口或helper。清单同时保留原始与生成后入口SHA。

`verify-dependencies.ps1` 只读取字节并用 `ReadAllText→ParseInput` 解析，不执行受检脚本。缺件、大小/SHA/语法错误或路径异常都会汇总并停止。UTF8无BOM按真实入口的读取语义处理，不用PS5默认ANSI的ParseFile误判。

`stage-and-check.ps1` 只允许新 `WB08-Acceptance\tool-checks\step03-dependencies-*` 目录，完整传送后执行检查器，记录网卡/产品进程/13目录状态。它不调用业务入口。已有目录或证据文件拒绝覆盖。

经批准的后续业务必须使用 `checked-bootstrap.mjs` 生成短启动脚本，不能再直接使用历史bridge的裸入口路径。该生成器外部钉住wrapper/manifest SHA；远端先核wrapper再加载 `invoke-checked-step03.ps1`，后者强制RunDir=ToolRoot并重新核全清单后才执行被选入口。生成脚本本身不执行业务。

## 业务顺序与数据

02加载类别/默认策略→只提交一次识别→独立验证同案当前scan及正文绑定→才导航03→读取本案复核数据→实际可用分组准备控件→只生成一次→验证当前resolve→才验证复核快照可用。缺控件/等待超时会报带phase/source的工具错误；SUBMITTED、IDLE和准备态都不是业务PASS。

产品进入03会自动尝试snapshot，这是产品原有effect。本次保留它的原始诊断，resolve前不把快照当作应当可用的结果。

`step01-materials.json`、`step03-current-scan-valid.json`、`step03-group-preparation.json`、`name-split-prepared.json`、当前案V2对象/激活链和操作intent是各阶段生成的数据，不是应预造的依赖文件。实际host auditor仍为DRAFT_NOT_ACCEPTED；本次依赖齐全不提升其验收状态。

## 本次验证边界

本次只在两个独立tool-checks目录运行检查器，未加载任何业务脚本、未启动产品/13。最终清单与远端结果见 `artifacts/WB-08/r4-step03-tool-dependencies-20261115/check-02`。下一轮如获批准，须先建立新run绑定、重新生成/远端核对新清单，不能沿用R12案数据、输出根或本次检查目录执行业务。

相关测试为 `tests/product/wb08-r4-{transfer-manifest,dependency-gate,checked-entry,checked-bootstrap,step03-order}.test.mjs`；junction拒绝用例需要常规Windows宿主权限，测试数据只在自建临时目录。
